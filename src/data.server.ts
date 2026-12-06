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
