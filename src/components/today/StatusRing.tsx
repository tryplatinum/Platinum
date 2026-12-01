// The caseload as a ring, one segment for each status. It is a picture of the
// rows beside it: the same counts are there in words, so nothing is told by
// colour alone. It draws once when it arrives.

import type { CaseloadShare } from '../../lib/today'
import type { StudentStatus } from '../../lib/derive'
import { STATUS_LABEL, cx } from '../ui'

export const STATUS_STROKE: Record<StudentStatus, string> = { behind: 'stroke-bad-bar', slipping: 'stroke-warn-bar', on_track: 'stroke-good-bar', new: 'stroke-accent' }
export const STATUS_DOT: Record<StudentStatus, string> = { behind: 'bg-bad-bar', slipping: 'bg-warn-bar', on_track: 'bg-good-bar', new: 'bg-accent' }

/** The space left between two segments, out of 100 round the ring. */
const GAP = 1.2
/** A radius whose circle is 100 round, so a segment's length is its share in percent. */
const R = 100 / (2 * Math.PI)

export function StatusRing({ parts, total, className }: { parts: CaseloadShare[]; total: number; className?: string }) {
  const shown = parts.filter((p) => p.count > 0)
  const gap = shown.length > 1 ? GAP : 0
  let start = 0
  const words = parts.map((p) => `${p.count} ${STATUS_LABEL[p.status].toLowerCase()}`).join(', ')
  return (
    <div role="img" aria-label={`${total} active ${total === 1 ? 'student' : 'students'}: ${words}`} className={cx('relative aspect-square', className)}>
      <svg viewBox="0 0 40 40" className="block h-full w-full -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r={R} fill="none" strokeWidth="3.6" className="stroke-track" />
        {shown.map((p) => {
          const length = Math.max(0.6, p.share * 100 - gap)
          const offset = -start
          start += p.share * 100
          return <circle key={p.status} cx="20" cy="20" r={R} fill="none" strokeWidth="3.6" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={offset} className={cx('motion-ring', STATUS_STROKE[p.status])} />
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <span className="nums font-display text-[28px] font-semibold leading-none text-heading">{total}</span>
        <span className="mt-1 text-xs text-muted">active</span>
      </div>
    </div>
  )
}
