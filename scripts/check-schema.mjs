/*
  Schema harness: loads supabase/migrations/20261204120000_init.sql into a real
  Postgres engine (PGlite, Postgres 19 compiled to WASM) and exercises it the
  way the Worker does. It is a dev-only dependency; nothing in the app imports
  it.

  Only environment scaffolding is stubbed -- the Supabase-specific objects:
    * schema auth + auth.users table (the trigger target)
    * auth.uid() (returns null, i.e. signed-out service-role context)
    * roles anon and authenticated (grants/policies reference them)
  citext and pgcrypto are the real bundled extensions, not stubs.

  Run: bun scripts/check-schema.mjs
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

const expectError = async (name, sql, params, code) => {
  try {
    await db.query(sql, params)
    check(name, false, 'no error raised')
  } catch (e) {
    check(name, e.code === code, `code=${e.code} ${e.message?.slice(0, 90)}`)
  }
}

const db = await PGlite.create({ extensions: { citext, pgcrypto } })

// --- scaffolding -----------------------------------------------------------
await db.exec(`
  create schema if not exists auth;

  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );

  -- Supabase's auth.uid() reads the JWT; here it reads a GUC so the harness can
  -- simulate different signed-in users without issuing tokens.
  create function auth.uid() returns uuid
  language sql stable
  as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role nologin;
    end if;
  end $$;
`)

// --- the migration under test ---------------------------------------------
// Every migration in order, as `supabase db push` would apply them.
const FILES = [
  '20261204120000_init.sql',
  '20261205120000_hardening.sql',
  '20261206120000_content.sql',
  '20261207120000_assistant.sql',
]
const migration = FILES.map((name) => readFileSync(`supabase/migrations/${name}`, 'utf8')).join('\n\n')
try {
  await db.exec(migration)
  check('migrations load', true)
} catch (e) {
  console.error('\nMIGRATION FAILED:\n' + e.message)
  console.error(e)
  process.exit(1)
}

// Later migrations are safe to re-run in the SQL editor. The init file is
// applied once: it predates the widened views, so replaying it would narrow
// them again (which is what a real migration history never does).
const ADDITIVE = FILES.slice(1).map((name) => readFileSync(`supabase/migrations/${name}`, 'utf8')).join('\n\n')
try {
  await db.exec(ADDITIVE)
  check('additive migrations re-run idempotently', true)
} catch (e) {
  check('additive migrations re-run idempotently', false, e.message?.slice(0, 160))
}

// Nothing below should throw unexpectedly; a throw is a real failure.
try {
  // 1. profile + auth.users trigger
  const user = await db.query(
    `insert into auth.users (email, raw_user_meta_data)
     values ('ada@example.com', '{"full_name":"Ada Lovelace"}'::jsonb)
     returning id`,
  )
  const userId = user.rows[0].id
  const profile = await db.query('select full_name, email from public.profiles where id = $1', [userId])
  check('handle_new_user trigger creates profile', profile.rows.length === 1 && profile.rows[0].full_name === 'Ada Lovelace' && profile.rows[0].email === 'ada@example.com')

  // 2. assessment
  const a = await db.query(
    `insert into public.assessments (owner_id, name, role, minutes, ai_allowed, question_ids)
     values ($1, 'Backend screen', 'Senior backend engineer', 60, true, array['q-merge','q-rate'])
     returning id, ai_allowed, question_ids, created_at, updated_at, owner_id`,
    [userId],
  )
  const assessmentId = a.rows[0].id
  check('assessment id default shape', /^as-[0-9a-f]{8}$/.test(assessmentId), assessmentId)
  check('assessment round-trip', a.rows[0].ai_allowed === true && a.rows[0].question_ids.length === 2 && a.rows[0].owner_id === userId)
  check('timestamps are real timestamptz', a.rows[0].created_at instanceof Date)

  // 3. invites (two, to prove the view array + ordering)
  const i1 = await db.query(
    `insert into public.invites (assessment_id, email, token_hash)
     values ($1, 'ada@example.com', $2)
     returning id, email, status, expires_at`,
    [assessmentId, 'a'.repeat(64)],
  )
  const inviteId = i1.rows[0].id
  check('invite id default shape', /^inv-[0-9a-f]{8}$/.test(inviteId), inviteId)
  check('invite defaults to sent and stores the email', i1.rows[0].email === 'ada@example.com' && i1.rows[0].status === 'sent')
  const expiryDays = (new Date(i1.rows[0].expires_at) - new Date()) / 86_400_000
  check('invite expires in ~14 days', expiryDays > 13.9 && expiryDays <= 14.1, expiryDays.toFixed(2))

  await db.query(
    `insert into public.invites (assessment_id, email, token_hash)
     values ($1, 'grace@example.com', $2)`,
    [assessmentId, 'b'.repeat(64)],
  )

  // 4. attempt linked to the invite
  const attempt = await db.query(
    `insert into public.attempts
       (assessment_id, invite_id, problem_id, candidate_name, candidate_email, code,
        passed, total, score, duration_sec, runs, ai_prompts, pastes, pasted_chars,
        tab_switches, ai, integrity, snapshots)
     values ($1, $2, 'merge-windows', 'Ada Lovelace', 'ada@example.com', 'function mergeWindows(w){return w}',
             array['t1','t2','t3'], 6, 83, 1200, 4, 2, 1, 24, 0,
             '[{"q":"why?","a":"because"}]'::jsonb,
             '{"pastes":1,"pastedChars":24,"tabSwitches":0}'::jsonb,
             '[{"t":0,"code":"x"}]'::jsonb)
     returning id, assessment_id, invite_id, passed, ai, integrity, snapshots, submitted_at`,
    [assessmentId, inviteId],
  )
  const attemptId = attempt.rows[0].id
  check('attempt id default shape', /^a-[0-9a-f]{8}$/.test(attemptId), attemptId)
  check('attempt links invite -> assessment', attempt.rows[0].assessment_id === assessmentId && attempt.rows[0].invite_id === inviteId)
  check('attempt arrays/jsonb round-trip', Array.isArray(attempt.rows[0].passed) && attempt.rows[0].ai[0].q === 'why?' && attempt.rows[0].integrity.pastes === 1 && Array.isArray(attempt.rows[0].snapshots))

  // 5. the view the assessments page reads
  const view = await db.query('select id, invited, ai_allowed, question_ids from public.assessments_with_invites where id = $1', [assessmentId])
  const invited = view.rows[0].invited
  check(
    'assessments_with_invites returns invited text[] ordered by created_at',
    Array.isArray(invited) && invited.length === 2 && invited[0] === 'ada@example.com' && invited[1] === 'grace@example.com',
    JSON.stringify(invited),
  )
  check('view keeps ai_allowed/question_ids', view.rows[0].ai_allowed === true && view.rows[0].question_ids.length === 2)
  const noInvites = await db.query(
    `insert into public.assessments (name) values ('No invites yet') returning id`,
  )
  const emptyView = await db.query('select invited from public.assessments_with_invites where id = $1', [noInvites.rows[0].id])
  check('view returns empty array for an assessment without invites', Array.isArray(emptyView.rows[0].invited) && emptyView.rows[0].invited.length === 0)
  await db.query('delete from public.assessments where id = $1', [noInvites.rows[0].id])

  // 6. constraint rejections
  await expectError(
    'duplicate (assessment_id, email) rejected',
    `insert into public.invites (assessment_id, email, token_hash) values ($1, 'ada@example.com', $2)`,
    [assessmentId, 'c'.repeat(64)],
    '23505',
  )
  await expectError(
    'duplicate email in a different case rejected (citext)',
    `insert into public.invites (assessment_id, email, token_hash) values ($1, 'ADA@EXAMPLE.COM', $2)`,
    [assessmentId, 'e'.repeat(64)],
    '23505',
  )
  await expectError(
    'duplicate token_hash rejected',
    `insert into public.invites (assessment_id, email, token_hash) values ($1, 'linus@example.com', $2)`,
    [assessmentId, 'b'.repeat(64)],
    '23505',
  )
  await expectError(
    'unknown problem_id rejected by check',
    `insert into public.attempts (problem_id, candidate_name, candidate_email, code, total, score)
     values ('Merge Windows', 'X Y', 'x@example.com', 'code', 1, 0)`,
    [],
    '23514',
  )
  await expectError(
    'malformed question_ids rejected by check',
    `insert into public.assessments (name, question_ids) values ('Bad ids', array['not a question'])`,
    [],
    '23514',
  )
  await expectError(
    'invite status outside the enum rejected',
    `insert into public.invites (assessment_id, email, token_hash, status)
     values ($1, 'bob@example.com', $2, 'bounced')`,
    [assessmentId, 'd'.repeat(64)],
    '23514',
  )
  await expectError(
    'profile for a nonexistent auth user rejected by FK',
    `insert into public.profiles (id, email) values ('00000000-0000-0000-0000-000000000000', 'nobody@example.com')`,
    [],
    '23503',
  )

  // 7. review, then delete the assessment and watch the cascades
  await db.query(
    `insert into public.reviews (attempt_id, status, notes, reviewer_id)
     values ($1, 'Advanced', 'strong signals', $2)`,
    [attemptId, userId],
  )
  const review = await db.query('select status, notes from public.reviews where attempt_id = $1', [attemptId])
  check('review upsert target (attempt_id PK) works', review.rows[0].status === 'Advanced')

  // 7b. RLS is not just present, it filters. Simulate three viewers.
  const otherUser = await db.query(
    `insert into auth.users (email) values ('mallory@example.com') returning id`,
  )
  const otherId = otherUser.rows[0].id
  const asRole = async (role, uid) => {
    await db.exec(`select set_config('test.uid', '${uid ?? ''}', false); set role ${role};`)
  }
  const resetRole = () => db.exec(`reset role; select set_config('test.uid', '', false);`)

  await asRole('authenticated', userId)
  const ownerAttempts = await db.query('select count(*)::int as n from public.attempts')
  const ownerAssessments = await db.query('select count(*)::int as n from public.assessments')
  const ownerView = await db.query('select count(*)::int as n from public.assessments_with_invites')
  await resetRole()
  check('RLS: owner sees their attempt, assessment and invite view', ownerAttempts.rows[0].n === 1 && ownerAssessments.rows[0].n === 1 && ownerView.rows[0].n === 1, `attempts=${ownerAttempts.rows[0].n} assessments=${ownerAssessments.rows[0].n} view=${ownerView.rows[0].n}`)

  await asRole('authenticated', otherId)
  const strangerAttempts = await db.query('select count(*)::int as n from public.attempts')
  const strangerAssessments = await db.query('select count(*)::int as n from public.assessments')
  const strangerReviews = await db.query('select count(*)::int as n from public.reviews')
  const strangerInvites = await db.query('select count(*)::int as n from public.invites')
  await resetRole()
  check(
    'RLS: another signed-in user sees none of it',
    strangerAttempts.rows[0].n === 0 && strangerAssessments.rows[0].n === 0 && strangerReviews.rows[0].n === 0 && strangerInvites.rows[0].n === 0,
    `attempts=${strangerAttempts.rows[0].n} assessments=${strangerAssessments.rows[0].n} reviews=${strangerReviews.rows[0].n} invites=${strangerInvites.rows[0].n}`,
  )

  await asRole('anon', '')
  // No grant is given to anon on attempts, which is stricter than an empty RLS
  // result: PostgREST surfaces this as a permission error, not a 0-row list.
  await expectError('anon cannot select attempts at all', 'select count(*)::int as n from public.attempts', [], '42501')
  await resetRole()

  // The service role bypasses RLS; the Worker relies on that.
  const serviceAttempts = await db.query('select count(*)::int as n from public.attempts')
  check('service role (table owner) still sees everything', serviceAttempts.rows[0].n === 1)

  // 7c. deleting a user removes their profile, keeps their assessment (set null)
  await db.query('delete from auth.users where id = $1', [otherId])

  // updated_at trigger
  await new Promise((r) => setTimeout(r, 20))
  const renamed = await db.query(
    `update public.assessments set name = 'Backend screen v2' where id = $1 returning created_at, updated_at`,
    [assessmentId],
  )
  check('assessments.updated_at trigger fires', new Date(renamed.rows[0].updated_at) > new Date(renamed.rows[0].created_at))

  await db.query('delete from public.assessments where id = $1', [assessmentId])
  const invitesAfter = await db.query('select count(*)::int as n from public.invites where assessment_id = $1', [assessmentId])
  check('deleting an assessment cascades its invites', invitesAfter.rows[0].n === 0)
  const attemptAfter = await db.query('select assessment_id, invite_id from public.attempts where id = $1', [attemptId])
  check(
    'attempt survives with assessment_id/invite_id set null',
    attemptAfter.rows.length === 1 && attemptAfter.rows[0].assessment_id === null && attemptAfter.rows[0].invite_id === null,
  )
  const reviewAfter = await db.query('select count(*)::int as n from public.reviews where attempt_id = $1', [attemptId])
  check('review survives because the attempt survived', reviewAfter.rows[0].n === 1)

  // 8. attempt_stats, exactly the columns /api/stats reads
  const stats = await db.query('select attempts, builders, assessments from public.attempt_stats')
  check(
    'attempt_stats returns attempts/builders/assessments',
    stats.rows.length === 1 && stats.rows[0].attempts === 1 && stats.rows[0].builders === 1 && stats.rows[0].assessments === 0,
    JSON.stringify(stats.rows[0]),
  )

  // 9. review cascades when its attempt goes
  await db.query('delete from public.attempts where id = $1', [attemptId])
  const reviewGone = await db.query('select count(*)::int as n from public.reviews where attempt_id = $1', [attemptId])
  check('deleting an attempt cascades its review', reviewGone.rows[0].n === 0)

  // 9b. pgcrypto digest must match the Worker's WebCrypto sha256 (db.ts hashToken)
  const pgDigest = await db.query(`select encode(extensions.digest('invite-token-value', 'sha256'), 'hex') as h`)
  const jsDigest = createHash('sha256').update('invite-token-value').digest('hex')
  check('pgcrypto digest matches hashToken()', pgDigest.rows[0].h === jsDigest, pgDigest.rows[0].h.slice(0, 16) + '…')

  // 10. RLS is on and every policy exists
  const rls = await db.query(
    `select relname, relrowsecurity from pg_class
     where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`,
  )
  // plans is a public price list; every table that holds customer or candidate
  // data must have RLS on.
  const guarded = rls.rows.filter((r) => r.relname !== 'plans')
  check('RLS enabled on every data table', guarded.length >= 15 && guarded.every((r) => r.relrowsecurity), guarded.map((r) => `${r.relname}:${r.relrowsecurity}`).join(' '))
  const policies = await db.query(`select count(*)::int as n from pg_policies where schemaname = 'public'`)
  check('policies cover the schema', policies.rows[0].n >= 20, `count=${policies.rows[0].n}`)
} catch (e) {
  console.error('\nSMOKE TEST THREW:\n', e)
  process.exit(1)
}

await db.close()

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) {
  console.error('FAILED: ' + failed.map((f) => f.name).join('; '))
  process.exit(1)
}
