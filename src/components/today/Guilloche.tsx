// The one background element in the product: the engraved line work of a
// diploma or a transcript seal (guilloche), behind the Today header and
// nowhere else. Each band is one wavy ring drawn once and turned a little at a
// time, which is how an engraver's rose engine makes it. Decoration only: it is
// hidden from a screen reader, takes no pointer, and fades out before it
// reaches the heading.

import { useId } from 'react'
import { cx } from '../ui'

/** A closed ring whose radius rises and falls `waves` times: r = radius + depth · sin(waves · θ). */
function ring(radius: number, depth: number, waves: number): string {
  const steps = waves * 16
  let d = ''
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2
    const r = radius + depth * Math.sin(waves * t)
    d += `${i === 0 ? 'M' : 'L'}${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`
  }
  return `${d}Z`
}

/** Outside in: radius, depth of the wave, waves round the ring, and how many turned copies weave the band. */
const BANDS = [
  { radius: 236, depth: 12, waves: 30, copies: 6 },
  { radius: 176, depth: 34, waves: 14, copies: 14 },
  { radius: 96, depth: 22, waves: 9, copies: 10 },
].map((b) => ({ ...b, d: ring(b.radius, b.depth, b.waves) }))

/** The plain circles that close each band, as on a seal. */
const RULES = [252, 220, 216, 136, 132, 70, 30]

export function Guilloche({ className }: { className?: string }) {
  const id = useId()
  return (
    <svg aria-hidden focusable="false" viewBox="-256 -256 512 512" fill="none" stroke="currentColor" strokeWidth="0.6" className={cx('pointer-events-none text-engrave', className)}>
      <defs>
        {BANDS.map((b, i) => (
          <path key={i} id={`${id}-${i}`} d={b.d} />
        ))}
      </defs>
      {BANDS.map((b, i) =>
        // One wave is 360 / waves degrees: the copies are spread across it, so the band closes on itself.
        Array.from({ length: b.copies }, (_, j) => <use key={`${i}-${j}`} href={`#${id}-${i}`} transform={`rotate(${((360 / b.waves) * j) / b.copies})`} />),
      )}
      {RULES.map((r) => (
        <circle key={r} r={r} />
      ))}
    </svg>
  )
}
