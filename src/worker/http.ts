import type { Context } from 'hono'

/*
  Request plumbing shared by every route: a size-capped JSON body reader, an
  error type that carries its HTTP status, and Postgres error translation.
*/

export const MAX_BODY_BYTES = 512 * 1024

export class HttpError extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 422 | 429 | 500 | 503
  fields: Record<string, string>
  retryAfter?: number

  constructor(
    status: HttpError['status'],
    message: string,
    options: { fields?: Record<string, string>; retryAfter?: number } = {},
  ) {
    super(message)
    this.status = status
    this.fields = options.fields ?? {}
    this.retryAfter = options.retryAfter
  }
}

export function errorResponse(c: Context, error: HttpError) {
  if (error.retryAfter) c.header('Retry-After', String(error.retryAfter))
  return c.json({ error: error.message, ...(Object.keys(error.fields).length ? { fields: error.fields } : {}) }, error.status)
}

/**
 * Anything that reflects who is signed in, or what their workspace holds, must
 * not be stored by a browser, a shared proxy or a CDN.
 */
export function noStore(c: Context) {
  c.header('Cache-Control', 'private, no-store')
}

/** Reads a JSON object, refusing oversized or non-object bodies. */
export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const declared = Number(c.req.header('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new HttpError(413, 'That submission is too large. Send less than 512 KB.')
  }
  const text = await readCapped(c.req.raw.body)
  if (!text.trim()) throw new HttpError(400, 'Send a JSON object.')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'Send a JSON object.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Send a JSON object.')
  }
  return parsed as Record<string, unknown>
}

const TOO_LARGE = 'That submission is too large. Send less than 512 KB.'

/**
 * Streams the body and aborts as soon as it passes the cap, so a client that
 * omits or understates content-length cannot make the Worker buffer 512 KB+.
 */
async function readCapped(body: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!body) return ''
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new HttpError(413, TOO_LARGE)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const SAME_ORIGIN_FETCH_SITES = new Set(['same-origin', 'none'])

/**
 * Refuses state-changing requests a browser sends from another site. The
 * session cookie is SameSite=Lax, and this closes the gaps Lax leaves (a
 * sibling subdomain, a form posted by a compromised same-site page).
 *
 * A request with neither Origin nor Sec-Fetch-Site comes from a script or a
 * cron job, not a browser, and is allowed: no cookie is attached by a browser
 * in that shape, so there is nothing to forge.
 */
export function assertSameOrigin(c: Context, expected: string[]) {
  if (!MUTATING_METHODS.has(c.req.method.toUpperCase())) return
  const stated = c.req.header('origin')
  if (stated) {
    const allowed = expected.some((candidate) => {
      try {
        return new URL(candidate).origin === new URL(stated).origin
      } catch {
        return false
      }
    })
    if (!allowed) throw new HttpError(403, 'That request came from another site.')
    return
  }
  const site = c.req.header('sec-fetch-site')
  if (site && !SAME_ORIGIN_FETCH_SITES.has(site.toLowerCase())) {
    throw new HttpError(403, 'That request came from another site.')
  }
}

/** Constant-time string comparison, for shared secrets that are not hashed. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** A body key must be a string, trimmed. */
export function text(input: Record<string, unknown>, key: string): string {
  const value = input[key]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Supabase/Postgres errors arrive as a message. RPCs raise short snake_case
 * codes; anything else is an unexpected failure and gets a generic 500.
 */
export function fromDb(error: { message: string; code?: string } | null): HttpError | null {
  if (!error) return null
  const known: Record<string, HttpError> = {
    invite_invalid: new HttpError(404, 'That invitation link is not valid.'),
    invite_expired: new HttpError(410, 'That invitation has expired. Ask the organiser for a new link.'),
    invite_revoked: new HttpError(403, 'That invitation was revoked.'),
    invite_submitted: new HttpError(409, 'This invitation already has a submission.'),
    invite_not_started: new HttpError(409, 'Start the challenge from your invitation link before submitting.'),
    invite_email: new HttpError(422, 'Use the email address the invitation was sent to.'),
    invite_mismatch: new HttpError(422, 'Invitation data did not match.'),
    assessment_question: new HttpError(422, 'That question is not part of this assessment.'),
    assessment_forbidden: new HttpError(403, 'You cannot change that assessment.'),
    assessment_owner_required: new HttpError(403, 'Sign in to manage assessments.'),
    assessment_name: new HttpError(422, 'Name the assessment first.'),
    plan_limit_assessments: new HttpError(403, 'Your plan has reached its assessment limit. Upgrade to add more.'),
    plan_limit_seats: new HttpError(403, 'Your plan has reached its seat limit.'),
    ai_not_allowed: new HttpError(422, 'The assistant is turned off for this assessment.'),
    attempt_kind: new HttpError(422, 'Unknown question type.'),
    attempt_total: new HttpError(422, 'An attempt needs at least one scored case.'),
    attempt_score: new HttpError(422, 'Score out of range.'),
    workspace_user_required: new HttpError(401, 'Sign in first.'),
    team_invite_exists: new HttpError(409, 'That person already has a seat or an invitation.'),
    member_not_found: new HttpError(404, 'No such member.'),
    last_owner: new HttpError(422, 'A workspace needs at least one owner.'),
  }
  const hit = known[error.message]
  if (hit) return hit
  if (error.code === '23505') return new HttpError(409, 'That already exists.')
  if (error.code === '42501' || error.code === 'PGRST301') return new HttpError(403, 'You do not have access to that.')
  return null
}

/** Structured log line; every request carries an id so errors can be followed. */
export function logRequest(c: Context, error: unknown) {
  const id = c.get('requestId' as never) as string | undefined
  console.error(
    JSON.stringify({
      level: 'error',
      requestId: id,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      message: error instanceof Error ? error.message : String(error),
    }),
  )
}
