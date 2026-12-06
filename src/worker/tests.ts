import baseVariant from '@jitl/quickjs-wasmfile-release-sync'
import wasmModule from './quickjs.wasm'
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import type { QuickJSWASMModule } from 'quickjs-emscripten'

import { allTests, hiddenTests } from '../data.server'
import { getProblem } from '../data'

export type TestResult = { id: string; label: string; passed: boolean; hidden: boolean; error?: string }
export type RunOutcome = { passed: string[]; total: number; results: TestResult[] }

export type RuntimeTest = { id: string; label: string; args: unknown[]; expected: unknown; hidden: boolean }

let modulePromise: Promise<QuickJSWASMModule> | null = null
function loadQuickJS() {
  if (!modulePromise) {
    // Workers block WebAssembly compilation from bytes, so the wasm is imported
    // as a compiled module by the bundler and handed to the loader directly.
    modulePromise = newQuickJSWASMModuleFromVariant(newVariant(baseVariant, { wasmModule }))
  }
  return modulePromise
}

type HarnessResult = { ok: boolean; value?: unknown; error?: string }

/**
 * Runs candidate code in an isolated QuickJS sandbox. Workers cannot eval
 * request-time code (node:vm is a stub and eval/new Function are blocked), so
 * untrusted submissions are executed inside WASM with CPU and memory limits.
 */
export async function runWithTests(code: string, fnName: string, tests: RuntimeTest[]): Promise<RunOutcome> {
  const fail = (error: string): RunOutcome => ({
    passed: [],
    total: tests.length,
    results: tests.map((t) => ({ id: t.id, label: t.label, passed: false, hidden: t.hidden, error })),
  })

  let qjs: QuickJSWASMModule
  try {
    qjs = await loadQuickJS()
  } catch (e) {
    return fail(`Test sandbox unavailable: ${String(e)}`)
  }

  const ctx = qjs.newContext()
  try {
    ctx.runtime.setMemoryLimit(64 * 1024 * 1024)
    ctx.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 2000))

    const bootstrap = `${code}
;globalThis.__run = function (json) {
  try {
    var out = ${fnName}.apply(null, JSON.parse(json));
    return JSON.stringify({ ok: true, value: out === undefined ? null : out });
  } catch (e) {
    return JSON.stringify({ ok: false, error: String((e && e.message) || e) });
  }
};`
    const boot = ctx.evalCode(bootstrap, 'submission.js')
    if (boot.error) {
      const message = describeError(ctx, boot.error)
      boot.error.dispose()
      return fail(`Could not load function: ${message}`)
    }
    boot.value.dispose()

    const results: TestResult[] = tests.map((t) => {
      ctx.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1000))
      let handle
      try {
        handle = ctx.evalCode(`__run(${JSON.stringify(JSON.stringify(t.args))})`, 'test.js')
      } catch (e) {
        return { id: t.id, label: t.label, passed: false, hidden: t.hidden, error: String(e) }
      }
      if (handle.error) {
        const message = describeError(ctx, handle.error)
        handle.error.dispose()
        return { id: t.id, label: t.label, passed: false, hidden: t.hidden, error: message }
      }
      const raw = ctx.getString(handle.value)
      handle.value.dispose()
      let parsed: HarnessResult
      try {
        parsed = JSON.parse(raw) as HarnessResult
      } catch {
        return { id: t.id, label: t.label, passed: false, hidden: t.hidden, error: 'Invalid result' }
      }
      if (!parsed.ok) return { id: t.id, label: t.label, passed: false, hidden: t.hidden, error: parsed.error }
      const passed = deepEqual(parsed.value, t.expected)
      return { id: t.id, label: t.label, passed, hidden: t.hidden }
    })

    return { passed: results.filter((r) => r.passed).map((r) => r.id), total: tests.length, results }
  } finally {
    ctx.dispose()
  }
}

/** Built-in coding challenge: every visible and hidden case from data. */
export function runTests(problemId: string, code: string): Promise<RunOutcome> {
  const problem = getProblem(problemId)
  const tests: RuntimeTest[] = [
    ...allTests(problemId).map((t) => ({ id: t.id, label: t.label, args: t.args, expected: t.expected, hidden: 'hidden' in t && !!t.hidden })),
  ]
  return runWithTests(code, problem.fn, tests.length ? tests : hiddenTests(problemId).map((t) => ({ ...t, hidden: true })))
}

function describeError(ctx: ReturnType<QuickJSWASMModule['newContext']>, handle: Parameters<typeof ctx.dump>[0]): string {
  try {
    const dumped = ctx.dump(handle) as { message?: string } | string | undefined
    if (dumped && typeof dumped === 'object' && typeof dumped.message === 'string') return dumped.message
    if (typeof dumped === 'string') return dumped
    return 'Execution failed'
  } catch {
    return 'Execution failed'
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((x, i) => deepEqual(x, b[i]))
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object)
    const kb = Object.keys(b as object)
    if (ka.length !== kb.length) return false
    return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  }
  return false
}
