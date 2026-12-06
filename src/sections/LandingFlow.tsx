import { useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react'

import { Container } from '../components/Container'
import { useWide, Words } from '../components/kinetic'
import { LAND } from '../content'

type Step = (typeof LAND.flow.steps)[number]

/*
  The loop: on wide screens the section pins and the four steps travel
  sideways as you scroll, their progress drawn along the bottom edge. On
  narrow screens or with reduced motion they are ordinary stacked cards.
*/
export function LandingFlow() {
  const wide = useWide(1024)
  const reduce = useReducedMotion()
  const pinned = wide && !reduce
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const x = useTransform(scrollYProgress, [0, 1], ['0%', '-63%'])
  const bar = useTransform(scrollYProgress, [0, 1], ['0%', '100%'])

  return (
    <section aria-labelledby="flow-title" className="relative border-y border-line bg-[linear-gradient(180deg,#050b0d,#081416_50%,#050b0d)]">
      <Container wide className="pt-20 sm:pt-24">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] tracking-[0.26em] text-brand-text uppercase">{LAND.flow.eyebrow}</p>
            <h2 id="flow-title" className="mt-3 max-w-[18ch] text-[clamp(30px,4.4vw,54px)] leading-[1.02] tracking-[-0.03em]">
              <Words text={LAND.flow.title} />
            </h2>
          </div>
          <p className="flex items-center gap-2 font-mono text-[11px] tracking-[0.18em] text-faint uppercase">
            {LAND.flow.hint}
            <ArrowRight aria-hidden className="size-4" />
          </p>
        </div>
      </Container>

      {pinned ? (
        <div ref={ref} className="relative h-[340vh]">
          <div className="sticky top-0 flex h-screen items-center overflow-hidden">
            <motion.div style={{ x }} className="flex gap-6 pl-[max(1rem,calc((100vw-1360px)/2))] will-change-transform">
              {LAND.flow.steps.map((s, i) => (
                <Panel key={s.n} step={s} index={i} />
              ))}
              <div className="flex w-[40vw] shrink-0 items-center">
                <p className="font-mono text-[12px] tracking-[0.22em] text-faint uppercase">end of loop</p>
              </div>
            </motion.div>
            <div aria-hidden className="absolute inset-x-0 bottom-10 mx-auto h-px w-[min(80vw,900px)] bg-line">
              <motion.div style={{ width: bar }} className="h-full bg-brand" />
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto mt-10 grid max-w-[1360px] gap-5 px-4 pb-20 sm:px-6 lg:px-8">
          {LAND.flow.steps.map((s, i) => (
            <Panel key={s.n} step={s} index={i} stacked />
          ))}
        </div>
      )}
    </section>
  )
}

function Panel({ step, index, stacked }: { step: Step; index: number; stacked?: boolean }) {
  return (
    <article
      className={`relative flex shrink-0 flex-col justify-between overflow-hidden rounded-[26px] bg-surface p-8 ring-1 ring-inset ring-line sm:p-10 ${
        stacked ? 'min-h-[300px]' : 'h-[58vh] max-h-[620px] min-h-[460px] w-[74vw] max-w-[860px]'
      }`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -top-6 right-0 text-[clamp(120px,15vw,210px)] leading-none font-normal tracking-[-0.05em] text-outline opacity-25"
      >
        {step.n}
      </span>

      <div className="relative flex items-center gap-3 font-mono text-[11px] tracking-[0.24em] text-faint uppercase">
        <span aria-hidden className="size-1.5 rotate-45 bg-brand" />
        step {step.n} / 04
      </div>

      <div className="relative mt-8">
        <h3 className="text-[clamp(40px,5.4vw,78px)] leading-[0.92] tracking-[-0.04em] uppercase">{step.title}</h3>
        <p className="mt-4 max-w-[46ch] text-[15.5px] leading-relaxed text-muted">{step.body}</p>
      </div>

      <div className="relative mt-8 flex items-end justify-between gap-6">
        <span className="font-mono text-[11px] tracking-[0.2em] text-faint uppercase">{step.meta}</span>
        <Art index={index} />
      </div>
    </article>
  )
}

/* Decorative miniatures: the four things a step leaves behind. */
function Art({ index }: { index: number }) {
  if (index === 0) {
    return (
      <div aria-hidden className="hidden w-40 flex-col gap-1.5 sm:flex">
        {[82, 56, 68, 40].map((w, i) => (
          <span key={i} className="h-1 rounded-full bg-white/12" style={{ width: `${w}%` }} />
        ))}
      </div>
    )
  }
  if (index === 1) {
    return (
      <div aria-hidden className="hidden gap-1.5 sm:flex">
        {['pass', 'pass', 'pass', 'fail'].map((s, i) => (
          <span key={i} className={`rounded-[6px] px-2 py-1 font-mono text-[10px] ${s === 'pass' ? 'bg-brand/15 text-brand-text' : 'bg-danger/15 text-danger'}`}>
            {s}
          </span>
        ))}
      </div>
    )
  }
  if (index === 2) {
    return (
      <div aria-hidden className="hidden size-16 place-items-center rounded-full border border-brand/40 text-[15px] text-brand-text sm:grid">
        100%
      </div>
    )
  }
  return (
    <div aria-hidden className="hidden w-40 flex-col gap-2 sm:flex">
      {[92, 64, 38].map((w, i) => (
        <span key={i} className="h-1.5 rounded-full bg-brand/40" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}
