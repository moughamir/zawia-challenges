import { lazy, Suspense, useEffect, useState } from 'react'
import { useReducedMotion } from 'motion/react'

const Field = lazy(() => import('../components/SignalFieldCanvas'))

/*
  Only mount the WebGL field when the device can actually use it: WebGL2
  present, motion allowed, no data saver. Otherwise the hero's CSS gradient is
  the whole background and the three.js chunk is never fetched.
*/
function canRender() {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    if (conn?.saveData) return false
    try {
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl2')
      if (!gl) return false
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      return true
    } catch {
      return false
    }
  }
  return false
}

export function SignalField({ className }: { className?: string }) {
  const reduce = useReducedMotion()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setReady(!reduce && canRender())
  }, [reduce])

  if (!ready) return null
  return (
    <Suspense fallback={null}>
      <Field className={className} onLost={() => setReady(false)} />
    </Suspense>
  )
}
