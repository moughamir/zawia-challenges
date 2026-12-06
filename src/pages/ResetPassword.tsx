import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'

import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Input } from '../components/Field'
import { Logo } from '../components/Logo'
import { Notice } from '../components/Misc'
import { resetPassword } from '../lib/api'
import { Link, navigate } from '../lib/router'
import { validatePasswordReset } from '../shared/validate'
import type { Errors } from '../shared/validate'

/** Finishes a Supabase recovery link: the access token arrives in the URL hash. */
export function ResetPassword() {
  const token = useMemo(() => {
    if (typeof window === 'undefined') return ''
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    return hash.get('access_token') ?? ''
  }, [])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = validatePasswordReset({ password, accessToken: token })
    const nextErrors: Errors = parsed.ok ? {} : { ...parsed.errors }
    if (password !== confirm) nextErrors.confirm = 'Both passwords must match.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setBusy(true)
    setFormError('')
    try {
      await resetPassword(token, password)
      setDone(true)
      window.history.replaceState(null, '', '/reset-password')
      setTimeout(() => navigate('/login'), 1200)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not reset that password.')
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
          <h1 className="text-[24px] font-normal tracking-[-0.02em]">Choose a new password</h1>
          {done ? (
            <Notice className="mt-5">
              Password changed. Taking you to sign in…
            </Notice>
          ) : !token ? (
            <div className="mt-5 grid gap-4">
              <Notice tone="error">That link is incomplete or has already been used.</Notice>
              <Link href="/forgot" className="text-[14.5px] text-brand-text hover:underline">
                Request a new reset link
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="mt-5 grid gap-4">
              <Input label="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} hint="At least 10 characters, letters and numbers." />
              <Input label="Repeat password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
              {formError && <Notice tone="error">{formError}</Notice>}
              <Button type="submit" size="lg" loading={busy} className="w-full">
                Save password
              </Button>
            </form>
          )}
        </Card>
      </main>
    </div>
  )
}
