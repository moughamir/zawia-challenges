/*
  Form rules shared by the page and the Worker, so the browser shows the same
  errors the server would return. Each validator returns the cleaned value or
  a map of field errors.
*/
import { PROBLEM_IDS } from '../data'

export type Errors = Record<string, string>
export type Result<T> = { ok: true; value: T } | { ok: false; errors: Errors }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|icloud|proton)\./i

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const done = <T>(errors: Errors, value: T): Result<T> => (Object.keys(errors).length ? { ok: false, errors } : { ok: true, value })

export const isEmail = (v: string) => EMAIL.test(v)

/** Every request body is capped here; the Worker rejects larger bodies first. */
export const LIMITS = {
  bodyBytes: 512 * 1024,
  code: 20_000,
  snapshotCount: 120,
  snapshotChars: 300_000,
  aiTurns: 100,
  aiQuestion: 2_000,
  aiAnswer: 8_000,
  answer: 8_000,
  notes: 5_000,
  emails: 25,
  inviteToken: 128,
} as const

export const CONSENT_VERSION = '2026-12'

export function validateCandidate(input: Record<string, unknown>) {
  const name = str(input.name)
  const email = str(input.email).toLowerCase()
  const errors: Errors = {}
  if (name.length < 2) errors.name = 'Enter your name.'
  else if (name.length > 80) errors.name = 'Keep it under 80 characters.'
  if (!isEmail(email)) errors.email = 'Enter a valid email address.'
  if (input.consent !== true) errors.consent = 'Agree to the assessment terms to start.'
  return done(errors, { name, email })
}

export type AttemptKind = 'coding' | 'mcq' | 'written'

export type AttemptInput = {
  candidate: { name: string; email: string }
  kind: AttemptKind
  problemId: string
  questionId?: string
  code: string
  answer?: string | number
  durationSec: number
  runs: number
  ai: { q: string; a: string }[]
  integrity: { pastes: number; pastedChars: number; tabSwitches: number }
  snapshots: { t: number; code: string }[]
  /** Present when the builder arrived from an invite link (/demo?invite=…). */
  inviteToken?: string
  /** The version of the consent text the builder accepted. */
  consentVersion: string
}

/** A non-negative whole number from untrusted JSON, or 0. */
const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0)

const KINDS: AttemptKind[] = ['coding', 'mcq', 'written']

export function validateAttempt(input: Record<string, unknown>): Result<AttemptInput> {
  const errors: Errors = {}
  const c = (input.candidate ?? {}) as Record<string, unknown>
  const cand = validateCandidate({ ...c, consent: true })
  if (!cand.ok) Object.assign(errors, cand.errors)

  const kind = (typeof input.kind === 'string' && KINDS.includes(input.kind as AttemptKind) ? input.kind : 'coding') as AttemptKind
  const rawQuestion = str(input.questionId)
  const questionId = /^[a-z0-9][a-z0-9-]{1,48}$/i.test(rawQuestion) ? rawQuestion : undefined

  const problemId = str(input.problemId)
  if (kind === 'coding' && !problemId) errors.problemId = 'Choose a challenge.'
  else if (problemId && !PROBLEM_IDS.includes(problemId) && !questionId) errors.problemId = 'Unknown challenge.'

  const code = typeof input.code === 'string' ? input.code : ''
  if (kind === 'coding') {
    if (!code.trim()) errors.code = 'Write some code before you submit.'
    else if (code.length > LIMITS.code) errors.code = 'Code must be under 20,000 characters.'
  } else if (code.length > LIMITS.code) {
    errors.code = 'Code must be under 20,000 characters.'
  }

  let answer: string | number | undefined
  if (kind === 'mcq') {
    const raw = input.answer
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
    if (!Number.isInteger(n) || n < 0 || n > 9) errors.answer = 'Choose one option.'
    else answer = n
  } else if (kind === 'written') {
    const raw = typeof input.answer === 'string' ? input.answer.trim() : ''
    if (raw.length < 40) errors.answer = 'Write at least a short paragraph (40 characters).'
    else if (raw.length > LIMITS.answer) errors.answer = 'Keep your answer under 8,000 characters.'
    answer = raw
  }

  const ai = Array.isArray(input.ai)
    ? input.ai
        .filter(
          (x): x is { q: string; a: string } =>
            !!x && typeof x === 'object' && typeof (x as { q?: unknown }).q === 'string' && typeof (x as { a?: unknown }).a === 'string',
        )
        .map((t) => ({ q: t.q.slice(0, LIMITS.aiQuestion), a: t.a.slice(0, LIMITS.aiAnswer) }))
        .slice(0, LIMITS.aiTurns)
    : []

  const integ = (input.integrity ?? {}) as Record<string, unknown>
  const integrity = {
    pastes: count(integ.pastes, 5000),
    pastedChars: count(integ.pastedChars, 1_000_000),
    tabSwitches: count(integ.tabSwitches, 5000),
  }

  let snapshots: { t: number; code: string }[] = []
  if (Array.isArray(input.snapshots)) {
    snapshots = input.snapshots
      .filter(
        (x): x is { t: number; code: string } =>
          !!x && typeof x === 'object' && typeof (x as { t?: unknown }).t === 'number' && typeof (x as { code?: unknown }).code === 'string',
      )
      .map((s) => ({ t: Math.max(0, Math.round(s.t)), code: s.code.slice(0, LIMITS.code) }))
      .slice(0, LIMITS.snapshotCount)
    const total = snapshots.reduce((n, s) => n + s.code.length, 0)
    if (total > LIMITS.snapshotChars) errors.snapshots = 'The code history is too large. Submit a smaller recording.'
  }

  const rawToken = str(input.inviteToken)
  const inviteToken = rawToken && rawToken.length <= LIMITS.inviteToken ? rawToken : undefined
  const consentVersion = str(input.consentVersion).slice(0, 20) || CONSENT_VERSION

  return done(errors, {
    candidate: cand.ok ? cand.value : { name: '', email: '' },
    kind,
    problemId,
    questionId,
    code,
    answer,
    durationSec: count(input.durationSec, 6 * 3600),
    runs: count(input.runs, 10000),
    ai,
    integrity,
    snapshots,
    inviteToken,
    consentVersion,
  })
}

/** Scores a coding attempt from its test results. Same rule on both sides. */
export function scoreAttempt(passed: number, total: number, aiPrompts: number, pastes: number) {
  const correctness = Math.round((passed / Math.max(total, 1)) * 100)
  const penalty = Math.min(10, pastes * 2) + Math.max(0, aiPrompts - 4) * 2
  return Math.max(0, Math.min(100, correctness - penalty))
}

export function scoreMcq(choice: number, correct: number) {
  return choice === correct ? 100 : 0
}

export function validateDemoRequest(input: Record<string, unknown>) {
  const name = str(input.name)
  const email = str(input.email).toLowerCase()
  const company = str(input.company)
  const size = str(input.size)
  const message = str(input.message)
  const errors: Errors = {}
  if (name.length < 2) errors.name = 'Enter your name.'
  if (!isEmail(email)) errors.email = 'Enter a valid email address.'
  else if (FREE_MAIL.test(email)) errors.email = 'Use your work email so we can find your community.'
  if (company.length < 2) errors.company = 'Enter your company.'
  if (!size) errors.size = 'Choose your community size.'
  if (message.length > 1000) errors.message = 'Keep it under 1,000 characters.'
  return done(errors, { name, email, company, size, message })
}

export function validateSignup(input: Record<string, unknown>) {
  const name = str(input.name)
  const email = str(input.email).toLowerCase()
  const company = str(input.company)
  const password = typeof input.password === 'string' ? input.password : ''
  const errors: Errors = {}
  if (name.length < 2) errors.name = 'Enter your name.'
  if (!isEmail(email)) errors.email = 'Enter a valid email address.'
  if (company.length < 2) errors.company = 'Enter your company or team name.'
  if (password.length < 10) errors.password = 'Use at least 10 characters.'
  else if (!/[0-9]/.test(password) || !/[a-z]/i.test(password)) errors.password = 'Mix letters and numbers.'
  if (input.terms !== true) errors.terms = 'Accept the terms to continue.'
  return done(errors, { name, email, company })
}

export function validateLogin(input: Record<string, unknown>) {
  const email = str(input.email).toLowerCase()
  const password = typeof input.password === 'string' ? input.password : ''
  const errors: Errors = {}
  if (!isEmail(email)) errors.email = 'Enter a valid email address.'
  if (!password) errors.password = 'Enter your password.'
  return done(errors, { email, password })
}

export function validatePasswordReset(input: Record<string, unknown>) {
  const password = typeof input.password === 'string' ? input.password : ''
  const accessToken = str(input.accessToken)
  const errors: Errors = {}
  if (password.length < 10) errors.password = 'Use at least 10 characters.'
  else if (!/[0-9]/.test(password) || !/[a-z]/i.test(password)) errors.password = 'Mix letters and numbers.'
  if (!accessToken) errors.token = 'That reset link is incomplete. Request a new one.'
  return done(errors, { password, accessToken })
}

export function validateInvites(input: Record<string, unknown>) {
  const assessment = str(input.assessment)
  const raw = Array.isArray(input.emails) ? input.emails : []
  const emails = [...new Set(raw.map((e) => str(e).toLowerCase()).filter(Boolean))]
  const errors: Errors = {}
  if (assessment.length < 2) errors.assessment = 'Name the assessment first.'
  if (!emails.length) errors.emails = 'Add at least one email.'
  else if (emails.length > LIMITS.emails) errors.emails = 'Invite up to 25 candidates at a time.'
  else {
    const bad = emails.find((e) => !isEmail(e))
    if (bad) errors.emails = `${bad} is not a valid email.`
  }
  return done(errors, { assessment, emails })
}

export function validateSubscribe(input: Record<string, unknown>) {
  const email = str(input.email).toLowerCase()
  return done(isEmail(email) ? {} : { email: 'Enter a valid email address.' }, { email })
}

export function validateReview(input: Record<string, unknown>) {
  const id = str(input.id)
  const status = typeof input.status === 'string' ? input.status : null
  const notes = typeof input.notes === 'string' ? input.notes.trim() : null
  const heroScore = input.score
  const score = typeof heroScore === 'number' && Number.isFinite(heroScore) ? Math.round(heroScore) : null
  const errors: Errors = {}
  if (!id) errors.id = 'Missing attempt id.'
  if (status && !['Advanced', 'Rejected', 'Completed'].includes(status)) errors.status = 'Unknown decision.'
  if (notes !== null && notes.length > LIMITS.notes) errors.notes = 'Keep notes under 5,000 characters.'
  if (score !== null && (score < 0 || score > 100)) errors.score = 'Score between 0 and 100.'
  if (status && notes === null) {
    // notes are optional; nothing to check
  }
  return done(errors, { id, status, notes, score })
}

export function validateTeamInvite(input: Record<string, unknown>) {
  const email = str(input.email).toLowerCase()
  const role = input.role === 'owner' ? 'owner' : 'reviewer'
  const errors: Errors = {}
  if (!isEmail(email)) errors.email = 'Enter a valid email address.'
  return done(errors, { email, role })
}

export function validateQuestion(input: Record<string, unknown>) {
  const kind = typeof input.kind === 'string' && ['coding', 'mcq', 'written'].includes(input.kind) ? (input.kind as AttemptKind) : 'written'
  const title = str(input.title)
  const summary = str(input.summary)
  const prompt = str(input.prompt)
  const skill = str(input.skill) || 'General'
  const minutes = Math.round(Number(input.minutes) || 20)
  const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(input.difficulty)) ? String(input.difficulty) : 'Medium'
  const starter = typeof input.starter === 'string' ? input.starter : ''
  const fnName = str(input.fnName)
  const rubric = str(input.rubric)
  const titleFr = str(input.titleFr)
  const titleAr = str(input.titleAr)
  const summaryFr = str(input.summaryFr)
  const summaryAr = str(input.summaryAr)
  const errors: Errors = {}
  if (title.length < 3) errors.title = 'Give the question a title.'
  if (title.length > 160) errors.title = 'Keep the title under 160 characters.'
  if (!['coding', 'mcq', 'written'].includes(kind)) errors.kind = 'Unknown question type.'
  if (minutes < 5 || minutes > 180) errors.minutes = 'Between 5 and 180 minutes.'
  if (starter.length > LIMITS.code) errors.starter = 'Starter code is too long.'
  if (prompt.length > 6000) errors.prompt = 'Keep the prompt under 6,000 characters.'
  if (rubric.length > 2000) errors.rubric = 'Keep the rubric under 2,000 characters.'

  let choices: string[] = []
  let answerIndex: number | null = null
  if (kind === 'mcq') {
    choices = (Array.isArray(input.choices) ? input.choices : []).map((x) => str(x)).filter(Boolean).slice(0, 6)
    if (choices.length < 2) errors.choices = 'Add at least two options.'
    const idx = Number(input.answerIndex)
    if (!Number.isInteger(idx) || idx < 0 || idx >= choices.length) errors.answerIndex = 'Mark the correct option.'
    else answerIndex = idx
  }
  if (kind === 'coding') {
    if (!fnName) errors.fnName = 'Name the function the tests call.'
    if (!starter.trim()) errors.starter = 'Add starter code.'
  }

  const tests = Array.isArray(input.tests)
    ? input.tests
        .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
        .map((t) => ({
          label: str(t.label) || 'Case',
          args: typeof t.args === 'string' ? safeJson(t.args, []) : t.args,
          expected: typeof t.expected === 'string' ? safeJson(t.expected, null) : t.expected,
          hidden: t.hidden === true,
        }))
        .slice(0, 30)
    : []
  if (kind === 'coding' && tests.length === 0) errors.tests = 'Add at least one test case.'

  return done(errors, {
    kind,
    title,
    summary,
    prompt,
    skill,
    minutes,
    difficulty,
    starter,
    fnName,
    rubric,
    titleFr,
    titleAr,
    summaryFr,
    summaryAr,
    choices,
    answerIndex,
    tests,
  })
}

function safeJson(value: string, fallback: unknown) {
  try {
    return JSON.parse(value) as unknown
  } catch {
    return fallback
  }
}
