import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDownUp, Download, Search, Users } from 'lucide-react'

import { Badge, statusTone } from '../components/Badge'
import { Button, ButtonLink } from '../components/Button'
import { Card } from '../components/Card'
import { Container } from '../components/Container'
import { MiniSelect, Switch } from '../components/Field'
import { Avatar, EmptyState } from '../components/Misc'
import { ScorePill } from '../components/Score'
import { Tabs } from '../components/Tabs'
import { useToast } from '../components/Toast'
import { getProblem } from '../data'
import type { CandidateStatus } from '../data'
import { ApiError, exportAttempts, fetchAttempts } from '../lib/api'
import type { AttemptRow } from '../lib/api'
import { formatDate } from '../lib/format'
import { Link } from '../lib/router'
import { sampleReports, toReport } from '../lib/store'
import type { Report } from '../lib/store'
import { useStored } from '../lib/storage'

type Filter = 'all' | 'review' | 'Advanced' | 'Rejected' | 'pending'
type Sort = 'recent' | 'score' | 'name'

const matches = (f: Filter, s: CandidateStatus) =>
  f === 'all' || (f === 'review' && s === 'Completed') || (f === 'pending' && (s === 'Invited' || s === 'In progress')) || f === s

/** Real submissions from the workspace, with the sample set behind a toggle. */
export function Reports() {
  const [attempts, setAttempts] = useState<AttemptRow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [samples, setSamples] = useStored('ui:reports-samples', false)
  const [filter, setFilter] = useStored<Filter>('ui:reports-filter', 'all')
  const [sort, setSort] = useStored<Sort>('ui:reports-sort', 'recent')
  const [q, setQ] = useState('')
  const toast = useToast()

  const load = useCallback(async (next: string | null, append: boolean) => {
    if (append) setMore(true)
    else setLoading(true)
    try {
      const page = await fetchAttempts(next)
      setAttempts((prev) => (append ? [...prev, ...page.attempts] : page.attempts))
      setCursor(page.nextCursor)
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) toast(error.message)
    } finally {
      setLoading(false)
      setMore(false)
    }
  }, [toast])

  useEffect(() => {
    void load(null, false)
  }, [load])

  const reports = useMemo<Report[]>(() => {
    const real = attempts.map((a) => toReport(a))
    return samples ? [...real, ...sampleReports()] : real
  }, [attempts, samples])

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = reports.filter((r) => matches(filter, r.status) && (!s || `${r.name} ${r.email} ${r.role} ${r.assessmentName ?? ''}`.toLowerCase().includes(s)))
    return list.sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'score' ? (b.score ?? -1) - (a.score ?? -1) : (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '')))
  }, [reports, filter, sort, q])

  const count = (f: Filter) => reports.filter((r) => matches(f, r.status)).length
  const scored = reports.filter((r) => r.score !== null && !r.sample)
  const avg = scored.length ? Math.round(scored.reduce((n, r) => n + (r.score ?? 0), 0) / scored.length) : 0

  return (
    <Container wide className="py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">Challenge reports</h1>
          <p className="mt-1 text-[15px] text-muted">
            {attempts.length} submission{attempts.length === 1 ? '' : 's'} in this workspace, average score {avg}
          </p>
          <p className="mt-1 text-[13px] text-faint">Only your workspace sees these. Candidate report links carry their own access token.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={exportAttempts()} className="inline-flex h-10 items-center gap-2 rounded-[10px] px-3 text-[14px] text-muted ring-1 ring-inset ring-line-strong hover:text-fg" download>
            <Download aria-hidden className="size-4" /> Export CSV
          </a>
          <ButtonLink href="/demo">Take the challenge yourself</ButtonLink>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Tabs
          idBase="cand"
          panel={false}
          label="Stage"
          value={filter}
          onChange={setFilter}
          items={[
            { id: 'all', label: 'All', count: count('all') },
            { id: 'review', label: 'To review', count: count('review') },
            { id: 'Advanced', label: 'Advanced', count: count('Advanced') },
            { id: 'Rejected', label: 'Rejected', count: count('Rejected') },
            { id: 'pending', label: 'Not finished', count: count('pending') },
          ]}
        />
        <div className="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
          <label className="relative min-w-0 flex-1 sm:w-64">
            <span className="sr-only">Search builders</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, role" className="h-10 w-full rounded-[10px] bg-surface-2 pr-3 pl-9 text-[14px] ring-1 ring-inset ring-line-strong placeholder:text-faint focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/80" />
          </label>
          <MiniSelect label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">Most recent</option>
            <option value="score">Highest score</option>
            <option value="name">Name</option>
          </MiniSelect>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Switch label="Show sample reports" checked={samples} onChange={setSamples} />
        <span className="text-[12.5px] text-faint">Sample rows are demo data and are never counted or exported.</span>
      </div>

      {loading ? (
        <div className="mt-6 grid gap-3" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-[14px]" />)}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState className="mt-6" icon={<Users className="size-5" />} title="No builders match" body={q ? `Nothing matches “${q}” in this stage.` : 'Invite builders from an assessment and their submissions appear here.'} action={<ButtonLink href="/assessments" variant="secondary">Open assessments</ButtonLink>} />
      ) : (
        <Card className="mt-6 overflow-hidden">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Builders table">
            <table className="w-full min-w-[880px] text-left text-[14.5px]">
              <caption className="sr-only">Builders, sorted by {sort}</caption>
              <thead className="border-b text-[13px] text-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 font-normal">Builder</th>
                  <th scope="col" className="px-3 py-3 font-normal">Assessment</th>
                  <th scope="col" className="px-3 py-3 font-normal">Type</th>
                  <th scope="col" className="px-3 py-3 font-normal">Stage</th>
                  <th scope="col" className="px-3 py-3 font-normal"><span className="inline-flex items-center gap-1">Score {sort === 'score' && <ArrowDownUp aria-hidden className="size-3" />}</span></th>
                  <th scope="col" className="px-3 py-3 font-normal">Cases</th>
                  <th scope="col" className="px-5 py-3 font-normal">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = getProblem(r.problemId)
                  return (
                    <tr key={r.id} className="border-b border-white/5 transition-colors last:border-0 hover:bg-white/3">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span style={{ viewTransitionName: `avatar-${r.id.replace(/[^a-z0-9]/gi, '')}` }} className="inline-flex">
                            <Avatar name={r.name} size={34} />
                          </span>
                          <div className="min-w-0">
                            <Link href={`/reports/${r.id}`} viewTransition className="inline-flex min-h-10 items-center rounded font-medium text-fg hover:text-brand-text sm:min-h-0">
                              {r.name}
                            </Link>
                            {r.sample ? <Badge className="ml-2 h-5 text-[11.5px]">Sample</Badge> : <Badge tone="info" className="ml-2 h-5 text-[11.5px]">You</Badge>}
                            <p className="truncate text-[13px] text-muted">{r.role}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-muted">{r.assessmentName ?? 'Sample'}</td>
                      <td className="px-3 py-3 text-muted">{r.kind === 'coding' ? p.title : r.kind === 'mcq' ? 'Multiple choice' : 'Written answer'}</td>
                      <td className="px-3 py-3">
                        <Badge tone={statusTone[r.status]} dot>{r.status}</Badge>
                      </td>
                      <td className="px-3 py-3"><ScorePill score={r.score} /></td>
                      <td className="px-3 py-3 text-muted tabular-nums">{r.score === null ? '–' : `${r.passed.length} of ${r.total}`}</td>
                      <td className="px-5 py-3 text-muted">{r.submittedAt ? formatDate(r.submittedAt) : 'Not yet'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {cursor && (
            <div className="flex justify-center border-t p-4">
              <Button variant="secondary" loading={more} onClick={() => void load(cursor, true)}>Load more</Button>
            </div>
          )}
        </Card>
      )}
    </Container>
  )
}
