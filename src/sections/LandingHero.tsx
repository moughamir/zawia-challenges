import { useRef } from 'react'
import { ArrowRight, CornerDownRight } from 'lucide-react'
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'

import { ButtonLink } from '../components/Button'
import { Magnetic, SPRING, Words } from '../components/kinetic'
import { LAND } from '../content'
import { SignalField } from './SignalField'

/*
  The stage. Display type sits in a broken grid (flush left, indented, flush
  right), each word rising out of its own clip box. Behind it, a mint glow
  follows the pointer and the page itself drifts up on scroll.
*/
export function LandingHero() {
  const reduce = useReducedMotion()
  const root = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: root, offset: ['start start', 'end start'] })
  const lift = useTransform(scrollYProgress, [0, 1], [0, -90])
  const fade = useTransform(scrollYProgress, [0, 0.85], [1, 0.1])
  const field = useTransform(scrollYProgress, [0, 0.65], [1, 0])

  const gx = useMotionValue(52)
  const gy = useMotionValue(38)
  const sx = useSpring(gx, { stiffness: 60, damping: 22 })
  const sy = useSpring(gy, { stiffness: 60, damping: 22 })
  const glowLeft = useTransform(sx, (v) => `calc(${v}% - 260px)`)
  const glowTop = useTransform(sy, (v) => `calc(${v}% - 260px)`)

  return (
    <section
      ref={root}
      aria-labelledby="hero-title"
      onPointerMove={(e) => {
        if (reduce) return
        const r = e.currentTarget.getBoundingClientRect()
        gx.set(((e.clientX - r.left) / r.width) * 100)
        gy.set(((e.clientY - r.top) / r.height) * 100)
      }}
      className="relative isolate -mt-[76px] overflow-hidden pt-[76px]"
    >
      <div aria-hidden className="absolute inset-0 -z-30 bg-[radial-gradient(ellipse_78%_62%_at_50%_-12%,#0e3b36_0%,#08201f_44%,#050b0d_80%)]" />
      <div aria-hidden className="grid-lines absolute inset-0 -z-20" />
      <motion.div aria-hidden style={reduce ? undefined : { opacity: field }} className="absolute inset-0 -z-20">
        <SignalField className="h-full w-full" />
      </motion.div>
      <motion.div
        aria-hidden
        className="absolute -z-20 hidden size-[520px] rounded-full bg-[radial-gradient(circle,rgb(31_220_138/0.15),transparent_66%)] blur-2xl lg:block"
        style={{ left: glowLeft, top: glowTop }}
      />
      <div aria-hidden className="noise absolute inset-0 -z-10" />

      <motion.div style={reduce ? undefined : { y: lift, opacity: fade }} className="relative mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="grid min-h-[calc(100svh-76px)] grid-cols-1 items-center gap-14 py-16 lg:grid-cols-[52px_minmax(0,1fr)_300px] lg:gap-8 lg:py-20">
          <Rail />

          <div className="relative">
            <div className="flex items-center gap-3 font-mono text-[11px] tracking-[0.22em] uppercase">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand/60" />
                <span className="relative inline-flex size-2 rounded-full bg-brand" />
              </span>
              <span className="text-muted">{LAND.eyebrow}</span>
            </div>

            <h1 id="hero-title" className="mt-6 text-[clamp(46px,9.2vw,136px)] leading-[0.86] font-normal tracking-[-0.055em] uppercase">
              <span className="block">
                <Words text={LAND.h1a} delay={0.05} />
              </span>
              <span className="mt-[0.04em] flex items-end gap-[0.1em] lg:pl-[9vw]">
                <Words text={LAND.h1b} delay={0.16} wordClassName="text-mint" />
                <motion.span
                  aria-hidden
                  className="mb-[0.16em] inline-block h-[0.56em] w-[0.075em] bg-brand"
                  animate={reduce ? undefined : { opacity: [1, 1, 0, 0] }}
                  transition={{ duration: 1.2, repeat: Infinity, times: [0, 0.48, 0.5, 1], ease: 'linear' }}
                />
              </span>
              <span className="relative mt-[0.02em] block text-right">
                <Words text={LAND.h1c} delay={0.26} outline />
                <motion.span
                  aria-hidden
                  className="absolute top-[47%] right-[1%] h-[2px] w-[24%] origin-right bg-brand"
                  initial={reduce ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: 1.2, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                />
              </span>
            </h1>

            <div className="mt-8 flex max-w-[620px] flex-col gap-6 sm:flex-row sm:items-end">
              <p className="max-w-[46ch] flex-1 text-[16.5px] leading-[1.6] text-[#a7b6b3] sm:text-[18px]">{LAND.sub}</p>
              <CornerDownRight aria-hidden className="hidden size-6 shrink-0 text-brand/60 sm:block" />
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Magnetic strength={10}>
                <ButtonLink href={LAND.primary.href} size="lg">
                  {LAND.primary.label}
                </ButtonLink>
              </Magnetic>
              <ButtonLink href={LAND.secondary.href} variant="ghost" size="lg" iconRight={<ArrowRight className="size-4" />}>
                {LAND.secondary.label}
              </ButtonLink>
            </div>

            <ul className="mt-9 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] tracking-[0.16em] text-faint uppercase">
              {LAND.meta.map((m) => (
                <li key={m} className="flex items-center gap-2">
                  <span aria-hidden className="size-1 rotate-45 bg-brand/70" />
                  {m}
                </li>
              ))}
            </ul>
          </div>

          <Telemetry />
        </div>
      </motion.div>
    </section>
  )
}

function Rail() {
  return (
    <div aria-hidden className="hidden flex-col items-center justify-between py-8 lg:flex">
      <span className="font-mono text-[10.5px] tracking-[0.34em] text-faint uppercase [writing-mode:vertical-rl]">signal room</span>
      <div className="flex flex-col items-center gap-2.5">
        <span className="size-1.5 rounded-full bg-brand" />
        {[1, 2, 3].map((i) => (
          <span key={i} className="size-1.5 rounded-full bg-white/14" />
        ))}
      </div>
      <span className="font-mono text-[10.5px] tracking-[0.34em] text-faint uppercase [writing-mode:vertical-rl]">mmxxvi</span>
    </div>
  )
}

/* A sample attempt shown as the report records one: monospace rows and a live bar trace. */
function Telemetry() {
  const reduce = useReducedMotion()
  const bars = [34, 58, 44, 76, 61, 92, 70, 100]
  return (
    <motion.aside
      initial={reduce ? false : { opacity: 0, x: 36 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ ...SPRING, delay: 0.42 }}
      className="relative hidden lg:block"
    >
      <span aria-hidden className="absolute -top-3 -left-3 size-6 border-t border-l border-brand/40" />
      <span aria-hidden className="absolute -right-3 -bottom-3 size-6 border-r border-b border-brand/40" />
      <div className="depth -rotate-1 rounded-[20px] bg-surface/70 p-4 shadow-float backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-line pb-2.5 font-mono text-[11px] tracking-[0.14em] uppercase">
          <span className="flex items-center gap-2 text-fg">
            <span className="size-1.5 animate-pulse rounded-full bg-brand" />
            {LAND.telemetry.title}
          </span>
          <span className="text-faint">rec</span>
        </div>
        <div className="mt-2 font-mono text-[12px]">
          {LAND.telemetry.rows.map((r, i) => (
            <motion.div
              key={r.k}
              initial={reduce ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.8 + i * 0.09, duration: 0.4 }}
              className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5 last:border-0"
            >
              <span className="text-faint">{r.k}</span>
              <span className="text-fg">{r.v}</span>
            </motion.div>
          ))}
        </div>
        <div aria-hidden className="mt-4 flex h-16 items-end gap-1.5">
          {bars.map((h, i) => (
            <motion.span
              key={i}
              className="flex-1 rounded-[2px] bg-brand/60"
              initial={{ height: '16%' }}
              animate={reduce ? { height: `${h}%` } : { height: [`${h * 0.3}%`, `${h}%`, `${h * 0.55}%`] }}
              transition={{ duration: 2.6, delay: i * 0.09, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
            />
          ))}
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-faint">{LAND.telemetry.note}</p>
      </div>
    </motion.aside>
  )
}
