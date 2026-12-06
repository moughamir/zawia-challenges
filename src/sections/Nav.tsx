import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, Menu as MenuIcon } from 'lucide-react'

import { ButtonLink } from '../components/Button'
import { Logo } from '../components/Logo'
import { NAV, NAV_ACTIONS } from '../content'
import { cx } from '../lib/cx'
import { isCurrent, Link, useLocation } from '../lib/router'

// The menu is only needed once someone opens it, so its code stays out of the first paint.
const LazyMenu = lazy(() => import('../components/Menu').then((m) => ({ default: m.Menu })))

/** Site header. Over the hero it is transparent; elsewhere it turns solid once you scroll. */
export function Nav({ overlay = false }: { overlay?: boolean }) {
  const { path } = useLocation()
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  const close = useCallback(() => setOpen(false), [])
  const openMenu = useCallback(() => {
    setLoaded(true)
    setOpen(true)
  }, [])
  const warm = () => void import('../components/Menu')

  const link = 'rounded-lg px-1 py-2 text-[15.5px] text-[#b4c2bf] transition-colors hover:text-white aria-[current=page]:text-white'

  return (
    <header className={cx('sticky top-0 z-40 transition-[background-color,backdrop-filter] duration-300', overlay && !scrolled ? 'bg-transparent' : 'bg-bg/80 backdrop-blur-xl')}>
      <div className="mx-auto flex h-[76px] max-w-[1440px] items-center gap-5 border-b border-white/7 px-4 sm:px-6 lg:gap-8 lg:px-10">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={link} aria-current={isCurrent(n.href, path) && !n.href.includes('#') ? 'page' : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <Link href={NAV_ACTIONS.developers.href} className="mr-1 hidden items-center gap-1.5 rounded-lg py-2 text-[14.5px] text-[#dfe7e4] hover:text-white lg:inline-flex">
            {NAV_ACTIONS.developers.label}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label="Open menu"
            onClick={openMenu}
            onMouseEnter={warm}
            onFocus={warm}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line-strong px-3 text-[13.5px] text-fg transition-colors hover:bg-white/6 sm:px-3.5"
          >
            <MenuIcon aria-hidden className="size-4" />
            <span aria-hidden className="hidden sm:inline">Index</span>
          </button>
          <div className="hidden items-center gap-2 sm:flex">
            <ButtonLink href={NAV_ACTIONS.demo.href} variant="secondary" size="sm" className="h-10 px-3.5 text-[13.5px] lg:h-[34px] lg:text-[14px]">
              {NAV_ACTIONS.demo.label}
            </ButtonLink>
            <ButtonLink href={NAV_ACTIONS.signup.href} variant="primary" size="sm" className="h-10 px-3.5 text-[13.5px] lg:h-[34px] lg:text-[14px]">
              {NAV_ACTIONS.signup.label}
            </ButtonLink>
          </div>
        </div>
      </div>
      {loaded && (
        <Suspense fallback={null}>
          <LazyMenu open={open} onClose={close} />
        </Suspense>
      )}
    </header>
  )
}
