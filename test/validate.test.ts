import { describe, expect, test } from 'bun:test'
import {
  CONSENT_VERSION,
  LIMITS,
  isEmail,
  scoreAttempt,
  scoreMcq,
  validateAttempt,
  validateCandidate,
  validateInvites,
  validateLogin,
  validatePasswordReset,
  validateQuestion,
  validateReview,
  validateSignup,
  validateTeamInvite,
} from '../src/shared/validate'

const candidate = { name: 'Ada Candidate', email: 'Ada@Example.com' }

const coding = {
  candidate,
  kind: 'coding',
  problemId: 'merge-windows',
  code: 'function mergeWindows(w){return w}',
  durationSec: 600,
  runs: 3,
  ai: [],
  integrity: { pastes: 0, pastedChars: 0, tabSwitches: 0 },
  snapshots: [],
  consentVersion: CONSENT_VERSION,
}

describe('candidate', () => {
  test('requires consent and a real email', () => {
    const r = validateCandidate({ name: 'Ada', email: 'nope' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['consent', 'email'])
  })

  test('normalises the email', () => {
    const r = validateCandidate({ name: 'Ada Lovelace', email: ' Ada@Example.COM ', consent: true })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.email).toBe('ada@example.com')
  })

  test('email check rejects spaces and missing suffixes', () => {
    expect(isEmail('a@b.co')).toBe(true)
    expect(isEmail('a b@c.co')).toBe(false)
    expect(isEmail('a@b.c')).toBe(false)
  })
})

describe('attempts', () => {
  test('accepts a coding submission and zeroes an impossible duration', () => {
    const r = validateAttempt({ ...coding, durationSec: 999_999 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.kind).toBe('coding')
      // The server derives the real duration from invites.started_at; a
      // client value beyond the cap is discarded rather than trusted.
      expect(r.value.durationSec).toBe(0)
      expect(r.value.candidate.email).toBe('ada@example.com')
    }
  })

  test('rejects empty or oversized code', () => {
    const empty = validateAttempt({ ...coding, code: '   ' })
    expect(empty.ok).toBe(false)
    const huge = validateAttempt({ ...coding, code: 'x'.repeat(LIMITS.code + 1) })
    expect(huge.ok).toBe(false)
  })

  test('mcq needs an integer option in range', () => {
    const good = validateAttempt({ ...coding, kind: 'mcq', code: '', answer: 2, problemId: '' })
    expect(good.ok).toBe(true)
    if (good.ok) expect(good.value.answer).toBe(2)
    const bad = validateAttempt({ ...coding, kind: 'mcq', code: '', answer: 99 })
    expect(bad.ok).toBe(false)
  })

  test('written answers need a paragraph and are trimmed', () => {
    const short = validateAttempt({ ...coding, kind: 'written', code: '', answer: 'too short' })
    expect(short.ok).toBe(false)
    const long = 'A'.repeat(120)
    const good = validateAttempt({ ...coding, kind: 'written', code: '', answer: `  ${long}  ` })
    expect(good.ok).toBe(true)
    if (good.ok) expect(good.value.answer).toBe(long)
  })

  test('caps assistant turns and snapshots instead of rejecting them', () => {
    const r = validateAttempt({
      ...coding,
      ai: Array.from({ length: 150 }, (_, i) => ({ q: `q${i}`, a: 'a' })),
      snapshots: Array.from({ length: 200 }, (_, i) => ({ t: i, code: 'x' })),
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.ai).toHaveLength(LIMITS.aiTurns)
      expect(r.value.snapshots).toHaveLength(LIMITS.snapshotCount)
    }
  })

  test('rejects a snapshot history that is too large', () => {
    const snapshots = Array.from({ length: 16 }, () => ({ t: 0, code: 'x'.repeat(LIMITS.code) }))
    const r = validateAttempt({ ...coding, snapshots })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.snapshots).toBeTruthy()
  })

  test('drops an invite token past the cap', () => {
    const r = validateAttempt({ ...coding, inviteToken: 'x'.repeat(LIMITS.inviteToken + 1) })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.inviteToken).toBeUndefined()
  })
})

describe('scoring', () => {
  test('penalises pastes and excess prompts but never below zero or above 100', () => {
    expect(scoreAttempt(6, 6, 0, 0)).toBe(100)
    expect(scoreAttempt(3, 6, 0, 0)).toBe(50)
    expect(scoreAttempt(6, 6, 0, 1)).toBe(98)
    expect(scoreAttempt(6, 6, 10, 10)).toBe(78)
    expect(scoreAttempt(0, 6, 50, 50)).toBe(0)
  })

  test('mcq is all or nothing', () => {
    expect(scoreMcq(2, 2)).toBe(100)
    expect(scoreMcq(1, 2)).toBe(0)
  })
})

describe('invites', () => {
  test('dedupes, lowercases and validates addresses', () => {
    const r = validateInvites({ assessment: 'Backend', emails: ['A@x.co', 'a@x.co', ' b@y.co '] })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.emails).toEqual(['a@x.co', 'b@y.co'])
  })

  test('refuses more than the cap', () => {
    const emails = Array.from({ length: LIMITS.emails + 1 }, (_, i) => `p${i}@x.co`)
    expect(validateInvites({ assessment: 'Backend', emails }).ok).toBe(false)
  })
})

describe('review and team', () => {
  test('review keeps a bounded score and known decision', () => {
    const ok = validateReview({ id: 'a-1', status: 'Advanced', score: 88, notes: 'solid' })
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.value.score).toBe(88)
    expect(validateReview({ id: 'a-1', score: 120 }).ok).toBe(false)
    expect(validateReview({ id: 'a-1', status: 'Maybe' }).ok).toBe(false)
  })

  test('team invites default to reviewer and accept owner', () => {
    const r = validateTeamInvite({ email: 'X@Y.co' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toEqual({ email: 'x@y.co', role: 'reviewer' })
    const owner = validateTeamInvite({ email: 'x@y.co', role: 'owner' })
    if (owner.ok) expect(owner.value.role).toBe('owner')
  })
})

describe('accounts', () => {
  test('signup needs a strong password and terms', () => {
    expect(validateSignup({ name: 'Ada', email: 'a@b.co', company: 'Acme', password: 'short', terms: true }).ok).toBe(false)
    expect(validateSignup({ name: 'Ada', email: 'a@b.co', company: 'Acme', password: 'abcdefghij', terms: true }).ok).toBe(false)
    expect(validateSignup({ name: 'Ada', email: 'a@b.co', company: 'Acme', password: 'abcdefghij', terms: true }).ok).toBe(false)
    expect(validateSignup({ name: 'Ada', email: 'a@b.co', company: 'Acme', password: 'abcdefghi1', terms: true }).ok).toBe(true)
  })

  test('login and reset require a password', () => {
    expect(validateLogin({ email: 'a@b.co' }).ok).toBe(false)
    expect(validateLogin({ email: 'a@b.co', password: 'x' }).ok).toBe(true)
    expect(validatePasswordReset({ password: 'abcdefgh1' }).ok).toBe(false)
  })
})

describe('question authoring', () => {
  test('mcq needs two options and a marked answer', () => {
    const r = validateQuestion({ kind: 'mcq', title: 'Pick one', choices: ['a', 'b'], answerIndex: 1 })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.choices).toEqual(['a', 'b'])
    expect(validateQuestion({ kind: 'mcq', title: 'Pick one', choices: ['a'], answerIndex: 0 }).ok).toBe(false)
  })

  test('coding needs a function, starter and tests', () => {
    const missing = validateQuestion({ kind: 'coding', title: 'Sum list' })
    expect(missing.ok).toBe(false)
    const r = validateQuestion({
      kind: 'coding',
      title: 'Sum list',
      fnName: 'sum',
      starter: 'function sum(xs){return 0}',
      tests: [{ label: 'adds', args: '[1,2]', expected: '3' }],
    })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.tests[0]).toEqual({ label: 'adds', args: [1, 2], expected: 3, hidden: false })
  })

  test('minutes stay in range and invalid json falls back', () => {
    expect(validateQuestion({ kind: 'written', title: 'Explain', minutes: 999 }).ok).toBe(false)
    const r = validateQuestion({ kind: 'written', title: 'Explain', minutes: 60, tests: [{ label: 'x', args: '{oops', expected: '{oops' }] })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.minutes).toBe(60)
      expect(r.value.tests[0]?.args).toEqual([])
      expect(r.value.tests[0]?.expected).toBeNull()
    }
  })
})
