import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { animate, motion, useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react'

import { cx } from '../lib/cx'

/* Motion primitives the landing page is built from. Everything here defers to prefers-reduced-motion. */

export const SPRING = { type: 'spring', stiffness: 120, damping: 20, mass: 0.7 } as const

/** True at or above `min` pixels. The pinned section needs a wide, tall viewport. */
export function useWide(min = 900) {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${min}px)`)
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [min])
  return wide
}

/** A line of display type: each word rises out of its own clip box, in order. */
export function Words({ text, className, delay = 0, outline, wordClassName }: { text: string; className?: string; delay?: number; outline?: boolean; wordClassName?: string }) {
  const reduce = useReducedMotion()
  return (
    <span className={cx('inline', className)}>
      {text.split(' ').map((word, i) => (
        <span key={`${word}-${i}`} className="inline-block overflow-hidden pr-[0.2em] pb-[0.09em] align-bottom">
          <motion.span
            className={cx('inline-block will-change-transform', outline && 'text-outline', wordClassName)}
            initial={reduce ? false : { y: '112%', rotate: 4 }}
            animate={{ y: 0, rotate: 0 }}
            transition={{ ...SPRING, delay: delay + i * 0.06 }}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </span>
  )
}

/** Follows the pointer a few pixels, then springs home. Wraps a link or a small glyph. */
export function Magnetic({ children, strength = 16, className }: { children: ReactNode; strength?: number; className?: string }) {
  const reduce = useReducedMotion()
  const x = useSpring(0, { stiffness: 260, damping: 18 })
  const y = useSpring(0, { stiffness: 260, damping: 18 })
  return (
    <motion.div
      className={cx('inline-block', className)}
      style={{ x, y }}
      onPointerMove={(e) => {
        if (reduce) return
        const r = e.currentTarget.getBoundingClientRect()
        x.set(((e.clientX - r.left) / r.width - 0.5) * strength)
        y.set(((e.clientY - r.top) / r.height - 0.5) * strength)
      }}
      onPointerLeave={() => {
        x.set(0)
        y.set(0)
      }}
    >
      {children}
    </motion.div>
  )
}

/** A repeating strip of display words. Two identical halves, translated by exactly half. */
export function Band({ words, reversed = false, tilt = 0, tone = 'dark' }: { words: string[]; reversed?: boolean; tilt?: number; tone?: 'dark' | 'mint' }) {
  const run = [...words, ...words, ...words, ...words]
  return (
    <div
      className={cx('group relative flex w-[108%] -ml-[4%] overflow-hidden border-y py-2.5', tone === 'mint' ? 'border-transparent bg-brand text-on-brand' : 'border-line bg-bg')}
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <div className={cx('flex w-max animate-marquee items-center group-hover:[animation-play-state:paused]', reversed && '[animation-direction:reverse]')} aria-hidden>
        {[0, 1].map((half) => (
          <div key={half} className="flex items-center">
            {run.map((w, i) => (
              <span key={`${half}-${i}`} className={cx('flex items-center gap-7 px-7 text-[clamp(20px,3.1vw,42px)] leading-none font-normal tracking-[-0.02em] whitespace-nowrap uppercase', tone === 'dark' && 'text-outline')}>
                {w}
                <span className={cx('size-1.5 rotate-45', tone === 'mint' ? 'bg-on-brand/60' : 'bg-brand/70')} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Counts up once, when the number first scrolls into view. */
export function Counter({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '0px 0px -12% 0px' })
  const reduce = useReducedMotion()
  const mv = useMotionValue(0)
  // With reduced motion the number is correct from the first frame, not after it scrolls in.
  const [shown, setShown] = useState(reduce ? value : 0)
  useEffect(() => {
    if (!inView) return
    if (reduce) {
      setShown(value)
      return
    }
    return animate(mv, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setShown(Math.round(v)) }).stop
  }, [inView, value, reduce, mv])
  return (
    <span ref={ref} className={className}>
      {shown}
    </span>
  )
}

/** Fades and lifts its children the first time they are seen. */
export function Rise({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ ...SPRING, delay }}
    >
      {children}
    </motion.div>
  )
}
