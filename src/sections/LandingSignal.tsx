import { useEffect, useState } from 'react'

import { Badge } from '../components/Badge'
import { Container } from '../components/Container'
import { Band, Counter, Rise, Words } from '../components/kinetic'
import { LAND, STATS, TESTIMONIALS } from '../content'
import { QUESTIONS } from '../data'
import { fetchStats } from '../lib/api'
import type { SiteStats } from '../lib/api'

const SKILLS = [...new Set(QUESTIONS.map((q) => q.skill))]

/* Real counts from the Supabase-backed API, a sample report quote, and the skills the library actually covers. */
export function LandingSignal() {
  const [stats, setStats] = useState<SiteStats | null>(null)
  useEffect(() => {
    fetchStats().then(setStats).catch(() => setStats(null))
  }, [])
  const quote = TESTIMONIALS.quotes[0]!

  return (
    <section aria-labelledby="signal-title" className="relative overflow-hidden py-24 sm:py-28">
      <Container wide>
        <Rise className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] tracking-[0.26em] text-brand-text uppercase">{LAND.signal.eyebrow}</p>
            <h2 id="signal-title" className="mt-3 text-[clamp(30px,4.4vw,54px)] leading-[1.02] tracking-[-0.03em]">
              <Words text={LAND.signal.title} />
            </h2>
          </div>
          <p className="max-w-[34ch] text-[14px] leading-relaxed text-faint">{STATS.note}</p>
        </Rise>

        <dl className="mt-12 grid gap-px overflow-hidden rounded-[24px] bg-line sm:grid-cols-2 lg:grid-cols-4">
          {STATS.items.map((s) => (
            <div key={s.key} className="bg-bg px-6 py-8">
              <dt className="font-mono text-[11px] tracking-[0.18em] text-faint uppercase">{s.label}</dt>
              <dd className="mt-4 text-[clamp(44px,6vw,72px)] leading-none tracking-[-0.04em] text-brand-text">
                {stats ? <Counter value={stats[s.key]} /> : <span aria-hidden>–</span>}
                {!stats && <span className="sr-only">Loading</span>}
              </dd>
            </div>
          ))}
        </dl>

        <Rise className="mt-10 grid gap-6 rounded-[24px] bg-surface p-7 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start sm:p-9">
          <div className="flex items-center gap-2">
            <Badge>Sample</Badge>
            <span className="font-mono text-[11px] tracking-[0.18em] text-faint uppercase">report</span>
          </div>
          <div>
            <blockquote className="max-w-[62ch] text-[18px] leading-relaxed text-fg sm:text-[20px]">“{quote.quote}”</blockquote>
            <p className="mt-3 text-[13.5px] text-muted">
              {quote.name}, {quote.role}
            </p>
          </div>
        </Rise>
      </Container>

      <div className="mt-16">
        <Band words={SKILLS} tilt={-1.2} />
      </div>
    </section>
  )
}
