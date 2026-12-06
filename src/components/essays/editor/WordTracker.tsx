// The word tracker: the last thing on the toolbar's right. A 44px bar, 4px
// high, and "412 / 650 words", both moving as the person types. The accent
// colour (the number in the heading colour), the good colour from 90% of the limit, the warn colour past it
// ("662 / 650 words · 12 over"). With words selected: "38 selected of 412".
// The hover text gives the other count and what is left. With no limit:
// "412 words" and no bar. A limit in characters counts characters.

import { countLine } from '../../../lib/essayProgress'
import { cx } from '../../ui'
import type { EditorNow } from './types'

export type TrackerNow = Pick<EditorNow, 'count' | 'words' | 'characters' | 'selected' | 'limit'>

const NUMBER = new Intl.NumberFormat('en-US')
const n = (value: number) => NUMBER.format(value)
const unitOf = (unit: 'words' | 'characters', count: number) => (unit === 'words' ? (count === 1 ? 'word' : 'words') : count === 1 ? 'character' : 'characters')

// The number as the reference draws it: heading colour; good and warn near and past the limit.
const TONE_TEXT = { accent: 'text-heading', good: 'text-good', warn: 'text-warn' } as const
const TONE_BAR = { accent: 'bg-accent', good: 'bg-good-bar', warn: 'bg-warn-bar' } as const

/** What the tracker says, its hover text, and its colour. Plain, for the offline checks. */
export function trackerLine(now: TrackerNow): { first: string; rest: string; over: string; title: string; tone: 'accent' | 'good' | 'warn'; ratio: number; bar: boolean } {
  const { unit, max } = now.limit
  const line = countLine(now.count, now.limit)
  const bar = max !== undefined && max > 0
  // The hover text: the other count, and what is left in the essay's unit.
  const other = unit === 'words' ? `${n(now.characters)} ${unitOf('characters', now.characters)}` : `${n(now.words)} ${unitOf('words', now.words)}`
  const left = bar ? Math.max(0, max - now.count) : undefined
  const title = left === undefined ? other : `${other} · ${n(left)} ${unitOf(unit, left)} left`
  if (now.selected !== undefined && now.selected > 0) return { first: n(now.selected), rest: ` selected of ${n(now.count)}`, over: '', title, tone: line.tone, ratio: line.ratio, bar }
  if (!bar) return { first: n(now.count), rest: ` ${unitOf(unit, now.count)}`, over: '', title, tone: 'accent', ratio: 0, bar }
  return { first: n(now.count), rest: ` / ${n(max)} ${unitOf(unit, max)}`, over: line.over > 0 ? ` · ${n(line.over)} over` : '', title, tone: line.tone, ratio: line.ratio, bar }
}

export function WordTracker({ now, compact, className }: { now: TrackerNow; /** Drops the bar: the first thing to go when the toolbar is short of room. */ compact?: boolean; className?: string }) {
  const t = trackerLine(now)
  return (
    <span data-tracker className={cx('inline-flex shrink-0 items-center gap-2 whitespace-nowrap', className)} title={t.title}>
      {t.bar && !compact && (
        <span data-tracker-bar aria-hidden className="inline-block h-1 w-11 shrink-0 overflow-hidden rounded-xs bg-track">
          {/* The fill moves over 240ms when the count changes (the spec's bar timing; no token holds it), not under reduced motion. */}
          <span className={cx('block h-1 transition-[width] duration-[240ms] motion-reduce:transition-none', TONE_BAR[t.tone])} style={{ width: `${Math.round(t.ratio * 100)}%` }} />
        </span>
      )}
      <span className="text-caption nums text-muted">
        <span className={cx('font-medium', TONE_TEXT[t.tone])}>{t.first}</span>
        {t.rest}
        {t.over && <span className="text-warn">{t.over}</span>}
      </span>
    </span>
  )
}
