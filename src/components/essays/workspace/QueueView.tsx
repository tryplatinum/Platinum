// Screen C, `Essays` in the sidebar: the counselor's queue. Not a list of every
// essay, only what waits on the counselor, in three groups (Read, Answer,
// Nudge), each a 32px group head and 52px rows with one `sm` button each, and
// no filled button on the page. `New essay` sits on the heading's line. On the right, a 240px column of deadlines by
// date; under 1024px it goes below the list. J and K move through the rows and
// Enter opens one. Layout only: it holds no data, calls no service and knows no
// route. Every line, count and heading comes from src/lib/essayQueue.ts.
//
// Sizes are the reference's (design/reference/essay-workspace/AllEssays.dc.html):
// the row's four columns, 32px group heads, 52px rows, 40px deadline rows, the
// 48px gap and the 240px column, inside the reference's 1040px.

import { useEffect, useRef, useState } from 'react'
import type { QueueGroup, QueueItem } from '../../../../shared/essayWorkspace'
import type { EssayQueue, QueueDeadline } from '../../../lib/essayQueue'
import { Skeleton, cx } from '../../ui'
import { UNFILLED_SM } from './PlanPage'

export interface QueueViewProps {
  queue: EssayQueue
  /** The data is still being read. */
  loading?: boolean
  /** It could not be read: one line, with Try again. */
  problem?: string
  onRetry?: () => void
  /** Opens the essay (Read, Enter on a row, or a press on the row). `tab` is 'chat' for Reply. */
  onOpen: (item: QueueItem, tab?: 'chat' | 'plan') => void
  /** `Draft a reminder`. */
  onRemind: (item: QueueItem) => void
  /** `Set a step`: opens the essay on its Plan tab. */
  onSetStep: (item: QueueItem) => void
  /** `New essay`, on the heading's line. Absent: no button. */
  onNewEssay?: () => void
  /** A press on a deadline date. Absent: the dates are plain text. */
  onDeadline?: (date: string) => void
}

/**
 * Student, what changed over the essay's name, when, and the button: the reference's
 * `200px minmax(0,1fr) 120px 140px`. The list is a size container, so where it is narrower than
 * the reference's 752px the student column gives way first, down to 120px, and the middle keeps
 * its 244px; only past that does the middle shrink. The fixed columns and three 16px gaps are 308px.
 */
export const QUEUE_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_auto] @xl:grid-cols-[clamp(120px,100cqw_-_552px,200px)_minmax(0,1fr)_120px_140px] items-center gap-x-4'

/** Under 576px of list (a phone) the four columns do not fit: the name, the line and the date stack on the left and the button stays on the right. */
const NARROW = { row: 'min-h-13 @max-xl:py-2 @xl:h-13', middle: '@max-xl:col-start-1 @max-xl:row-start-2', when: '@max-xl:col-start-1 @max-xl:row-start-3', action: '@max-xl:col-start-2 @max-xl:row-start-1 @max-xl:row-span-3' }

/** A view heading: "Essays", and each group's name. */
const HEAD = 'text-row'

/** The group head: 32px, its name on the left and its count on the right. */
const GROUP_HEAD = 'mt-3 flex h-8 items-center justify-between'

/** The row's hover fill: the row itself, square, no wider than the row. */
const ROW_FILL = 'relative isolate hover:bg-surface-2 focus-within:bg-surface-2'

/** The row J and K have reached: the app's selected row (`row`'s accent-soft fill and 2px primary edge), drawn square on the row itself. */
const ROW_REACHED = 'relative isolate bg-accent-soft shadow-[inset_2px_0_0_var(--color-primary)]'

const GROUPS: { key: QueueGroup; name: string }[] = [
  { key: 'read', name: 'Read' },
  { key: 'answer', name: 'Answer' },
  { key: 'nudge', name: 'Nudge' },
]

const ACTION_WORD: Record<QueueItem['action'], string> = { read: 'Read', reply: 'Reply', remind: 'Draft a reminder', set_step: 'Set a step' }

/** What the row's button does: Read opens the essay, Reply opens it on Chat, and the two nudges their own. */
export function pressAction(item: QueueItem, on: Pick<QueueViewProps, 'onOpen' | 'onRemind' | 'onSetStep'>): void {
  if (item.action === 'reply') on.onOpen(item, 'chat')
  else if (item.action === 'remind') on.onRemind(item)
  else if (item.action === 'set_step') on.onSetStep(item)
  else on.onOpen(item)
}

const rowId = (item: QueueItem) => `queue-row-${item.group}-${item.essayId}`

/** Focus is in a place that takes typing: J, K and Enter are its own there. */
function typing(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}

/** "Essays", and `New essay` on its right: unfilled, as every button on this page is. */
function Heading({ onNewEssay }: Pick<QueueViewProps, 'onNewEssay'>) {
  if (!onNewEssay) return <h1 className={HEAD}>Essays</h1>
  return (
    <div className="flex items-center justify-between gap-3">
      <h1 className={HEAD}>Essays</h1>
      <button type="button" data-queue-new className={UNFILLED_SM} onClick={onNewEssay}>
        New essay
      </button>
    </div>
  )
}

export function QueueView(props: QueueViewProps) {
  const { queue, loading, problem, onRetry, onOpen, onDeadline } = props
  const items = [...queue.read, ...queue.answer, ...queue.nudge]
  const [reached, setReached] = useState(-1)
  const opens = useRef<(HTMLButtonElement | null)[]>([])
  const at = reached < items.length ? reached : items.length - 1
  const live = !loading && !problem

  // J and K move through the rows in the order they are listed; Enter opens the row reached.
  useEffect(() => {
    if (!live || items.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return
      if (document.querySelector('dialog[open], [data-command-bar], [role="menu"]')) return
      const key = e.key.toLowerCase()
      if (key === 'j' || key === 'k') {
        e.preventDefault()
        const to = at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + (key === 'j' ? 1 : -1)))
        setReached(to)
        opens.current[to]?.focus()
      } else if (e.key === 'Enter' && at >= 0 && (e.target === document.body || e.target === document.documentElement)) {
        // On a button, Enter is the button's own press.
        e.preventDefault()
        onOpen(items[at])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // Subscribed again on every render: the handler reads what is on screen now.

  if (problem) {
    return (
      <div data-queue-view className="max-w-260">
        <Heading onNewEssay={props.onNewEssay} />
        <div role="alert" data-queue-problem className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-caption text-bad">{problem}</p>
          {onRetry && (
            <button type="button" className={UNFILLED_SM} onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div data-queue-view className="max-w-260">
        <Heading onNewEssay={props.onNewEssay} />
        <div role="status" aria-label="Loading" data-queue-loading className="mt-1">
          {/* Shaped like what will arrive: the caption, a group head and three rows. */}
          <Skeleton className="my-0.5 h-3.5 w-80 max-w-full" />
          <div className={GROUP_HEAD}>
            <Skeleton className="h-3.5 w-16" />
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-13 items-center gap-4 border-t border-line">
              <Skeleton className="h-3.5 w-28" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  let index = 0
  return (
    <div data-queue-view className="flex max-w-260 flex-col gap-8 lg:flex-row lg:gap-12">
      <div className="@container min-w-0 flex-1">
        <Heading onNewEssay={props.onNewEssay} />
        {/* "6 need you today. …"; with nothing waiting, it is the one line that says so. */}
        <p data-queue-heading data-queue-empty={items.length === 0 || undefined} className="text-caption mt-1 text-muted">
          {queue.heading}
        </p>
        {items.length > 0 && (
          <>
            {GROUPS.filter((g) => queue[g.key].length > 0).map((g) => (
              <section key={g.key} data-queue-group={g.key} aria-labelledby={`queue-head-${g.key}`}>
                <div data-group-head className={GROUP_HEAD}>
                  <h2 id={`queue-head-${g.key}`} className={HEAD}>
                    {g.name}
                  </h2>
                  <span className="nums text-caption text-muted">{queue[g.key].length}</span>
                </div>
                <ul>
                  {queue[g.key].map((item) => {
                    const i = index++
                    return <Row key={rowId(item)} item={item} reached={i === at} buttonRef={(el) => {
                      opens.current[i] = el
                    }} onFocus={() => setReached(i)} {...props} />
                  })}
                </ul>
              </section>
            ))}
            <div className="border-t border-line" />
          </>
        )}
      </div>
      <Deadlines deadlines={queue.deadlines} onDeadline={onDeadline} />
    </div>
  )
}

function Row({ item, reached, buttonRef, onFocus, onOpen, onRemind, onSetStep }: QueueViewProps & { item: QueueItem; reached: boolean; buttonRef: (el: HTMLButtonElement | null) => void; onFocus: () => void }) {
  const id = rowId(item)
  return (
    <li data-queue-row={item.essayId} data-action={item.action} data-selected={reached || undefined} className={cx(QUEUE_COLUMNS, reached ? ROW_REACHED : ROW_FILL, NARROW.row, 'border-t border-line')}>
      {/* The whole row opens the essay: this button's press area covers the row, and its ring is the row's. */}
      {/* `outline-none!`: index.css's unlayered :focus-visible outline would otherwise draw a second ring round the name. */}
      <button
        ref={buttonRef}
        type="button"
        id={id}
        data-row-open
        aria-label={`${item.studentName}, ${item.essayName}`}
        aria-current={reached || undefined}
        className="text-label block min-w-0 max-w-full truncate text-left text-heading after:absolute after:inset-0 after:content-[''] focus-visible:outline-none! focus-visible:after:rounded-control focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-accent)]"
        onFocus={onFocus}
        onClick={() => onOpen(item)}
      >
        {item.studentName}
      </button>
      <span className={cx('min-w-0', NARROW.middle)}>
        <span data-line className="text-label block truncate font-normal">
          {item.line}
        </span>
        <span data-essay className="text-caption block truncate text-muted">
          {item.essayName}
        </span>
      </span>
      <span data-when className={cx('text-caption truncate', NARROW.when, item.whenLate ? 'text-warn' : 'text-muted')}>
        {item.when}
      </span>
      <span className={cx('flex justify-end', NARROW.action)}>
        {/* Above the row's own button, so it can be pressed on its own. */}
        <button type="button" data-row-action={item.action} aria-describedby={id} className={cx(UNFILLED_SM, 'relative z-10')} onClick={() => pressAction(item, { onOpen, onRemind, onSetStep })}>
          {ACTION_WORD[item.action]}
        </button>
      </span>
    </li>
  )
}

const essaysLine = (d: QueueDeadline) => `${d.essays === 1 ? '1 essay' : `${d.essays} essays`}${d.essays === 1 ? '' : ` · ${d.students === 1 ? '1 student' : `${d.students} students`}`}`

/** The deadlines ahead by date, each with how many essays and students; a near one in the warn colour and weight. */
function Deadlines({ deadlines, onDeadline }: { deadlines: QueueDeadline[]; onDeadline?: (date: string) => void }) {
  return (
    // At laptop width the head lines up with the first group head: the heading (22px), 4px, the caption (18px), then the head's 12px.
    <aside data-deadlines aria-labelledby="queue-head-deadlines" className="w-full flex-none lg:w-60 lg:pt-14">
      <div data-group-head className="flex h-8 items-center justify-between">
        <h2 id="queue-head-deadlines" className={HEAD}>
          Deadlines
        </h2>
      </div>
      {deadlines.length === 0 ? (
        <p data-deadlines-empty className="text-caption border-t border-line pt-3 text-muted">
          No deadlines ahead.
        </p>
      ) : (
        <ul className="border-b border-line">
          {deadlines.map((d) => (
            <li key={d.date} data-deadline={d.date} className="grid h-10 grid-cols-[1fr_auto] items-center gap-x-4 border-t border-line">
              {onDeadline ? (
                <button type="button" className={cx('text-label inline-flex min-h-8 w-fit items-center text-left hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11', d.soon ? 'font-medium text-warn' : 'font-normal')} onClick={() => onDeadline(d.date)}>
                  {d.label}
                  {d.soon && <span className="sr-only"> (soon)</span>}
                </button>
              ) : (
                <span className={cx('text-label', d.soon ? 'font-medium text-warn' : 'font-normal')}>
                  {d.label}
                  {d.soon && <span className="sr-only"> (soon)</span>}
                </span>
              )}
              <span className="nums text-caption whitespace-nowrap text-muted">{essaysLine(d)}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
