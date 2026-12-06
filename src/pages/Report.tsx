import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, Ban, CircleCheck, CircleX, Clipboard, Clock, Eye, FlaskConical, Lock, Pause, Play, Printer, ShieldAlert, Sparkles, ThumbsUp, Trash2, UserX } from 'lucide-react'

import { Badge, statusTone } from '../components/Badge'
import { Button } from '../components/Button'
import { Card, CardHeader } from '../components/Card'
import { CodeEditor } from '../components/CodeEditor'
import { Container } from '../components/Container'
import { MiniSelect, Textarea } from '../components/Field'
import { Avatar, EmptyState, Notice } from '../components/Misc'
import { Meter, ScoreRing } from '../components/Score'
import { useToast } from '../components/Toast'
import { getProblem } from '../data'
import { ApiError, anonymiseAttempt, deleteAttempt, fetchReport } from '../lib/api'
import { useAuth } from '../lib/auth'
import { cx } from '../lib/cx'
import { formatClock, formatDateTime, plural } from '../lib/format'
import { Link, useLocation } from '../lib/router'
import { sampleReports, toReport } from '../lib/store'
import type { Report as ReportRow } from '../lib/store'
import { useReducedMotion } from '../lib/useReducedMotion'
import { NotFound } from './NotFound'

/** One builder's report. A candidate arrives with ?token=; the team uses its session. */
export function Report({ id }: { id: string }) {
  const { search } = useLocation()
  const token = new URLSearchParams(search).get('token')
  const { user } = useAuth()
  const toast = useToast()
  const [report, setReport] = useState<ReportRow | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let live = true
    setLoading(true)
    fetchReport(id, token)
      .then((row) => {
        if (live) setReport(toReport(row))
      })
      .catch((err: unknown) => {
        const sample = sampleReports().find((r) => r.id === id)
        if (live) {
          if (sample) setReport(sample)
          else setError(err instanceof ApiError ? err.message : 'Could not load that report.')
        }
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [id, token])

  if (loading) {
    return (
      <Container wide className="py-8" >
        <div className="grid gap-4" aria-busy="true">
          <div className="skeleton h-10 w-1/3 rounded" />
          <div className="skeleton h-64 rounded-[18px]" />
        </div>
      </Container>
    )
  }
  if (error) {
    return (
      <Container wide className="py-8">
        <EmptyState icon={<Lock className="size-5" />} title="This report is private" body={error} action={<Link href="/login" className="text-brand-text hover:underline">Sign in to the workspace</Link>} />
      </Container>
    )
  }
  if (!report) return <NotFound />

  const p = getProblem(report.problemId)
  const isOwner = user?.role === 'owner' && !report.sample
  const pending = report.score === null
  const done = report.score !== null || report.kind === 'written'

  const decide = async (status: 'Advanced' | 'Rejected' | 'Completed') => {
    try {
      await (await import('../lib/api')).setReviewApi(report.id, { status })
      setReport({ ...report, status })
      toast(status === 'Completed' ? 'Decision cleared.' : `${report.name.split(' ')[0]} marked ${status.toLowerCase()}.`)
    } catch {
      toast('Could not save that decision.')
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast('Report link copied.')
    } catch {
      toast('Copy is blocked here. The link is in the address bar.')
    }
  }

  return (
    <Container wide className="py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/reports" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg text-[14px] text-muted hover:text-fg">
          <ArrowLeft aria-hidden className="size-4" /> All reports
        </Link>
        {report.sample && <Badge>Sample report, demo data</Badge>}
        {token && <Badge tone="info">Private candidate link</Badge>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <span style={{ viewTransitionName: `avatar-${report.id.replace(/[^a-z0-9]/gi, '')}` }} className="inline-flex">
          <Avatar name={report.name} size={56} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-3 text-[30px] leading-tight font-normal tracking-[-0.025em]">
            {report.name}
            <Badge tone={statusTone[report.status]} dot>{report.status}</Badge>
            {report.sample && <Badge>Sample</Badge>}
          </h1>
          <p className="mt-1 text-[14.5px] text-muted">
            {report.role}
            {report.assessmentName ? ` · ${report.assessmentName}` : ''}
            {report.submittedAt ? ` · submitted ${formatDateTime(report.submittedAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="ghost" icon={<Clipboard className="size-4" />} onClick={copy}>Copy link</Button>
          <Button variant="ghost" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / PDF</Button>
          {done && report.status !== 'Rejected' && (
            <Button variant="secondary" icon={<Ban className="size-4" />} onClick={() => void decide('Rejected')}>Reject</Button>
          )}
          {done && report.status !== 'Advanced' && (
            <Button icon={<ThumbsUp className="size-4" />} onClick={() => void decide('Advanced')}>Advance</Button>
          )}
          {isOwner && (
            <>
              <Button
                variant="ghost"
                icon={<UserX className="size-4" />}
                onClick={async () => {
                  if (!confirm('Remove the candidate name, email, code and assistant log from this report?')) return
                  try {
                    await anonymiseAttempt(report.id)
                    toast('Report anonymised.')
                    setReport({ ...report, name: 'Removed candidate', email: '', code: '', aiLog: [], snapshots: [{ t: 0, code: '' }], flags: ['anonymised'] })
                  } catch {
                    toast('Could not anonymise that report.')
                  }
                }}
              >
                Anonymise
              </Button>
              <Button
                variant="danger"
                icon={<Trash2 className="size-4" />}
                onClick={async () => {
                  if (!confirm(`Delete ${report.name}'s report permanently?`)) return
                  try {
                    await deleteAttempt(report.id)
                    toast('Report deleted.')
                    window.location.assign('/reports')
                  } catch {
                    toast('Could not delete that report.')
                  }
                }}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      </div>

      {report.flags.length > 0 && !report.sample && (
        <Notice className="mt-5 print:hidden">
          <span className="inline-flex flex-wrap items-center gap-2">
            <ShieldAlert className="size-4" aria-hidden /> Flags:
            {report.flags.map((flag) => <Badge key={flag} tone="amber">{flag.replace(/_/g, ' ')}</Badge>)}
          </span>
        </Notice>
      )}

      {pending && report.kind === 'written' ? (
        <Card className="mt-8 p-6">
          <CardHeader title="Awaiting review" sub="This written answer is scored by a reviewer against the rubric" />
          <pre className="mt-4 max-h-[520px] overflow-auto rounded-[14px] bg-surface-2 p-5 text-[14.5px] leading-relaxed whitespace-pre-wrap ring-1 ring-inset ring-line">{String(report.answer ?? '')}</pre>
          <RubricScore id={report.id} onScored={(score) => setReport({ ...report, score, skills: [{ name: 'Written answer', score }] })} />
        </Card>
      ) : (
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <div className="grid content-start gap-5">
            <Card className="p-6">
              <div className="flex items-center gap-6">
                <ScoreRing score={report.score ?? 0} size={128} />
                <dl className="grid gap-3 text-[14px]">
                  <Fact icon={<Clock className="size-4" />} label="Time used" value={`${report.durationMin} of ${p.minutes} min`} />
                  <Fact icon={<FlaskConical className="size-4" />} label="Cases" value={`${report.passed.length} of ${report.total} passed`} />
                  <Fact icon={<Sparkles className="size-4" />} label="Assistant" value={plural(report.aiPrompts, 'prompt')} />
                </dl>
              </div>
              <div className="mt-6 grid gap-4">
                {report.skills.map((s) => <Meter key={s.name} label={s.name} value={s.score} />)}
              </div>
            </Card>

            {report.kind === 'coding' ? (
              <Card className="p-6">
                <CardHeader title="Tests" sub="Hidden cases were never shown to the builder" />
                <ul className="mt-4 grid gap-2">
                  {p.tests.map((t) => {
                    const ok = report.passed.includes(t.id)
                    return (
                      <li key={t.id} className="flex items-center gap-2.5 text-[14px]">
                        {ok ? <CircleCheck aria-hidden className="size-4 text-brand-text" /> : <CircleX aria-hidden className="size-4 text-danger" />}
                        <span className="sr-only">{ok ? 'Passed' : 'Failed'}</span>
                        <span className="flex-1">{t.label}</span>
                        {t.hidden && <span className="inline-flex items-center gap-1 text-[12.5px] text-faint"><Lock aria-hidden className="size-3" /> Hidden</span>}
                      </li>
                    )
                  })}
                </ul>
              </Card>
            ) : (
              <Card className="p-6">
                <CardHeader title={report.kind === 'mcq' ? 'Multiple choice' : 'Written answer'} sub="Scored on the server" />
                <p className="mt-4 text-[14.5px] leading-relaxed whitespace-pre-wrap text-muted">{report.kind === 'mcq' ? `Selected option ${Number(report.answer) + 1}.` : String(report.answer ?? '')}</p>
              </Card>
            )}

            <Integrity report={report} />
          </div>

          <div className="grid min-w-0 content-start gap-5">
            {report.kind === 'coding' && <Playback report={report} />}
            <Card className="p-6">
              <CardHeader title="Working with AI" sub={report.aiSummary} />
              {report.aiLog.length > 0 ? (
                <ol className="mt-4 grid gap-3">
                  {report.aiLog.map((t, i) => (
                    <li key={i} className="rounded-[14px] bg-surface-2 p-4 ring-1 ring-inset ring-line">
                      <p className="text-[14.5px] text-fg"><span className="mr-2 text-faint">Asked</span>{t.q}</p>
                      <p className="mt-2 text-[14px] leading-relaxed text-muted"><span className="mr-2 text-brand-text">Reply</span>{t.a}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-4 text-[14px] text-faint">
                  {report.sample ? 'Sample reports do not include a prompt log.' : 'No prompts in this attempt.'}
                </p>
              )}
            </Card>
            <Notes report={report} onNotes={(notes) => setReport({ ...report, notes })} />
          </div>
        </div>
      )}
    </Container>
  )
}

function RubricScore({ id, onScored }: { id: string; onScored: (score: number) => void }) {
  const [score, setScore] = useState('70')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  return (
    <div className="mt-5 grid gap-3 border-t pt-5 sm:grid-cols-[140px_minmax(0,1fr)_auto] sm:items-end">
      <label className="grid gap-1.5">
        <span className="text-[13.5px] text-muted">Score out of 100</span>
        <input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} className="h-10 rounded-[10px] bg-surface-2 px-3 text-[14px] ring-1 ring-inset ring-line-strong" />
      </label>
      <Textarea label="Reviewer notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was strong, what was missing" />
      <Button
        loading={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await (await import('../lib/api')).setReviewApi(id, { score: Number(score), notes, status: 'Completed' })
            onScored(Number(score))
            toast('Score saved.')
          } catch {
            toast('Could not save that score.')
          } finally {
            setBusy(false)
          }
        }}
      >
        Save score
      </Button>
    </div>
  )
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className="text-faint">{icon}</span>
      <dt className="sr-only">{label}</dt>
      <dd className="text-fg">{value}</dd>
    </div>
  )
}

function Integrity({ report }: { report: ReportRow }) {
  const { pastes, pastedChars, tabSwitches } = report.integrity
  const flagged = pastedChars > 200 || tabSwitches > 3 || report.flags.includes('duration_mismatch')
  return (
    <Card className="p-6">
      <CardHeader title="Integrity signals" sub="Browser signals are self-reported; timing and flags come from the server" action={flagged ? <Badge tone="amber">Review</Badge> : <Badge tone="brand">Clear</Badge>} />
      <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
        {[
          { label: 'Pastes', value: pastes },
          { label: 'Pasted chars', value: pastedChars },
          { label: 'Tab switches', value: tabSwitches },
        ].map((s) => (
          <div key={s.label} className="rounded-[12px] bg-surface-2 px-2 py-3 ring-1 ring-inset ring-line">
            <dd className="text-[22px] tabular-nums">{s.value}</dd>
            <dt className="text-[12.5px] text-muted">{s.label}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[12.5px] text-faint">
        Self-reported by the browser: they are a prompt for a conversation, never an automatic verdict. Server duration and rule checks appear as flags above.
      </p>
    </Card>
  )
}

function Playback({ report }: { report: ReportRow }) {
  const reduce = useReducedMotion()
  const frames = report.snapshots.length ? report.snapshots : [{ t: 0, code: report.code }]
  const [i, setI] = useState(frames.length - 1)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  useEffect(() => {
    if (!playing) return
    if (i >= frames.length - 1) {
      setPlaying(false)
      return
    }
    const id = window.setTimeout(() => setI((x) => x + 1), reduce ? 0 : 700 / speed)
    return () => window.clearTimeout(id)
  }, [playing, i, frames.length, speed, reduce])
  const frame = frames[Math.min(i, frames.length - 1)]!
  const total = frames[frames.length - 1]!.t
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <h2 className="text-[17px] font-medium">Code playback</h2>
        <span className="text-[13.5px] text-muted">{plural(frames.length, 'snapshot')}</span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[13.5px] text-muted"><Eye aria-hidden className="size-4" /> Read only</span>
      </div>
      <CodeEditor label={`${report.name}'s code at ${formatClock(frame.t)}`} value={frame.code} readOnly className="h-[380px] border-y border-white/7" minLines={16} />
      <div className="flex flex-wrap items-center gap-3 px-5 py-4 print:hidden">
        <Button
          variant="secondary"
          size="sm"
          icon={playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          onClick={() => {
            if (!playing && i >= frames.length - 1) setI(0)
            setPlaying((p) => !p)
          }}
          disabled={frames.length < 2}
        >
          {playing ? 'Pause' : 'Play'}
        </Button>
        <label className="flex min-w-[180px] flex-1 items-center gap-3">
          <span className="sr-only">Playback position</span>
          <input type="range" min={0} max={frames.length - 1} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)) }} aria-valuetext={`${formatClock(frame.t)} of ${formatClock(total)}`} className={cx('h-10 w-full cursor-pointer accent-[#1fdc8a]')} />
        </label>
        <span className="font-mono text-[13px] text-muted tabular-nums">{formatClock(frame.t)} / {formatClock(total)}</span>
        <MiniSelect label="Playback speed" value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value))}>
          <option value="1">1×</option>
          <option value="2">2×</option>
          <option value="4">4×</option>
        </MiniSelect>
      </div>
    </Card>
  )
}

function Notes({ report, onNotes }: { report: ReportRow; onNotes: (notes: string) => void }) {
  const toast = useToast()
  const [text, setText] = useState(report.notes)
  const [error, setError] = useState('')
  useEffect(() => setText(report.notes), [report.id, report.notes])
  const dirty = text !== report.notes
  return (
    <Card className="p-6 print:hidden">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (text.length > 5000) return setError('Keep notes under 5,000 characters.')
          setError('')
          try {
            await (await import('../lib/api')).setReviewApi(report.id, { notes: text.trim() })
            onNotes(text.trim())
            toast('Note saved.')
          } catch {
            toast('Could not save that note.')
          }
        }}
        className="grid gap-3"
      >
        <Textarea label="Review notes" value={text} onChange={(e) => setText(e.target.value)} placeholder="What should this builder work on next?" error={error} hint="Visible to everyone who reviews this workspace." />
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" disabled={!dirty}>Save note</Button>
        </div>
      </form>
    </Card>
  )
}
