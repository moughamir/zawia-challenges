import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

/*
  The Worker's data access.

  Two clients:
    * admin(env)        service role, bypasses RLS. Used for the candidate
                        paths (submit, invite open, assistant, outbox) where
                        there is no signed-in user.
    * userClient(env,t) the anon key plus the signed-in user's access token, so
                        row level security is actually enforced on owner reads
                        and writes (assessments, reports, reviews, team).

  Credentials come from Worker secret bindings (see .dev.vars.example). When
  they are missing the API answers 503 instead of crashing.
*/

export type SupabaseEnv = {
  SUPABASE_URL?: string
  SUPABASE_ANON_KEY?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  // Optional integrations. Absent means the feature degrades, never fails.
  RESEND_API_KEY?: string
  RESEND_FROM?: string
  ASSISTANT_API_KEY?: string
  ASSISTANT_MODEL?: string
  ASSISTANT_URL?: string
  RETENTION_TOKEN?: string
  APP_ORIGIN?: string
}

export type MembershipRow = {
  org_id: string
  user_id: string
  role: 'owner' | 'reviewer'
}

export type OrganizationRow = {
  id: string
  name: string
  plan: string
  seat_limit: number
  retention_days: number
}

export type ReviewRecord = {
  attempt_id: string
  status: string | null
  notes: string | null
  score?: number | null
  rubric?: unknown
  updated_at?: string
}

export type AttemptRecord = {
  id: string
  assessment_id: string | null
  invite_id: string | null
  org_id: string | null
  question_id: string | null
  kind: string
  problem_id: string
  candidate_name: string
  candidate_email: string
  code: string
  answer: unknown
  passed: string[] | null
  total: number
  score: number
  duration_sec: number
  client_duration_sec: number | null
  started_at: string | null
  submitted_at: string
  runs: number
  ai: unknown
  integrity: unknown
  snapshots: unknown
  consent_at: string | null
  consent_version: string | null
  flags: unknown
  assessment_role: string
  reviews?: ReviewRecord | ReviewRecord[] | null
}

export type InviteRecord = {
  id: string
  assessment_id: string
  email: string
  status: string
  expires_at: string
  created_at: string
  started_at: string | null
  submitted_at: string | null
  last_sent_at: string | null
  reminder_count: number
  revoked_at: string | null
}

export type AssessmentRecord = {
  id: string
  owner_id: string | null
  org_id: string | null
  created_by: string | null
  name: string
  role: string
  minutes: number
  ai_allowed: boolean
  question_ids: string[] | null
  invited: string[] | null
  created_at: string
}

export type QuestionRecord = {
  id: string
  org_id: string | null
  kind: 'coding' | 'mcq' | 'written'
  title: string
  title_fr: string
  title_ar: string
  type: string
  skill: string
  difficulty: string
  minutes: number
  summary: string
  summary_fr: string
  summary_ar: string
  prompt: string
  prompt_fr: string
  prompt_ar: string
  starter: string
  fn_name: string
  choices: unknown
  answer_index: number | null
  rubric: string
  languages: string[]
  created_at: string
}

export type SessionRow = {
  id: string
  user_id: string
  access_token: string
  refresh_token: string | null
  created_at: string
  last_seen_at: string
  expires_at: string
}

const AUTH_OPTIONS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

let cached: { url: string; key: string; client: SupabaseClient } | null = null

export function configured(env: SupabaseEnv): boolean {
  return Boolean(env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim())
}

/** Service-role client, or null when the project is not configured. */
export function admin(env: SupabaseEnv): SupabaseClient | null {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  if (cached && cached.url === url && cached.key === key) return cached.client
  const client = createClient(url, key, AUTH_OPTIONS)
  cached = { url, key, client }
  return client
}

/** Public client, for password sign-in and refresh. Null without the anon key. */
export function anon(env: SupabaseEnv): SupabaseClient | null {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_ANON_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key, AUTH_OPTIONS)
}

/** A client that carries the signed-in user's JWT, so RLS applies. */
export function userClient(env: SupabaseEnv, accessToken: string): SupabaseClient | null {
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_ANON_KEY?.trim()
  if (!url || !key || !accessToken) return null
  return createClient(url, key, {
    ...AUTH_OPTIONS,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}

/** sha256 hex. Matches `encode(digest(token, 'sha256'), 'hex')` in Postgres. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A fresh secret: 256 random bits, handed out once and only stored hashed. */
export function newToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

/** JWT exp (seconds), or 0 when it cannot be read. */
export function tokenExpiry(token: string): number {
  const part = token.split('.')[1]
  if (!part) return 0
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))) as { exp?: number }
    return typeof payload.exp === 'number' ? payload.exp : 0
  } catch {
    return 0
  }
}
