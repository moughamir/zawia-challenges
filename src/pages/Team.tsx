import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Activity, ArrowUpRight, Copy, Mail, Shield, Trash2, UserPlus, Users } from 'lucide-react'

import { Badge } from '../components/Badge'
import { Button, ButtonLink, IconButton } from '../components/Button'
import { Card, CardHeader } from '../components/Card'
import { Container } from '../components/Container'
import { Input, Select } from '../components/Field'
import { EmptyState, Notice } from '../components/Misc'
import { useToast } from '../components/Toast'
import { ApiError, fetchAudit, fetchTeam, inviteMember, removeMember, requestUpgrade } from '../lib/api'
import type { TeamInvite, TeamMember } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatDate, plural } from '../lib/format'
import { validateSubscribe } from '../shared/validate'

/** Seats, plan usage, the activity log and upgrade requests. */
export function Team() {
  const { user, refresh } = useAuth()
  const toast = useToast()
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invites, setInvites] = useState<TeamInvite[]>([])
  const [usage, setUsage] = useState<{ seats: number; max_seats: number; assessments: number; max_assessments: number; retention_days: number } | null>(null)
  const [audit, setAudit] = useState<{ id: number; action: string; target: string | null; created_at: string }[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'reviewer' | 'owner'>('reviewer')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState('')

  const isOwner = user?.role === 'owner'

  const load = useCallback(async () => {
    if (!isOwner) return
    try {
      const [team, log] = await Promise.all([fetchTeam(), fetchAudit().catch(() => ({ entries: [] }))])
      setMembers(team.members)
      setInvites(team.invites)
      setUsage(team.usage)
      setAudit(log.entries)
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not load the team.')
    }
  }, [isOwner, toast])

  useEffect(() => {
    void load()
  }, [load])

  const invite = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = validateSubscribe({ email })
    if (!parsed.ok) return setError(parsed.errors.email!)
    setBusy(true)
    setError('')
    try {
      const result = await inviteMember(parsed.value.email, role)
      setLink(result.link)
      setEmail('')
      toast(`Invitation ready for ${result.email}.`)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not invite that person.')
    } finally {
      setBusy(false)
    }
  }

  const plan = useMemo(() => {
    const name = user?.org?.plan ?? 'starter'
    return name.charAt(0).toUpperCase() + name.slice(1)
  }, [user])

  if (!isOwner) {
    return (
      <Container wide className="py-10">
        <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">Team</h1>
        <EmptyState className="mt-6" icon={<Shield className="size-5" />} title="Owners manage seats" body="You have reviewer access. Ask a workspace owner to change seats or the plan." />
      </Container>
    )
  }

  return (
    <Container wide className="py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[32px] leading-tight font-normal tracking-[-0.025em]">Team and plan</h1>
          <p className="mt-1 text-[15px] text-muted">Reviewer seats, what your plan allows, and every change made in this workspace.</p>
        </div>
        <ButtonLink href="/assessments" variant="secondary">
          Back to assessments
        </ButtonLink>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        <Card className="p-6">
          <CardHeader title="Plan" sub={user?.org?.name ?? 'Workspace'} action={<Badge tone="brand">{plan}</Badge>} />
          <dl className="mt-5 grid gap-3 text-[14px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Seats</dt>
              <dd className="tabular-nums">
                {usage?.seats ?? members.length} of {usage?.max_seats ?? '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Assessments</dt>
              <dd className="tabular-nums">
                {usage?.assessments ?? 0} of {usage?.max_assessments ?? '—'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Data retention</dt>
              <dd className="tabular-nums">{usage?.retention_days ?? 180} days</dd>
            </div>
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              size="sm"
              icon={<ArrowUpRight className="size-3.5" />}
              onClick={async () => {
                try {
                  await requestUpgrade('team')
                  toast('Upgrade request recorded. We will contact you to arrange billing.')
                  await refresh()
                } catch {
                  toast('Could not record that request.')
                }
              }}
            >
              Request upgrade
            </Button>
            <ButtonLink href="/pricing" variant="ghost" size="sm">
              Compare plans
            </ButtonLink>
          </div>
          <p className="mt-3 text-[12.5px] text-muted">Card payments are not connected in this build; a request is recorded for the team to follow up.</p>
        </Card>

        <Card className="p-6 lg:col-span-2">
          <CardHeader title="Seats" sub={`${plural(members.length, 'member')}, ${plural(invites.length, 'pending invitation')}`} />
          <ul className="mt-4 grid gap-2">
            {members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-surface-2 px-4 py-3 ring-1 ring-inset ring-line">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px]">{m.name ?? m.email ?? m.id}</p>
                  <p className="truncate text-[13px] text-muted">{m.email ?? 'No email'} · joined {formatDate(m.joinedAt)}</p>
                </div>
                <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{m.role}</Badge>
                {m.id !== user?.id && (
                  <IconButton
                    size="sm"
                    label={`Remove ${m.email ?? m.id}`}
                    onClick={async () => {
                      try {
                        await removeMember(m.id)
                        toast('Seat removed.')
                        await load()
                      } catch (err) {
                        toast(err instanceof ApiError ? err.message : 'Could not remove that seat.')
                      }
                    }}
                  >
                    <Trash2 className="size-4" />
                  </IconButton>
                )}
              </li>
            ))}
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 rounded-[14px] border border-dashed border-line-strong px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14.5px]">{i.email}</p>
                  <p className="text-[13px] text-muted">Invited {formatDate(i.created_at)} · expires {formatDate(i.expires_at)}</p>
                </div>
                <Badge>pending</Badge>
              </li>
            ))}
          </ul>

          <form onSubmit={invite} noValidate className="mt-6 grid gap-3 border-t pt-5 sm:grid-cols-[minmax(0,1fr)_150px_auto] sm:items-end">
            <Input label="Invite a reviewer" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} placeholder="reviewer@company.com" />
            <Select label="Role" value={role} onChange={(e) => setRole(e.target.value as 'owner' | 'reviewer')}>
              <option value="reviewer">Reviewer</option>
              <option value="owner">Owner</option>
            </Select>
            <Button type="submit" loading={busy} icon={<UserPlus className="size-4" />}>
              Invite
            </Button>
          </form>
          {link && (
            <Notice className="mt-3">
              <span className="break-all">{link}</span>{' '}
              <button type="button" className="inline-flex items-center gap-1 font-medium text-brand-text" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copied.'))}>
                <Copy className="size-3.5" /> Copy
              </button>
            </Notice>
          )}
        </Card>
      </div>

      <Card className="mt-5 p-6">
        <CardHeader title="Activity" sub="Every invite, decision and settings change, newest first" action={<Badge>{audit.length}</Badge>} />
        {audit.length === 0 ? (
          <p className="mt-4 text-[14px] text-muted">Nothing recorded yet.</p>
        ) : (
          <ol className="mt-4 grid gap-2">
            {audit.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-3 rounded-[12px] bg-surface-2 px-4 py-2.5 text-[13.5px] ring-1 ring-inset ring-line">
                <Activity aria-hidden className="size-3.5 text-faint" />
                <span className="font-mono text-[12.5px] text-fg">{entry.action}</span>
                {entry.target && <span className="min-w-0 flex-1 truncate text-muted">{entry.target}</span>}
                <span className="ml-auto text-faint">{formatDate(entry.created_at)}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="mt-5 flex flex-wrap items-center gap-3 text-[13.5px] text-muted">
        <Users className="size-4" aria-hidden />
        <span>Signed in as {user?.email}.</span>
        <ButtonLink href="/reports" variant="ghost" size="sm" icon={<Mail className="size-3.5" />}>
          Open reports
        </ButtonLink>
      </div>
    </Container>
  )
}
