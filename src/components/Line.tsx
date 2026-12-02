// The line: everything ordered in time is dots on one thin line. Today's
// schedule, a student's coming weeks, a thread of messages, the activity log,
// past meetings, the application year. The line runs from the centre of the
// first dot to the centre of the last, and draws once when it first appears.

import type { CSSProperties, ReactNode } from 'react'
import { Spark } from './Logo'

export type DotKind = 'now' | 'next' | 'later' | 'past' | 'late' | 'ai'

const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

const DOT: Record<Exclude<DotKind, 'ai'>, string> = {
  now: 'bg-primary ring-[3px] ring-accent-soft',
  next: 'bg-primary',
  later: 'bg-surface ring-[1.5px] ring-inset ring-line-strong',
  past: 'bg-thread',
  late: 'bg-bad',
}

/** One dot, 9px, or the spark at 12px for something the assistant wrote. */
export function Dot({ kind, index = 0, className }: { kind: DotKind; index?: number; className?: string }) {
  const style = { '--i': index } as CSSProperties
  if (kind === 'ai') return <Spark size={12} className={join('line-dot relative', className)} />
  return <span aria-hidden data-dot={kind} style={style} className={join('line-dot relative block h-[9px] w-[9px] shrink-0 rounded-full', DOT[kind], className)} />
}

export interface LineEntry {
  key: string
  kind: DotKind
  /** The time or the date, in the 64px column left of the dot. Only shown when the list has times. */
  when?: ReactNode
  /** Row title. */
  title?: ReactNode
  /** One caption line. */
  caption?: ReactNode
  /** Something at the right of the title: one text action. */
  action?: ReactNode
  /** Anything under the caption: a Paper, buttons. */
  children?: ReactNode
  /** The whole row's tooltip. */
  hint?: string
}

/**
 * A vertical line of entries. `times` shows the 64px column. Each row is at
 * least 48px so the dots sit a steady distance apart; a row with a Paper under
 * it grows and the line follows.
 */
export function Line({ entries, times = false, label, className, rowClassName, indent }: { entries: LineEntry[]; times?: boolean; label?: string; className?: string; rowClassName?: string; /** Extra space to the left of one entry's content: a reply sits further right. */ indent?: (entry: LineEntry) => boolean }) {
  if (entries.length === 0) return null
  return (
    <ol aria-label={label} data-line className={join('flex flex-col', className)}>
      {entries.map((e, i) => {
        const first = i === 0
        const last = i === entries.length - 1
        return (
          <li key={e.key} title={e.hint} className={join('flex min-h-12 items-stretch', rowClassName)}>
            {times && <span className="nums text-caption w-16 shrink-0 whitespace-nowrap pt-[15px] text-muted">{e.when}</span>}
            {/* The gutter: the thread behind, the dot on it. The dot's centre is 24px from the top of every row. */}
            <span aria-hidden className="relative flex w-6 shrink-0 justify-center">
              {entries.length > 1 && (
                <span
                  className="line-thread absolute left-1/2 w-[1.5px] -translate-x-1/2"
                  style={{ top: first ? 24 : 0, bottom: last ? 'calc(100% - 24px)' : 0, animationDelay: `${Math.min(i, 8) * 30}ms` }}
                />
              )}
              <span className={e.kind === 'ai' ? 'mt-[18px]' : 'mt-[19.5px]'}>
                <Dot kind={e.kind} index={Math.min(i, 12)} />
              </span>
            </span>
            <div className={join('min-w-0 flex-1 py-3 pl-3', indent?.(e) && 'pl-[60px]')}>
              {(e.title || e.action) && (
                <div className="flex min-w-0 items-baseline justify-between gap-3">
                  <div className="text-row min-w-0">{e.title}</div>
                  {e.action && <div className="shrink-0">{e.action}</div>}
                </div>
              )}
              {e.caption && <div className="text-caption text-muted">{e.caption}</div>}
              {e.children}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export interface LinePoint {
  key: string
  /** 0 to 1 along the line. */
  at: number
  kind: DotKind
  /** What the tooltip says. */
  hint?: string
}

/** The horizontal line: the application year, with labels under its ends and under today. */
export function HorizontalLine({ points, labels, label, className }: { points: LinePoint[]; labels?: { at: number; text: string; /** Which edge of the label sits at `at`: the default is its centre. */ anchor?: 'start' | 'end' }[]; label: string; className?: string }) {
  return (
    <div role="img" aria-label={label} data-line="horizontal" className={join('relative h-12', className)}>
      <span aria-hidden data-orientation="horizontal" className="line-thread absolute inset-x-0 top-3 h-[1.5px]" />
      {points.map((p, i) => (
        <span key={p.key} title={p.hint} className="absolute top-3 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center" style={{ left: `${Math.min(1, Math.max(0, p.at)) * 100}%` }}>
          <Dot kind={p.kind} index={Math.min(i, 12)} />
        </span>
      ))}
      {labels?.map((l) => (
        <span key={l.text} aria-hidden className={join('text-caption absolute top-7 whitespace-nowrap text-muted', l.anchor === 'start' || l.at <= 0.02 ? '' : l.anchor === 'end' || l.at >= 0.98 ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: `${l.at * 100}%` }}>
          {l.text}
        </span>
      ))}
    </div>
  )
}
