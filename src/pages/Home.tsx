import { Band } from '../components/kinetic'
import { LAND } from '../content'
import { LandingClose } from '../sections/LandingClose'
import { LandingFlow } from '../sections/LandingFlow'
import { LandingHero } from '../sections/LandingHero'
import { LandingSignal } from '../sections/LandingSignal'
import { LandingSplit } from '../sections/LandingSplit'

/* The landing: a signal room rather than a stack of marketing sections. */
export function Home() {
  return (
    <>
      <LandingHero />
      <div aria-hidden className="relative z-10 -mt-10 space-y-3 overflow-hidden sm:-mt-14">
        <Band words={LAND.bands} tone="mint" tilt={-2.2} />
        <Band words={[...LAND.bands].reverse()} reversed tilt={1.3} />
      </div>
      <LandingSplit />
      <LandingFlow />
      <LandingSignal />
      <LandingClose />
    </>
  )
}
