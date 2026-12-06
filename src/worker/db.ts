import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

/*
  The Worker's only data access. Every write goes through the service role,
  which bypasses row level security; the policies in
  supabase/migrations/20261204120000_init.sql exist for direct/client access.

  Credentials come from Worker secret bindings (see .dev.vars.example). When
  they are missing the API answers 503 instead of crashing, which is what a
  local checkout without a Supabase project sees.
*/

export type SupabaseEnv = {
  SUPABASE_URL?: string
  SUPABASE_ANON_KEY?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}

export type ReviewRecord = {
  attempt_id: string
  status: string | null
  notes: string | null
}

export type AttemptRecord = {
  id: string
  assessment_id: string | null
  invite_id: string | null
  problem_id: string
  candidate_name: string
  candidate_email: string
  code: string
  passed: string[] | null
  total: number
  score: number
  duration_sec: number
  submitted_at: string
  runs: number
  ai: unknown
  integrity: unknown
  snapshots: unknown
  reviews?: ReviewRecord | ReviewRecord[] | null
}

export type AssessmentRecord = {
  id: string
  owner_id: string | null
  name: string
  role: string
  minutes: number
  ai_allowed: boolean
  question_ids: string[] | null
  invited: string[] | null
  created_at: string
}

const AUTH_OPTIONS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

let cached: { url: string; key: string; client: SupabaseClient } | null = null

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

/**
 * The signed-in user behind `Authorization: Bearer <access token>`, or null.
 * No route requires it yet; when it is present the Worker records ownership
 * (assessment owner, review reviewer) so rows stay scopeable by RLS.
 */
export async function requestUserId(env: SupabaseEnv, authorization: string | null | undefined): Promise<string | null> {
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
  if (!token) return null
  const url = env.SUPABASE_URL?.trim()
  const anonKey = env.SUPABASE_ANON_KEY?.trim()
  if (!url || !anonKey) return null
  const client = createClient(url, anonKey, AUTH_OPTIONS)
  const { data, error } = await client.auth.getUser(token)
  return error ? null : (data.user?.id ?? null)
}

/** sha256 hex. Matches `encode(digest(token, 'sha256'), 'hex')` in Postgres. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A fresh invite token: 122 random bits, handed out once and never stored. */
export function newToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID().slice(0, 8)}`
}
