import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowDown, ArrowUp, ClipboardList, Clock, Copy, Mail, Plus, RefreshCw, Send, Sparkles, Trash2, X, Ban } from 'lucide-react'

import { Badge, difficultyTone } from '../components/Badge'
import { Button, ButtonLink, IconButton } from '../components/Button'
import { Card, CardHeader } from '../components/Card'
import { Container } from '../components/Container'
import { Input, Select, Switch, Textarea } from '../components/Field'
import { EmptyState, Notice } from '../components/Misc'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { ROLES } from '../data'
import { ApiError, createAssessment, deleteAssessmentApi, fetchAssessments, fetchInvites, fetchQuestions, remindInvite, resendInvite, revokeInvite, sendInvites } from '../lib/api'
import type { AssessmentRow, InviteRow, QuestionRow } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatDate, plural } from '../lib/format'
import { EMPTY_DRAFT, useDraft } from '../lib/store'
import { validateInvites } from '../shared/validate'
import type { Errors } from '../shared/validate'

/** Assessment builder, live funnel per assessment, and the invitation manager. */
export function Assessments() {
  const [draft, setDraft] = useDraft()
  const [saved, setSaved] = useState<AssessmentRow[]>([])
  const [questions, setQuestions] = useState<QuestionRow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [errors, setErrors] = useState<Errors>({})
  const [invite, setInvite] = useState<AssessmentRow | null>(null)
  const [remove, setRemove] = useState<AssessmentRow | null>(null)
  const [busy, setBusy] = useState(false)
  const { user } = useAuth()
  const toast = useToast()

  const load = useCallback(async (next: string | null, append: boolean) => {
    setLoading(true)
    try {
      const page = await fetchAssessments(next)
      setSaved((prev) => (append ? [...prev, ...page.assessments] : page.assessments))
      setCursor(page.nextCursor)
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) toast(error.message)
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load(null, false)
    fetchQuestions().then((r) => setQuestions(r.questions)).catch(() => {})
  }, [load])

  const byId = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions])
  const picked = draft.questionIds.map((id) => byId.get(id)).filter((q): q is QuestionRow => !!q)
  const total = picked.reduce((n, q) => n + q.minutes, 0)

  const move = (i: number, by: number) =>
    setDraft((d) => {
      const ids = [...d.questionIds]
      const [x] = ids.splice(i, 1)
      ids.splice(i + by, 0, x!)
      return { ...d, questionIds: ids }
    })

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const errs: Errors = {}
    if (draft.name.trim().length < 2) errs.name = 'Name the challenge, for example “Backend challenge”.'
    if (!draft.questionIds.length) errs.questionIds = 'Add at least one question from the library.'
    if (total > draft.minutes) errs.minutes = `The questions need ${total} minutes. Raise the limit or remove one.`
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      const result = await createAssessment({ name: draft.name.trim(), role: draft.role, minutes: draft.minutes, aiAllowed: draft.aiAllowed, questionIds: draft.questionIds })
      setSaved((s) => [result.assessment, ...s])
      setDraft({ ...EMPTY_DRAFT, questionIds: [] })
      toast(`Saved ${result.assessment.name}.`)
      setInvite({ ...result.assessment, invites: result.invites } as AssessmentRow)
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fields)
        if (!Object.keys(error.fields).length) toast(error.message)
      }
    } finally {
      setBusy(false)
    }
  }

  const usage = user?.usage

  return (
    <Container wide className="py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">Assessments</h1>
          <p className="mt-1 text-[15px] text-muted">Build a challenge from the library, invite builders by email, and watch the funnel.</p>
        </div>
        {usage && (
          <div className="flex items-center gap-3 text-[13.5px] text-muted">
            <Badge tone="brand">{user?.org?.plan ?? 'starter'}</Badge>
            <span className="tabular-nums">{usage.assessments} of {usage.max_assessments} assessments</span>
            <span className="tabular-nums">{usage.seats} of {usage.max_seats} seats</span>
            <ButtonLink href="/team" variant="ghost" size="sm">Team</ButtonLink>
          </div>
        )}
      </div>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="p-6">
          <form onSubmit={save} noValidate className="grid grid-cols-[minmax(0,1fr)] gap-5">
            <CardHeader title="New assessment" sub={user?.role === 'reviewer' ? 'Reviewers can read assessments; an owner saves new ones.' : 'Your draft saves as you go'} />
            <Input label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Backend challenge, autumn" error={errors.name} />
            <div className="grid gap-5 sm:grid-cols-2">
              <Select label="Role" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
                {ROLES.map((r) => <option key={r}>{r}</option>)}
              </Select>
              <Select label="Time limit" value={String(draft.minutes)} onChange={(e) => setDraft({ ...draft, minutes: Number(e.target.value) })} error={errors.minutes}>
                {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </Select>
            </div>
            <Switch label="Allow the pair assistant" checked={draft.aiAllowed} onChange={(v) => setDraft({ ...draft, aiAllowed: v })} />

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[14px] font-medium">Questions</h3>
                <span className="text-[13px] text-muted">{plural(picked.length, 'question')}, {total} min</span>
              </div>
              {picked.length === 0 ? (
                <div className="rounded-[14px] border border-dashed border-line-strong px-4 py-6 text-center text-[14px] text-muted">No questions yet.</div>
              ) : (
                <ol className="flex flex-col gap-2">
                  {picked.map((q, i) => (
                    <li key={q.id} className="flex items-center gap-3 rounded-[14px] bg-surface-2 py-2 pr-2 pl-4 ring-1 ring-inset ring-line">
                      <span className="w-4 text-[13px] text-faint tabular-nums">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14.5px]">{q.title}</p>
                        <p className="text-[12.5px] text-muted">{q.kind === 'coding' ? 'Coding' : q.kind === 'mcq' ? 'Multiple choice' : 'Written answer'}, {q.minutes} min</p>
                      </div>
                      <Badge tone={difficultyTone[q.difficulty as keyof typeof difficultyTone] ?? 'neutral'} className="hidden sm:inline-flex">{q.difficulty}</Badge>
                      <IconButton size="sm" label={`Move ${q.title} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" /></IconButton>
                      <IconButton size="sm" label={`Move ${q.title} down`} disabled={i === picked.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" /></IconButton>
                      <IconButton size="sm" label={`Remove ${q.title}`} onClick={() => setDraft({ ...draft, questionIds: draft.questionIds.filter((x) => x !== q.id) })}><X className="size-4" /></IconButton>
                    </li>
                  ))}
                </ol>
              )}
              {errors.questionIds && <p role="alert" className="mt-2 text-[13px] text-danger">{errors.questionIds}</p>}
              <ButtonLink href="/library" variant="ghost" icon={<Plus className="size-4" />} className="mt-2 -ml-2">Add from library</ButtonLink>
            </div>
            <div className="flex justify-end gap-2 border-t pt-5">
              <Button variant="ghost" onClick={() => { setDraft({ ...EMPTY_DRAFT, questionIds: [] }); setErrors({}) }}>Clear</Button>
              <Button type="submit" loading={busy}>Save assessment</Button>
            </div>
          </form>
        </Card>

        <div className="grid gap-4">
          <h2 className="text-[17px] font-medium">Saved</h2>
          {loading ? (
            <div className="grid gap-3" aria-busy="true">{[0, 1].map((i) => <div key={i} className="skeleton h-32 rounded-[16px]" />)}</div>
          ) : saved.length === 0 ? (
            <EmptyState icon={<ClipboardList className="size-5" />} title="No saved assessments" body="Save the draft on the left and it appears here, ready to send." />
          ) : (
            saved.map((a) => (
              <Card key={a.id} className="p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[16.5px] font-medium">{a.name}</h3>
                    <p className="text-[13.5px] text-muted">{a.role}, created {formatDate(a.createdAt)}</p>
                  </div>
                  <IconButton size="sm" label={`Delete ${a.name}`} onClick={() => setRemove(a)}><Trash2 className="size-4" /></IconButton>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge>{plural(a.questionIds.length, 'question')}</Badge>
                  <Badge><Clock aria-hidden className="size-3" /> {a.minutes} min</Badge>
                  {a.aiAllowed && <Badge tone="brand"><Sparkles aria-hidden className="size-3" /> Assistant on</Badge>}
                  <Badge tone={a.invited.length ? 'info' : 'neutral'}>{plural(a.invited.length, 'invite')}</Badge>
                </div>
                {a.stats && (
                  <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
                    {[
                      ['Invited', a.stats.invited],
                      ['Started', a.stats.started],
                      ['Submitted', a.stats.submitted],
                      ['Avg', a.stats.attempts ? a.stats.avg_score : '–'],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-[10px] bg-surface-2 py-2 ring-1 ring-inset ring-line">
                        <dd className="text-[17px] tabular-nums">{value}</dd>
                        <dt className="text-[11.5px] text-muted">{label}</dt>
                      </div>
                    ))}
                  </dl>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" icon={<Mail className="size-3.5" />} onClick={() => setInvite(a)}>Invites</Button>
                  <a href={`/api/exports/assessments/${encodeURIComponent(a.id)}.csv`} download className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] text-muted ring-1 ring-inset ring-line-strong hover:text-fg">
                    <ClipboardList className="size-3.5" /> CSV
                  </a>
                </div>
              </Card>
            ))
          )}
          {cursor && <Button variant="secondary" onClick={() => void load(cursor, true)}>Load more</Button>}
        </div>
      </div>

      <InviteManager assessment={invite} onClose={() => setInvite(null)} initialLinks={(invite as AssessmentRow & { invites?: { email: string; link: string }[] })?.invites ?? []} onSent={(a, emails) => setSaved((s) => s.map((x) => (x.id === a.id ? { ...x, invited: [...new Set([...x.invited, ...emails])] } : x)))} />

      <Modal open={!!remove} onClose={() => setRemove(null)} title={`Delete ${remove?.name ?? ''}?`} description="Invitations, submissions and reviews for this assessment are removed with it. This cannot be undone.">
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRemove(null)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={async () => {
              const target = remove!
              setRemove(null)
              try {
                await deleteAssessmentApi(target.id)
                setSaved((s) => s.filter((x) => x.id !== target.id))
                toast(`Deleted ${target.name}.`)
              } catch (error) {
                toast(error instanceof ApiError ? error.message : 'Could not delete. Try again.')
              }
            }}
          >
            Delete
          </Button>
        </div>
      </Modal>
    </Container>
  )
}

function statusTone(status: string): 'brand' | 'info' | 'amber' | 'neutral' | 'danger' {
  if (status === 'submitted') return 'brand'
  if (status === 'started') return 'info'
  if (status === 'opened') return 'amber'
  return 'neutral'
}

function InviteManager({
  assessment,
  onClose,
  initialLinks,
  onSent,
}: {
  assessment: AssessmentRow | null
  onClose: () => void
  initialLinks: { email: string; link: string }[]
  onSent: (a: AssessmentRow, emails: string[]) => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [invites, setInvites] = useState<InviteRow[]>([])
  const [links, setLinks] = useState(initialLinks)
  const toast = useToast()

  const load = useCallback(async () => {
    if (!assessment) return
    try {
      const result = await fetchInvites(assessment.id)
      setInvites(result.invites)
    } catch {
      /* the list is a convenience; sending still works */
    }
  }, [assessment])

  useEffect(() => {
    if (!assessment) return
    setLinks(initialLinks)
    void load()
  }, [assessment, initialLinks, load])

  const close = () => {
    setText('')
    setError('')
    setLinks([])
    onClose()
  }

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!assessment) return
    const emails = text.split(/[\s,;]+/).filter(Boolean)
    const parsed = validateInvites({ assessment: assessment.name, emails })
    if (!parsed.ok) return setError(Object.values(parsed.errors)[0]!)
    setBusy(true)
    setError('')
    try {
      const result = await sendInvites(assessment.id, assessment.name, parsed.value.emails)
      setLinks(result.invites)
      onSent(assessment, result.emails)
      setText('')
      toast(`${plural(result.sent, 'invitation')} queued. Copy each private link below.`)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.fields)[0] ?? err.message) : 'Could not send. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const act = async (id: string, action: 'resend' | 'remind' | 'revoke') => {
    try {
      if (action === 'revoke') {
        await revokeInvite(id)
        toast('Invitation revoked. The old link stops working.')
      } else {
        const result = action === 'remind' ? await remindInvite(id) : await resendInvite(id)
        setLinks((l) => [{ email: result.email, link: result.link }, ...l.filter((x) => x.email !== result.email)])
        toast(`New link ready for ${result.email}.`)
      }
      await load()
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'That action failed.')
    }
  }

  return (
    <Modal open={!!assessment} onClose={close} title={assessment ? `Invitations for ${assessment.name}` : ''} description={assessment ? `${assessment.minutes} minutes. Each builder gets a private link; resending replaces the old one.` : undefined}>
      <div className="grid gap-4">
        <form onSubmit={send} noValidate className="grid gap-3">
          <Textarea label="Email addresses" value={text} onChange={(e) => setText(e.target.value)} placeholder={'ada@example.com\ngrace@example.com'} error={error} hint="Separate with commas or new lines, up to 25 at a time." />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>Close</Button>
            <Button type="submit" loading={busy} icon={<Send className="size-4" />}>Send invitations</Button>
          </div>
        </form>

        {!assessment ? null : invites.length === 0 ? (
          <Notice>No invitations yet. Send the first ones above.</Notice>
        ) : (
          <ul className="max-h-[320px] overflow-y-auto pr-1">
            {invites.map((invite) => (
              <li key={invite.id} className="flex flex-wrap items-center gap-2 border-b border-white/5 py-2.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px]">{invite.email}</p>
                  <p className="text-[12px] text-muted">
                    {invite.status} · expires {formatDate(invite.expires_at)}
                    {invite.reminder_count > 0 ? ` · ${plural(invite.reminder_count, 'reminder')}` : ''}
                    {invite.revoked_at ? ' · revoked' : ''}
                  </p>
                </div>
                <Badge tone={statusTone(invite.status)}>{invite.status}</Badge>
                <IconButton size="sm" label={`Resend to ${invite.email}`} onClick={() => void act(invite.id, 'resend')}><RefreshCw className="size-3.5" /></IconButton>
                <IconButton size="sm" label={`Remind ${invite.email}`} onClick={() => void act(invite.id, 'remind')}><Mail className="size-3.5" /></IconButton>
                <IconButton size="sm" label={`Revoke ${invite.email}`} onClick={() => void act(invite.id, 'revoke')}><Ban className="size-3.5" /></IconButton>
              </li>
            ))}
          </ul>
        )}

        {links.length > 0 && (
          <div className="rounded-[14px] bg-surface-2 p-4 ring-1 ring-inset ring-line">
            <p className="text-[13px] font-medium">Private links, shown once</p>
            <ul className="mt-2 grid gap-2">
              {links.map((l) => (
                <li key={l.email} className="flex items-center gap-2 text-[12.5px]">
                  <span className="min-w-0 flex-1 truncate font-mono">{l.link}</span>
                  <button type="button" onClick={() => navigator.clipboard.writeText(l.link).then(() => toast('Link copied.')).catch(() => toast('Copy blocked. Select the link instead.'))} className="inline-flex items-center gap-1 text-brand-text">
                    <Copy className="size-3.5" /> Copy
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12.5px] text-muted">Email delivery is queued. Without a provider key the links above are the way to deliver them.</p>
      </div>
    </Modal>
  )
}
