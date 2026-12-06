import { useState } from 'react'
import type { FormEvent } from 'react'

import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Input } from '../components/Field'
import { Logo } from '../components/Logo'
import { Notice } from '../components/Misc'
import { forgotPassword } from '../lib/api'
import { Link } from '../lib/router'
import { validateSubscribe } from '../shared/validate'

/** Requests a Supabase password-recovery email. The answer is always the same. */
export function Forgot() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = validateSubscribe({ email })
    if (!parsed.ok) return setError(parsed.errors.email!)
    setBusy(true)
    setError('')
    try {
      await forgotPassword(parsed.value.email)
      setSent(true)
    } catch {
      setError('Could not send that email. Try again in a minute.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative isolate grid min-h-screen place-items-center px-4 py-12">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_55%_at_50%_0%,#0f3a35,#050b0d_75%)]" />
      <main id="main" className="w-full max-w-[430px]">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6 sm:p-8">
          <h1 className="text-[24px] font-normal tracking-[-0.02em]">Reset your password</h1>
          {sent ? (
            <div className="mt-5 grid gap-4">
              <Notice>If that address has an account, a reset link is on its way. It expires in an hour.</Notice>
              <Link href="/login" className="text-[14.5px] text-brand-text hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="mt-5 grid gap-4">
              <p className="text-[15px] text-muted">Enter your work email and we will send a link that lets you choose a new password.</p>
              <Input label="Work email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
              <Button type="submit" size="lg" loading={busy} className="w-full">
                Send reset link
              </Button>
              <Link href="/login" className="text-[14.5px] text-brand-text hover:underline">
                Back to sign in
              </Link>
            </form>
          )}
        </Card>
      </main>
    </div>
  )
}
