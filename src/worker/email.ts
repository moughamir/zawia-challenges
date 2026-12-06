import { admin, newId } from './db'
import type { SupabaseEnv } from './db'

/*
  Transactional email through an outbox row.

  Every message is recorded first, so nothing is lost when no provider key is
  configured: the UI shows the message and the copyable invite link instead.
  With RESEND_API_KEY set, the same row is sent through Resend and marked sent
  or failed. No provider key ever reaches the browser.
*/

export type OutboxMessage = {
  to: string
  subject: string
  body: string
  kind: 'invite' | 'reminder' | 'team' | 'decision' | 'lead'
}

const RESEND_URL = 'https://api.resend.com/emails'

export async function queueEmail(env: SupabaseEnv, message: OutboxMessage): Promise<{ id: string; sent: boolean } | null> {
  const db = admin(env)
  if (!db) return null
  const id = newId('em')
  const { error } = await db.from('email_outbox').insert({
    id,
    to_email: message.to,
    subject: message.subject,
    body: message.body,
    kind: message.kind,
    status: 'queued',
  })
  if (error) {
    console.error('outbox:', error.message)
    return null
  }

  if (!env.RESEND_API_KEY) return { id, sent: false }

  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM?.trim() || "ZAW'IA <onboarding@resend.dev>",
        to: [message.to],
        subject: message.subject,
        text: message.body,
      }),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      await db.from('email_outbox').update({ status: 'failed', error: detail.slice(0, 500) }).eq('id', id)
      return { id, sent: false }
    }
    await db.from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', id)
    return { id, sent: true }
  } catch (error) {
    await db.from('email_outbox').update({ status: 'failed', error: String(error).slice(0, 500) }).eq('id', id)
    return { id, sent: false }
  }
}

export function inviteLink(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/demo?invite=${encodeURIComponent(token)}`
}

export function inviteBody(assessment: string, role: string, link: string, minutes: number): string {
  return [
    `You are invited to take the ZAW'IA challenge "${assessment}"${role ? ` for the ${role} role` : ''}.`,
    '',
    `It takes up to ${minutes} minutes. Open your private link to start:`,
    link,
    '',
    'The link is personal. Your code, tests and assistant prompts appear in the report the team reads.',
    '',
    "— ZAW'IA",
  ].join('\n')
}
