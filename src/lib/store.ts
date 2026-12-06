import { CANDIDATES, getProblem, PROBLEMS, QUESTIONS } from '../data'
import type { Candidate, CandidateStatus } from '../data'
import { DEMO_CODE } from '../demo'
import { setReviewApi } from './api'
import type { AssessmentRow, AttemptRow } from './api'
import { readStore, useStored, writeStore } from './storage'

/*
  Shapes the pages render. Real submissions arrive from /api/attempts already
  scoped to the signed-in workspace; the sample candidates are a separate,
  clearly-labelled demo set that never affects counts or exports.
*/

export type Snapshot = { t: number; code: string }
export type AiTurn = { q: string; a: string }

export type Attempt = AttemptRow
export type Review = { status?: CandidateStatus; notes?: string; score?: number | null }
export type Assessment = AssessmentRow

export type Draft = Omit<Assessment, 'id' | 'createdAt' | 'invited' | 'stats'>
export const EMPTY_DRAFT: Draft = { name: '', role: 'Senior backend engineer', minutes: 60, aiAllowed: true, questionIds: ['q-rate'] }

export const useDraft = () => useStored<Draft>('draft', EMPTY_DRAFT)

export function resetDemo() {
  const keys = ['review', 'draft', 'demo:candidate', 'demo:session', 'demo:invite', 'ui:reports-filter', 'ui:reports-sort', ...PROBLEMS.map((p) => `demo:code:${p.id}`)]
  for (const k of keys) writeStore(k, undefined)
}

export type Report = {
  id: string
  name: string
  email: string
  role: string
  assessmentName: string | null
  kind: string
  problemId: string
  status: CandidateStatus
  score: number | null
  submittedAt: string | null
  durationMin: number | null
  skills: { name: string; score: number }[]
  passed: string[]
  total: number
  aiSummary: string
  aiPrompts: number
  aiLog: AiTurn[]
  integrity: { pastes: number; pastedChars: number; tabSwitches: number }
  snapshots: Snapshot[]
  code: string
  answer: string | number | null
  flags: string[]
  notes: string
  mine: boolean
  sample: boolean
}

function seedSnapshots(c: Candidate): Snapshot[] {
  const p = getProblem(c.problemId)
  if (!c.durationMin) return [{ t: 0, code: p.starter }]
  const lines = (DEMO_CODE[c.problemId] ?? p.starter).split('\n')
  const head = p.starter.split('\n').findIndex((l) => l.includes('Your code here'))
  const frames: Snapshot[] = [{ t: 0, code: p.starter }]
  const steps = 14
  const body = lines.slice(head)
  for (let i = 1; i <= steps; i++) {
    const n = Math.ceil((body.length * i) / steps)
    frames.push({ t: Math.round(((c.durationMin * 60) / steps) * i), code: [...lines.slice(0, head), ...body.slice(0, n)].join('\n') + (n < body.length ? '\n' : '') })
  }
  return frames
}

export function sampleReport(c: Candidate): Report {
  const snapshots = seedSnapshots(c)
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    role: c.role,
    assessmentName: 'Sample challenge',
    kind: 'coding',
    problemId: c.problemId,
    status: c.status,
    score: c.score,
    submittedAt: c.submittedAt,
    durationMin: c.durationMin,
    skills: c.skills,
    passed: c.passed,
    total: getProblem(c.problemId).tests.length,
    aiSummary: c.ai.summary,
    aiPrompts: c.ai.prompts,
    aiLog: [],
    integrity: c.integrity,
    snapshots,
    code: snapshots[snapshots.length - 1]!.code,
    answer: null,
    flags: ['sample'],
    notes: c.notes ?? '',
    mine: false,
    sample: true,
  }
}

export function sampleReports(): Report[] {
  return CANDIDATES.map(sampleReport)
}

export function toReport(a: AttemptRow, review?: Review): Report {
  const r = { ...(a.review as Review | undefined), ...(review ?? {}) }
  const total = Math.max(a.total, 1)
  const correctness = Math.round((a.passed.length / total) * 100)
  const problem = getProblem(a.problemId)
  const hiddenTotal = problem.tests.filter((t) => t.hidden).length
  const hiddenPassed = problem.tests.filter((t) => t.hidden && a.passed.includes(t.id)).length
  const efficiency = Math.round(hiddenTotal ? (hiddenPassed / hiddenTotal) * 100 : correctness)
  const quality = Math.max(40, Math.min(100, 100 - Math.max(0, (a.code || '').split('\n').length - 30) - a.integrity.pastes * 5))
  const aiScore = a.ai.length === 0 ? 80 : Math.max(40, 96 - Math.max(0, a.ai.length - 3) * 8)
  const pendingWritten = a.kind === 'written' && r.score == null
  const skills =
    a.kind === 'mcq'
      ? [{ name: 'Correctness', score: a.score }]
      : a.kind === 'written'
        ? [{ name: 'Written answer', score: r.score ?? 0 }]
        : [
            { name: 'Correctness', score: correctness },
            { name: 'Efficiency', score: efficiency },
            { name: 'Code quality', score: quality },
            { name: 'Working with AI', score: aiScore },
          ]
  return {
    id: a.id,
    name: a.candidate.name,
    email: a.candidate.email,
    role: a.role || 'Assessment',
    assessmentName: a.assessmentName ?? null,
    kind: a.kind,
    problemId: a.problemId,
    status: pendingWritten ? 'Completed' : ((r.status as CandidateStatus) ?? 'Completed'),
    score: pendingWritten ? null : (r.score ?? a.score),
    submittedAt: a.submittedAt,
    durationMin: Math.max(1, Math.round(a.durationSec / 60)),
    skills,
    passed: a.passed,
    total: a.total,
    aiSummary:
      a.kind !== 'coding'
        ? a.kind === 'mcq'
          ? 'Multiple-choice answer, scored on the server.'
          : 'Written answer, scored by a reviewer against the rubric.'
        : a.ai.length
          ? `Asked the assistant ${a.ai.length === 1 ? 'once' : `${a.ai.length} times`} across ${a.runs} test ${a.runs === 1 ? 'run' : 'runs'}.`
          : 'Did not open the assistant.',
    aiPrompts: a.ai.length,
    aiLog: a.ai,
    integrity: a.integrity,
    snapshots: a.snapshots.length ? a.snapshots : [{ t: 0, code: a.code }],
    code: a.code,
    answer: a.answer,
    flags: a.flags ?? [],
    notes: r.notes ?? '',
    mine: true,
    sample: false,
  }
}

export function setReview(id: string, patch: Review) {
  const all = readStore<Record<string, Review>>('review', {})
  writeStore('review', { ...all, [id]: { ...all[id], ...patch } })
  if (id.startsWith('a-')) setReviewApi(id, patch).catch(() => {})
  window.dispatchEvent(new Event('zawia:reviews'))
}

export const questionById = (id: string) => QUESTIONS.find((q) => q.id === id)
