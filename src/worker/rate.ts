import type { Context } from 'hono'

import { admin } from './db'
import type { SupabaseEnv } from './db'
import { HttpError } from './http'

/*
  Fixed-window rate limiting in Postgres, so it works in local dev, on
  Cloudflare and in the PGlite harness without another service.

  If the counter itself fails the request is allowed through: an availability
  problem should not take submissions down. Failures are logged.
*/

export type RouteBudget = { bucket: string; limit: number; windowSeconds: number }

export const BUDGETS = {
  attempts: { bucket: 'attempts', limit: 10, windowSeconds: 3600 },
  invites: { bucket: 'invites', limit: 60, windowSeconds: 3600 },
  auth: { bucket: 'auth', limit: 20, windowSeconds: 900 },
  leads: { bucket: 'leads', limit: 10, windowSeconds: 3600 },
  subscribe: { bucket: 'subscribe', limit: 10, windowSeconds: 3600 },
  reviews: { bucket: 'reviews', limit: 300, windowSeconds: 3600 },
  assistant: { bucket: 'assistant', limit: 60, windowSeconds: 3600 },
  team: { bucket: 'team', limit: 30, windowSeconds: 3600 },
  events: { bucket: 'events', limit: 600, windowSeconds: 3600 },
} satisfies Record<string, RouteBudget>

export function clientIp(c: Context): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    c.req.header('x-real-ip') ??
    'local'
  )
}

export async function enforceRate(env: SupabaseEnv, c: Context, budget: RouteBudget): Promise<void> {
  const db = admin(env)
  if (!db) return
  const { data, error } = await db.rpc('rate_limit_hit', {
    p_key: `${budget.bucket}:${clientIp(c)}`,
    p_limit: budget.limit,
    p_window_seconds: budget.windowSeconds,
  })
  if (error) {
    console.error('rate_limit:', error.message)
    return
  }
  if (data === 0) {
    throw new HttpError(429, 'Too many requests. Wait a little and try again.', { retryAfter: budget.windowSeconds })
  }
}
