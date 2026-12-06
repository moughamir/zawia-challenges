import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { Variants } from 'motion/react'

import { IconButton } from './Button'
import { Magnetic } from './kinetic'
import { Logo } from './Logo'
import { NAV, NAV_ACTIONS, PRODUCT_MENU } from '../content'
import { CANDIDATES, QUESTIONS } from '../data'
import { cx } from '../lib/cx'
import { useLocale } from '../lib/locale'
import type { Locale } from '../lib/locale'
import { Link, useLocation } from '../lib/router'
import { useFocusTrap } from '../lib/useFocusTrap'

const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'EN' },
  { id: 'fr', label: 'FR' },
  { id: 'ar', label: 'AR' },
]

const ITEMS = [...PRODUCT_MENU.map((m) => ({ ...m, group: 'product' as const })), ...NAV.map((m) => ({ ...m, group: 'site' as const }))]

/** What each destination holds, in the numbers the app can actually count. */
function metaFor(href: string) {
  if (href === '/demo') return 'merge-windows · 25 min · 6 tests'
  if (href === '/library') return `${QUESTIONS.length} questions · 3 playable`
  if (href === '/assessments') return 'draft · browser'
  if (href === '/reports') return `${CANDIDATES.length} sample reports`
  if (href === '/developers') return 'practice · leaderboard'
  if (href === '/pricing') return 'starter · team · enterprise'
  if (href === '/#solutions') return 'builders · hiring'
  return 'zawia.tech'
}

/*
  Full-screen navigation. A clip-path curtain rises from the bottom-right,
  then the rows stagger in. Hovering or focusing a row dims its siblings and
  swaps the preview card; links are real anchors, so modifier clicks still work.
*/
export function Menu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(ref, open, onClose)
  const reduce = useReducedMotion()
  const { locale, setLocale } = useLocale()
  const { path } = useLocation()
  const [active, setActive] = useState(0)

  useEffect(() => {
    if (open) setActive(0)
  }, [open])

  const lastPath = useRef(path)
  useEffect(() => {
    if (lastPath.current === path) return
    lastPath.current = path
    onClose()
  }, [path, onClose])

  const container: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: reduce ? 0 : 0.045, delayChildren: reduce ? 0 : 0.18 } },
  }
  const row: Variants = {
    hidden: { opacity: 0, y: reduce ? 0 : 24 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.42, ease: [0.22, 1, 0.36, 1] } },
  }

  const current = ITEMS[active] ?? ITEMS[0]!

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="menu"
          id="site-menu"
          className="fixed inset-0 z-[60] overflow-hidden"
          initial={{ clipPath: 'inset(100% 0% 0% 100%)' }}
          animate={{ clipPath: 'inset(0% 0% 0% 0%)' }}
          exit={{ clipPath: 'inset(0% 0% 0% 100%)' }}
          transition={{ duration: reduce ? 0 : 0.55, ease: [0.76, 0, 0.24, 1] }}
        >
          <div ref={ref} role="dialog" aria-modal="true" aria-label="Menu" className="relative grid h-full grid-rows-[auto_minmax(0,1fr)_auto] bg-bg/97 backdrop-blur-xl">
            <div aria-hidden className="grid-lines pointer-events-none absolute inset-0" />

            <div className="relative flex items-center justify-between border-b border-line px-4 py-4 sm:px-6 lg:px-10">
              <Logo />
              <div className="flex items-center gap-2">
                <span className="hidden font-mono text-[10.5px] tracking-[0.26em] text-faint uppercase sm:block">index</span>
                <IconButton label="Close menu" onClick={onClose} className="size-11">
                  <X className="size-5" />
                </IconButton>
              </div>
            </div>

            <div className="scrollbar-thin relative min-h-0 overflow-y-auto">
              <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)] lg:gap-14 lg:px-10 lg:py-12">
                <nav aria-label="All pages">
                  <motion.ul variants={container} initial="hidden" animate="show">
                    {ITEMS.map((m, i) => (
                      <motion.li key={m.href + m.label} variants={row}>
                        <Link
                          href={m.href}
                          onClick={onClose}
                          onMouseEnter={() => setActive(i)}
                          onFocus={() => setActive(i)}
                          className={cx(
                            'group flex items-baseline gap-4 border-b border-line py-3 transition-opacity duration-200 sm:gap-6',
                            active === i ? 'opacity-100' : 'opacity-40 hover:opacity-100',
                          )}
                        >
                          <span className="w-6 font-mono text-[11px] text-faint tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                          <span className="text-[clamp(28px,5.2vw,60px)] leading-[0.98] tracking-[-0.04em]">{m.label}</span>
                          <ArrowUpRight aria-hidden className="ml-auto size-5 shrink-0 self-center text-brand-text opacity-0 transition-opacity group-hover:opacity-100" />
                        </Link>
                      </motion.li>
                    ))}
                  </motion.ul>
                </nav>

                <aside aria-hidden className="hidden lg:block">
                  <div className="sticky top-6">
                    <p className="font-mono text-[10.5px] tracking-[0.26em] text-faint uppercase">
                      {current.group === 'product' ? 'product' : 'site'} / {String(active + 1).padStart(2, '0')}
                    </p>
                    <div className="depth mt-4 rounded-[22px] bg-surface p-6">
                      <motion.div key={active} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
                        <h2 className="text-[26px] leading-tight tracking-[-0.02em]">{current.label}</h2>
                        <p className="mt-3 text-[14.5px] leading-relaxed text-muted">{current.description ?? 'Open this page.'}</p>
                        <p className="mt-6 border-t border-line pt-3 font-mono text-[11px] tracking-[0.12em] text-brand-text uppercase">{metaFor(current.href)}</p>
                      </motion.div>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-1.5">
                      {['write', 'run', 'decide'].map((w) => (
                        <span key={w} className="rounded-[8px] border border-line px-2 py-1.5 text-center font-mono text-[10px] tracking-[0.14em] text-faint uppercase">
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>
                </aside>
              </div>
            </div>

            <div className="relative border-t border-line">
              <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-4 py-4 sm:px-6 lg:px-10">
                <div role="group" aria-label="Language" className="flex items-center gap-1 rounded-[10px] border border-line p-1">
                  {LOCALES.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setLocale(l.id)}
                      aria-pressed={locale === l.id}
                      className={cx('rounded-[7px] px-2.5 py-1 text-[12.5px] transition-colors', locale === l.id ? 'bg-white/10 text-fg' : 'text-muted hover:text-fg')}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <Link href={NAV_ACTIONS.developers.href} onClick={onClose} className="ml-auto hidden min-h-10 items-center gap-1.5 rounded-lg px-2 text-[14px] text-muted hover:text-fg sm:inline-flex">
                  {NAV_ACTIONS.developers.label}
                  <ArrowUpRight aria-hidden className="size-4" />
                </Link>
                <Link
                  href={NAV_ACTIONS.demo.href}
                  onClick={onClose}
                  className="inline-flex h-10 items-center rounded-[10px] bg-[#263235] px-4 text-[14px] text-fg transition-colors hover:bg-[#2f3d40]"
                >
                  {NAV_ACTIONS.demo.label}
                </Link>
                <Magnetic strength={8}>
                  <Link href={NAV_ACTIONS.signup.href} onClick={onClose} className="inline-flex h-10 items-center rounded-[10px] bg-brand px-4 text-[14px] font-medium text-on-brand transition-colors hover:bg-[#3ae69a]">
                    {NAV_ACTIONS.signup.label}
                  </Link>
                </Magnetic>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
