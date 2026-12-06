import type { AttemptInput } from '../shared/validate'

const BASE = ''

export type AttemptRow = {
  id: string
  candidate: { name: string; email: string }
  problemId: string
  code: string
  passed: string[]
  total: number
  score: number
  durationSec: number
  submittedAt: string
  runs: number
  ai: { q: string; a: string }[]
  integrity: { pastes: number; pastedChars: number; tabSwitches: number }
  snapshots: { t: number; code: string }[]
  review: { status?: string; notes?: string }
}

export type AssessmentRow = {
  id: string
  name: string
  role: string
  minutes: number
  aiAllowed: boolean
  questionIds: string[]
  invited: string[]
  createdAt: string
}

export type SiteStats = { attempts: number; builders: number; assessments: number; questions: number }

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path)
  if (!r.ok) throw new Error(`${path} failed`)
  return (await r.json()) as T
}

export async function fetchAttempts() {
  const { attempts } = await getJson<{ attempts: AttemptRow[] }>(`${BASE}/api/attempts`)
  return attempts
}

export async function fetchStats() {
  return getJson<SiteStats>(`${BASE}/api/stats`)
}

export async function fetchAssessments() {
  const { assessments } = await getJson<{ assessments: AssessmentRow[] }>(`${BASE}/api/assessments`)
  return assessments
}

export async function submitAttempt(input: AttemptInput) {
  return post<{ id: string; score: number; passed: number; total: number; submittedAt: string }>('/api/attempts', input)
}

export async function setReviewApi(id: string, patch: { status?: string; notes?: string }) {
  await post('/api/reviews', { id, ...patch })
}

export async function deleteAssessmentApi(id: string) {
  const r = await fetch(`${BASE}/api/assessments/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!r.ok) throw new Error('delete failed')
  return r.json()
}

export class ApiError extends Error {
  fields: Record<string, string>
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message)
    this.fields = fields
  }
}

export async function post<T = any>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError((j as any)?.error || r.statusText, (j as any)?.fields || {})
  return j as T
}
