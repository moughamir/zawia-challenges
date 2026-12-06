import { useState } from 'react'
import type { FormEvent } from 'react'

import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Input } from '../components/Field'
import { Logo } from '../components/Logo'
import { Notice } from '../components/Misc'
import { ApiError, login } from '../lib/api'
import { useAuth } from '../lib/auth'
import { Link, navigate, useLocation } from '../lib/router'
import { validateLogin } from '../shared/validate'
import type { Errors } from '../shared/validate'

/** Email and password sign-in. The session lives in an httpOnly cookie. */
export function Login() {
  const { user, refresh } = useAuth()
  const { search } = useLocation()
  const next = new URLSearchParams(search).get('next') || '/assessments'
  const [form, setForm] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const parsed = validateLogin(form)
    setErrors(parsed.ok ? {} : parsed.errors)
    if (!parsed.ok) return
    setBusy(true)
    setFormError('')
    try {
      await login(form.email.trim(), form.password)
      await refresh()
      navigate(next)
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fields)
        setFormError(Object.keys(error.fields).length ? '' : error.message)
      }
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
          <h1 className="text-[26px] font-normal tracking-[-0.02em]">Sign in</h1>
          <p className="mt-1.5 text-[15px] text-muted">{user ? `You are signed in as ${user.email}.` : 'Your workspace, assessments and reports.'}</p>
          <form onSubmit={submit} noValidate className="mt-6 grid gap-4">
            <Input label="Work email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} />
            <Input label="Password" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} />
            {formError && <Notice tone="error">{formError}</Notice>}
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Sign in
            </Button>
          </form>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[14px] text-muted">
            <Link href="/forgot" className="inline-flex min-h-10 items-center rounded text-brand-text hover:underline">
              Forgot your password?
            </Link>
            <Link href="/signup" className="inline-flex min-h-10 items-center rounded text-brand-text hover:underline">
              Create a workspace
            </Link>
          </div>
        </Card>
        <p className="mt-6 text-center text-[14px] text-muted">
          Taking a challenge?{' '}
          <Link href="/demo" className="text-brand-text hover:underline">
            Open your invitation link instead
          </Link>
          .
        </p>
      </main>
    </div>
  )
}
