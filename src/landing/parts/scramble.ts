import { clamp } from './motion'

/** Characters a scramble leaves alone: spaces and punctuation, Latin and Chinese. */
export const KEEP = /[\s，。：、,.:’!?]/

/**
 * Writes each target's settled text (its `data-t`, or what it holds now) with the
 * not-yet-settled characters drawn from `pool`, over `ms`. Returns a cancel that
 * settles the text at once. The caller keeps a settled copy for a screen reader
 * (the scrambling element is `aria-hidden`) and does not call this with reduced motion.
 */
export function scramble(targets: HTMLElement[], pool: string, ms: number, keep: RegExp = KEEP): () => void {
  const finals = targets.map((t) => t.dataset.t ?? t.textContent ?? '')
  const start = performance.now()
  let frame = 0
  const step = (now: number) => {
    const k = clamp((now - start) / ms)
    targets.forEach((t, i) => {
      const f = finals[i]
      const n = Math.floor(k * f.length)
      let out = f.slice(0, n)
      for (let j = n; j < f.length; j++) out += keep.test(f[j]) ? f[j] : pool[Math.floor(Math.random() * pool.length)]
      t.textContent = out
    })
    if (k < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => {
    cancelAnimationFrame(frame)
    targets.forEach((t, i) => (t.textContent = finals[i]))
  }
}
