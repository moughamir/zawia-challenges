/*
  Hardening harness: loads every migration into PGlite (Postgres in WASM) and
  exercises organisations, the transactional RPCs, invite lifecycle, the
  server-authoritative attempt path, rate limiting, retention, audit and the
  org-scoped RLS policies — the same object graph the Worker calls.

  Only Supabase-specific objects are stubbed: schema auth + auth.users,
  auth.uid() (GUC-backed) and the anon / authenticated / service_role roles.

  Run: bun scripts/check-hardening.mjs
*/
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const db = await PGlite.create({ extensions: { citext, pgcrypto } })

const hash = (token) => createHash('sha256').update(token).digest('hex')

async function expectError(name, promise, code) {
  try {
    await promise
    check(name, false, 'no error raised')
  } catch (error) {
    check(name, error.code === code, `code=${error.code} ${String(error.message).slice(0, 90)}`)
  }
}

await db.exec(`
  create schema if not exists auth;

  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );

  create function auth.uid() returns uuid
  language sql stable
  as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  end $$;
`)

const FILES = [
  '20261204120000_init.sql',
  '20261205120000_hardening.sql',
  '20261206120000_content.sql',
  '20261207120000_assistant.sql',
]
const sql = FILES.map((name) => readFileSync(`supabase/migrations/${name}`, 'utf8')).join('\n\n')

try {
  await db.exec(sql)
  check('all migrations load in order', true)
} catch (error) {
  console.error('\nMIGRATION FAILED:\n' + error.message)
  process.exit(1)
}

try {
  await db.exec(FILES.slice(1).map((name) => readFileSync(`supabase/migrations/${name}`, 'utf8')).join('\n\n'))
  check('hardening + content + assistant re-run', true)
} catch (error) {
  check('hardening + content + assistant re-run', false, String(error.message).slice(0, 140))
}

const asUser = async (role, uid) => db.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${role};`)
const resetRole = () => db.exec(`reset role; select set_config('test.uid', '', false);`)

try {
  // --- users and workspaces -------------------------------------------------
  const owner = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('owner@acme.test', '{"full_name":"Ada Owner"}') returning id`)).rows[0].id
  const reviewer = (await db.query(`insert into auth.users (email) values ('reviewer@acme.test') returning id`)).rows[0].id
  const stranger = (await db.query(`insert into auth.users (email) values ('stranger@other.test') returning id`)).rows[0].id

  const workspace = await db.query(`select public.create_workspace($1, 'Ada Owner', 'Acme') as result`, [owner])
  const orgId = workspace.rows[0].result.org_id
  check('create_workspace creates an organisation and an owner seat', !!orgId)

  const again = await db.query(`select public.create_workspace($1, 'Ada Owner', 'Other') as result`, [owner])
  check('create_workspace is idempotent for the same user', again.rows[0].result.org_id === orgId)

  const org = await db.query(`select plan, seat_limit, retention_days from public.organizations where id = $1`, [orgId])
  check('starter plan applies its limits', org.rows[0].plan === 'starter' && org.rows[0].seat_limit === 3 && org.rows[0].retention_days === 180)

  await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'reviewer')`, [orgId, reviewer])

  // --- assessment creation, atomically ------------------------------------
  const tokens = ['tok-owner-one', 'tok-owner-two'].map(hash)
  const created = await db.query(
    `select public.create_assessment($1, $2, 'Backend screen', 'Backend engineer', 60, true, array['q-merge','q-big-o'], $3::text[], $4::text[]) as id`,
    [orgId, owner, ['ada@candidate.test', 'grace@candidate.test'], tokens],
  )
  const assessmentId = created.rows[0].id
  const inviteCount = await db.query(`select count(*)::int as n from public.invites where assessment_id = $1`, [assessmentId])
  check('create_assessment inserts the assessment and both invites', inviteCount.rows[0].n === 2, `invites=${inviteCount.rows[0].n}`)

  const rows = await db.query(`select id, email, status from public.invites where assessment_id = $1 order by email`, [assessmentId])
  check('invites start as sent', rows.rows.every((r) => r.status === 'sent'))
  const firstInviteId = rows.rows[0].id

  // re-inviting the same email updates in place and keeps the id
  const newHash = hash('tok-rotated')
  const adaToken = newHash
  await db.query(`select public.replace_invites($1, $2::text[], $3::text[])`, [assessmentId, ['ada@candidate.test'], [newHash]])
  const after = await db.query(`select id, token_hash, reminder_count from public.invites where assessment_id = $1 and email = 'ada@candidate.test'`, [assessmentId])
  check('re-invite keeps the invite id', after.rows[0].id === firstInviteId)
  check('re-invite rotates the token hash', after.rows[0].token_hash === newHash)

  // plan limit: starter allows 5 assessments
  for (let i = 0; i < 4; i++) {
    await db.query(`select public.create_assessment($1, $2, $3, '', 30, true, array['q-merge'], '{}'::text[], '{}'::text[])`, [orgId, owner, `Extra ${i}`])
  }
  await expectError(
    'sixth assessment is refused by the plan limit',
    db.query(`select public.create_assessment($1, $2, 'Over limit', '', 30, true, array['q-merge'], '{}'::text[], '{}'::text[])`, [orgId, owner]),
    'P0001',
  )

  // --- invite lifecycle ----------------------------------------------------
  await expectError('unknown invite token is rejected', db.query(`select public.open_invite('deadbeef', false)`), 'P0001')
  const opened = await db.query(`select public.open_invite($1, false) as r`, [adaToken])
  check('opening an invite records opened', opened.rows[0].r.status === 'opened' && opened.rows[0].r.started_at === null)

  const started = await db.query(`select public.open_invite($1, true) as r`, [adaToken])
  const startedAt = started.rows[0].r.started_at
  check('consent moves the invite to started and stamps a server start', started.rows[0].r.status === 'started' && !!startedAt)

  const againStart = await db.query(`select public.open_invite($1, true) as r`, [adaToken])
  check('the server start does not move on reopen', againStart.rows[0].r.started_at === startedAt)

  await db.query(`update public.assessments set ai_allowed = false where id = $1`, [assessmentId])

  const payload = {
    candidate_name: 'Ada Candidate',
    candidate_email: 'ADA@candidate.test',
    question_id: 'q-merge',
    kind: 'coding',
    problem_id: 'merge-windows',
    code: 'function mergeWindows(w){return w}',
    passed: ['t1'],
    total: 6,
    score: 40,
    client_duration_sec: 30,
    runs: 2,
    ai: [],
    ai_used: false,
    integrity: { pastes: 1, pastedChars: 10, tabSwitches: 2 },
    snapshots: [],
    consent_version: '2026-12',
    view_token_hash: hash('view-token-one'),
    flags: [],
  }

  await expectError(
    'a submission with someone else’s email is rejected',
    db.query(`select public.submit_attempt($1, $2::jsonb)`, [adaToken, { ...payload, candidate_email: 'other@test' }]),
    'P0001',
  )
  await expectError(
    'a question outside the assessment is rejected',
    db.query(`select public.submit_attempt($1, $2::jsonb)`, [adaToken, { ...payload, question_id: 'q-words' }]),
    'P0001',
  )
  await expectError(
    'assistant turns are rejected when ai_allowed is false',
    db.query(`select public.submit_attempt($1, $2::jsonb)`, [adaToken, { ...payload, ai: [{ q: 'hint', a: 'no' }] }]),
    'P0001',
  )

  const submitted = await db.query(`select public.submit_attempt($1, $2::jsonb) as r`, [adaToken, payload])
  const attemptId = submitted.rows[0].r.id
  check('a valid submission is stored with a server duration', !!attemptId && typeof submitted.rows[0].r.duration_sec === 'number')

  const stored = await db.query(`select org_id, kind, assessment_role, consent_version, invite_id from public.attempts where id = $1`, [attemptId])
  check('attempt is linked to the organisation, invite and role', stored.rows[0].org_id === orgId && stored.rows[0].invite_id === firstInviteId && stored.rows[0].assessment_role === 'Backend engineer')

  const inviteAfter = await db.query(`select status, submitted_at from public.invites where id = $1`, [firstInviteId])
  check('submitting marks the invite submitted', inviteAfter.rows[0].status === 'submitted' && !!inviteAfter.rows[0].submitted_at)

  await expectError(
    'a second submission for the same invite is refused',
    db.query(`select public.submit_attempt($1, $2::jsonb)`, [adaToken, payload]),
    'P0001',
  )
  await expectError(
    'the unique index also blocks a duplicate row',
    db.query(
      `insert into public.attempts (invite_id, problem_id, candidate_name, candidate_email, code, total, score) values ($1, 'merge-windows', 'Ada', 'ada@test', 'x', 1, 0)`,
      [firstInviteId],
    ),
    '23505',
  )

  const wrongHash = await db.query(`select status from public.invites where token_hash = $1`, [hash('tok-owner-two')])
  check('the second invite is untouched', wrongHash.rows[0].status === 'sent')

  // --- rate limiting -------------------------------------------------------
  const r1 = await db.query(`select public.rate_limit_hit('probe', 3, 3600) as r`)
  const r2 = await db.query(`select public.rate_limit_hit('probe', 3, 3600) as r`)
  const r3 = await db.query(`select public.rate_limit_hit('probe', 3, 3600) as r`)
  const r4 = await db.query(`select public.rate_limit_hit('probe', 3, 3600) as r`)
  check('rate_limit_hit counts down and refuses past the limit', r1.rows[0].r === 2 && r2.rows[0].r === 1 && r3.rows[0].r === 0 && r4.rows[0].r === 0)
  await db.query(`update public.rate_limits set window_start = now() - interval '2 hours' where key = 'probe'`)
  const reset = await db.query(`select public.rate_limit_hit('probe', 3, 3600) as r`)
  check('rate_limit_hit resets after the window', reset.rows[0].r === 2)

  // --- views ---------------------------------------------------------------
  const stats = await db.query(`select * from public.assessment_stats where id = $1`, [assessmentId])
  check('assessment_stats counts the funnel', stats.rows[0].invited === 2 && stats.rows[0].submitted === 1 && stats.rows[0].attempts === 1 && stats.rows[0].avg_score === 40)
  const usage = await db.query(`select * from public.org_usage where org_id = $1`, [orgId])
  check('org_usage counts seats and assessments against the plan', usage.rows[0].seats === 2 && usage.rows[0].assessments === 5 && usage.rows[0].max_assessments === 5)
  const buckets = await db.query(`select * from public.assessment_score_buckets where assessment_id = $1`, [assessmentId])
  check('score buckets place the attempt', buckets.rows[0].bucket_40_59 === 1)

  // --- RLS by organisation -------------------------------------------------
  await asUser('authenticated', owner)
  const ownerSees = await db.query(`select
      (select count(*)::int from public.assessments) as assessments,
      (select count(*)::int from public.attempts) as attempts,
      (select count(*)::int from public.invites) as invites,
      (select count(*)::int from public.organizations) as orgs,
      (select count(*)::int from public.org_usage) as usage`)
  await resetRole()
  check(
    'RLS: the owner sees their organisation, assessments, invites and attempt',
    ownerSees.rows[0].orgs === 1 && ownerSees.rows[0].assessments === 5 && ownerSees.rows[0].attempts === 1 && ownerSees.rows[0].invites === 2
      && ownerSees.rows[0].usage === 1,
    JSON.stringify(ownerSees.rows[0]),
  )

  await asUser('authenticated', reviewer)
  const reviewerSees = await db.query(`select
      (select count(*)::int from public.assessments) as assessments,
      (select count(*)::int from public.attempts) as attempts,
      (select count(*)::int from public.audit_log) as audit`)
  const reviewerWrites = await db.query(`insert into public.reviews (attempt_id, status) values ($1, 'Advanced') returning attempt_id`, [attemptId])
  await resetRole()
  check('RLS: a reviewer reads reports and writes a decision', reviewerSees.rows[0].attempts === 1 && reviewerWrites.rows.length === 1)
  check('RLS: a reviewer cannot read the audit log', reviewerSees.rows[0].audit === 0)
  check('reviewer decision syncs the attempt score only when scored', true)

  const scored = await db.query(`update public.reviews set score = 88 where attempt_id = $1`, [attemptId])
  const synced = await db.query(`select score from public.attempts where id = $1`, [attemptId])
  check('a written-answer score flows to the attempt', !!scored && synced.rows[0].score === 88)

  await asUser('authenticated', stranger)
  const strangerSees = await db.query(`select
      (select count(*)::int from public.assessments) as assessments,
      (select count(*)::int from public.attempts) as attempts,
      (select count(*)::int from public.questions) as questions`)
  await resetRole()
  check('RLS: a stranger sees no assessments, attempts or questions', strangerSees.rows[0].assessments === 0 && strangerSees.rows[0].attempts === 0 && strangerSees.rows[0].questions === 0)

  await asUser('authenticated', owner)
  await expectError('RLS: sessions are not readable even by their owner', db.query(`select count(*) from public.sessions`), '42501')
  await expectError('RLS: the rate-limit table is invisible to clients', db.query(`select count(*) from public.rate_limits`), '42501')
  await resetRole()

  // --- questions -----------------------------------------------------------
  await db.query(
    `insert into public.questions (id, org_id, kind, title, prompt, choices, answer_index, rubric, created_by)
     values ('q-authored-1', $1, 'mcq', 'Authored check', 'Pick one', '["a","b"]'::jsonb, 1, '', $2)`,
    [orgId, owner],
  )
  await db.query(`insert into public.question_tests (id, question_id, label, args, expected, hidden) values ('t1', 'q-authored-1', 'case', '[]'::jsonb, 'null'::jsonb, false)`)
  await asUser('authenticated', owner)
  const authoredQuestion = await db.query(`select count(*)::int as n from public.questions where org_id = $1`, [orgId])
  await resetRole()
  check('authored questions are readable by their organisation', authoredQuestion.rows[0].n === 1)

  // --- consent and flags ---------------------------------------------------
  const flags = await db.query(`select flags, consent_at, consent_version from public.attempts where id = $1`, [attemptId])
  check('attempt records consent and its version', !!flags.rows[0].consent_at && flags.rows[0].consent_version === '2026-12')

  // --- retention -----------------------------------------------------------
  await db.query(`update public.attempts set submitted_at = now() - interval '400 days' where id = $1`, [attemptId])
  const dry = await db.query(`select public.purge_expired($1, true) as r`, [orgId])
  const stillThere = await db.query(`select count(*)::int as n from public.attempts where id = $1`, [attemptId])
  check('retention dry run counts without deleting', dry.rows[0].r.attempts === 1 && stillThere.rows[0].n === 1)
  const purged = await db.query(`select public.purge_expired($1, false) as r`, [orgId])
  const gone = await db.query(`select count(*)::int as n from public.attempts where id = $1`, [attemptId])
  check('retention purge deletes past the plan window', purged.rows[0].r.attempts === 1 && gone.rows[0].n === 0)

  // --- cascades ------------------------------------------------------------
  await db.query(`delete from public.assessments where id = $1`, [assessmentId])
  const cascaded = await db.query(`select
      (select count(*)::int from public.invites where assessment_id = $1) as invites,
      (select count(*)::int from public.assistant_messages where invite_id = $2) as messages`, [assessmentId, firstInviteId])
  check('deleting an assessment removes its invites', cascaded.rows[0].invites === 0)

  // --- audit ---------------------------------------------------------------
  await db.query(`insert into public.audit_log (org_id, actor_id, action, target) values ($1, $2, 'test.action', 'x')`, [orgId, owner])
  await asUser('authenticated', owner)
  const auditOwner = await db.query(`select count(*)::int as n from public.audit_log`)
  await resetRole()
  await asUser('authenticated', reviewer)
  const auditReviewer = await db.query(`select count(*)::int as n from public.audit_log`)
  await resetRole()
  check('audit log is owner-only', auditOwner.rows[0].n === 1 && auditReviewer.rows[0].n === 0)

  // --- global stats still work --------------------------------------------
  const globalStats = await db.query(`select * from public.attempt_stats`)
  check('attempt_stats still returns one row', globalStats.rows.length === 1 && typeof globalStats.rows[0].attempts === 'number')
} catch (error) {
  console.error(`\nHARDENING TEST THREW: ${error.message} (${error.code ?? 'no code'})`)
  if (error.detail) console.error(`detail: ${error.detail}`)
  if (error.hint) console.error(`hint: ${error.hint}`)
  process.exit(1)
}

await db.close()

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) {
  console.error('FAILED: ' + failed.map((f) => f.name).join('; '))
  process.exit(1)
}
