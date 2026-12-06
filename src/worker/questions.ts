import { getProblem, QUESTIONS, QUESTION_PLAY } from '../data'
import { hiddenTests, MCQ_ANSWERS, WRITTEN_RUBRICS } from '../data.server'
import { scoreAttempt, scoreMcq } from '../shared/validate'
import type { AttemptKind } from '../shared/validate'
import { admin } from './db'
import type { QuestionRecord, SupabaseEnv } from './db'
import { runTests, runWithTests } from './tests'
import type { RuntimeTest } from './tests'

/*
  Question resolution and scoring. Built-in questions live in src/data.ts and
  src/data.server.ts; authored ones live in the questions/question_tests tables.
  Both become the same shape here, and only the public shape crosses to the
  browser: no hidden test arguments, no answer key. The written-answer rubric
  is public on purpose, because candidates are told how they will be scored.
*/

export type QuestionTest = { id: string; label: string; args?: unknown[]; expected?: unknown; hidden: boolean }

export type ResolvedQuestion = {
  id: string
  kind: AttemptKind
  title: string
  titleFr: string
  titleAr: string
  summary: string
  summaryFr: string
  summaryAr: string
  prompt: string
  promptFr: string
  promptAr: string
  minutes: number
  difficulty: string
  skill: string
  type: string
  choices: string[]
  starter: string
  fnName: string
  problemId?: string
  rubric: string
  languages: string[]
  tests: QuestionTest[]
  answerIndex: number | null
  authored: boolean
}

const BUILT_IN_IDS = new Set(QUESTIONS.map((q) => q.id))

function builtIn(id: string): ResolvedQuestion | null {
  const question = QUESTIONS.find((q) => q.id === id)
  if (!question) return null
  const play = QUESTION_PLAY[id] ?? { mode: question.problemId ? ('coding' as const) : ('written' as const) }
  const problem = question.problemId ? getProblem(question.problemId) : null
  const tests: QuestionTest[] = problem
    ? [
        ...problem.tests.filter((t) => 'args' in t).map((t) => ({ id: t.id, label: t.label, args: (t as { args: unknown[] }).args, expected: (t as { expected: unknown }).expected, hidden: false })),
        ...hiddenTests(problem.id).map((t) => ({ id: t.id, label: t.label, args: t.args, expected: t.expected, hidden: true })),
      ]
    : []
  return {
    id,
    kind: play.mode,
    title: question.title,
    titleFr: question.title,
    titleAr: question.title,
    summary: question.summary,
    summaryFr: question.summary,
    summaryAr: question.summary,
    prompt: play.prompt ?? question.summary,
    promptFr: play.prompt ?? question.summary,
    promptAr: play.prompt ?? question.summary,
    minutes: question.minutes,
    difficulty: question.difficulty,
    skill: question.skill,
    type: question.type,
    choices: play.choices ?? [],
    starter: problem?.starter ?? '',
    fnName: problem?.fn ?? '',
    problemId: problem?.id,
    rubric: (WRITTEN_RUBRICS[id] ?? []).join('\n'),
    languages: question.languages,
    tests,
    answerIndex: MCQ_ANSWERS[id] ?? null,
    authored: false,
  }
}

function fromRow(row: QuestionRecord, tests: QuestionTest[]): ResolvedQuestion {
  const choices = Array.isArray(row.choices) ? (row.choices.filter((c): c is string => typeof c === 'string')) : []
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    titleFr: row.title_fr || row.title,
    titleAr: row.title_ar || row.title,
    summary: row.summary,
    summaryFr: row.summary_fr || row.summary,
    summaryAr: row.summary_ar || row.summary,
    prompt: row.prompt || row.summary,
    promptFr: row.prompt_fr || row.prompt || row.summary,
    promptAr: row.prompt_ar || row.prompt || row.summary,
    minutes: row.minutes,
    difficulty: row.difficulty,
    skill: row.skill,
    type: row.type,
    choices,
    starter: row.starter,
    fnName: row.fn_name,
    problemId: undefined,
    rubric: row.rubric,
    languages: row.languages ?? [],
    tests,
    answerIndex: row.answer_index,
    authored: true,
  }
}

export async function getQuestion(env: SupabaseEnv, id: string): Promise<ResolvedQuestion | null> {
  if (BUILT_IN_IDS.has(id)) return builtIn(id)
  const db = admin(env)
  if (!db) return null
  const { data } = await db.from('questions').select('*').eq('id', id).maybeSingle()
  if (!data) return null
  const { data: testRows } = await db.from('question_tests').select('*').eq('question_id', id).order('position', { ascending: true })
  const tests: QuestionTest[] = ((testRows ?? []) as Record<string, unknown>[]).map((t) => ({
    id: String(t.id),
    label: String(t.label),
    args: Array.isArray(t.args) ? (t.args as unknown[]) : [],
    expected: t.expected,
    hidden: t.hidden === true,
  }))
  return fromRow(data as QuestionRecord, tests)
}

/** The browser only ever sees this: no hidden tests, no key, no rubric. */
export function publicQuestion(q: ResolvedQuestion) {
  return {
    id: q.id,
    kind: q.kind,
    title: q.title,
    titleFr: q.titleFr,
    titleAr: q.titleAr,
    summary: q.summary,
    summaryFr: q.summaryFr,
    summaryAr: q.summaryAr,
    prompt: q.prompt,
    promptFr: q.promptFr,
    promptAr: q.promptAr,
    minutes: q.minutes,
    difficulty: q.difficulty,
    skill: q.skill,
    type: q.type,
    choices: q.choices,
    starter: q.starter,
    fnName: q.fnName,
    problemId: q.problemId,
    rubric: q.rubric,
    languages: q.languages,
    tests: q.tests.map((t) =>
      t.hidden ? { id: t.id, label: t.label, hidden: true } : { id: t.id, label: t.label, args: t.args, expected: t.expected, hidden: false },
    ),
  }
}

export type ScoredAttempt = { passed: string[]; total: number; score: number; flags: string[] }

export async function scoreQuestion(
  q: ResolvedQuestion,
  input: { code: string; answer?: string | number; aiTurns: number; pastes: number },
): Promise<ScoredAttempt> {
  if (q.kind === 'mcq') {
    const correct = typeof q.answerIndex === 'number' ? q.answerIndex : 0
    const choice = typeof input.answer === 'number' ? input.answer : Number(input.answer)
    const score = scoreMcq(choice, correct)
    return { passed: score === 100 ? ['mcq'] : [], total: 1, score, flags: [] }
  }

  if (q.kind === 'written') {
    // Written answers are read by a reviewer; the attempt shows as pending.
    return { passed: [], total: 1, score: 0, flags: ['manual_review'] }
  }

  const tests: RuntimeTest[] = q.tests.map((t, i) => ({
    id: t.id || `t${i}`,
    label: t.label,
    args: (t.args ?? []) as unknown[],
    expected: t.expected,
    hidden: t.hidden,
  }))
  if (!tests.length) return { passed: [], total: 0, score: 0, flags: ['no_tests'] }

  const outcome = q.problemId && !q.authored
    ? await runTests(q.problemId, input.code)
    : await runWithTests(input.code, q.fnName, tests)

  const score = scoreAttempt(outcome.passed.length, outcome.total, input.aiTurns, input.pastes)
  return { passed: outcome.passed, total: outcome.total, score, flags: [] }
}

/** Built-ins plus this organisation's authored questions, for the library. */
export async function listQuestions(env: SupabaseEnv, orgId: string | null): Promise<ResolvedQuestion[]> {
  const builtIns = QUESTIONS.map((q) => builtIn(q.id)).filter((q): q is ResolvedQuestion => !!q)
  const db = admin(env)
  if (!db || !orgId) return builtIns
  const { data } = await db.from('questions').select('*').eq('org_id', orgId).order('created_at', { ascending: false })
  const rows = (data ?? []) as QuestionRecord[]
  if (!rows.length) return builtIns
  const ids = rows.map((r) => r.id)
  const { data: testRows } = await db.from('question_tests').select('*').in('question_id', ids).order('position', { ascending: true })
  const byQuestion = new Map<string, QuestionTest[]>()
  for (const t of (testRows ?? []) as Record<string, unknown>[]) {
    const key = String(t.question_id)
    const list = byQuestion.get(key) ?? []
    list.push({
      id: String(t.id),
      label: String(t.label),
      args: Array.isArray(t.args) ? (t.args as unknown[]) : [],
      expected: t.expected,
      hidden: t.hidden === true,
    })
    byQuestion.set(key, list)
  }
  return [...rows.map((r) => fromRow(r, byQuestion.get(r.id) ?? [])), ...builtIns]
}
