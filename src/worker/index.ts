import { Hono } from 'hono'
import type { Context } from 'hono'

import { PROBLEM_IDS, QUESTIONS } from '../data'
import {
  CONSENT_VERSION,
  validateAttempt,
  validateDemoRequest,
  validateInvites,
  validateLogin,
  validatePasswordReset,
  validateQuestion,
  validateReview,
  validateSignup,
  validateSubscribe,
  validateTeamInvite,
} from '../shared/validate'
import type { AttemptInput, Result } from '../shared/validate'
import { admin, anon, hashToken, newId, newToken } from './db'
import type { AttemptRecord, AssessmentRecord, InviteRecord, SupabaseEnv } from './db'
import { HttpError, assertSameOrigin, errorResponse, fromDb, logRequest, noStore, readJson, safeEqual, text } from './http'
import { authError, endSession, loadAuth, requireAuth, requireOrgOwner, startSession } from './auth'
import { BUDGETS, enforceRate } from './rate'
import { inviteBody, inviteLink, queueEmail } from './email'
import { getQuestion, listQuestions, publicQuestion, scoreQuestion } from './questions'

/*
  The API runs entirely on Supabase (Postgres + Auth).

  Candidate routes (submit, invite open, assistant, leads) use the service role.
  Every account route builds a user-scoped client from the signed-in user's JWT,
  so row level security is what actually scopes assessments, invites, attempts,
  reviews and questions to the caller's organisation.

  Payloads are capped in http.ts and validate.ts before anything is scored or
  written; repeated requests are counted by rate_limit_hit in Postgres.
*/

type Env = { ASSETS: Fetcher } & SupabaseEnv
type Vars = { requestId: string }

const app = new Hono<{ Bindings: Env; Variables: Vars }>()

const REVIEW_STATUSES = new Set(['Advanced', 'Rejected', 'Completed'])

const origin = (c: Context) => c.env.APP_ORIGIN?.trim() || new URL(c.req.url).origin

function requireDb(c: Context) {
  const db = admin(c.env)
  if (!db) throw new HttpError(503, 'The database is not configured.')
  return db
}

/** Validates a body with a shared validator, throwing the same 422 the pages render. */
async function validated<T>(c: Context, validate: (input: Record<string, unknown>) => Result<T>): Promise<T> {
  const input = await readJson(c)
  const result = validate(input)
  if (!result.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: result.errors })
  return result.value
}

async function audit(c: Context, auth: { orgId: string | null; userId: string } | null, action: string, target?: string, detail: Record<string, unknown> = {}) {
  const db = admin(c.env)
  if (!db) return
  await db.from('audit_log').insert({ org_id: auth?.orgId ?? null, actor_id: auth?.userId ?? null, action, target: target ?? null, detail })
}

function cursorFrom(c: Context) {
  const raw = c.req.query('cursor')
  if (!raw) return null
  try {
    const parsed = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/'))) as { t?: string; id?: string }
    if (typeof parsed.t === 'string' && typeof parsed.id === 'string') return parsed as { t: string; id: string }
  } catch {
    return null
  }
  return null
}

function encodeCursor(row: { submitted_at?: string; created_at?: string; id: string }, field: 'submitted_at' | 'created_at') {
  const value = row[field]
  if (!value) return null
  return btoa(JSON.stringify({ t: value, id: row.id })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pageLimit(c: Context, fallback = 20, max = 50) {
  const n = Number(c.req.query('limit'))
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : fallback
}

function keyset<T>(query: T, cursor: { t: string; id: string } | null, field: 'submitted_at' | 'created_at'): T {
  if (!cursor) return query
  return (query as { or: (filter: string) => T }).or(`${field}.lt.${cursor.t},and(${field}.eq.${cursor.t},id.lt.${cursor.id})`)
}

function attemptJson(row: AttemptRecord & { assessments?: { name?: string } | { name?: string }[] | null }) {
  const review = Array.isArray(row.reviews) ? row.reviews[0] : row.reviews
  const assessment = Array.isArray(row.assessments) ? row.assessments[0] : row.assessments
  return {
    id: row.id,
    candidate: { name: row.candidate_name, email: row.candidate_email },
    role: row.assessment_role || '',
    assessmentId: row.assessment_id,
    assessmentName: assessment?.name ?? null,
    kind: row.kind || 'coding',
    questionId: row.question_id,
    problemId: row.problem_id,
    code: row.code,
    answer: row.answer ?? null,
    passed: row.passed ?? [],
    total: row.total,
    score: row.score,
    durationSec: row.duration_sec,
    submittedAt: row.submitted_at,
    runs: row.runs,
    ai: row.ai ?? [],
    integrity: row.integrity ?? {},
    snapshots: row.snapshots ?? [],
    flags: row.flags ?? [],
    consentAt: row.consent_at,
    review: review ? { status: review.status, notes: review.notes, score: review.score ?? null, rubric: review.rubric ?? {} } : {},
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

/** A leading =, +, - or @ makes a spreadsheet run a candidate-supplied value. */
const FORMULA_START = /^[=+\-@\t\r]/

export function csv(rows: (string | number | null)[][]): string {
  return rows
    .map((r) =>
      r
        .map((cell) => {
          const raw = cell === null || cell === undefined ? '' : String(cell)
          const value = FORMULA_START.test(raw) ? `'${raw}` : raw
          return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
        })
        .join(','),
    )
    .join('\n')
}

function assessmentInput(input: Record<string, unknown>) {
  const name = text(input, 'name')
  const role = text(input, 'role')
  const minutes = Math.round(Number(input.minutes) || 60)
  const aiAllowed = input.aiAllowed !== false
  const questionIds = Array.isArray(input.questionIds)
    ? [...new Set(input.questionIds.filter((q): q is string => typeof q === 'string').map((q) => q.trim()).filter(Boolean))].slice(0, 20)
    : []
  const emails = Array.isArray(input.invited)
    ? [...new Set(input.invited.filter((e): e is string => typeof e === 'string').map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(0, 25)
    : []
  const fields: Record<string, string> = {}
  if (name.length < 2) fields.name = 'Name the assessment first.'
  if (name.length > 120) fields.name = 'Keep the name under 120 characters.'
  if (minutes < 5 || minutes > 480) fields.minutes = 'Choose between 5 and 480 minutes.'
  if (!questionIds.length) fields.questionIds = 'Add at least one question.'
  const bad = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))
  if (bad) fields.invited = `${bad} is not a valid email.`
  return { name, role, minutes, aiAllowed, questionIds, emails, fields }
}

app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID())
  c.header('X-Request-Id', c.get('requestId'))
  await next()
})

// A browser mutation must come from this site, whatever else it carries.
app.use('/api/*', async (c, next) => {
  assertSameOrigin(c, [origin(c), new URL(c.req.url).origin])
  await next()
})

app.onError((err, c) => {
  if (err instanceof HttpError) return errorResponse(c, err)
  logRequest(c, err)
  return c.json({ error: 'Server error.' }, 500)
})

/* -------------------------------------------------------------------------- */
/* Health and public stats                                                     */
/* -------------------------------------------------------------------------- */

app.get('/api/health', async (c) => {
  if (!admin(c.env)) return c.json({ error: 'The database is not configured.' }, 503)
  return c.json({ ok: true, database: 'supabase', release: '2026-12' })
})

app.get('/api/stats', async (c) => {
  const db = requireDb(c)
  const { data, error } = await db.from('attempt_stats').select('*').maybeSingle()
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the stats.')
  return c.json({
    attempts: data?.attempts ?? 0,
    builders: data?.builders ?? 0,
    assessments: data?.assessments ?? 0,
    questions: QUESTIONS.length,
  })
})

/* -------------------------------------------------------------------------- */
/* Auth                                                                        */
/* -------------------------------------------------------------------------- */

app.post('/api/auth/signup', async (c) => {
  await enforceRate(c.env, c, BUDGETS.auth)
  const input = await readJson(c)
  const parsed = validateSignup(input)
  if (!parsed.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: parsed.errors })
  const db = requireDb(c)
  const password = typeof input.password === 'string' ? input.password : ''

  const created = await db.auth.admin.createUser({
    email: parsed.value.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: parsed.value.name, company: parsed.value.company },
  })
  if (created.error || !created.data.user) throw authError(created.error?.message)
  const userId = created.data.user.id

  const workspace = await db.rpc('create_workspace', {
    p_user: userId,
    p_full_name: parsed.value.name,
    p_company: parsed.value.company,
  })
  if (workspace.error) {
    await db.auth.admin.deleteUser(userId)
    throw new HttpError(500, 'Could not create the workspace. Try again.')
  }

  const publicClient = anon(c.env)
  if (!publicClient) throw new HttpError(503, 'The database is not configured.')
  const signIn = await publicClient.auth.signInWithPassword({ email: parsed.value.email, password })
  if (signIn.error || !signIn.data.session) throw authError(signIn.error?.message)

  await startSession(c.env, c, {
    userId,
    accessToken: signIn.data.session.access_token,
    refreshToken: signIn.data.session.refresh_token,
  })
  await audit(c, { orgId: String((workspace.data as { org_id?: string })?.org_id ?? '') || null, userId }, 'workspace.created', userId, { plan: 'starter' })

  return c.json(
    {
      ok: true,
      user: {
        id: userId,
        name: parsed.value.name,
        email: parsed.value.email,
        company: parsed.value.company,
        orgId: (workspace.data as { org_id?: string })?.org_id ?? null,
      },
    },
    201,
  )
})

app.post('/api/auth/login', async (c) => {
  await enforceRate(c.env, c, BUDGETS.auth)
  const parsed = await validated(c, validateLogin)
  const publicClient = anon(c.env)
  if (!publicClient) throw new HttpError(503, 'The database is not configured.')
  const signIn = await publicClient.auth.signInWithPassword(parsed)
  if (signIn.error || !signIn.data.session || !signIn.data.user) throw authError(signIn.error?.message)
  await startSession(c.env, c, {
    userId: signIn.data.user.id,
    accessToken: signIn.data.session.access_token,
    refreshToken: signIn.data.session.refresh_token,
  })
  return c.json({ ok: true, user: { id: signIn.data.user.id, email: signIn.data.user.email } })
})

app.post('/api/auth/logout', async (c) => {
  await endSession(c.env, c)
  return c.json({ ok: true })
})

app.get('/api/auth/me', async (c) => {
  noStore(c)
  const auth = await loadAuth(c.env, c)
  if (!auth) return c.json({ user: null })
  const db = requireDb(c)
  const { data: profile } = await db.from('profiles').select('full_name').eq('id', auth.userId).maybeSingle()
  const { data: usage } = await db.from('org_usage').select('*').eq('org_id', auth.orgId).maybeSingle()
  return c.json({
    user: {
      id: auth.userId,
      email: auth.email,
      name: (profile as { full_name?: string } | null)?.full_name ?? auth.email,
      role: auth.role,
      org: auth.org ? { id: auth.org.id, name: auth.org.name, plan: auth.org.plan } : null,
      usage: usage ?? null,
    },
  })
})

app.post('/api/auth/password/forgot', async (c) => {
  await enforceRate(c.env, c, BUDGETS.auth)
  const input = await readJson(c)
  const email = text(input, 'email').toLowerCase()
  const publicClient = anon(c.env)
  if (publicClient && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    await publicClient.auth.resetPasswordForEmail(email, { redirectTo: `${origin(c)}/reset-password` })
  }
  // Never reveal whether an address exists.
  return c.json({ ok: true })
})

app.post('/api/auth/password/reset', async (c) => {
  await enforceRate(c.env, c, BUDGETS.auth)
  const parsed = await validated(c, validatePasswordReset)
  const db = requireDb(c)
  const user = await db.auth.getUser(parsed.accessToken)
  if (user.error || !user.data.user) throw new HttpError(401, 'That reset link is invalid or has expired. Request a new one.')
  const updated = await db.auth.admin.updateUserById(user.data.user.id, { password: parsed.password })
  if (updated.error) throw authError(updated.error.message)
  await db.from('sessions').delete().eq('user_id', user.data.user.id)
  return c.json({ ok: true })
})

app.post('/api/auth/team/accept', async (c) => {
  const auth = await requireAuth(c.env, c)
  const input = await readJson(c)
  const token = text(input, 'token')
  if (!token) throw new HttpError(400, 'Open the invitation link from your email.')
  const db = requireDb(c)
  const { data } = await db.from('member_invites').select('*').eq('token_hash', await hashToken(token)).maybeSingle()
  const invite = data as { id: string; org_id: string; email: string; role: 'owner' | 'reviewer'; expires_at: string; accepted_at: string | null } | null
  if (!invite) throw new HttpError(404, 'That invitation is not valid.')
  if (invite.accepted_at) throw new HttpError(409, 'That invitation was already accepted.')
  if (new Date(invite.expires_at).getTime() < Date.now()) throw new HttpError(410 as HttpError['status'], 'That invitation has expired.')
  if (invite.email.toLowerCase() !== auth.email.toLowerCase()) {
    throw new HttpError(403, 'Sign in with the address the invitation was sent to.')
  }
  const seat = await db.from('org_usage').select('seats, max_seats').eq('org_id', invite.org_id).maybeSingle()
  if (seat.data && Number(seat.data.seats) >= Number(seat.data.max_seats)) throw new HttpError(403, 'Your plan has reached its seat limit.')
  const inserted = await db.from('memberships').upsert({ org_id: invite.org_id, user_id: auth.userId, role: invite.role }, { onConflict: 'org_id,user_id' })
  if (inserted.error) throw fromDb(inserted.error) ?? new HttpError(500, 'Could not join that workspace.')
  await db.from('member_invites').update({ accepted_at: new Date().toISOString() }).eq('id', invite.id)
  await audit(c, auth, 'member.joined', auth.userId, { role: invite.role })
  return c.json({ ok: true, orgId: invite.org_id })
})

/* -------------------------------------------------------------------------- */
/* Team and audit                                                              */
/* -------------------------------------------------------------------------- */

app.get('/api/team', async (c) => {
  const auth = await requireAuth(c.env, c)
  const db = requireDb(c)
  const members = await auth.client.from('memberships').select('user_id, role, created_at').eq('org_id', auth.orgId)
  const pending = await auth.client.from('member_invites').select('id, email, role, expires_at, created_at').eq('org_id', auth.orgId).is('accepted_at', null)
  const usage = await auth.client.from('org_usage').select('*').eq('org_id', auth.orgId).maybeSingle()
  const ids = (members.data ?? []).map((m: { user_id: string }) => m.user_id)
  const profiles = ids.length ? await db.from('profiles').select('id, full_name, email').in('id', ids) : { data: [] }
  const names = new Map(((profiles.data ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((p) => [p.id, p]))
  return c.json({
    role: auth.role,
    usage: usage.data ?? null,
    members: (members.data ?? []).map((m: { user_id: string; role: string; created_at: string }) => ({
      id: m.user_id,
      role: m.role,
      joinedAt: m.created_at,
      name: names.get(m.user_id)?.full_name ?? null,
      email: names.get(m.user_id)?.email ?? null,
    })),
    invites: pending.data ?? [],
  })
})

app.post('/api/team/invite', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  await enforceRate(c.env, c, BUDGETS.team)
  const parsed = await validated(c, validateTeamInvite)
  const db = requireDb(c)
  const usage = await db.from('org_usage').select('seats, max_seats').eq('org_id', auth.orgId).maybeSingle()
  const pending = await db.from('member_invites').select('id', { count: 'exact', head: true }).eq('org_id', auth.orgId).is('accepted_at', null)
  const seats = Number(usage.data?.seats ?? 0) + Number(pending.count ?? 0)
  if (usage.data && seats >= Number(usage.data.max_seats)) throw new HttpError(403, 'Your plan has reached its seat limit.')
  const token = newToken()
  const inserted = await db.from('member_invites').insert({
    org_id: auth.orgId,
    email: parsed.email,
    role: parsed.role,
    token_hash: await hashToken(token),
    invited_by: auth.userId,
  })
  if (inserted.error) {
    if (inserted.error.code === '23505') throw new HttpError(409, 'That person already has a seat or an invitation.')
    throw fromDb(inserted.error) ?? new HttpError(500, 'Could not invite that person.')
  }
  const link = `${origin(c)}/invite/team?token=${encodeURIComponent(token)}`
  await queueEmail(c.env, {
    to: parsed.email,
    kind: 'team',
    subject: 'Your reviewer seat on ZAW’IA',
    body: `You have been invited to review challenges in ${auth.org?.name ?? 'a ZAW’IA workspace'}.\n\nOpen this link and sign in with this address:\n${link}\n\n— ZAW’IA`,
  })
  await audit(c, auth, 'member.invited', parsed.email, { role: parsed.role })
  return c.json({ ok: true, email: parsed.email, role: parsed.role, link }, 201)
})

app.delete('/api/team/:userId', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const db = requireDb(c)
  const target = c.req.param('userId')
  if (target === auth.userId) throw new HttpError(422, 'You cannot remove your own seat here.')
  const members = await db.from('memberships').select('user_id, role').eq('org_id', auth.orgId)
  const rows = (members.data ?? []) as { user_id: string; role: string }[]
  if (!rows.some((r) => r.user_id === target)) throw new HttpError(404, 'No such member.')
  if (rows.filter((r) => r.role === 'owner').length <= 1 && rows.find((r) => r.user_id === target)?.role === 'owner') {
    throw new HttpError(422, 'A workspace needs at least one owner.')
  }
  const removed = await db.from('memberships').delete().eq('org_id', auth.orgId).eq('user_id', target)
  if (removed.error) throw fromDb(removed.error) ?? new HttpError(500, 'Could not remove that member.')
  await audit(c, auth, 'member.removed', target)
  return c.json({ ok: true })
})

app.get('/api/audit', async (c) => {
  const auth = await requireAuth(c.env, c)
  const { data, error } = await auth.client.from('audit_log').select('*').eq('org_id', auth.orgId).order('created_at', { ascending: false }).limit(100)
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the activity log.')
  return c.json({ entries: data ?? [] })
})

/* -------------------------------------------------------------------------- */
/* Assessments                                                                 */
/* -------------------------------------------------------------------------- */

app.get('/api/assessments', async (c) => {
  const auth = await requireAuth(c.env, c)
  const cursor = cursorFrom(c)
  const limit = pageLimit(c)
  let query = auth.client.from('assessments_with_invites').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1)
  query = keyset(query, cursor, 'created_at')
  const { data, error } = await query
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the assessments.')
  const rows = (data ?? []) as AssessmentRecord[]
  const page = rows.slice(0, limit)
  const stats = page.length
    ? await auth.client.from('assessment_stats').select('*').in('id', page.map((r) => r.id))
    : { data: [] }
  const byId = new Map(((stats.data ?? []) as { id: string }[]).map((s) => [s.id, s]))
  return c.json({
    assessments: page.map((row) => ({ ...assessmentJson(row), stats: byId.get(row.id) ?? null })),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!, 'created_at') : null,
  })
})

app.post('/api/assessments', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  await enforceRate(c.env, c, BUDGETS.invites)
  const input = await readJson(c)
  const value = assessmentInput(input)
  if (Object.keys(value.fields).length) throw new HttpError(422, 'Check the highlighted fields.', { fields: value.fields })

  for (const id of value.questionIds) {
    const question = await getQuestion(c.env, id)
    if (!question) throw new HttpError(422, 'One of those questions no longer exists.', { fields: { questionIds: `Unknown question ${id}.` } })
  }

  const tokens = value.emails.map(() => newToken())
  const hashes = await Promise.all(tokens.map((t) => hashToken(t)))
  const db = requireDb(c)
  const created = await db.rpc('create_assessment', {
    p_org: auth.orgId,
    p_actor: auth.userId,
    p_name: value.name,
    p_role: value.role,
    p_minutes: value.minutes,
    p_ai_allowed: value.aiAllowed,
    p_questions: value.questionIds,
    p_emails: value.emails,
    p_hashes: hashes,
  })
  if (created.error) throw fromDb(created.error) ?? new HttpError(500, 'Could not save the assessment.')
  const assessmentId = created.data as string

  const invites = await Promise.all(
    value.emails.map(async (email, i) => {
      const link = inviteLink(origin(c), tokens[i]!)
      await queueEmail(c.env, {
        to: email,
        kind: 'invite',
        subject: `Your ZAW’IA challenge: ${value.name}`,
        body: inviteBody(value.name, value.role, link, value.minutes),
      })
      return { email, link }
    }),
  )

  await audit(c, auth, 'assessment.created', assessmentId, { name: value.name, invites: value.emails.length })

  const { data } = await auth.client.from('assessments_with_invites').select('*').eq('id', assessmentId).maybeSingle()
  return c.json(
    {
      ok: true,
      assessment: data ? assessmentJson(data as AssessmentRecord) : { id: assessmentId, name: value.name, role: value.role, minutes: value.minutes, aiAllowed: value.aiAllowed, questionIds: value.questionIds, invited: value.emails, createdAt: new Date().toISOString() },
      invites,
    },
    201,
  )
})

app.delete('/api/assessments/:id', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const { data } = await auth.client.from('assessments').select('id, name').eq('id', id).maybeSingle()
  if (!data) throw new HttpError(404, 'No such assessment.')
  const removed = await auth.client.from('assessments').delete().eq('id', id)
  if (removed.error) throw fromDb(removed.error) ?? new HttpError(500, 'Could not delete the assessment.')
  await audit(c, auth, 'assessment.deleted', id, { name: (data as { name: string }).name })
  return c.json({ ok: true })
})

app.get('/api/assessments/:id/invites', async (c) => {
  const auth = await requireAuth(c.env, c)
  const { data, error } = await auth.client
    .from('invites')
    .select('id, email, status, expires_at, created_at, started_at, submitted_at, last_sent_at, reminder_count, revoked_at')
    .eq('assessment_id', c.req.param('id'))
    .order('created_at', { ascending: true })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the invitations.')
  return c.json({ invites: (data ?? []) as InviteRecord[] })
})

/* -------------------------------------------------------------------------- */
/* Invites: bulk, resend, remind, revoke, open                                 */
/* -------------------------------------------------------------------------- */

app.post('/api/invites', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  await enforceRate(c.env, c, BUDGETS.invites)
  const input = await readJson(c)
  const parsed = validateInvites(input)
  if (!parsed.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: parsed.errors })
  const assessmentId = text(input, 'assessmentId')
  if (!assessmentId) throw new HttpError(400, 'Missing assessmentId.')
  const db = requireDb(c)

  const { data: assessment } = await db.from('assessments').select('id, org_id, name, role, minutes').eq('id', assessmentId).maybeSingle()
  if (!assessment || (assessment as { org_id: string }).org_id !== auth.orgId) throw new HttpError(404, 'Assessment not found.')

  const tokens = parsed.value.emails.map(() => newToken())
  const hashes = await Promise.all(tokens.map((t) => hashToken(t)))
  const { data: rows, error } = await db.rpc('replace_invites', { p_assessment: assessmentId, p_emails: parsed.value.emails, p_hashes: hashes })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not send the invitations.')

  const links = await Promise.all(
    parsed.value.emails.map(async (email, i) => {
      const link = inviteLink(origin(c), tokens[i]!)
      await queueEmail(c.env, {
        to: email,
        kind: 'invite',
        subject: `Your ZAW’IA challenge: ${(assessment as { name: string }).name}`,
        body: inviteBody((assessment as { name: string }).name, (assessment as { role: string }).role, link, (assessment as { minutes: number }).minutes),
      })
      return { email, link }
    }),
  )
  await audit(c, auth, 'invites.sent', assessmentId, { count: parsed.value.emails.length })
  return c.json({ ok: true, sent: parsed.value.emails.length, emails: parsed.value.emails, assessmentId, invites: links, rows: rows ?? [] })
})

async function inviteAction(c: Context, action: 'resend' | 'remind' | 'revoke') {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const { data } = await auth.client
    .from('invites')
    .select('id, email, status, reminder_count, assessment_id, assessments(name, role, minutes, org_id)')
    .eq('id', id)
    .maybeSingle()
  const invite = data as
    | (Pick<InviteRecord, 'id' | 'email' | 'status' | 'reminder_count'> & {
        assessment_id: string
        assessments: { name: string; role: string; minutes: number; org_id: string } | { name: string; role: string; minutes: number; org_id: string }[]
      })
    | null
  if (!invite) throw new HttpError(404, 'No such invitation.')
  const assessment = Array.isArray(invite.assessments) ? invite.assessments[0]! : invite.assessments
  if (assessment.org_id !== auth.orgId) throw new HttpError(404, 'No such invitation.')

  if (action === 'revoke') {
    const revoked = await auth.client.from('invites').update({ revoked_at: new Date().toISOString() }).eq('id', id)
    if (revoked.error) throw fromDb(revoked.error) ?? new HttpError(500, 'Could not revoke that invitation.')
    await audit(c, auth, 'invite.revoked', id, { email: invite.email })
    return c.json({ ok: true })
  }

  if (invite.status === 'submitted') throw new HttpError(409, 'That builder already submitted.')

  const token = newToken()
  const updated = await auth.client
    .from('invites')
    .update({
      token_hash: await hashToken(token),
      expires_at: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString(),
      status: 'sent',
      revoked_at: null,
      last_sent_at: new Date().toISOString(),
      reminder_count: action === 'remind' ? invite.reminder_count + 1 : invite.reminder_count,
    })
    .eq('id', id)
  if (updated.error) throw fromDb(updated.error) ?? new HttpError(500, 'Could not refresh that invitation.')

  const link = inviteLink(origin(c), token)
  await queueEmail(c.env, {
    to: invite.email,
    kind: action === 'remind' ? 'reminder' : 'invite',
    subject: action === 'remind' ? `Reminder: ${assessment.name}` : `Your ZAW’IA challenge: ${assessment.name}`,
    body: inviteBody(assessment.name, assessment.role, link, assessment.minutes),
  })
  await audit(c, auth, `invite.${action === 'remind' ? 'reminded' : 'resent'}`, id, { email: invite.email })
  return c.json({ ok: true, link, email: invite.email })
}

app.post('/api/invites/:id/resend', (c) => inviteAction(c, 'resend'))
app.post('/api/invites/:id/remind', (c) => inviteAction(c, 'remind'))
app.post('/api/invites/:id/revoke', (c) => inviteAction(c, 'revoke'))

app.post('/api/invites/open', async (c) => {
  noStore(c)
  await enforceRate(c.env, c, BUDGETS.invites)
  const input = await readJson(c)
  const token = text(input, 'token')
  if (!token) throw new HttpError(400, 'Open the link from your invitation.')
  const consent = input.consent === true
  const db = requireDb(c)
  const { data, error } = await db.rpc('open_invite', { p_hash: await hashToken(token), p_consent: consent })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not open that invitation.')

  const payload = data as {
    invite_id: string
    email: string
    status: string
    expires_at: string
    started_at: string | null
    assessment: { id: string; name: string; role: string; minutes: number; ai_allowed: boolean; question_ids: string[] }
  }
  const questions = await Promise.all((payload.assessment.question_ids ?? []).map((id) => getQuestion(c.env, id)))
  return c.json({
    invite: {
      id: payload.invite_id,
      email: payload.email,
      status: payload.status,
      expiresAt: payload.expires_at,
      startedAt: payload.started_at,
    },
    assessment: {
      id: payload.assessment.id,
      name: payload.assessment.name,
      role: payload.assessment.role,
      minutes: payload.assessment.minutes,
      aiAllowed: payload.assessment.ai_allowed,
      questionIds: payload.assessment.question_ids,
    },
    questions: questions.filter((q) => !!q).map((q) => publicQuestion(q!)),
  })
})

/* -------------------------------------------------------------------------- */
/* Attempts                                                                    */
/* -------------------------------------------------------------------------- */

type InviteAssessment = { id: string; org_id: string | null; name: string; role: string; minutes: number; ai_allowed: boolean; question_ids: string[] }

async function inviteContext(c: Context, rawToken: string) {
  const db = requireDb(c)
  const { data, error } = await db
    .from('invites')
    .select('id, email, status, started_at, expires_at, revoked_at, assessment_id, assessments(id, org_id, name, role, minutes, ai_allowed, question_ids)')
    .eq('token_hash', await hashToken(rawToken))
    .maybeSingle()
  if (error) throw new HttpError(500, 'Could not check that invitation.')
  if (!data) throw new HttpError(404, 'That invitation link is not valid.')
  const row = data as unknown as InviteRecord & { assessments: InviteAssessment | InviteAssessment[] }
  const assessment = Array.isArray(row.assessments) ? row.assessments[0] : row.assessments
  if (!assessment) throw new HttpError(404, 'That invitation is no longer attached to an assessment.')
  if (row.revoked_at) throw new HttpError(403, 'That invitation was revoked.')
  if (new Date(row.expires_at).getTime() < Date.now() && !row.started_at) throw new HttpError(410 as HttpError['status'], 'That invitation has expired. Ask the organiser for a new link.')
  return { invite: row, assessment, db }
}

app.post('/api/attempts', async (c) => {
  await enforceRate(c.env, c, BUDGETS.attempts)
  const input = await readJson(c)
  const parsed = validateAttempt(input)
  if (!parsed.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: parsed.errors })
  const attempt: AttemptInput = parsed.value

  const context = attempt.inviteToken ? await inviteContext(c, attempt.inviteToken) : null
  const questionId =
    attempt.questionId ??
    (context
      ? context.assessment.question_ids[0]
      : QUESTIONS.find((q) => q.problemId === attempt.problemId)?.id ?? attempt.problemId)

  const question = questionId ? await getQuestion(c.env, questionId) : null
  if (!question) throw new HttpError(422, 'Unknown question.', { fields: { questionId: 'That question could not be found.' } })
  if (attempt.kind !== question.kind) throw new HttpError(422, 'That answer does not match the question type.')
  if (question.kind === 'coding' && question.problemId && question.problemId !== attempt.problemId) {
    throw new HttpError(422, 'That code was sent for the wrong challenge.')
  }

  if (context) {
    const { invite, assessment } = context
    if (!assessment.question_ids.includes(question.id)) throw new HttpError(422, 'That question is not part of this assessment.')
    if (!assessment.ai_allowed && attempt.ai.length) throw new HttpError(422, 'The assistant is turned off for this assessment.')
    if (!invite.started_at) throw new HttpError(409, 'Start the challenge from your invitation link before submitting.')
    if (invite.status === 'submitted') throw new HttpError(409, 'This invitation already has a submission.')
  } else if (attempt.ai.length && question.kind === 'coding' && !PROBLEM_IDS.includes(attempt.problemId)) {
    throw new HttpError(422, 'That challenge is not available.')
  }

  const scored = await scoreQuestion(question, {
    code: attempt.code,
    answer: attempt.answer,
    aiTurns: attempt.ai.length,
    pastes: attempt.integrity.pastes,
  })
  const viewToken = newToken()
  const viewHash = await hashToken(viewToken)
  const flags = [...new Set([...scored.flags, ...(attempt.durationSec > 6 * 3600 ? ['long_session'] : [])])]
  const total = Math.max(scored.total, 1)

  if (context) {
    const { db } = context
    const { data, error } = await db.rpc('submit_attempt', {
      p_invite_hash: await hashToken(attempt.inviteToken!),
      p_payload: {
        candidate_name: attempt.candidate.name,
        candidate_email: attempt.candidate.email,
        question_id: question.id,
        kind: question.kind,
        problem_id: question.problemId ?? question.id,
        code: attempt.code,
        answer: attempt.answer ?? null,
        passed: scored.passed,
        total,
        score: scored.score,
        client_duration_sec: attempt.durationSec,
        runs: attempt.runs,
        ai: attempt.ai,
        ai_used: attempt.ai.length > 0,
        integrity: attempt.integrity,
        snapshots: attempt.snapshots,
        consent_version: attempt.consentVersion || CONSENT_VERSION,
        view_token_hash: viewHash,
        flags,
      },
    })
    if (error) throw fromDb(error) ?? new HttpError(500, 'Could not save that submission.')

    const result = data as { id: string; duration_sec: number; submitted_at: string }
    return c.json(
      {
        ok: true,
        id: result.id,
        score: scored.score,
        passed: scored.passed.length,
        total,
        submittedAt: result.submitted_at,
        durationSec: result.duration_sec,
        viewToken,
        reportUrl: `/reports/${result.id}?token=${viewToken}`,
        flags: [...flags, ...((data as { flags?: string[] }).flags ?? [])],
      },
      201,
    )
  }

  // Sample challenge: no invitation, no assessment rules.
  const db = requireDb(c)
  const attemptId = newId('a')
  const submittedAt = new Date().toISOString()
  const inserted = await db.from('attempts').insert({
    id: attemptId,
    question_id: question.id,
    kind: question.kind,
    problem_id: question.problemId ?? attempt.problemId,
    candidate_name: attempt.candidate.name,
    candidate_email: attempt.candidate.email,
    code: attempt.code,
    answer: attempt.answer ?? null,
    passed: scored.passed,
    total,
    score: scored.score,
    duration_sec: attempt.durationSec,
    client_duration_sec: attempt.durationSec,
    submitted_at: submittedAt,
    runs: attempt.runs,
    ai_prompts: attempt.ai.length,
    pastes: attempt.integrity.pastes,
    pasted_chars: attempt.integrity.pastedChars,
    tab_switches: attempt.integrity.tabSwitches,
    ai: attempt.ai,
    integrity: attempt.integrity,
    snapshots: attempt.snapshots,
    consent_at: submittedAt,
    consent_version: attempt.consentVersion || CONSENT_VERSION,
    view_token_hash: viewHash,
    assessment_role: '',
    flags,
  })
  if (inserted.error) throw fromDb(inserted.error) ?? new HttpError(500, 'Could not save that submission.')

  return c.json(
    {
      ok: true,
      id: attemptId,
      score: scored.score,
      passed: scored.passed.length,
      total,
      submittedAt,
      durationSec: attempt.durationSec,
      viewToken,
      reportUrl: `/reports/${attemptId}?token=${viewToken}`,
      flags,
    },
    201,
  )
})

app.get('/api/attempts', async (c) => {
  const auth = await requireAuth(c.env, c)
  const cursor = cursorFrom(c)
  const limit = pageLimit(c)
  let query = auth.client
    .from('attempts')
    .select('*, reviews(status, notes, score, rubric), assessments(name)')
    .order('submitted_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)
  query = keyset(query, cursor, 'submitted_at')
  const { data, error } = await query
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the reports.')
  const rows = (data ?? []) as (AttemptRecord & { assessments?: { name: string } | { name: string }[] | null })[]
  const page = rows.slice(0, limit)
  return c.json({
    attempts: page.map(attemptJson),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!, 'submitted_at') : null,
  })
})

app.get('/api/attempts/:id', async (c) => {
  const id = c.req.param('id')
  const token = c.req.query('token')
  if (token) {
    noStore(c)
    const db = requireDb(c)
    const { data, error } = await db.from('attempts').select('*, reviews(status, notes, score, rubric)').eq('id', id).eq('view_token_hash', await hashToken(token)).maybeSingle()
    if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the report.')
    if (!data) throw new HttpError(404, 'That report link is not valid.')
    return c.json(attemptJson(data as AttemptRecord))
  }
  const auth = await requireAuth(c.env, c)
  const { data, error } = await auth.client.from('attempts').select('*, reviews(status, notes, score, rubric), assessments(name)').eq('id', id).maybeSingle()
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not load the report.')
  if (!data) throw new HttpError(404, 'Not found')
  return c.json(attemptJson(data as AttemptRecord & { assessments?: { name: string } | { name: string }[] | null }))
})

app.delete('/api/attempts/:id', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const { data } = await auth.client.from('attempts').select('id, candidate_email').eq('id', id).maybeSingle()
  if (!data) throw new HttpError(404, 'No such report.')
  const db = requireDb(c)
  const removed = await db.from('attempts').delete().eq('id', id)
  if (removed.error) throw fromDb(removed.error) ?? new HttpError(500, 'Could not delete that report.')
  await audit(c, auth, 'attempt.deleted', id, {})
  return c.json({ ok: true })
})

app.post('/api/attempts/:id/anonymise', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const { data } = await auth.client.from('attempts').select('id, org_id').eq('id', id).maybeSingle()
  if (!data) throw new HttpError(404, 'No such report.')
  const db = requireDb(c)
  const updated = await db
    .from('attempts')
    .update({
      candidate_name: 'Removed candidate',
      candidate_email: `removed+${id}@example.invalid`,
      code: '',
      answer: null,
      ai: [],
      snapshots: [],
      integrity: { pastes: 0, pastedChars: 0, tabSwitches: 0 },
      flags: ['anonymised'],
    })
    .eq('id', id)
  if (updated.error) throw fromDb(updated.error) ?? new HttpError(500, 'Could not anonymise that report.')
  await audit(c, auth, 'attempt.anonymised', id, {})
  return c.json({ ok: true })
})

/* -------------------------------------------------------------------------- */
/* Reviews                                                                     */
/* -------------------------------------------------------------------------- */

app.post('/api/reviews', async (c) => {
  const auth = await requireAuth(c.env, c)
  await enforceRate(c.env, c, BUDGETS.reviews)
  const parsed = await validated(c, validateReview)
  const status = parsed.status && REVIEW_STATUSES.has(parsed.status) ? parsed.status : null
  const { error } = await auth.client.from('reviews').upsert(
    {
      attempt_id: parsed.id,
      status,
      notes: parsed.notes,
      score: parsed.score,
      reviewer_id: auth.userId,
      decided_at: status && status !== 'Completed' ? new Date().toISOString() : null,
    },
    { onConflict: 'attempt_id' },
  )
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not save the review.')
  await audit(c, auth, 'review.saved', parsed.id, { status })
  return c.json({ ok: true })
})

/* -------------------------------------------------------------------------- */
/* Questions (authoring)                                                       */
/* -------------------------------------------------------------------------- */

app.get('/api/questions', async (c) => {
  const auth = await requireAuth(c.env, c)
  const list = await listQuestions(c.env, auth.orgId)
  return c.json({ questions: list.map(publicQuestion) })
})

app.get('/api/questions/:id', async (c) => {
  const question = await getQuestion(c.env, c.req.param('id'))
  if (!question) throw new HttpError(404, 'No such question.')
  return c.json({ question: publicQuestion(question) })
})

app.get('/api/questions/:id/manage', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const db = requireDb(c)
  const id = c.req.param('id')
  const { data } = await db.from('questions').select('*').eq('id', id).maybeSingle()
  if (!data || (data as { org_id: string }).org_id !== auth.orgId) throw new HttpError(404, 'No such question.')
  const { data: tests } = await db.from('question_tests').select('*').eq('question_id', id).order('position', { ascending: true })
  return c.json({ question: { ...(data as Record<string, unknown>), tests: tests ?? [] } })
})

app.post('/api/questions', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const input = await readJson(c)
  const parsed = validateQuestion(input)
  if (!parsed.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: parsed.errors })
  const q = parsed.value
  const db = requireDb(c)
  const id = `q-${crypto.randomUUID().slice(0, 10)}`
  const inserted = await db.from('questions').insert({
    id,
    org_id: auth.orgId,
    kind: q.kind,
    title: q.title,
    title_fr: q.titleFr,
    title_ar: q.titleAr,
    summary: q.summary,
    summary_fr: q.summaryFr,
    summary_ar: q.summaryAr,
    prompt: q.prompt,
    skill: q.skill,
    minutes: q.minutes,
    difficulty: q.difficulty,
    starter: q.starter,
    fn_name: q.fnName,
    choices: q.choices,
    answer_index: q.answerIndex,
    rubric: q.rubric,
    languages: [],
    created_by: auth.userId,
  })
  if (inserted.error) throw fromDb(inserted.error) ?? new HttpError(500, 'Could not save that question.')
  if (q.tests.length) {
    const tests = q.tests.map((t, i) => ({
      id: `t${i + 1}`,
      question_id: id,
      label: t.label,
      args: t.args ?? [],
      expected: t.expected ?? null,
      hidden: t.hidden,
      position: i,
    }))
    const saved = await db.from('question_tests').insert(tests)
    if (saved.error) {
      await db.from('questions').delete().eq('id', id)
      throw fromDb(saved.error) ?? new HttpError(500, 'Could not save the test cases.')
    }
  }
  await audit(c, auth, 'question.created', id, { kind: q.kind })
  const question = await getQuestion(c.env, id)
  return c.json({ question: question ? publicQuestion(question) : null }, 201)
})

app.patch('/api/questions/:id', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const db = requireDb(c)
  const { data: existing } = await db.from('questions').select('id, org_id').eq('id', id).maybeSingle()
  if (!existing || (existing as { org_id: string }).org_id !== auth.orgId) throw new HttpError(404, 'No such question.')
  const input = await readJson(c)
  const parsed = validateQuestion(input)
  if (!parsed.ok) throw new HttpError(422, 'Check the highlighted fields.', { fields: parsed.errors })
  const q = parsed.value
  const updated = await db
    .from('questions')
    .update({
      kind: q.kind,
      title: q.title,
      title_fr: q.titleFr,
      title_ar: q.titleAr,
      summary: q.summary,
      summary_fr: q.summaryFr,
      summary_ar: q.summaryAr,
      prompt: q.prompt,
      skill: q.skill,
      minutes: q.minutes,
      difficulty: q.difficulty,
      starter: q.starter,
      fn_name: q.fnName,
      choices: q.choices,
      answer_index: q.answerIndex,
      rubric: q.rubric,
    })
    .eq('id', id)
  if (updated.error) throw fromDb(updated.error) ?? new HttpError(500, 'Could not save that question.')
  await db.from('question_tests').delete().eq('question_id', id)
  if (q.tests.length) {
    await db.from('question_tests').insert(
      q.tests.map((t, i) => ({ id: `t${i + 1}`, question_id: id, label: t.label, args: t.args ?? [], expected: t.expected ?? null, hidden: t.hidden, position: i })),
    )
  }
  await audit(c, auth, 'question.updated', id, {})
  const question = await getQuestion(c.env, id)
  return c.json({ question: question ? publicQuestion(question) : null })
})

app.delete('/api/questions/:id', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  const id = c.req.param('id')
  const db = requireDb(c)
  const { data: existing } = await db.from('questions').select('org_id').eq('id', id).maybeSingle()
  if (!existing || (existing as { org_id: string }).org_id !== auth.orgId) throw new HttpError(404, 'No such question.')
  const used = await db.from('assessments').select('id', { count: 'exact', head: true }).contains('question_ids', [id])
  if ((used.count ?? 0) > 0) throw new HttpError(409, 'That question is used by an assessment. Remove it there first.')
  const removed = await db.from('questions').delete().eq('id', id)
  if (removed.error) throw fromDb(removed.error) ?? new HttpError(500, 'Could not delete that question.')
  await audit(c, auth, 'question.deleted', id, {})
  return c.json({ ok: true })
})

/* -------------------------------------------------------------------------- */
/* Assistant                                                                   */
/* -------------------------------------------------------------------------- */

function scriptedReply(q: { title: string; prompt: string; rubric: string; kind: string }, question: string): string {
  const asked = question.toLowerCase()
  if (/(solution|answer|just write|give me the code)/.test(asked)) {
    return 'I cannot write the solution in an assessment, but I can get you unstuck. Tell me what you have tried, or ask for the smallest next step.'
  }
  if (q.kind === 'written') {
    return `Work from the reviewer rubric. For "${q.title}", make sure you cover: ${q.rubric || 'the trade-offs, the failure modes and what you would verify'}. State your assumptions, then your decision, then how you would check it.`
  }
  return `Break "${q.title}" into the smallest step you can test. Run the visible cases first, then reason about boundaries: empty input, one element, duplicates and the largest allowed size.`
}

app.post('/api/assistant', async (c) => {
  await enforceRate(c.env, c, BUDGETS.assistant)
  const input = await readJson(c)
  const token = text(input, 'token')
  const questionId = text(input, 'questionId')
  const asked = text(input, 'question').slice(0, 2000)
  if (!asked) throw new HttpError(400, 'Ask a question first.')
  if (!questionId) throw new HttpError(400, 'Missing questionId.')

  const db = requireDb(c)
  let inviteId: string | null = null
  if (token) {
    const context = await inviteContext(c, token)
    if (!context.assessment.ai_allowed) throw new HttpError(422, 'The assistant is turned off for this assessment.')
    inviteId = context.invite.id
  }

  const question = await getQuestion(c.env, questionId)
  if (!question) throw new HttpError(404, 'No such question.')

  let answer = scriptedReply(question, asked)
  let model = 'scripted'
  if (c.env.ASSISTANT_API_KEY) {
    try {
      const base = (c.env.ASSISTANT_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
      const response = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.env.ASSISTANT_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: c.env.ASSISTANT_MODEL ?? 'gpt-4o-mini',
          temperature: 0.3,
          max_tokens: 400,
          messages: [
            {
              role: 'system',
              content:
                'You are ZAW\'IA\'s pair assistant inside a coding assessment. Never write the full solution or reveal hidden tests. Give one concrete next step, ask what they tried, and keep it under 120 words.',
            },
            { role: 'user', content: `Question: ${question.title}\n${question.prompt}\n\nCandidate asks: ${asked}` },
          ],
        }),
      })
      if (response.ok) {
        const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] }
        const reply = payload.choices?.[0]?.message?.content?.trim()
        if (reply) {
          answer = reply.slice(0, 4000)
          model = c.env.ASSISTANT_MODEL ?? 'model'
        }
      }
    } catch (error) {
      console.error('assistant:', String(error))
    }
  }

  await db.from('assistant_messages').insert({
    invite_id: inviteId,
    question_id: questionId,
    question: asked,
    answer,
    model,
  })
  return c.json({ answer, model })
})

/* -------------------------------------------------------------------------- */
/* Leads, subscribers, events, analytics, exports, ops                         */
/* -------------------------------------------------------------------------- */

app.post('/api/demo-request', async (c) => {
  await enforceRate(c.env, c, BUDGETS.leads)
  const parsed = await validated(c, validateDemoRequest)
  const db = requireDb(c)
  const { error } = await db.from('leads').insert({
    kind: 'demo',
    name: parsed.name,
    email: parsed.email,
    company: parsed.company,
    size: parsed.size,
    message: parsed.message,
  })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not save that request.')
  await queueEmail(c.env, {
    to: parsed.email,
    kind: 'lead',
    subject: 'We have your ZAW’IA demo request',
    body: `Thanks ${parsed.name}. We will email you within one working day to pick a time.`,
  })
  return c.json({ ok: true, reference: newId('dr') }, 201)
})

app.post('/api/subscribe', async (c) => {
  await enforceRate(c.env, c, BUDGETS.subscribe)
  const parsed = await validated(c, validateSubscribe)
  const db = requireDb(c)
  const { error } = await db.from('subscribers').upsert({ email: parsed.email, source: 'footer' }, { onConflict: 'email', ignoreDuplicates: true })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not subscribe you.')
  return c.json({ ok: true })
})

app.post('/api/leads/upgrade', async (c) => {
  const auth = await requireOrgOwner(c.env, c)
  await enforceRate(c.env, c, BUDGETS.leads)
  const input = await readJson(c)
  const plan = ['starter', 'team', 'enterprise'].includes(String(input.plan)) ? String(input.plan) : 'team'
  const db = requireDb(c)
  const { error } = await db.from('leads').insert({
    kind: 'upgrade',
    name: auth.org?.name ?? 'Workspace',
    email: auth.email,
    company: auth.org?.name ?? '',
    message: `Upgrade request: ${plan}`,
    plan,
  })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not record that request.')
  await audit(c, auth, 'plan.requested', plan, {})
  return c.json({ ok: true, plan })
})

app.post('/api/events', async (c) => {
  await enforceRate(c.env, c, BUDGETS.events)
  const input = await readJson(c)
  const path = text(input, 'path').slice(0, 300) || '/'
  let referrerHost = ''
  try {
    referrerHost = new URL(text(input, 'referrer')).hostname.slice(0, 120)
  } catch {
    referrerHost = ''
  }
  const db = requireDb(c)
  await db.from('events').insert({ path, referrer_host: referrerHost })
  return c.json({ ok: true })
})

app.get('/api/analytics', async (c) => {
  const auth = await requireAuth(c.env, c)
  const db = requireDb(c)
  const [stats, buckets, usage, events] = await Promise.all([
    auth.client.from('assessment_stats').select('*').eq('org_id', auth.orgId),
    auth.client.from('assessment_score_buckets').select('*'),
    auth.client.from('org_usage').select('*').eq('org_id', auth.orgId).maybeSingle(),
    db.from('events_daily').select('*').order('day', { ascending: false }).limit(90),
  ])
  return c.json({
    usage: usage.data ?? null,
    assessments: stats.data ?? [],
    buckets: buckets.data ?? [],
    events: events.data ?? [],
  })
})

app.get('/api/exports/attempts.csv', async (c) => {
  const auth = await requireAuth(c.env, c)
  const { data, error } = await auth.client
    .from('attempts')
    .select('id, submitted_at, candidate_name, candidate_email, assessment_role, problem_id, kind, score, passed, total, duration_sec, flags, assessments(name)')
    .order('submitted_at', { ascending: false })
    .limit(5000)
  if (error) throw fromDb(error) ?? new HttpError(500, 'Could not export the reports.')
  const rows: (string | number | null)[][] = [['id', 'submitted_at', 'name', 'email', 'role', 'assessment', 'question', 'kind', 'score', 'passed', 'total', 'duration_sec', 'flags']]
  for (const row of (data ?? []) as (AttemptRecord & { assessments?: { name: string } | { name: string }[] | null })[]) {
    const assessment = Array.isArray(row.assessments) ? row.assessments[0] : row.assessments
    rows.push([
      row.id,
      row.submitted_at,
      row.candidate_name,
      row.candidate_email,
      row.assessment_role,
      assessment?.name ?? '',
      row.problem_id,
      row.kind,
      row.score,
      (row.passed ?? []).join(' '),
      row.total,
      row.duration_sec,
      (Array.isArray(row.flags) ? row.flags : []).join(' '),
    ])
  }
  c.header('Content-Type', 'text/csv; charset=utf-8')
  c.header('Content-Disposition', 'attachment; filename="zawia-attempts.csv"')
  return c.body(csv(rows))
})

app.get('/api/exports/assessments/:id.csv', async (c) => {
  const auth = await requireAuth(c.env, c)
  const id = c.req.param('id')
  const { data: assessment } = await auth.client.from('assessments').select('name').eq('id', id).maybeSingle()
  if (!assessment) throw new HttpError(404, 'No such assessment.')
  const invites = await auth.client
    .from('invites')
    .select('email, status, created_at, started_at, submitted_at, expires_at, reminder_count, revoked_at')
    .eq('assessment_id', id)
    .order('created_at', { ascending: true })
  const attempts = await auth.client.from('attempts').select('candidate_email, score, passed, total, duration_sec, submitted_at').eq('assessment_id', id)
  if (invites.error || attempts.error) throw new HttpError(500, 'Could not export that assessment.')
  const rows: (string | number | null)[][] = [['email', 'invite_status', 'invited_at', 'started_at', 'submitted_at', 'expires_at', 'reminders', 'revoked_at', 'score', 'passed', 'total', 'duration_sec', 'attempt_submitted_at']]
  const byEmail = new Map<string, Record<string, unknown>>()
  for (const a of (attempts.data ?? []) as Record<string, unknown>[]) byEmail.set(String(a.candidate_email).toLowerCase(), a)
  for (const inv of (invites.data ?? []) as Record<string, unknown>[]) {
    const attempt = byEmail.get(String(inv.email).toLowerCase())
    rows.push([
      String(inv.email),
      String(inv.status),
      String(inv.created_at ?? ''),
      inv.started_at ? String(inv.started_at) : '',
      inv.submitted_at ? String(inv.submitted_at) : '',
      String(inv.expires_at ?? ''),
      Number(inv.reminder_count ?? 0),
      inv.revoked_at ? String(inv.revoked_at) : '',
      attempt ? Number(attempt.score) : null,
      attempt ? (attempt.passed as string[]).join(' ') : '',
      attempt ? Number(attempt.total) : null,
      attempt ? Number(attempt.duration_sec) : null,
      attempt ? String(attempt.submitted_at) : '',
    ])
  }
  c.header('Content-Type', 'text/csv; charset=utf-8')
  c.header('Content-Disposition', `attachment; filename="zawia-${id}.csv"`)
  return c.body(csv(rows))
})

app.post('/api/admin/retention', async (c) => {
  const expected = c.env.RETENTION_TOKEN
  if (!expected) throw new HttpError(404, 'Not found')
  if (!safeEqual(c.req.header('x-retention-token') ?? '', expected)) throw new HttpError(403, 'Forbidden')
  const db = requireDb(c)
  // A cron job that forgets the query string reports what it would delete; it
  // must opt in with ?dry=0 to purge.
  const dry = c.req.query('dry') !== '0'
  const { data, error } = await db.rpc('purge_expired', { p_org: null, p_dry: dry })
  if (error) throw fromDb(error) ?? new HttpError(500, 'Purge failed.')
  return c.json({ ok: true, result: data })
})

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
