import { getProblem, visibleTests } from './data'
import type { VisibleTest } from './data'

/*
  Hidden cases and their expected outputs. Imported only by the Worker, so the
  client bundle carries just their ids and labels from data.ts.
*/
const HIDDEN: Record<string, VisibleTest[]> = {
  'merge-windows': [
    { id: 'h1', label: 'Window contains others', args: [[[1, 10], [2, 3], [4, 5]]], expected: [[1, 10]] },
    { id: 'h2', label: 'Zero-length window', args: [[[3, 3]]], expected: [[3, 3]] },
  ],
  'rate-limiter': [
    { id: 'h1', label: 'Window boundary', args: [[0, 999, 1000, 1001], 2, 1000], expected: [true, true, true, false] },
    { id: 'h2', label: 'Refused requests do not count', args: [[0, 1, 2, 1000, 1001], 2, 1000], expected: [true, true, false, true, true] },
  ],
  'top-words': [
    { id: 'h1', label: 'Empty text', args: ['', 3], expected: [] },
    { id: 'h2', label: 'Fewer words than k', args: ['x y z', 5], expected: ['x', 'y', 'z'] },
    { id: 'h3', label: 'Punctuation', args: ["Wait, wait... it's fine!", 2], expected: ['wait', 'fine'] },
  ],
}

/**
  Correct option per multiple-choice question. Server-only, like the hidden
  tests: the browser receives the choices but never the key.
*/
export const MCQ_ANSWERS: Record<string, number> = {
  'q-big-o': 2,
  'q-security': 0,
}

/** Rubric points a reviewer scores written answers against. */
export const WRITTEN_RUBRICS: Record<string, string[]> = {
  'q-cache': ['Finds the missing eviction or the retained listener', 'Names how to confirm it', 'Describes a minimal fix'],
  'q-pr': ['Prioritises the two real bugs over style', 'Explains the race clearly', 'Comments are actionable and kind'],
  'q-feed': ['Fan-out choice with a reason', 'Ranking and caching described', 'One estimate with units'],
  'q-agent': ['Prompts are specific and verifiable', 'Verification runs the code', 'Names what the assistant must not do'],
  'q-sql': ['Correct aggregation', 'Late rows handled explicitly', 'Readable, parameterised SQL'],
  'q-react': ['Keyboard model complete', 'ARIA roles and state correct', 'Tests named'],
  'q-flaky': ['Identifies shared state', 'Identifies the clock', 'Fix removes the source, not the symptom'],
  'q-k8s': ['Reads the right signals', 'Names the config drift', 'Safe recovery order'],
  'q-graph': ['Correct algorithm', 'Handles time windows', 'Complexity stated'],
  'q-api': ['Retries with backoff', 'Idempotency keys', 'Signature verification and outage behaviour'],
  'q-prompt': ['Spots the unsafe change', 'Explains the fix', 'Describes a verification plan'],
}

export type ScoredTest = Omit<VisibleTest, 'hidden'> & { hidden: boolean }

export function hiddenTests(problemId: string): VisibleTest[] {
  return HIDDEN[problemId] ?? []
}

/** Every case the server scores, visible ones first. */
export function allTests(problemId: string): ScoredTest[] {
  return [
    ...visibleTests(getProblem(problemId)).map((t) => ({ ...t, hidden: false })),
    ...hiddenTests(problemId).map((t) => ({ ...t, hidden: true })),
  ]
}
