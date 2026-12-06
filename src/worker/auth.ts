import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { SupabaseClient } from '@supabase/supabase-js'

import { HttpError, noStore } from './http'
import { admin, anon, hashToken, newToken, tokenExpiry, userClient } from './db'
import type { MembershipRow, OrganizationRow, SessionRow, SupabaseEnv } from './db'

/*
  Cookie sessions.

  The browser holds one opaque 256-bit value in an httpOnly cookie. The session
  row (sessions.id = sha256 of that value) keeps the Supabase access and refresh
  tokens server-side, so no token is reachable from JavaScript. Every request
  refreshes an access token close to expiry and slides the 7-day session.
*/

export const SESSION_COOKIE = 'zawia_session'
const SESSION_DAYS = 7
const REFRESH_WINDOW_SEC = 90

export type AuthContext = {
  userId: string
  email: string
  orgId: string | null
  role: 'owner' | 'reviewer' | null
  org: OrganizationRow | null
  accessToken: string
  client: SupabaseClient
}

function isHttps(c: Context) {
  return new URL(c.req.url).protocol === 'https:'
}

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps(c),
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  })
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

function sessionExpiry() {
  return new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString()
}

/** Creates a session row and sets its cookie. Returns the cookie value. */
export async function startSession(
  env: SupabaseEnv,
  c: Context,
  input: { userId: string; accessToken: string; refreshToken?: string | null },
): Promise<void> {
  noStore(c)
  const db = admin(env)
  if (!db) throw new HttpError(503, 'The database is not configured.')
  const token = newToken()
  const id = await hashToken(token)
  const { error } = await db.from('sessions').insert({
    id,
    user_id: input.userId,
    access_token: input.accessToken,
    refresh_token: input.refreshToken ?? null,
    expires_at: sessionExpiry(),
  })
  if (error) throw new HttpError(500, 'Could not start a session. Try again.')
  setSessionCookie(c, token)
}

export async function endSession(env: SupabaseEnv, c: Context): Promise<void> {
  noStore(c)
  const token = getCookie(c, SESSION_COOKIE)
  if (token) {
    const db = admin(env)
    if (db) await db.from('sessions').delete().eq('id', await hashToken(token))
  }
  clearSessionCookie(c)
}

async function currentMembership(env: SupabaseEnv, userId: string) {
  const db = admin(env)
  if (!db) return { membership: null as MembershipRow | null, org: null as OrganizationRow | null }
  const { data } = await db
    .from('memberships')
    .select('org_id, user_id, role, organizations(id, name, plan, seat_limit, retention_days)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  const row = data as (MembershipRow & { organizations: OrganizationRow | OrganizationRow[] | null }) | null
  const org = row ? (Array.isArray(row.organizations) ? row.organizations[0] : row.organizations) ?? null : null
  return { membership: row ? { org_id: row.org_id, user_id: row.user_id, role: row.role } : null, org }
}

/**
 * Resolves the cookie session, refreshing the access token when it is close to
 * expiry. Returns null for signed-out requests; routes that need a user call
 * requireAuth instead.
 */
export async function loadAuth(env: SupabaseEnv, c: Context): Promise<AuthContext | null> {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return null
  const db = admin(env)
  if (!db) return null
  const id = await hashToken(token)

  const { data, error } = await db.from('sessions').select('*').eq('id', id).maybeSingle()
  if (error || !data) {
    clearSessionCookie(c)
    return null
  }
  const session = data as SessionRow
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await db.from('sessions').delete().eq('id', id)
    clearSessionCookie(c)
    return null
  }

  let accessToken = session.access_token
  if (tokenExpiry(accessToken) < Math.floor(Date.now() / 1000) + REFRESH_WINDOW_SEC && session.refresh_token) {
    const publicClient = anon(env)
    if (publicClient) {
      const refreshed = await publicClient.auth.refreshSession({ refresh_token: session.refresh_token })
      if (refreshed.data.session) {
        accessToken = refreshed.data.session.access_token
        await db
          .from('sessions')
          .update({
            access_token: accessToken,
            refresh_token: refreshed.data.session.refresh_token ?? session.refresh_token,
            last_seen_at: new Date().toISOString(),
            expires_at: sessionExpiry(),
          })
          .eq('id', id)
      } else {
        await db.from('sessions').delete().eq('id', id)
        clearSessionCookie(c)
        return null
      }
    }
  } else {
    await db.from('sessions').update({ last_seen_at: new Date().toISOString(), expires_at: sessionExpiry() }).eq('id', id)
  }

  const userResult = await db.auth.admin.getUserById(session.user_id)
  const user = userResult.data?.user
  if (!user) {
    await db.from('sessions').delete().eq('id', id)
    clearSessionCookie(c)
    return null
  }

  const { membership, org } = await currentMembership(env, session.user_id)
  const client = userClient(env, accessToken)
  if (!client) return null

  return {
    userId: session.user_id,
    email: user.email ?? '',
    orgId: membership?.org_id ?? null,
    role: membership?.role ?? null,
    org,
    accessToken,
    client,
  }
}

export async function requireAuth(env: SupabaseEnv, c: Context): Promise<AuthContext> {
  // Set before the lookup so a 401 is uncacheable too.
  noStore(c)
  const auth = await loadAuth(env, c)
  if (!auth) throw new HttpError(401, 'Sign in to continue.')
  return auth
}

export async function requireOwner(env: SupabaseEnv, c: Context): Promise<AuthContext> {
  const auth = await requireAuth(env, c)
  if (!auth.role) throw new HttpError(403, 'This account has no workspace.')
  return auth
}

export async function requireOrgOwner(env: SupabaseEnv, c: Context): Promise<AuthContext> {
  const auth = await requireOwner(env, c)
  if (auth.role !== 'owner') throw new HttpError(403, 'Only a workspace owner can do that.')
  return auth
}

/** Supabase's own error text, mapped to a response the sign-up page can show. */
export function authError(message: string | undefined): HttpError {
  const text = (message ?? '').toLowerCase()
  if (text.includes('already registered') || text.includes('already been registered')) {
    return new HttpError(409, 'That email already has an account. Sign in instead.', { fields: { email: 'That email already has an account.' } })
  }
  if (text.includes('invalid login')) return new HttpError(401, 'That email and password do not match.', { fields: { password: 'Email and password do not match.' } })
  if (text.includes('email not confirmed')) return new HttpError(403, 'Confirm your email first, then sign in.')
  if (text.includes('rate limit') || text.includes('too many')) return new HttpError(429, 'Too many attempts. Wait a minute and try again.')
  if (text.includes('password')) return new HttpError(422, 'That password was rejected. Use at least 10 characters.', { fields: { password: 'Use at least 10 characters.' } })
  return new HttpError(500, 'Could not complete that. Try again.')
}
