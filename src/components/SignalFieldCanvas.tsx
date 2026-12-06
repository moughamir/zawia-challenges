import { useSignalField } from '../lib/useSignalField'

/** The three.js half of the hero field. Loaded on demand, never on first paint. */
export default function SignalFieldCanvas({ className, onLost }: { className?: string; onLost?: () => void }) {
  const ref = useSignalField(onLost)
  return <canvas ref={ref} aria-hidden className={className} />
}
