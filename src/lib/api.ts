import type { AttemptInput } from '../shared/validate'

const BASE = ''

export type AttemptRow = {
  id: string
  candidate: { name: string; email: string }
  role: string
  assessmentId: string | null
  assessmentName: string | null
  kind: 'coding' | 'mcq' | 'written' | string
  questionId: string | null
  problemId: string
  code: string
  answer: string | number | null
  passed: string[]
  total: number
  score: number
  durationSec: number
  submittedAt: string
  runs: number
  ai: { q: string; a: string }[]
  integrity: { pastes: number; pastedChars: number; tabSwitches: number }
  snapshots: { t: number; code: string }[]
  flags: string[]
  consentAt: string | null
  review: { status?: string; notes?: string; score?: number | null; rubric?: Record<string, number> }
}

export type AssessmentStats = {
  invited: number
  opened: number
  started: number
  submitted: number
  attempts: number
  avg_score: number
  pass_rate: number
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
  stats?: AssessmentStats | null
}

export type InviteRow = {
  id: string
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

export type QuestionRow = {
  id: string
  kind: 'coding' | 'mcq' | 'written'
  title: string
  titleFr?: string
  titleAr?: string
  summary: string
  summaryFr?: string
  summaryAr?: string
  prompt: string
  promptFr?: string
  promptAr?: string
  minutes: number
  difficulty: string
  skill: string
  type: string
  choices: string[]
  starter: string
  fnName: string
  problemId?: string
  rubric?: string
  languages: string[]
  tests: { id: string; label: string; hidden: boolean; args?: unknown[]; expected?: unknown }[]
}

export type SessionUser = {
  id: string
  email: string
  name: string
  role: 'owner' | 'reviewer' | null
  org: { id: string; name: string; plan: string } | null
  usage: { seats: number; max_seats: number; assessments: number; max_assessments: number; retention_days: number; attempts: number } | null
}

export type TeamMember = { id: string; role: string; joinedAt: string; name: string | null; email: string | null }
export type TeamInvite = { id: string; email: string; role: string; expires_at: string; created_at: string }

export type SiteStats = { attempts: number; builders: number; assessments: number; questions: number }

export class ApiError extends Error {
  status: number
  fields: Record<string, string>
  constructor(message: string, status = 0, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError((payload as { error?: string })?.error || response.statusText, response.status, (payload as { fields?: Record<string, string> })?.fields ?? {})
  }
  return payload as T
}

export const get = <T>(path: string) => request<T>(path)
export const post = <T = unknown>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
export const patch = <T = unknown>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
export const del = <T = unknown>(path: string) => request<T>(path, { method: 'DELETE' })

/* Auth --------------------------------------------------------------------- */

export async function fetchMe() {
  return get<{ user: SessionUser | null }>('/api/auth/me')
}
export const login = (email: string, password: string) => post('/api/auth/login', { email, password })
export const signup = (input: { name: string; email: string; company: string; password: string; terms: boolean }) => post('/api/auth/signup', input)
export const logout = () => post('/api/auth/logout')
export const forgotPassword = (email: string) => post('/api/auth/password/forgot', { email })
export const resetPassword = (accessToken: string, password: string) => post('/api/auth/password/reset', { accessToken, password })

/* Reports ------------------------------------------------------------------ */

type Page<T> = { nextCursor: string | null } & T

export const fetchAttempts = (cursor?: string | null) => get<Page<{ attempts: AttemptRow[] }>>(`/api/attempts?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
export const fetchReport = (id: string, token?: string | null) => get<AttemptRow>(`/api/attempts/${encodeURIComponent(id)}${token ? `?token=${encodeURIComponent(token)}` : ''}`)
export const deleteAttempt = (id: string) => del(`/api/attempts/${encodeURIComponent(id)}`)
export const anonymiseAttempt = (id: string) => post(`/api/attempts/${encodeURIComponent(id)}/anonymise`)

export async function setReviewApi(id: string, patchBody: { status?: string; notes?: string; score?: number | null }) {
  return post('/api/reviews', { id, ...patchBody })
}

export async function submitAttempt(input: AttemptInput) {
  return post<{ id: string; score: number; passed: number; total: number; submittedAt: string; viewToken: string; reportUrl: string; flags: string[] }>('/api/attempts', input)
}

export async function askAssistant(input: { token?: string; questionId: string; question: string }) {
  return post<{ answer: string; model: string }>('/api/assistant', input)
}

/* Assessments and invites -------------------------------------------------- */

export const fetchAssessments = (cursor?: string | null) => get<Page<{ assessments: AssessmentRow[] }>>(`/api/assessments?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
export const createAssessment = (input: { name: string; role: string; minutes: number; aiAllowed: boolean; questionIds: string[]; invited?: string[] }) =>
  post<{ assessment: AssessmentRow; invites: { email: string; link: string }[] }>('/api/assessments', input)
export const deleteAssessmentApi = (id: string) => del(`/api/assessments/${encodeURIComponent(id)}`)
export const fetchInvites = (id: string) => get<{ invites: InviteRow[] }>(`/api/assessments/${encodeURIComponent(id)}/invites`)
export const sendInvites = (assessmentId: string, assessment: string, emails: string[]) =>
  post<{ sent: number; emails: string[]; invites: { email: string; link: string }[] }>('/api/invites', { assessmentId, assessment, emails })
export const resendInvite = (id: string) => post<{ link: string; email: string }>(`/api/invites/${encodeURIComponent(id)}/resend`)
export const remindInvite = (id: string) => post<{ link: string; email: string }>(`/api/invites/${encodeURIComponent(id)}/remind`)
export const revokeInvite = (id: string) => post(`/api/invites/${encodeURIComponent(id)}/revoke`)
export type OpenInviteResponse = {
  invite: { id: string; email: string; status: string; expiresAt: string; startedAt: string | null }
  assessment: { id: string; name: string; role: string; minutes: number; aiAllowed: boolean; questionIds: string[] }
  questions: QuestionRow[]
}
export const openInviteCall = (token: string, consent = false) => post<OpenInviteResponse>('/api/invites/open', { token, consent })

/* Questions ---------------------------------------------------------------- */

export const fetchQuestions = () => get<{ questions: QuestionRow[] }>('/api/questions')
export type ManagedQuestion = Record<string, unknown> & {
  id: string
  kind: 'coding' | 'mcq' | 'written'
  title: string
  title_fr: string
  title_ar: string
  summary: string
  summary_fr: string
  summary_ar: string
  prompt: string
  prompt_fr: string
  prompt_ar: string
  skill: string
  difficulty: string
  minutes: number
  starter: string
  fn_name: string
  choices: string[]
  answer_index: number | null
  rubric: string
  tests: { id: string; label: string; args: unknown[]; expected: unknown; hidden: boolean }[]
}
export const fetchQuestionForEdit = (id: string) => get<{ question: ManagedQuestion }>(`/api/questions/${encodeURIComponent(id)}/manage`)
export const createQuestion = (input: Record<string, unknown>) => post<{ question: QuestionRow }>('/api/questions', input)
export const updateQuestion = (id: string, input: Record<string, unknown>) => patch<{ question: QuestionRow }>(`/api/questions/${encodeURIComponent(id)}`, input)
export const deleteQuestion = (id: string) => del(`/api/questions/${encodeURIComponent(id)}`)

/* Team, plans, analytics --------------------------------------------------- */

export const fetchTeam = () => get<{ role: string; usage: SessionUser['usage']; members: TeamMember[]; invites: TeamInvite[] }>('/api/team')
export const inviteMember = (email: string, role: 'owner' | 'reviewer') => post<{ link: string; email: string }>('/api/team/invite', { email, role })
export const removeMember = (id: string) => del(`/api/team/${encodeURIComponent(id)}`)
export const acceptTeamInvite = (token: string) => post('/api/auth/team/accept', { token })
export const requestUpgrade = (plan: string) => post('/api/leads/upgrade', { plan })
export const fetchAudit = () => get<{ entries: { id: number; action: string; target: string | null; created_at: string; detail: Record<string, unknown> }[] }>('/api/audit')
export const fetchStats = () => get<SiteStats>('/api/stats')
export const fetchAnalytics = () => get<{ assessments: ({ id: string; name: string } & AssessmentStats)[]; events: { day: string; path: string; views: number }[]; usage: Record<string, number> | null }>('/api/analytics')
export const trackEvent = (path: string) => post('/api/events', { path, referrer: document.referrer }).catch(() => {})

export const exportAttempts = () => `${BASE}/api/exports/attempts.csv`
export const exportAssessment = (id: string) => `${BASE}/api/exports/assessments/${encodeURIComponent(id)}.csv`
