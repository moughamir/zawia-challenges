import { ArrowUpRight } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { Container } from '../components/Container'
import { Rise, Words } from '../components/kinetic'
import { LAND } from '../content'
import { Link } from '../lib/router'

type Side = typeof LAND.split.builders

/*
  The two audiences share one seam. The cards sit slightly rotated against a
  drawn centre line; on hover the rotation settles and the outline word fills.
*/
export function LandingSplit() {
  return (
    <section id="solutions" aria-labelledby="split-title" className="relative overflow-hidden py-24 sm:py-32">
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-px bg-gradient-to-r from-transparent via-brand/25 to-transparent" />
      <Container wide>
        <Rise className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] tracking-[0.26em] text-brand-text uppercase">{LAND.split.eyebrow}</p>
            <h2 id="split-title" className="mt-3 max-w-[20ch] text-[clamp(32px,4.6vw,58px)] leading-[1.02] tracking-[-0.03em]">
              <Words text={LAND.split.title} />
            </h2>
          </div>
          <p className="max-w-[30ch] text-[14px] leading-relaxed text-faint">One question bank, one runner, one report. The only thing that changes is which side of the table you sit on.</p>
        </Rise>

        <div className="relative mt-12 grid gap-5 lg:grid-cols-2">
          <div aria-hidden className="absolute top-[-8%] left-1/2 hidden h-[116%] w-px -translate-x-1/2 bg-[repeating-linear-gradient(to_bottom,rgb(69_232_160/0.35)_0_6px,transparent_6px_14px)] lg:block" />
          <SideCard data={LAND.split.builders} tilt={-1.1} />
          <SideCard data={LAND.split.hiring} tilt={1.1} />
        </div>
      </Container>
    </section>
  )
}

function SideCard({ data, tilt }: { data: Side; tilt: number }) {
  const reduce = useReducedMotion()
  return (
    <motion.article
      style={{ rotate: tilt }}
      whileHover={reduce ? undefined : { rotate: 0, y: -8 }}
      transition={{ type: 'spring', stiffness: 200, damping: 22 }}
      className="depth group relative flex min-h-[420px] flex-col overflow-hidden rounded-[26px] bg-surface p-7 transition-colors hover:bg-surface-2 sm:p-9"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -top-2 -right-4 text-[clamp(58px,8.6vw,116px)] leading-none font-normal tracking-[-0.04em] text-outline opacity-45 transition-opacity group-hover:opacity-80"
      >
        {data.word}
      </span>

      <div className="relative flex items-center gap-3 font-mono text-[11px] tracking-[0.22em] uppercase">
        <span className="text-brand-text">{data.n}</span>
        <span className="h-px w-8 bg-line-strong" />
        <span className="text-faint">{data.kicker}</span>
      </div>

      <p className="relative mt-16 max-w-[34ch] text-[20px] leading-snug text-fg sm:mt-20 sm:text-[23px]">{data.body}</p>

      <ul className="relative mt-6 flex flex-col gap-2.5 text-[14.5px] text-muted">
        {data.points.map((p) => (
          <li key={p} className="flex items-start gap-2.5">
            <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rotate-45 bg-brand" />
            {p}
          </li>
        ))}
      </ul>

      <Link
        href={data.cta.href}
        className="relative mt-auto inline-flex w-fit min-h-11 items-center gap-1.5 rounded-[10px] border-b border-line-strong pb-1 pt-4 text-[15px] text-fg transition-colors hover:border-brand/60 hover:text-brand-text"
      >
        {data.cta.label}
        <ArrowUpRight aria-hidden className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>
    </motion.article>
  )
}
