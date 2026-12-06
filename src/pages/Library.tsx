import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { ArrowRight, Check, Clock, Code2, Pencil, Plus, Search, SearchX, Trash2 } from 'lucide-react'

import { Badge, difficultyTone } from '../components/Badge'
import { Button, ButtonLink, IconButton } from '../components/Button'
import { Card } from '../components/Card'
import { Container } from '../components/Container'
import { Drawer } from '../components/Drawer'
import { Input, MiniSelect, Select, Textarea } from '../components/Field'
import { EmptyState, Notice } from '../components/Misc'
import { Modal } from '../components/Modal'
import { useToast } from '../components/Toast'
import { DIFFICULTIES } from '../data'
import { ApiError, createQuestion, deleteQuestion, fetchQuestionForEdit, fetchQuestions, updateQuestion } from '../lib/api'
import type { ManagedQuestion, QuestionRow } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useDraft } from '../lib/store'
import { useStored } from '../lib/storage'

type Filters = { kind: string; difficulty: string; skill: string }
const KINDS = [
  { id: '', label: 'All types' },
  { id: 'coding', label: 'Coding' },
  { id: 'mcq', label: 'Multiple choice' },
  { id: 'written', label: 'Written answer' },
] as const

const kindLabel = (kind: string) => (kind === 'coding' ? 'Coding' : kind === 'mcq' ? 'Multiple choice' : 'Written answer')

/** The library: built-in questions plus the workspace's authored ones, with authoring for owners. */
export function Library() {
  const [questions, setQuestions] = useState<QuestionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useStored<Filters>('ui:library-filters', { kind: '', difficulty: '', skill: '' })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<QuestionRow | null>(null)
  const [form, setForm] = useState<{ mode: 'create' | 'edit'; id?: string } | null>(null)
  const [draft, setDraft] = useDraft()
  const { user } = useAuth()
  const toast = useToast()
  const isOwner = user?.role === 'owner'

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await fetchQuestions()
      setQuestions(result.questions)
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) toast(error.message)
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const skills = useMemo(() => [...new Set(questions.map((x) => x.skill))].sort(), [questions])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return questions.filter(
      (x) =>
        (!filters.kind || x.kind === filters.kind) &&
        (!filters.difficulty || x.difficulty === filters.difficulty) &&
        (!filters.skill || x.skill === filters.skill) &&
        (!s || `${x.title} ${x.summary} ${x.skill} ${x.languages.join(' ')}`.toLowerCase().includes(s)),
    )
  }, [questions, filters, q])

  const inDraft = (id: string) => draft.questionIds.includes(id)
  const toggle = (x: QuestionRow) => {
    const on = inDraft(x.id)
    setDraft((d) => ({ ...d, questionIds: on ? d.questionIds.filter((i) => i !== x.id) : [...d.questionIds, x.id] }))
    toast(on ? `Removed ${x.title}.` : `Added ${x.title} to your draft.`)
  }
  const set = (k: keyof Filters) => (e: ChangeEvent<HTMLSelectElement>) => setFilters({ ...filters, [k]: e.target.value })
  const clear = () => {
    setFilters({ kind: '', difficulty: '', skill: '' })
    setQ('')
  }
  const active = filters.kind || filters.difficulty || filters.skill || q

  return (
    <Container wide className="py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">Question library</h1>
          <p className="mt-1 text-[15px] text-muted">
            Every question is attemptable: coding runs tests, multiple choice is scored on the server, and written answers go to a reviewer. Showing {list.length} of {questions.length}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isOwner && (
            <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setForm({ mode: 'create' })}>
              New question
            </Button>
          )}
          <ButtonLink href="/assessments" variant="ghost" iconRight={<ArrowRight className="size-4" />}>
            Draft assessment ({draft.questionIds.length})
          </ButtonLink>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1 basis-full sm:basis-64">
          <span className="sr-only">Search questions</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, skill or language" className="h-10 w-full rounded-[10px] bg-surface-2 pr-3 pl-9 text-[14px] ring-1 ring-inset ring-line-strong placeholder:text-faint focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/80" />
        </label>
        <MiniSelect label="Question type" value={filters.kind} onChange={set('kind')} className="flex-1 sm:flex-none">
          {KINDS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </MiniSelect>
        <MiniSelect label="Difficulty" value={filters.difficulty} onChange={set('difficulty')} className="flex-1 sm:flex-none">
          <option value="">Any difficulty</option>
          {DIFFICULTIES.map((t) => <option key={t}>{t}</option>)}
        </MiniSelect>
        <MiniSelect label="Skill" value={filters.skill} onChange={set('skill')} className="flex-1 sm:flex-none">
          <option value="">All skills</option>
          {skills.map((t) => <option key={t}>{t}</option>)}
        </MiniSelect>
        {active && <Button variant="ghost" onClick={clear}>Clear filters</Button>}
      </div>

      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton h-56 rounded-[18px]" />)}
        </div>
      ) : list.length === 0 ? (
        <EmptyState className="mt-6" icon={<SearchX className="size-5" />} title="No questions match" body="Try a broader skill or clear the filters." action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((x) => {
            const authored = user?.role === 'owner' && !['q-merge', 'q-rate', 'q-words', 'q-big-o', 'q-security'].includes(x.id)
            return (
              <Card as="li" key={x.id} className="flex flex-col p-5 transition-colors hover:bg-surface-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={difficultyTone[x.difficulty as keyof typeof difficultyTone] ?? 'neutral'}>{x.difficulty}</Badge>
                  <Badge>{kindLabel(x.kind)}</Badge>
                  {x.kind === 'coding' && x.problemId ? <Badge tone="info">Playable</Badge> : null}
                </div>
                <h2 className="mt-4 text-[18px] leading-snug font-medium">
                  <button type="button" onClick={() => setOpen(x)} className="min-h-10 rounded py-1 text-left hover:text-brand-text">{x.title}</button>
                </h2>
                <p className="mt-1.5 flex-1 text-[14.5px] leading-relaxed text-muted">{x.summary}</p>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                  <span className="inline-flex items-center gap-1.5"><Clock aria-hidden className="size-3.5" /> {x.minutes} min</span>
                  <span className="inline-flex items-center gap-1.5"><Code2 aria-hidden className="size-3.5" /> {x.kind === 'coding' ? `${x.tests.length} cases` : kindLabel(x.kind)}</span>
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button variant={inDraft(x.id) ? 'secondary' : 'primary'} size="sm" icon={inDraft(x.id) ? <Check className="size-3.5" /> : <Plus className="size-3.5" />} onClick={() => toggle(x)} aria-pressed={inDraft(x.id)}>
                    {inDraft(x.id) ? 'Added' : 'Add'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setOpen(x)}>Preview</Button>
                  {authored && (
                    <>
                      <IconButton size="sm" label={`Edit ${x.title}`} onClick={() => setForm({ mode: 'edit', id: x.id })}><Pencil className="size-3.5" /></IconButton>
                      <IconButton
                        size="sm"
                        label={`Delete ${x.title}`}
                        onClick={async () => {
                          if (!confirm(`Delete “${x.title}”?`)) return
                          try {
                            await deleteQuestion(x.id)
                            setDraft((d) => ({ ...d, questionIds: d.questionIds.filter((id) => id !== x.id) }))
                            toast('Question deleted.')
                            await load()
                          } catch (error) {
                            toast(error instanceof ApiError ? error.message : 'Could not delete that question.')
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </>
                  )}
                </div>
              </Card>
            )
          })}
        </ul>
      )}

      <Drawer
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.title ?? ''}
        footer={
          open && (
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1" variant={inDraft(open.id) ? 'secondary' : 'primary'} onClick={() => toggle(open)}>
                {inDraft(open.id) ? 'Remove from draft' : 'Add to draft'}
              </Button>
              {open.kind === 'coding' && (
                <ButtonLink href={`/demo?problem=${open.problemId ?? ''}`} variant="ghost">Try it</ButtonLink>
              )}
            </div>
          )
        }
      >
        {open && <Preview q={open} />}
      </Drawer>

      <QuestionForm state={form} onClose={() => setForm(null)} onSaved={async () => { setForm(null); await load() }} />
    </Container>
  )
}

function Preview({ q }: { q: QuestionRow }) {
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2">
        <Badge tone={difficultyTone[q.difficulty as keyof typeof difficultyTone] ?? 'neutral'}>{q.difficulty}</Badge>
        <Badge>{kindLabel(q.kind)}</Badge>
        <Badge>{q.skill}</Badge>
      </div>
      <p className="text-[15.5px] leading-relaxed text-muted">{q.prompt || q.summary}</p>
      {q.kind === 'mcq' && (
        <ol className="grid gap-2 text-[14px]">
          {q.choices.map((c, i) => (
            <li key={c} className="rounded-[12px] bg-surface-2 px-3 py-2 ring-1 ring-inset ring-line">{i + 1}. {c}</li>
          ))}
        </ol>
      )}
      {q.kind === 'coding' && (
        <>
          <Notice>Hidden cases ({q.tests.filter((t) => t.hidden).length}) stay on the server and are never sent to the browser.</Notice>
          <pre className="scrollbar-thin overflow-x-auto rounded-[12px] bg-[#061012] p-4 font-mono text-[12.5px] leading-5 text-[#d9e6e2] ring-1 ring-inset ring-line">{q.starter}</pre>
        </>
      )}
      <dl className="grid grid-cols-2 gap-3 text-[14px]">
        {[
          ['Time limit', `${q.minutes} minutes`],
          ['Scoring', q.kind === 'coding' ? `${q.tests.length} cases` : q.kind === 'mcq' ? 'One correct option' : 'Reviewer rubric'],
          ['Languages', q.languages.join(', ') || 'Any'],
          ['Source', q.problemId ? 'Built-in' : 'Authored in this workspace'],
        ].map(([k, v]) => (
          <div key={k} className="rounded-[12px] bg-surface-2 p-3 ring-1 ring-inset ring-line">
            <dt className="text-[12.5px] text-faint">{k}</dt>
            <dd className="mt-0.5 text-fg">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

type FormState = {
  kind: 'coding' | 'mcq' | 'written'
  title: string
  summary: string
  prompt: string
  skill: string
  difficulty: string
  minutes: number
  starter: string
  fnName: string
  choices: string
  answerIndex: number
  rubric: string
  tests: string
  titleFr: string
  titleAr: string
  summaryFr: string
  summaryAr: string
}

const BLANK: FormState = {
  kind: 'written',
  title: '',
  summary: '',
  prompt: '',
  skill: 'General',
  difficulty: 'Medium',
  minutes: 20,
  starter: '',
  fnName: '',
  choices: '',
  answerIndex: 0,
  rubric: '',
  tests: '[]',
  titleFr: '',
  titleAr: '',
  summaryFr: '',
  summaryAr: '',
}

function toForm(q: ManagedQuestion): FormState {
  return {
    kind: q.kind,
    title: q.title,
    summary: q.summary,
    prompt: q.prompt,
    skill: q.skill,
    difficulty: q.difficulty,
    minutes: q.minutes,
    starter: q.starter,
    fnName: q.fn_name,
    choices: (q.choices ?? []).join('\n'),
    answerIndex: q.answer_index ?? 0,
    rubric: q.rubric,
    tests: JSON.stringify((q.tests ?? []).map((t) => ({ label: t.label, args: t.args, expected: t.expected, hidden: t.hidden })), null, 2),
    titleFr: q.title_fr,
    titleAr: q.title_ar,
    summaryFr: q.summary_fr,
    summaryAr: q.summary_ar,
  }
}

function QuestionForm({ state, onClose, onSaved }: { state: { mode: 'create' | 'edit'; id?: string } | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<FormState>(BLANK)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  useEffect(() => {
    if (!state) return
    if (state.mode === 'create') {
      setForm(BLANK)
      setError('')
      return
    }
    if (state.id) {
      fetchQuestionForEdit(state.id)
        .then((r) => setForm(toForm(r.question)))
        .catch(() => setError('Could not load that question for editing.'))
    }
  }, [state])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const choices = form.choices.split('\n').map((c) => c.trim()).filter(Boolean)
      let tests: unknown[] = []
      if (form.kind === 'coding') {
        try {
          tests = JSON.parse(form.tests) as unknown[]
        } catch {
          throw new ApiError('Test cases must be valid JSON.', 422, { tests: 'Invalid JSON.' })
        }
      }
      const payload = {
        kind: form.kind,
        title: form.title,
        summary: form.summary,
        prompt: form.prompt || form.summary,
        skill: form.skill,
        difficulty: form.difficulty,
        minutes: form.minutes,
        starter: form.kind === 'coding' ? form.starter : '',
        fnName: form.kind === 'coding' ? form.fnName : '',
        choices: form.kind === 'mcq' ? choices : [],
        answerIndex: form.kind === 'mcq' ? form.answerIndex : null,
        rubric: form.kind === 'written' ? form.rubric : '',
        tests: form.kind === 'coding' ? tests : [],
        titleFr: form.titleFr,
        titleAr: form.titleAr,
        summaryFr: form.summaryFr,
        summaryAr: form.summaryAr,
      }
      if (state?.mode === 'edit' && state.id) await updateQuestion(state.id, payload)
      else await createQuestion(payload)
      toast(state?.mode === 'edit' ? 'Question saved.' : 'Question created.')
      await onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? (Object.values(err.fields)[0] ?? err.message) : 'Could not save that question.')
    } finally {
      setBusy(false)
    }
  }

  const set = <K extends keyof FormState>(key: K) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value as FormState[K] })

  return (
    <Modal open={!!state} onClose={onClose} title={state?.mode === 'edit' ? 'Edit question' : 'New question'} description="Authored questions belong to this workspace. Hidden coding cases stay on the server.">
      <form onSubmit={submit} noValidate className="grid max-h-[70vh] gap-4 overflow-y-auto pr-1">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Type" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as FormState['kind'] })}>
            <option value="coding">Coding with tests</option>
            <option value="mcq">Multiple choice</option>
            <option value="written">Written answer</option>
          </Select>
          <Select label="Difficulty" value={form.difficulty} onChange={set('difficulty')}>
            {DIFFICULTIES.map((d) => <option key={d}>{d}</option>)}
          </Select>
        </div>
        <Input label="Title" value={form.title} onChange={set('title')} />
        <Input label="Summary" value={form.summary} onChange={set('summary')} hint="One line shown on the card." />
        <Textarea label="Prompt" value={form.prompt} onChange={set('prompt')} hint="What the builder reads. Defaults to the summary." />
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Skill" value={form.skill} onChange={set('skill')} />
          <Input label="Minutes" type="number" value={String(form.minutes)} onChange={(e) => setForm({ ...form, minutes: Number(e.target.value) })} />
          <Input label="Function name" value={form.fnName} onChange={set('fnName')} disabled={form.kind !== 'coding'} hint="Coding only." />
        </div>

        {form.kind === 'coding' && (
          <>
            <Textarea label="Starter code" value={form.starter} onChange={set('starter')} className="font-mono text-[13px]" />
            <Textarea label="Test cases (JSON)" value={form.tests} onChange={set('tests')} className="font-mono text-[12.5px]" hint='[{"label":"Empty","args":[[]],"expected":[],"hidden":false}]' />
          </>
        )}

        {form.kind === 'mcq' && (
          <>
            <Textarea label="Options, one per line" value={form.choices} onChange={set('choices')} />
            <Input label="Correct option number (from 1)" type="number" value={String(form.answerIndex + 1)} onChange={(e) => setForm({ ...form, answerIndex: Math.max(0, Number(e.target.value) - 1) })} />
          </>
        )}

        {form.kind === 'written' && <Textarea label="Rubric" value={form.rubric} onChange={set('rubric')} hint="What the reviewer scores: one point per line." />}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Title (Français)" value={form.titleFr} onChange={set('titleFr')} />
          <Input label="Title (العربية)" value={form.titleAr} onChange={set('titleAr')} />
          <Input label="Summary (Français)" value={form.summaryFr} onChange={set('summaryFr')} />
          <Input label="Summary (العربية)" value={form.summaryAr} onChange={set('summaryAr')} />
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>{state?.mode === 'edit' ? 'Save question' : 'Create question'}</Button>
        </div>
      </form>
    </Modal>
  )
}
