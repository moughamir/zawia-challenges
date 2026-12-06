import { useEffect, useState } from 'react'
import { CircleCheck, Shield } from 'lucide-react'

import { Badge } from '../components/Badge'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Logo } from '../components/Logo'
import { Notice } from '../components/Misc'
import { acceptTeamInvite, ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { Link, navigate, useLocation } from '../lib/router'

/** Accepts a reviewer seat invitation while signed in with the invited address. */
export function InviteAccept() {
  const { search } = useLocation()
  const token = new URLSearchParams(search).get('token') ?? ''
  const { user, loading, refresh } = useAuth()
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (state === 'done') {
      const timer = setTimeout(() => navigate('/reports'), 1200)
      return () => clearTimeout(timer)
    }
  }, [state])

  const accept = async () => {
    setState('busy')
    try {
      await acceptTeamInvite(token)
      await refresh()
      setState('done')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not accept that invitation.')
      setState('error')
    }
  }

  return (
    <div className="relative isolate grid min-h-screen place-items-center px-4 py-12">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_55%_at_50%_0%,#0f3a35,#050b0d_75%)]" />
      <main id="main" className="w-full max-w-[460px]">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6 sm:p-8">
          <Badge tone="brand">
            <Shield className="size-3" /> Reviewer seat
          </Badge>
          <h1 className="mt-3 text-[24px] font-normal tracking-[-0.02em]">Join the workspace</h1>
          {!token ? (
            <Notice tone="error" className="mt-4">
              This invitation link is missing its token.
            </Notice>
          ) : loading ? (
            <div className="skeleton mt-6 h-10 w-full rounded-[10px]" aria-busy="true" />
          ) : !user ? (
            <div className="mt-4 grid gap-4">
              <p className="text-[15px] text-muted">Sign in or create an account with the address the invitation was sent to, then open this link again.</p>
              <Link href={`/login?next=${encodeURIComponent(`/invite/team?token=${token}`)}`} className="inline-flex min-h-10 items-center text-brand-text hover:underline">
                Sign in to accept
              </Link>
              <Link href={`/signup?next=${encodeURIComponent(`/invite/team?token=${token}`)}`} className="inline-flex min-h-10 items-center text-brand-text hover:underline">
                Create an account
              </Link>
            </div>
          ) : state === 'done' ? (
            <div className="mt-4 grid gap-3">
              <CircleCheck className="size-9 text-brand-text" aria-hidden />
              <p className="text-[15px]">You are in. Opening the reports…</p>
            </div>
          ) : (
            <div className="mt-4 grid gap-4">
              <p className="text-[15px] text-muted">
                Signed in as <span className="text-fg">{user.email}</span>. Accepting adds this account as a reviewer in {user.org?.name ?? 'the workspace'}.
              </p>
              {error && <Notice tone="error">{error}</Notice>}
              <Button onClick={accept} loading={state === 'busy'} className="w-full">
                Accept invitation
              </Button>
            </div>
          )}
        </Card>
      </main>
    </div>
  )
}
