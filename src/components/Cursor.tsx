import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'

/*
  A dot and a lagging ring. Only for fine pointers, only without reduced
  motion, and it steps aside over text fields so it never fights a caret.
*/
export function Cursor() {
  const reduce = useReducedMotion()
  const [enabled, setEnabled] = useState(false)
  const [hover, setHover] = useState(false)
  const [visible, setVisible] = useState(false)
  const x = useMotionValue(-100)
  const y = useMotionValue(-100)
  const rx = useSpring(x, { stiffness: 320, damping: 32, mass: 0.4 })
  const ry = useSpring(y, { stiffness: 320, damping: 32, mass: 0.4 })

  useEffect(() => {
    if (reduce) return
    const mq = window.matchMedia('(pointer: fine)')
    const on = () => setEnabled(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [reduce])

  useEffect(() => {
    if (!enabled) return
    const move = (e: PointerEvent) => {
      x.set(e.clientX)
      y.set(e.clientY)
      const el = e.target as HTMLElement | null
      const field = !!el?.closest('input, textarea, select, [contenteditable="true"]')
      setVisible(!field)
      setHover(!field && !!el?.closest('a, button, [role="button"], summary, label[for]'))
    }
    const leave = () => setVisible(false)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerout', leave)
    document.documentElement.addEventListener('mouseleave', leave)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerout', leave)
      document.documentElement.removeEventListener('mouseleave', leave)
    }
  }, [enabled, x, y])

  if (!enabled || reduce) return null

  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[80] hidden md:block">
      <motion.span
        className="absolute top-0 left-0 size-1.5 rounded-full bg-brand"
        style={{ x, y, translateX: '-50%', translateY: '-50%', opacity: visible ? 1 : 0 }}
      />
      <motion.span
        className="absolute top-0 left-0 rounded-full border border-white/50 transition-[width,height,opacity] duration-200"
        style={{ x: rx, y: ry, translateX: '-50%', translateY: '-50%', width: hover ? 44 : 30, height: hover ? 44 : 30, opacity: visible ? 0.7 : 0, mixBlendMode: 'difference' }}
      />
    </div>,
    document.body,
  )
}
