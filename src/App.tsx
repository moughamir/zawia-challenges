import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'

import { Cursor } from './components/Cursor'
import { RouteCurtain } from './components/RouteCurtain'
import { ToastProvider } from './components/Toast'
import { WorkspaceBar } from './components/WorkspaceBar'
import { BRAND } from './content'
import { trackEvent } from './lib/api'
import { RequireAuth } from './lib/auth'
import { useLocale } from './lib/locale'
import { consumeViewTransition, match, useLocation } from './lib/router'
import { Home } from './pages/Home'
import { NotFound } from './pages/NotFound'
import { Footer } from './sections/Footer'
import { Nav } from './sections/Nav'

// Inner pages load on demand so the landing page ships alone.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType<never>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] as ComponentType<Record<string, string>> })))
const Demo = page(() => import('./pages/Demo'), 'Demo')
const Reports = page(() => import('./pages/Reports'), 'Reports')
const Report = page(() => import('./pages/Report'), 'Report')
const Library = page(() => import('./pages/Library'), 'Library')
const Assessments = page(() => import('./pages/Assessments'), 'Assessments')
const Pricing = page(() => import('./pages/Pricing'), 'Pricing')
const RequestDemo = page(() => import('./pages/RequestDemo'), 'RequestDemo')
const Signup = page(() => import('./pages/Signup'), 'Signup')
const Login = page(() => import('./pages/Login'), 'Login')
const Forgot = page(() => import('./pages/Forgot'), 'Forgot')
const ResetPassword = page(() => import('./pages/ResetPassword'), 'ResetPassword')
const Team = page(() => import('./pages/Team'), 'Team')
const InviteAccept = page(() => import('./pages/InviteAccept'), 'InviteAccept')
const Developers = page(() => import('./pages/Developers'), 'Developers')
const Styleguide = page(() => import('./pages/Styleguide'), 'Styleguide')

/*
  The route table. `layout` picks the frame: the marketing site (nav and
  footer), the hiring workspace (site nav plus the workspace bar), or bare
  (the challenge and sign-up bring their own chrome).
*/
type Route = { path: string; title: (p: Record<string, string>) => string; layout: 'site' | 'app' | 'bare'; auth?: boolean; render: (p: Record<string, string>) => ReactNode }

const routes: Route[] = [
  { path: '/', title: () => '', layout: 'site', render: () => <Home /> },
  { path: '/demo', title: () => 'Sample challenge', layout: 'bare', render: () => <Demo /> },
  { path: '/reports', title: () => 'Candidates', layout: 'app', auth: true, render: () => <Reports /> },
  { path: '/reports/:id', title: () => 'Candidate report', layout: 'app', render: (p) => <Report id={p.id!} /> },
  { path: '/library', title: () => 'Question library', layout: 'app', auth: true, render: () => <Library /> },
  { path: '/assessments', title: () => 'Assessments', layout: 'app', auth: true, render: () => <Assessments /> },
  { path: '/team', title: () => 'Team and plan', layout: 'app', auth: true, render: () => <Team /> },
  { path: '/pricing', title: () => 'Pricing', layout: 'site', render: () => <Pricing /> },
  { path: '/request-demo', title: () => 'Request demo', layout: 'site', render: () => <RequestDemo /> },
  { path: '/signup', title: () => 'Sign up', layout: 'bare', render: () => <Signup /> },
  { path: '/login', title: () => 'Sign in', layout: 'bare', render: () => <Login /> },
  { path: '/forgot', title: () => 'Reset password', layout: 'bare', render: () => <Forgot /> },
  { path: '/reset-password', title: () => 'Choose a new password', layout: 'bare', render: () => <ResetPassword /> },
  { path: '/invite/team', title: () => 'Reviewer invitation', layout: 'bare', render: () => <InviteAccept /> },
  { path: '/developers', title: () => 'For developers', layout: 'site', render: () => <Developers /> },
  { path: '/styleguide', title: () => 'Style guide', layout: 'site', render: () => <Styleguide /> },
]

const Blank = () => <div className="min-h-screen" aria-busy="true" />

function resolve(path: string) {
  let params: Record<string, string> = {}
  const hit = routes.find((r) => {
    const m = match(r.path, path)
    if (m) params = m
    return !!m
  })
  return { hit, params }
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Scroll to the hash target, retrying while a lazily mounted page renders. */
function scrollToTarget(hash: string, smooth: boolean) {
  if (!hash) {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    return
  }
  let tries = 0
  const run = () => {
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!el) {
      if (tries++ < 120) requestAnimationFrame(run)
      return
    }
    el.scrollIntoView({ behavior: smooth && !reduceMotion() ? 'smooth' : ('instant' as ScrollBehavior), block: 'start' })
  }
  run()
}

/*
  The frame. The URL changes as soon as you click; the page behind it changes
  only once the route curtain has covered the screen, so scroll-to-top, hash
  jumps and focus all happen out of sight.
*/
export function App() {
  useLocale()
  const { path, hash, search } = useLocation()
  const [shown, setShown] = useState(() => ({ path, hash, search }))
  const shownRef = useRef(shown)
  const [curtain, setCurtain] = useState<{ label: string; out: boolean } | null>(null)
  const mounted = useRef(false)
  const main = useRef<HTMLElement>(null)

  const { hit, params } = resolve(shown.path)
  const title = hit ? hit.title(params) : 'Page not found'

  useEffect(() => {
    document.title = title ? `${title} | ${BRAND.name}` : `${BRAND.name}: ${BRAND.tagline}`
  }, [title])

  useEffect(() => {
    const go = (next: typeof shown) => {
      shownRef.current = next
      setShown(next)
    }
    if (!mounted.current) {
      mounted.current = true
      scrollToTarget(hash, false)
      return
    }
    const current = shownRef.current
    if (current.path === path && current.search === search) {
      if (current.hash === hash) return
      go({ path, hash, search })
      scrollToTarget(hash, true)
      return
    }

    const target = { path, hash, search }
    const label = resolve(path).hit?.title(resolve(path).params) || 'Page not found'
    const finish = () => {
      go(target)
      scrollToTarget(hash, false)
    }

    // Native view transition or reduced motion: swap straight away.
    if (consumeViewTransition() || reduceMotion()) {
      finish()
      requestAnimationFrame(() => main.current?.focus({ preventScroll: true }))
      return
    }

    setCurtain({ label, out: false })
    const covered = window.setTimeout(finish, 460)
    const revealing = window.setTimeout(() => setCurtain((c) => (c ? { ...c, out: true } : c)), 540)
    const done = window.setTimeout(() => setCurtain(null), 980)
    const focus = window.setTimeout(() => main.current?.focus({ preventScroll: true }), 980)
    return () => [covered, revealing, done, focus].forEach((t) => clearTimeout(t))
    // shown is intentionally not a dependency: it is read through shownRef so a commit does not cancel the curtain timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, hash, search])

  useEffect(() => {
    if (!shown.path.startsWith('/api')) trackEvent(shown.path)
  }, [shown.path])

  const renderPage = (route: Route) => (route.auth ? <RequireAuth>{route.render(params)}</RequireAuth> : route.render(params))

  let body: ReactNode
  if (hit?.layout === 'bare') {
    body = <Suspense fallback={<Blank />}>{renderPage(hit)}</Suspense>
  } else {
    body = (
      <>
        <a href="#main" className="sr-only z-50 rounded-lg bg-brand px-4 py-2 text-on-brand focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>
        <Nav overlay={shown.path === '/'} />
        {hit?.layout === 'app' && <WorkspaceBar />}
        <main id="main" ref={main} tabIndex={-1} className="min-h-[60vh] outline-none">
          <Suspense fallback={<Blank />}>{hit ? renderPage(hit) : <NotFound />}</Suspense>
        </main>
        <Footer />
      </>
    )
  }

  return (
    <ToastProvider>
      {body}
      {curtain && <RouteCurtain label={curtain.label} out={curtain.out} />}
      <Cursor />
    </ToastProvider>
  )
}
