import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowLeft, Check, Clock, Lock, Play, RotateCcw, Send, Sparkles } from 'lucide-react'

import { AiPanel } from '../components/AiPanel'
import { Badge, difficultyTone } from '../components/Badge'
import { Button, ButtonLink } from '../components/Button'
import { Card } from '../components/Card'
import { CodeEditor } from '../components/CodeEditor'
import { Checkbox, Input, Textarea } from '../components/Field'
import { LogoMark } from '../components/Logo'
import { Kbd, Notice } from '../components/Misc'
import { Modal } from '../components/Modal'
import { Tabs, tabPanelProps } from '../components/Tabs'
import { ConsoleOutput, TestResults } from '../components/TestResults'
import { useToast } from '../components/Toast'
import { ASSISTANT, DEMO } from '../content'
import { getProblem, PROBLEMS, visibleTests } from '../data'
import type { Problem } from '../data'
import { ApiError, askAssistant, openInviteCall, submitAttempt } from '../lib/api'
import type { OpenInviteResponse, QuestionRow } from '../lib/api'
import { cx } from '../lib/cx'
import { formatClock } from '../lib/format'
import { Link, navigate, useLocation } from '../lib/router'
import { runTests } from '../lib/runner'
import type { RunResult } from '../lib/runner'
import { readStore, useStored, writeStore } from '../lib/storage'
import type { AiTurn, Snapshot } from '../lib/store'
import { CONSENT_VERSION, validateCandidate } from '../shared/validate'
import type { AttemptKind, Errors } from '../shared/validate'

/*
  The builder experience. Without an invitation it is the sample coding
  challenge. With /demo?invite=… the Worker decides the questions, the time
  limit and whether the assistant is allowed; the session clock starts on the
  server, not in this browser.
*/

type Session = {
  problemId: string
  startedAt: number
  ai: AiTurn[]
  pastes: number
  pastedChars: number
  tabSwitches: number
  runs: number
  snapshots: Snapshot[]
}

type InviteSession = {
  token: string
  startedAt: number
  name: string
  email: string
  assessment: OpenInviteResponse['assessment']
  question: QuestionRow
}

export function Demo() {
  const { search } = useLocation()
  const token = new URLSearchParams(search).get('invite') ?? ''
  const [invite, setInvite] = useState<OpenInviteResponse | null>(null)
  const [inviteError, setInviteError] = useState('')
  const [loadingInvite, setLoadingInvite] = useState(!!token)
  const [inviteSession, setInviteSession] = useStored<InviteSession | null>('demo:invite', null)

  useEffect(() => {
    if (!token || (inviteSession && inviteSession.token === token)) return
    let live = true
    setLoadingInvite(true)
    openInviteCall(token, false)
      .then((result) => {
        if (live) setInvite(result)
      })
      .catch((error: unknown) => {
        if (live) setInviteError(error instanceof ApiError ? error.message : 'That invitation could not be opened.')
      })
      .finally(() => {
        if (live) setLoadingInvite(false)
      })
    return () => {
      live = false
    }
  }, [token, inviteSession])

  if (inviteSession && (!token || inviteSession.token === token)) {
    return (
      <InviteWorkspace
        session={inviteSession}
        onEnd={() => {
          setInviteSession(null)
          navigate('/')
        }}
      />
    )
  }

  if (token) {
    return (
      <InviteIntro
        token={token}
        invite={invite}
        error={inviteError}
        loading={loadingInvite}
        onStart={(session) => setInviteSession(session)}
      />
    )
  }

  return <SampleIntro />
}

function Frame({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-white/7 bg-bg/90 px-3 backdrop-blur-xl sm:px-4">
        <Link href="/" aria-label="ZAW'IA home" className="grid size-10 place-items-center rounded-lg">
          <LogoMark />
        </Link>
        {right}
      </header>
      <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
        {children}
      </main>
    </div>
  )
}

function InviteIntro({ invite, error, loading, token, onStart }: { invite: OpenInviteResponse | null; error: string; loading: boolean; token: string; onStart: (session: InviteSession) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState(invite?.invite.email ?? '')
  const [consent, setConsent] = useState(false)
  const [questionId, setQuestionId] = useState(invite?.questions[0]?.id ?? '')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [openError, setOpenError] = useState('')

  useEffect(() => {
    if (invite && !email) setEmail(invite.invite.email)
    if (invite && !questionId) setQuestionId(invite.questions[0]?.id ?? '')
  }, [invite, email, questionId])

  if (loading) {
    return (
      <Frame right={<ButtonLink href="/" variant="ghost" size="sm" className="ml-auto">Back to site</ButtonLink>}>
        <div className="mx-auto grid w-full max-w-[560px] gap-4 px-4 py-20" aria-busy="true">
          <div className="skeleton h-8 w-2/3 rounded" />
          <div className="skeleton h-40 rounded-[18px]" />
        </div>
      </Frame>
    )
  }

  if (error || !invite) {
    return (
      <Frame right={<ButtonLink href="/" variant="ghost" size="sm" className="ml-auto">Back to site</ButtonLink>}>
        <div className="mx-auto w-full max-w-[560px] px-4 py-20">
          <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">This invitation cannot be opened</h1>
          <Notice tone="error" className="mt-5">{error || 'The link is missing something.'}</Notice>
          <p className="mt-4 text-[15px] text-muted">Ask the organiser to resend it. Invitations expire after 14 days and a new link replaces the old one.</p>
        </div>
      </Frame>
    )
  }

  const question = invite.questions.find((q) => q.id === questionId) ?? invite.questions[0]
  const minutes = invite.assessment.minutes

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!question) return setOpenError('This assessment has no questions yet. Ask the organiser.')
    const parsed = validateCandidate({ name, email, consent })
    setErrors(parsed.ok ? {} : parsed.errors)
    if (!parsed.ok) return
    setBusy(true)
    setOpenError('')
    try {
      const opened = await openInviteCall(token, true)
      const startedAt = opened.invite.startedAt ? new Date(opened.invite.startedAt).getTime() : Date.now()
      const chosen = opened.questions.find((q) => q.id === question.id) ?? opened.questions[0]
      if (!chosen) throw new ApiError('This assessment has no questions yet.')
      onStart({ token, startedAt, name: parsed.value.name, email: parsed.value.email, assessment: opened.assessment, question: chosen })
    } catch (err) {
      setOpenError(err instanceof ApiError ? err.message : 'Could not start the challenge.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Frame right={<ButtonLink href="/" variant="ghost" size="sm" className="ml-auto" icon={<ArrowLeft className="size-4" />}>Back to site</ButtonLink>}>
      <div className="relative isolate flex-1">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,#0c302c,transparent_75%)]" />
        <div className="mx-auto grid max-w-[1100px] gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_460px] lg:py-20">
          <div>
            <p className="text-[14px] font-medium text-brand-text">Your invitation</p>
            <h1 className="mt-3 text-balance text-[36px] leading-[1.06] font-normal tracking-[-0.03em] text-stage sm:text-[50px]">{invite.assessment.name}</h1>
            <p className="mt-4 max-w-[540px] text-[17px] leading-relaxed text-muted">
              {invite.assessment.role ? `${invite.assessment.role}. ` : ''}
              {minutes} minutes, {invite.questions.length} {invite.questions.length === 1 ? 'question' : 'questions'}. The timer starts when you press start and is measured by the server.
            </p>
            <ul className="mt-8 grid gap-3 text-[15.5px]">
              <li className="flex items-start gap-3"><Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden /> Your name, code and assistant prompts appear in the report the team reads.</li>
              <li className="flex items-start gap-3"><Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden /> Hidden cases run on the server at submit; visible cases run in this tab.</li>
              <li className="flex items-start gap-3"><Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden /> The assistant is {invite.assessment.aiAllowed ? 'available and logged' : 'turned off for this assessment'}.</li>
              <li className="flex items-start gap-3"><Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden /> One submission per invitation. Your link stops working after that.</li>
            </ul>
            <div className="mt-8 grid gap-2">
              {invite.questions.map((q) => (
                <div key={q.id} className={cx('rounded-[14px] px-4 py-3 ring-1 ring-inset', q.id === question?.id ? 'bg-brand/8 ring-brand/40' : 'ring-line')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={difficultyTone[q.difficulty as keyof typeof difficultyTone] ?? 'neutral'}>{q.difficulty}</Badge>
                    <Badge>{q.kind === 'coding' ? 'Coding' : q.kind === 'mcq' ? 'Multiple choice' : 'Written answer'}</Badge>
                    <span className="text-[13px] text-muted">{q.minutes} min</span>
                  </div>
                  <p className="mt-1.5 text-[15px]">{q.title}</p>
                </div>
              ))}
            </div>
          </div>
          <Card className="p-6 sm:p-7">
            <form onSubmit={start} noValidate className="grid gap-5">
              {invite.questions.length > 1 && (
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-[14px] font-medium">Start with</legend>
                  {invite.questions.map((q) => (
                    <label key={q.id} className="flex cursor-pointer items-center gap-3 rounded-[12px] px-3 py-2.5 ring-1 ring-inset ring-line-strong has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-text">
                      <input type="radio" name="question" value={q.id} checked={q.id === question?.id} onChange={() => setQuestionId(q.id)} className="sr-only" />
                      <span className={cx('round size-4 shrink-0 rounded-full ring-1 ring-inset', q.id === question?.id ? 'bg-brand ring-brand' : 'ring-white/30')} aria-hidden />
                      <span className="min-w-0 flex-1 text-[14.5px]">{q.title}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <Input label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
              <Input label="Email" type="email" autoComplete="email" value={email} readOnly hint="Your invitation is bound to this address." />
              <Checkbox label={DEMO.intro.consent} checked={consent} onChange={setConsent} error={errors.consent} />
              {openError && <Notice tone="error">{openError}</Notice>}
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!question}>
                Start the {minutes}-minute challenge
              </Button>
              <p className="text-[12.5px] text-muted">Consent is recorded with your submission. The timer cannot be paused.</p>
            </form>
          </Card>
        </div>
      </div>
    </Frame>
  )
}

function SampleIntro() {
  const [candidate, setCandidate] = useStored<{ name: string; email: string } | null>('demo:candidate', null)
  const [session, setSession] = useStored<Session | null>('demo:session', null)
  if (session && candidate) {
    return <Workspace session={session} setSession={setSession} candidate={candidate} />
  }
  return (
    <Intro
      initial={candidate}
      onStart={(c, problemId) => {
        setCandidate(c)
        setSession({ problemId, startedAt: Date.now(), ai: [], pastes: 0, pastedChars: 0, tabSwitches: 0, runs: 0, snapshots: [] })
      }}
    />
  )
}

function Intro({ initial, onStart }: { initial: { name: string; email: string } | null; onStart: (c: { name: string; email: string }, problemId: string) => void }) {
  const { search } = useLocation()
  const fromUrl = new URLSearchParams(search).get('problem')
  const [problemId, setProblemId] = useState(PROBLEMS.some((p) => p.id === fromUrl) ? fromUrl! : PROBLEMS[0]!.id)
  const [name, setName] = useState(initial?.name ?? '')
  const [email, setEmail] = useState(initial?.email ?? '')
  const [consent, setConsent] = useState(false)
  const [errors, setErrors] = useState<Errors>({})

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = validateCandidate({ name, email, consent })
    setErrors(v.ok ? {} : v.errors)
    if (v.ok) onStart(v.value, problemId)
  }

  return (
    <Frame right={<ButtonLink href="/" variant="ghost" size="sm" className="ml-auto" icon={<ArrowLeft className="size-4" />}>Back to site</ButtonLink>}>
      <div className="relative isolate flex-1">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_60%_at_50%_0%,#0c302c,transparent_75%)]" />
        <div className="mx-auto grid max-w-[1100px] gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_440px] lg:py-20">
          <div>
            <p className="text-[14px] font-medium text-brand-text">{DEMO.intro.eyebrow}</p>
            <h1 className="mt-3 text-balance text-[36px] leading-[1.06] font-normal tracking-[-0.03em] text-stage sm:text-[50px]">{DEMO.intro.title}</h1>
            <p className="mt-4 max-w-[540px] text-[17px] leading-relaxed text-muted">{DEMO.intro.sub}</p>
            <ul className="mt-8 grid gap-3">
              {DEMO.intro.rules.map((r) => (
                <li key={r} className="flex items-start gap-3 text-[15.5px]">
                  <span className="round mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand/15 text-brand-text">
                    <Check aria-hidden className="size-3" strokeWidth={3} />
                  </span>
                  {r}
                </li>
              ))}
            </ul>
          </div>
          <Card className="p-6 sm:p-7">
            <form onSubmit={submit} noValidate className="grid gap-5">
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-[14px] font-medium">Choose a challenge</legend>
                {PROBLEMS.map((p) => (
                  <label key={p.id} className={cx('flex cursor-pointer items-center gap-3 rounded-[14px] px-4 py-3 ring-1 ring-inset transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-text', problemId === p.id ? 'bg-brand/8 ring-brand/50' : 'ring-line-strong hover:bg-white/4')}>
                    <input type="radio" name="problem" value={p.id} checked={problemId === p.id} onChange={() => setProblemId(p.id)} className="sr-only" />
                    <span aria-hidden className={cx('round grid size-4.5 shrink-0 place-items-center rounded-full ring-1 ring-inset', problemId === p.id ? 'ring-brand' : 'ring-white/30')}>
                      {problemId === p.id && <span className="round size-2.5 rounded-full bg-brand" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] text-fg">{p.title}</span>
                      <span className="block text-[13px] text-muted">{p.minutes} minutes, {p.skill.toLowerCase()}</span>
                    </span>
                    <Badge tone={difficultyTone[p.difficulty]}>{p.difficulty}</Badge>
                  </label>
                ))}
              </fieldset>
              <Input label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} error={errors.name} />
              <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} hint="Only used to label your sample report." />
              <Checkbox label={DEMO.intro.consent} checked={consent} onChange={setConsent} error={errors.consent} />
              <Button type="submit" size="lg" className="w-full">
                {DEMO.intro.start}
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </Frame>
  )
}

/* -------------------------------------------------------------------------- */
/* Invite workspace                                                            */
/* -------------------------------------------------------------------------- */

function InviteWorkspace({ session, onEnd }: { session: InviteSession; onEnd: () => void }) {
  const { question, assessment } = session
  const [code, setCode] = useStored(`demo:code:${question.id}`, question.starter)
  const [answer, setAnswer] = useState<string | number>(question.kind === 'mcq' ? -1 : '')
  const [run, setRun] = useState<RunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [out, setOut] = useState<'tests' | 'console'>('tests')
  const [side, setSide] = useState<'problem' | 'assistant'>('problem')
  const [confirm, setConfirm] = useState<'submit' | 'reset' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [log, setLog] = useState<AiTurn[]>([])
  const [integrity, setIntegrity] = useState({ pastes: 0, pastedChars: 0, tabSwitches: 0 })
  const [runs, setRuns] = useState(0)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const now = useNow()
  const left = assessment.minutes * 60 - (now - session.startedAt) / 1000

  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'hidden') setIntegrity((s) => ({ ...s, tabSwitches: s.tabSwitches + 1 }))
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])

  const codeRef = useRef(code)
  codeRef.current = code
  useEffect(() => {
    if (question.kind !== 'coding') return
    const id = window.setInterval(() => {
      setSnapshots((frames) => {
        const t = Math.round((Date.now() - session.startedAt) / 1000)
        const last = frames[frames.length - 1]
        if (last?.code === codeRef.current) return frames
        return [...(frames.length ? frames : [{ t: 0, code: question.starter }]), { t, code: codeRef.current }].slice(-120)
      })
    }, 4000)
    return () => window.clearInterval(id)
  }, [question.kind, question.starter, session.startedAt])

  const doRun = useCallback(async () => {
    if (running || question.kind !== 'coding') return
    setRunning(true)
    setOut('tests')
    const tests = question.tests
      .filter((t) => !t.hidden)
      .map((t) => ({ id: t.id, label: t.label, args: (t.args ?? []) as unknown[], expected: t.expected }))
    const result = await runTests(codeRef.current, question.fnName, tests)
    setRun(result)
    setRunning(false)
    setRuns((n) => n + 1)
  }, [running, question])

  const ask = useCallback(
    async (text: string) => {
      const result = await askAssistant({ token: session.token, questionId: question.id, question: text })
      return result.answer
    },
    [session.token, question.id],
  )

  const submit = async () => {
    setSubmitting(true)
    setSubmitError('')
    const durationSec = Math.round((Date.now() - session.startedAt) / 1000)
    try {
      const result = await submitAttempt({
        candidate: { name: session.name, email: session.email },
        kind: question.kind as AttemptKind,
        problemId: question.problemId ?? question.id,
        questionId: question.id,
        code: question.kind === 'coding' ? codeRef.current : '',
        answer: question.kind === 'coding' ? undefined : answer,
        durationSec,
        runs,
        ai: assessment.aiAllowed ? log : [],
        integrity,
        snapshots: question.kind === 'coding' ? [...(snapshots.length ? snapshots : [{ t: 0, code: question.starter }]), { t: durationSec, code: codeRef.current }] : [],
        inviteToken: session.token,
        consentVersion: CONSENT_VERSION,
      })
      writeStore(`demo:code:${question.id}`, undefined)
      onEnd()
      navigate(result.reportUrl)
    } catch (error) {
      setSubmitError(error instanceof ApiError ? (Object.values(error.fields)[0] ?? error.message) : 'Could not submit. Try again.')
      setSubmitting(false)
    }
  }

  const visible = run?.results.filter((r) => !r.hidden) ?? []
  const visiblePassed = visible.filter((r) => r.pass).length
  const answered = question.kind === 'mcq' ? typeof answer === 'number' && answer >= 0 : question.kind === 'written' ? String(answer).trim().length >= 40 : true

  const header = (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{question.title}</p>
        <p className="hidden truncate text-[12.5px] text-muted sm:block">{session.name} · {assessment.name}</p>
      </div>
      <span role="timer" aria-label={`Time left: ${formatClock(left)}`} className={cx('inline-flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 font-mono text-[14px] tabular-nums ring-1 ring-inset', left <= 0 ? 'bg-danger/10 text-danger ring-danger/30' : left < 300 ? 'text-amber ring-amber/30' : 'text-fg ring-line-strong')}>
        <Clock aria-hidden className="size-3.5" />
        {left <= 0 ? 'Time is up' : formatClock(left)}
      </span>
      {question.kind === 'coding' && (
        <Button variant="secondary" size="sm" onClick={doRun} loading={running} icon={<Play className="size-3.5" />} aria-keyshortcuts="Control+Enter Meta+Enter">
          <span className="hidden sm:inline">Run tests</span>
          <span className="sm:hidden">Run</span>
        </Button>
      )}
      <Button size="sm" onClick={() => setConfirm('submit')} icon={<Send className="size-3.5" />}>
        Submit
      </Button>
    </>
  )

  return (
    <Frame right={header}>
      <div className="flex min-h-0 flex-1 flex-col lg:h-[calc(100vh-56px)] lg:flex-row">
        <aside className="flex min-h-0 flex-col border-b border-white/7 lg:w-[400px] lg:shrink-0 lg:border-r lg:border-b-0" aria-label="Question and assistant">
          <div className="border-b border-white/7 p-2">
            <Tabs
              idBase="side"
              label="Side panel"
              size="sm"
              className="w-full"
              value={side}
              onChange={(v) => setSide(v as 'problem' | 'assistant')}
              items={[
                { id: 'problem', label: 'Question' },
                ...(assessment.aiAllowed ? [{ id: 'assistant', label: <span className="inline-flex items-center gap-1.5"><Sparkles aria-hidden className="size-3.5 text-brand-text" />{ASSISTANT.name}</span>, count: log.length || undefined }] : []),
              ]}
            />
          </div>
          <div {...tabPanelProps('side', side)} className="flex min-h-0 flex-1 flex-col">
            {side === 'problem' || !assessment.aiAllowed ? <Statement problem={question} minutes={assessment.minutes} /> : <AiPanel problem={fakeProblem(question)} log={log} onAsk={(t) => setLog((l) => [...l, t])} respond={ask} className="h-[460px] lg:h-auto lg:flex-1" />}
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Answer">
          {question.kind === 'coding' && (
            <>
              <div className="flex h-11 items-center gap-2 border-b border-white/7 px-3 text-[13px] text-muted">
                <span className="rounded-[8px] bg-white/6 px-2 py-1 font-mono text-[12.5px] text-fg">solution.js</span>
                <span className="hidden md:inline">JavaScript</span>
                <span className="ml-auto hidden items-center gap-1.5 xl:inline-flex">
                  <Kbd>Esc</Kbd> then <Kbd>Tab</Kbd> leaves the editor
                </span>
                <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => setConfirm('reset')}>
                  Reset code
                </Button>
              </div>
              <CodeEditor
                label={`Code editor for ${question.fnName}`}
                value={code}
                onChange={setCode}
                onPaste={(n) => setIntegrity((s) => ({ ...s, pastes: s.pastes + 1, pastedChars: s.pastedChars + n }))}
                className="h-[420px] lg:h-auto lg:min-h-0 lg:flex-1"
              />
              <div className="border-t border-white/7 lg:h-[300px] lg:shrink-0">
                <div className="flex items-center justify-between gap-3 border-b border-white/7 px-3 py-2">
                  <Tabs idBase="out" label="Output" size="sm" value={out} onChange={setOut} items={[{ id: 'tests', label: 'Tests', count: run ? visiblePassed : undefined }, { id: 'console', label: 'Console', count: run?.logs.length || undefined }]} />
                  <span className="hidden text-[12.5px] text-faint sm:inline"><Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> runs</span>
                </div>
                <div {...tabPanelProps('out', out)} className="scrollbar-thin overflow-y-auto p-3 lg:h-[calc(300px-53px)]">
                  {out === 'tests' ? <TestResults run={run} running={running} /> : <ConsoleOutput run={run} />}
                </div>
              </div>
            </>
          )}

          {question.kind === 'mcq' && (
            <div className="p-6 sm:p-8">
              <fieldset className="grid max-w-[720px] gap-3">
                <legend className="text-[17px] leading-relaxed">{question.prompt}</legend>
                {question.choices.map((choice, index) => (
                  <label key={choice} className={cx('flex cursor-pointer items-start gap-3 rounded-[14px] px-4 py-3.5 text-[15px] ring-1 ring-inset transition-colors', answer === index ? 'bg-brand/8 ring-brand/50' : 'ring-line-strong hover:bg-white/4')}>
                    <input type="radio" name="choice" checked={answer === index} onChange={() => setAnswer(index)} className="sr-only" />
                    <span aria-hidden className={cx('round mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset', answer === index ? 'ring-brand' : 'ring-white/30')}>
                      {answer === index && <span className="round size-2.5 rounded-full bg-brand" />}
                    </span>
                    <span>{choice}</span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}

          {question.kind === 'written' && (
            <div className="flex min-h-0 flex-1 flex-col p-6 sm:p-8">
              <p className="max-w-[720px] text-[16px] leading-relaxed text-muted">{question.prompt}</p>
              <label className="mt-5 flex min-h-[280px] flex-1 flex-col gap-2">
                <span className="text-[14px] font-medium">Your answer</span>
                <Textarea
                  label="Your answer"
                  value={String(answer)}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Assumptions, the decision, the trade-offs and how you would verify it."
                  className="min-h-[260px] flex-1"
                  hint="A reviewer scores this against a rubric. Write at least a paragraph."
                />
              </label>
            </div>
          )}
        </section>
      </div>

      <Modal open={confirm === 'submit'} onClose={() => !submitting && setConfirm(null)} title="Submit your answer?" description="One submission per invitation. After this the link stops working and a reviewer reads the report.">
        <ul className="mb-6 grid gap-2 text-[14px] text-muted">
          {question.kind === 'coding' && <li className="flex items-center gap-2"><Lock aria-hidden className="size-3.5" /> {question.tests.filter((t) => t.hidden).length} hidden tests will run on the server</li>}
          {question.kind === 'written' && <li className="flex items-center gap-2"><Sparkles aria-hidden className="size-3.5" /> A reviewer scores this against the rubric</li>}
          <li className="flex items-center gap-2"><Clock aria-hidden className="size-3.5" /> Time used: {formatClock(Math.round((Date.now() - session.startedAt) / 1000))} of {assessment.minutes} min</li>
        </ul>
        {submitError && <Notice tone="error" className="mb-4">{submitError}</Notice>}
        {!answered && <Notice tone="error" className="mb-4">{question.kind === 'mcq' ? 'Choose an option first.' : 'Write at least a short paragraph first.'}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)} disabled={submitting}>Keep working</Button>
          <Button onClick={submit} loading={submitting} disabled={!answered}>{submitError ? 'Try again' : 'Submit'}</Button>
        </div>
      </Modal>

      <Modal open={confirm === 'reset'} onClose={() => setConfirm(null)} title="Reset to the starter code?" description="Your current code is replaced. The report still shows the earlier snapshots.">
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              setCode(question.starter)
              setRun(null)
              setConfirm(null)
            }}
          >
            Reset code
          </Button>
        </div>
      </Modal>
    </Frame>
  )
}

/* -------------------------------------------------------------------------- */
/* Sample workspace (coding only)                                              */
/* -------------------------------------------------------------------------- */

function Workspace({ session, setSession, candidate }: { session: Session; setSession: (s: Session | null | ((p: Session | null) => Session | null)) => void; candidate: { name: string; email: string } }) {
  const problem = getProblem(session.problemId)
  const toast = useToast()
  const [code, setCode] = useStored(`demo:code:${problem.id}`, problem.starter)
  const [run, setRun] = useState<RunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [out, setOut] = useState<'tests' | 'console'>('tests')
  const [side, setSide] = useState<'problem' | 'assistant'>('problem')
  const [confirm, setConfirm] = useState<'submit' | 'reset' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const now = useNow()
  const left = problem.minutes * 60 - (now - session.startedAt) / 1000

  const patchWith = useCallback((f: (s: Session) => Partial<Session>) => setSession((s) => (s ? { ...s, ...f(s) } : s)), [setSession])

  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'hidden') patchWith((s) => ({ tabSwitches: s.tabSwitches + 1 }))
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [patchWith])

  const codeRef = useRef(code)
  codeRef.current = code
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = readStore<Session | null>('demo:session', null)
      if (!s) return
      const last = s.snapshots[s.snapshots.length - 1]
      if (last?.code === codeRef.current) return
      const snap = { t: Math.round((Date.now() - s.startedAt) / 1000), code: codeRef.current }
      writeStore('demo:session', { ...s, snapshots: [...(s.snapshots.length ? s.snapshots : [{ t: 0, code: problem.starter }]), snap].slice(-120) })
    }, 4000)
    return () => window.clearInterval(id)
  }, [problem.starter])

  const doRun = useCallback(async () => {
    if (running) return
    setRunning(true)
    setOut('tests')
    const result = await runTests(codeRef.current, problem.fn, visibleTests(problem))
    setRun(result)
    setRunning(false)
    patchWith((s) => ({ runs: s.runs + 1 }))
  }, [running, problem, patchWith])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void doRun()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [doRun])

  const submit = async () => {
    setSubmitting(true)
    setSubmitError('')
    const s = readStore<Session | null>('demo:session', null) ?? session
    const durationSec = Math.round((Date.now() - s.startedAt) / 1000)
    try {
      const result = await submitAttempt({
        candidate,
        kind: 'coding',
        problemId: problem.id,
        questionId: `q-${problem.id === 'merge-windows' ? 'merge' : problem.id === 'rate-limiter' ? 'rate' : 'words'}`,
        code: codeRef.current,
        durationSec,
        runs: s.runs,
        ai: s.ai,
        integrity: { pastes: s.pastes, pastedChars: s.pastedChars, tabSwitches: s.tabSwitches },
        snapshots: [...(s.snapshots.length ? s.snapshots : [{ t: 0, code: problem.starter }]), { t: durationSec, code: codeRef.current }],
        consentVersion: CONSENT_VERSION,
      })
      writeStore(`demo:code:${problem.id}`, undefined)
      setSession(null)
      navigate(result.reportUrl)
      toast('Submitted. Hidden tests ran on the server; this is the report your community would see.')
    } catch (error) {
      setSubmitError(error instanceof ApiError ? (Object.values(error.fields)[0] ?? error.message) : 'Something went wrong. Try again.')
      setSubmitting(false)
    }
  }

  const visible = run?.results.filter((r) => !r.hidden) ?? []
  const visiblePassed = visible.filter((r) => r.pass).length
  const onAsk = useCallback((t: AiTurn) => patchWith((s) => ({ ai: [...s.ai, t] })), [patchWith])

  const header = (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{problem.title}</p>
        <p className="hidden truncate text-[12.5px] text-muted sm:block">{candidate.name}</p>
      </div>
      <span role="timer" aria-label={`Time left: ${formatClock(left)}`} className={cx('inline-flex h-9 items-center gap-1.5 rounded-[10px] px-2.5 font-mono text-[14px] tabular-nums ring-1 ring-inset', left <= 0 ? 'bg-danger/10 text-danger ring-danger/30' : left < 300 ? 'text-amber ring-amber/30' : 'text-fg ring-line-strong')}>
        <Clock aria-hidden className="size-3.5" />
        {left <= 0 ? 'Time is up' : formatClock(left)}
      </span>
      <Button variant="secondary" size="sm" onClick={doRun} loading={running} icon={<Play className="size-3.5" />} aria-keyshortcuts="Control+Enter Meta+Enter">
        <span className="hidden sm:inline">Run tests</span>
        <span className="sm:hidden">Run</span>
      </Button>
      <Button size="sm" onClick={() => setConfirm('submit')} icon={<Send className="size-3.5" />}>Submit</Button>
    </>
  )

  return (
    <Frame right={header}>
      <div className="flex min-h-0 flex-1 flex-col lg:h-[calc(100vh-56px)] lg:flex-row">
        <aside className="flex min-h-0 flex-col border-b border-white/7 lg:w-[400px] lg:shrink-0 lg:border-r lg:border-b-0" aria-label="Problem and assistant">
          <div className="border-b border-white/7 p-2">
            <Tabs idBase="side" label="Side panel" size="sm" className="w-full" value={side} onChange={setSide} items={[{ id: 'problem', label: 'Problem' }, { id: 'assistant', label: <span className="inline-flex items-center gap-1.5"><Sparkles aria-hidden className="size-3.5 text-brand-text" />{ASSISTANT.name}</span>, count: session.ai.length || undefined }]} />
          </div>
          <div {...tabPanelProps('side', side)} className="flex min-h-0 flex-1 flex-col">
            {side === 'problem' ? <Statement problem={problem} minutes={problem.minutes} /> : <AiPanel problem={problem} log={session.ai} onAsk={onAsk} className="h-[460px] lg:h-auto lg:flex-1" />}
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Editor">
          <div className="flex h-11 items-center gap-2 border-b border-white/7 px-3 text-[13px] text-muted">
            <span className="rounded-[8px] bg-white/6 px-2 py-1 font-mono text-[12.5px] text-fg">solution.js</span>
            <span className="hidden md:inline">JavaScript</span>
            <span className="ml-auto hidden items-center gap-1.5 xl:inline-flex"><Kbd>Esc</Kbd> then <Kbd>Tab</Kbd> leaves the editor</span>
            <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => setConfirm('reset')}>Reset code</Button>
          </div>
          <CodeEditor label={`Code editor for ${problem.fn}`} value={code} onChange={setCode} onPaste={(n) => patchWith((s) => ({ pastes: s.pastes + 1, pastedChars: s.pastedChars + n }))} className="h-[420px] lg:h-auto lg:min-h-0 lg:flex-1" />
          <div className="border-t border-white/7 lg:h-[300px] lg:shrink-0">
            <div className="flex items-center justify-between gap-3 border-b border-white/7 px-3 py-2">
              <Tabs idBase="out" label="Output" size="sm" value={out} onChange={setOut} items={[{ id: 'tests', label: 'Tests', count: run ? visiblePassed : undefined }, { id: 'console', label: 'Console', count: run?.logs.length || undefined }]} />
              <span className="hidden text-[12.5px] text-faint sm:inline"><Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> runs</span>
            </div>
            <div {...tabPanelProps('out', out)} className="scrollbar-thin overflow-y-auto p-3 lg:h-[calc(300px-53px)]">
              {out === 'tests' ? <TestResults run={run} running={running} /> : <ConsoleOutput run={run} />}
            </div>
          </div>
        </section>
      </div>

      <Modal open={confirm === 'submit'} onClose={() => !submitting && setConfirm(null)} title={DEMO.submitTitle} description={run ? DEMO.submitBody(visiblePassed, visible.length) : 'You have not run the tests yet. Hidden tests run when you submit, and you cannot edit afterwards.'}>
        <ul className="mb-6 grid gap-2 text-[14px] text-muted">
          <li className="flex items-center gap-2"><Lock aria-hidden className="size-3.5" /> {problem.tests.filter((t) => t.hidden).length} hidden tests will run</li>
          <li className="flex items-center gap-2"><Sparkles aria-hidden className="size-3.5" /> {session.ai.length} assistant {session.ai.length === 1 ? 'prompt' : 'prompts'} recorded</li>
        </ul>
        {submitError && <Notice tone="error" className="mb-4">{submitError}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)} disabled={submitting}>Keep working</Button>
          <Button onClick={submit} loading={submitting}>{submitError ? 'Try again' : 'Submit solution'}</Button>
        </div>
      </Modal>
      <Modal open={confirm === 'reset'} onClose={() => setConfirm(null)} title="Reset to the starter code?" description="Your current code is replaced. The replay in the report still shows what you wrote before.">
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              setCode(problem.starter)
              setRun(null)
              setConfirm(null)
              patchWith(() => ({}))
              toast('Code reset to the starter.')
            }}
          >
            Reset code
          </Button>
        </div>
      </Modal>
    </Frame>
  )
}

function fakeProblem(q: QuestionRow): Problem {
  const problem = getProblem(q.problemId)
  return { ...problem, title: q.title, summary: q.summary, minutes: q.minutes, starter: q.starter, fn: q.fnName }
}

function Statement({ problem, minutes }: { problem: Problem | QuestionRow; minutes: number }) {
  const isQuestion = 'kind' in problem
  const question = isQuestion ? (problem as QuestionRow) : null
  const p = isQuestion ? null : (problem as Problem)
  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={difficultyTone[(question?.difficulty ?? p!.difficulty) as keyof typeof difficultyTone] ?? 'neutral'}>{question?.difficulty ?? p!.difficulty}</Badge>
        <Badge>{question?.skill ?? p!.skill}</Badge>
        <Badge>{minutes} min</Badge>
      </div>
      <h1 className="mt-4 text-[24px] leading-tight font-normal tracking-[-0.02em]">{question?.title ?? p!.title}</h1>
      {question ? (
        <>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">{question.prompt}</p>
          {question.rubric && <Notice className="mt-4">Scored by a reviewer on: {question.rubric}</Notice>}
          {question.kind === 'coding' && (
            <pre className="scrollbar-thin mt-4 overflow-x-auto rounded-[12px] bg-[#061012] p-4 font-mono text-[12.5px] leading-5 text-[#d9e6e2] ring-1 ring-inset ring-line">{question.starter}</pre>
          )}
        </>
      ) : (
        <>
          <div className="mt-3 grid gap-3 text-[15px] leading-relaxed text-muted">
            {p!.statement.map((text) => <p key={text}>{text}</p>)}
          </div>
          <h2 className="mt-6 text-[15px] font-medium">Examples</h2>
          <div className="mt-2 grid gap-2">
            {p!.examples.map((ex) => (
              <div key={ex.input} className="rounded-[12px] bg-[#061012] p-3 font-mono text-[12.5px] leading-5 ring-1 ring-inset ring-line">
                <div><span className="text-faint">Input </span><span className="text-fg">{ex.input}</span></div>
                <div><span className="text-faint">Output </span><span className="text-brand-text">{ex.output}</span></div>
                {ex.note && <div className="mt-1 font-sans text-[13px] text-muted">{ex.note}</div>}
              </div>
            ))}
          </div>
          <h2 className="mt-6 text-[15px] font-medium">Constraints</h2>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-[14px] text-muted marker:text-faint">
            {p!.constraints.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </>
      )}
    </div>
  )
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(id)
  }, [ms])
  return now
}
