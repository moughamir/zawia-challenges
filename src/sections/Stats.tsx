import { useEffect, useState } from 'react'

import { Container } from '../components/Container'
import { CountUp } from '../components/Misc'
import { STATS } from '../content'
import { fetchStats } from '../lib/api'
import type { SiteStats } from '../lib/api'

export function Stats() {
  const [stats, setStats] = useState<SiteStats | null>(null)
  useEffect(() => {
    fetchStats().then(setStats).catch(() => setStats(null))
  }, [])
  return (
    <section aria-label="Results" className="border-y border-white/6 bg-[linear-gradient(180deg,#071214,#050b0d)] py-16">
      <Container>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
          {STATS.items.map((s) => (
            <div key={s.key} className="border-l border-brand/25 pl-5">
              <dt className="text-[14.5px] text-muted">{s.label}</dt>
              <dd className="mt-2 text-[40px] leading-none font-normal tracking-[-0.03em] text-mint sm:text-[52px]">
                {stats ? <CountUp value={stats[s.key]} /> : <span aria-hidden>–</span>}
                {!stats && <span className="sr-only">Loading</span>}
              </dd>
            </div>
          ))}
        </dl>
        {stats && <p className="mt-8 text-[13px] text-faint">{STATS.note}</p>}
      </Container>
    </section>
  )
}
