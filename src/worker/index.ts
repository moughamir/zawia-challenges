import { Hono } from 'hono'
import type { Context } from 'hono'

import { scoreAttempt, validateAttempt, validateDemoRequest, validateInvites, validateSignup, validateSubscribe } from '../shared/validate'
import type { Result } from '../shared/validate'
import { QUESTIONS } from '../data'
import { hiddenTests } from '../data.server'
import { runTests } from './tests'
import { admin, hashToken, newToken, requestUserId } from './db'
import type { AssessmentRecord, AttemptRecord, SupabaseEnv } from './db'

/*
  The API runs entirely on Supabase (Postgres) through @supabase/supabase-js
  with the service role key. Table definitions live only in
  supabase/migrations/, never in this file.

  Payload shapes are unchanged from the D1 version: the pages in src/ consume
  `passed`, `ai`, `integrity`, `snapshots`, `invited` exactly as before; the
  database stores them as text[]/jsonb and the mappers below re-encode them.
*/

type Env = { ASSETS: Fetcher } & SupabaseEnv

const app = new Hono<{ Bindings: Env }>()

const REVIEW_STATUSES = new Set(['Advanced', 'Rejected', 'Completed'])

const id = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`
const lower = (value: string) => value.trim().toLowerCase()

async function body(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const v = await c.req.json()
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function unavailable(c: Context) {
  return c.json({ error: 'The database is not configured.' }, 503)
}

function dbError(c: Context, error: { message: string } | null, message = 'Could not save that. Try again.') {
  if (error) console.error('supabase:', error.message)
  return c.json({ error: message }, 500)
}

/** Runs a shared validator, mapping field errors to a 422 the pages already render. */
function handle<T>(
  validate: (input: Record<string, unknown>) => Result<T>,
  respond: (value: T, c: Context) => Promise<Response | Record<string, unknown>> | Response | Record<string, unknown>,
  status: 200 | 201 = 200,
) {
  return async (c: Context) => {
    const input = await body(c)
    if (!input) return c.json({ error: 'Send a JSON object.' }, 400)
    const r = validate(input)
    if (!r.ok) return c.json({ error: 'Check the highlighted fields.', fields: r.errors }, 422)
    const out = await respond(r.value, c)
    return out instanceof Response ? out : c.json(out, status)
  }
}

function attemptJson(row: AttemptRecord) {
  const review = Array.isArray(row.reviews) ? row.reviews[0] : row.reviews
  return {
    id: row.id,
    candidate: { name: row.candidate_name, email: row.candidate_email },
    problemId: row.problem_id,
    code: row.code,
    passed: row.passed ?? [],
    total: row.total,
    score: row.score,
    durationSec: row.duration_sec,
    submittedAt: row.submitted_at,
    runs: row.runs,
    ai: row.ai ?? [],
    integrity: row.integrity ?? {},
    snapshots: row.snapshots ?? [],
    review: review ? { status: review.status, notes: review.notes } : {},
  }
}

function assessmentJson(row: AssessmentRecord) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    minutes: row.minutes,
    aiAllowed: row.ai_allowed,
    questionIds: row.question_ids ?? [],
    invited: row.invited ?? [],
    createdAt: row.created_at,
  }
}

/** Invite rows for an assessment. Only the sha256 hash of each token is stored. */
async function inviteRows(assessmentId: string, emails: string[]) {
  return Promise.all(
    emails.map(async (email) => ({
      id: id('inv'),
      assessment_id: assessmentId,
      email: lower(email),
      token_hash: await hashToken(newToken()),
      status: 'sent',
    })),
  )
}

app.onError((err, c) => {
  console.error('worker:', err)
  return c.json({ error: 'Server error.' }, 500)
})

app.get('/api/health', (c) => {
  if (!admin(c.env)) return unavailable(c)
  return c.json({ ok: true, database: 'supabase' })
})

app.post(
  '/api/attempts',
  handle(validateAttempt, async (v, c) => {
    const db = admin(c.env)
    if (!db) return unavailable(c)
    const { passed, total } = await runTests(v.problemId, v.code)
    const hiddenIds = new Set(hiddenTests(v.problemId).map((t) => t.id))
    const score = scoreAttempt(passed.length, total, v.ai.length, v.integrity.pastes)
    const attemptId = id('a')
    const submittedAt = new Date().toISOString()

    // A builder arriving from an invite link carries its token. Only the hash
    // is stored, so the invite is found by hashing what the page sent.
    let inviteId: string | null = null
    let assessmentId: string | null = null
    if (v.inviteToken) {
      const { data: invite, error: inviteError } = await db
        .from('invites')
        .select('id, assessment_id, expires_at')
        .eq('token_hash', await hashToken(v.inviteToken))
        .maybeSingle()
      if (inviteError) console.error('supabase:', inviteError.message)
      if (invite && new Date(invite.expires_at).getTime() > Date.now()) {
        inviteId = invite.id
        assessmentId = invite.assessment_id
      }
    }

    const { error } = await db.from('attempts').insert({
      id: attemptId,
      assessment_id: assessmentId,
      invite_id: inviteId,
      problem_id: v.problemId,
      candidate_name: v.candidate.name,
      candidate_email: v.candidate.email,
      code: v.code,
      passed,
      total,
      score,
      duration_sec: v.durationSec,
      submitted_at: submittedAt,
      runs: v.runs,
      ai_prompts: v.ai.length,
      pastes: v.integrity.pastes,
      pasted_chars: v.integrity.pastedChars,
      tab_switches: v.integrity.tabSwitches,
      ai: v.ai,
      integrity: v.integrity,
      snapshots: v.snapshots,
    })
    if (error) return dbError(c, error)

    if (inviteId) {
      const { error: inviteError } = await db.from('invites').update({ status: 'submitted' }).eq('id', inviteId)
      if (inviteError) console.error('supabase:', inviteError.message)
    }

    return {
      ok: true,
      id: attemptId,
      score,
      passed: passed.length,
      total,
      submittedAt,
      hiddenPassed: passed.filter((p) => hiddenIds.has(p)).length,
    }
  }, 201),
)

app.get('/api/stats', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const { data, error } = await db.from('attempt_stats').select('*').maybeSingle()
  if (error) return dbError(c, error, 'Could not load the stats.')
  return c.json({
    attempts: data?.attempts ?? 0,
    builders: data?.builders ?? 0,
    assessments: data?.assessments ?? 0,
    questions: QUESTIONS.length,
  })
})

app.get('/api/attempts', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const { data, error } = await db
    .from('attempts')
    .select('*, reviews(status, notes)')
    .order('submitted_at', { ascending: false })
  if (error) return dbError(c, error, 'Could not load the reports.')
  return c.json({ attempts: ((data ?? []) as AttemptRecord[]).map(attemptJson) })
})

app.get('/api/attempts/:id', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const { data, error } = await db
    .from('attempts')
    .select('*, reviews(status, notes)')
    .eq('id', c.req.param('id'))
    .maybeSingle()
  if (error) return dbError(c, error, 'Could not load the report.')
  if (!data) return c.json({ error: 'Not found' }, 404)
  return c.json(attemptJson(data as AttemptRecord))
})

app.post('/api/reviews', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const input = await body(c)
  if (!input || typeof input.id !== 'string') return c.json({ error: 'Missing id' }, 400)
  const status = typeof input.status === 'string' && REVIEW_STATUSES.has(input.status) ? input.status : null
  const notes = typeof input.notes === 'string' ? input.notes : null
  const reviewerId = await requestUserId(c.env, c.req.header('authorization'))
  const { error } = await db
    .from('reviews')
    .upsert({ attempt_id: input.id, status, notes, reviewer_id: reviewerId }, { onConflict: 'attempt_id' })
  if (error) return dbError(c, error, 'Could not save the review.')
  return c.json({ ok: true })
})

app.get('/api/assessments', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const { data, error } = await db
    .from('assessments_with_invites')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) return dbError(c, error, 'Could not load the assessments.')
  return c.json({ assessments: ((data ?? []) as AssessmentRecord[]).map(assessmentJson) })
})

app.post('/api/assessments', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const input = await body(c)
  if (!input) return c.json({ error: 'Send a JSON object.' }, 400)

  const name = String(input.name ?? '').trim()
  const role = String(input.role ?? '').trim()
  const minutes = Math.round(Number(input.minutes) || 60)
  const aiAllowed = input.aiAllowed !== false
  const questionIds = Array.isArray(input.questionIds) ? input.questionIds.filter((q): q is string => typeof q === 'string') : []
  const invited = [
    ...new Set(
      (Array.isArray(input.invited) ? input.invited : [])
        .filter((e): e is string => typeof e === 'string')
        .map(lower)
        .filter(Boolean),
    ),
  ]

  if (name.length < 2) return c.json({ error: 'Name required' }, 422)
  if (name.length > 120) return c.json({ error: 'Keep the name under 120 characters.' }, 422)
  if (minutes < 5 || minutes > 480) return c.json({ error: 'Choose between 5 and 480 minutes.' }, 422)

  const assessment = {
    id: id('as'),
    name,
    role,
    minutes,
    aiAllowed,
    questionIds,
    invited,
  }
  const ownerId = await requestUserId(c.env, c.req.header('authorization'))
  const { error } = await db.from('assessments').insert({
    id: assessment.id,
    owner_id: ownerId,
    name: assessment.name,
    role: assessment.role,
    minutes: assessment.minutes,
    ai_allowed: assessment.aiAllowed,
    question_ids: assessment.questionIds,
  })
  if (error) return dbError(c, error)

  if (invited.length) {
    const { error: inviteError } = await db.from('invites').insert(await inviteRows(assessment.id, invited))
    if (inviteError) return dbError(c, inviteError, 'Saved the assessment, but the invitations failed.')
  }

  return c.json({ ok: true, assessment }, 201)
})

app.delete('/api/assessments/:id', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  // invites and reviews go with the parent through the schema's foreign keys.
  const { error } = await db.from('assessments').delete().eq('id', c.req.param('id'))
  if (error) return dbError(c, error, 'Could not delete the assessment.')
  return c.json({ ok: true })
})

app.post('/api/invites', async (c) => {
  const db = admin(c.env)
  if (!db) return unavailable(c)
  const input = await body(c)
  if (!input) return c.json({ error: 'Send a JSON object.' }, 400)
  const parsed = validateInvites(input)
  if (!parsed.ok) return c.json({ error: 'Check the highlighted fields.', fields: parsed.errors }, 422)
  const assessmentId = typeof input.assessmentId === 'string' ? input.assessmentId : ''

  const { data: assessment, error: lookupError } = await db
    .from('assessments')
    .select('id')
    .eq('id', assessmentId)
    .maybeSingle()
  if (lookupError) return dbError(c, lookupError, 'Could not look up the assessment.')
  if (!assessment) return c.json({ error: 'Assessment not found.' }, 404)

  // Re-inviting an email refreshes its expiry instead of failing on the
  // (assessment_id, email) unique constraint.
  const rows = await inviteRows(assessmentId, parsed.value.emails)
  for (const row of rows) row.status = 'sent'
  const { error } = await db.from('invites').upsert(rows, { onConflict: 'assessment_id,email' })
  if (error) return dbError(c, error, 'Could not send the invitations.')

  return c.json({ ok: true, sent: parsed.value.emails.length, emails: parsed.value.emails, assessmentId })
})

app.post('/api/demo-request', handle(validateDemoRequest, (v) => ({ ok: true, reference: id('dr'), name: v.name })))

app.post('/api/signup', handle(validateSignup, (v) => ({ ok: true, user: { ...v, id: id('u') } }), 201))

app.post('/api/subscribe', handle(validateSubscribe, () => ({ ok: true })))

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
