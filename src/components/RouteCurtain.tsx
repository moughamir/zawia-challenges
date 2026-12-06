import { motion } from 'motion/react'

/*
  Four panels that sweep up over the old page, hold while the new route mounts
  and scrolls, then sweep out. App owns the timing; this is only paint.
*/
export function RouteCurtain({ label, out }: { label: string; out: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {[0, 1, 2, 3].map((i) => (
        <motion.div
          key={i}
          className="absolute inset-y-0 bg-[#071113]"
          style={{ left: `${i * 25}%`, width: '25.2%' }}
          initial={{ y: '101%' }}
          animate={{ y: out ? '-101%' : '0%' }}
          transition={{ duration: 0.34, delay: out ? i * 0.045 : i * 0.05, ease: [0.76, 0, 0.24, 1] }}
        >
          {i === 2 && <span className="absolute inset-x-0 top-0 h-px bg-brand/70" />}
        </motion.div>
      ))}
      <motion.div className="absolute inset-0 grid place-items-center" initial={{ opacity: 0 }} animate={{ opacity: out ? 0 : 1 }} transition={{ duration: 0.2, delay: out ? 0 : 0.22 }}>
        <p className="font-mono text-[11px] tracking-[0.3em] text-muted uppercase">{label}</p>
      </motion.div>
    </div>
  )
}
