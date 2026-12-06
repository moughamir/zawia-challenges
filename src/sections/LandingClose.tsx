import { ArrowRight } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { Magnetic, Rise, Words } from '../components/kinetic'
import { LAND } from '../content'

/* The close: two lines of display type and one action, over a slow ring. */
export function LandingClose() {
  const reduce = useReducedMotion()
  return (
    <section aria-labelledby="close-title" className="relative overflow-hidden pb-24 pt-6 sm:pb-32">
      <div aria-hidden className="absolute inset-0 -z-20 bg-[radial-gradient(ellipse_60%_70%_at_50%_110%,#0d3a33_0%,#071516_55%,transparent_100%)]" />
      <div aria-hidden className="noise absolute inset-0 -z-10" />
      <Container wide>
        <div className="relative overflow-hidden rounded-[32px] border border-line px-6 py-20 text-center sm:py-28">
          <motion.span
            aria-hidden
            className="absolute top-1/2 left-1/2 -z-10 size-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-brand/15"
            animate={reduce ? undefined : { rotate: 360 }}
            transition={{ duration: 80, repeat: Infinity, ease: 'linear' }}
          />
          <Rise>
            <p className="font-mono text-[11px] tracking-[0.26em] text-brand-text uppercase">{LAND.close.kicker}</p>
          </Rise>
          <h2 id="close-title" className="mt-5 text-[clamp(40px,8vw,112px)] leading-[0.86] font-normal tracking-[-0.05em] uppercase">
            <span className="block">
              <Words text={LAND.close.line1} />
            </span>
            <span className="mt-1 block">
              <Words text={LAND.close.line2} delay={0.12} wordClassName="text-mint" />
            </span>
          </h2>
          <p className="mx-auto mt-6 max-w-[46ch] text-[16.5px] leading-relaxed text-muted">{LAND.close.sub}</p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Magnetic strength={12}>
              <ButtonLink href={LAND.close.primary.href} size="lg">
                {LAND.close.primary.label}
              </ButtonLink>
            </Magnetic>
            <ButtonLink href={LAND.close.secondary.href} variant="dark" size="lg" iconRight={<ArrowRight className="size-4" />}>
              {LAND.close.secondary.label}
            </ButtonLink>
          </div>
        </div>
      </Container>
    </section>
  )
}
