// The left pane of Messages: search, the filter chips, the strip of batch work
// (this week's texts, the daily send, reminders waiting for approval), one row
// per person, and under the Weekly texts chip the week's finished texts.
//
// "Draft all" and "Run the daily send now" are the old tabs' own actions, moved
// here. Neither sends anything by itself: drafting only writes drafts, and the
// daily send queues each reminder through sendMessage like any approved send.

import { Search, X } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { KIND_LABEL, badgeOf, newestLine, timeline, whenShort, whoLine, type Conversation, type ConversationFilter } from '../../lib/conversations'
import { canDeliver } from '../../lib/delivery'
import { WEEKDAYS, weeklyTextRows } from '../../lib/derive'
import { REMINDER_MODE_LABEL, type ReminderDraft } from '../../lib/reminders'
import { useData, useStore } from '../../store/store'
import type { OutboxKind } from '../../types'
import { Button, Disclosure, Empty, FilterChips, Pill, ProgressBar, cx, inputBase, useToast } from '../ui'
import { WeeklyDone } from './WeeklyTextRow'
import { draftAllWeekly, useWeeklyDrafting } from './weeklyDrafting'

const FILTERS: { value: ConversationFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'approve', label: 'To approve' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'weekly', label: 'Weekly texts' },
  { value: 'attention', label: 'Needs attention' },
]

export function ConversationList({
  list,
  counts,
  total,
  filter,
  onFilter,
  query,
  onQuery,
  kind,
  onKind,
  studentName,
  onClearStudent,
  onClearAll,
  openId,
  onOpen,
  queue,
  onReviewWeekly,
}: {
  /** The conversations to show, already narrowed and in order. */
  list: Conversation[]
  counts: Record<ConversationFilter, number>
  /** How many conversations there are before any narrowing. */
  total: number
  filter: ConversationFilter
  onFilter: (filter: ConversationFilter) => void
  query: string
  onQuery: (query: string) => void
  kind: string
  onKind: (kind: string) => void
  /** Set when the list is narrowed to one student and their parents. */
  studentName?: string
  onClearStudent: () => void
  onClearAll: () => void
  openId?: string
  onOpen: (id: string) => void
  queue: ReminderDraft[]
  /** Chooses the Weekly texts chip and opens the first conversation with one. */
  onReviewWeekly: () => void
}) {
  // The "Sending in 8s" badge counts down while any message is in its hold.
  const [now, setNow] = useState(() => Date.now())
  const holding = list.some((c) => c.sent.some((m) => m.status === 'queued' && Date.parse(m.sendAfter) > now))
  useEffect(() => {
    if (!holding) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [holding])

  /** Up and down move through the rows, Home and End go to the ends. */
  const onKeys = (e: KeyboardEvent<HTMLUListElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-conversation]')]
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)
    if (!rows[next]) return
    e.preventDefault()
    rows[next].focus()
  }

  const narrowed = Boolean(query.trim() || kind || studentName || filter !== 'all')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line p-3 sm:p-4">
        <label className="relative block">
          <span className="sr-only">Search messages</span>
          <Search size={18} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" className={cx(inputBase, 'w-full pl-10')} placeholder="Search names and messages" value={query} onChange={(e) => onQuery(e.target.value)} />
        </label>
      </div>
      {/* Everything under the search scrolls together, so the rows are never squeezed out by what is above them. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-3 border-b border-line p-3 sm:p-4">
          <FilterChips label="Show" value={filter} onChange={onFilter} options={FILTERS.map((f) => ({ ...f, count: f.value === 'all' ? undefined : counts[f.value] }))} />
          {studentName && (
            <button type="button" onClick={onClearStudent} className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-control border border-accent bg-accent-soft-2 px-3 text-[13px] font-semibold text-accent-hover" aria-label={`Showing ${studentName} and parents. Show everyone.`}>
              {studentName} and parents
              <X size={16} strokeWidth={2} aria-hidden />
            </button>
          )}
          <Disclosure label={kind ? `Kind: ${KIND_LABEL[kind as OutboxKind] ?? kind}` : 'Filter by kind'} start={Boolean(kind)} className="-my-2">
            <select aria-label="Filter by kind" className={cx(inputBase, 'mb-2 w-full')} value={kind} onChange={(e) => onKind(e.target.value)}>
              <option value="">All kinds</option>
              {(Object.keys(KIND_LABEL) as OutboxKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </Disclosure>
        </div>

        <BatchStrip queue={queue} onFilter={onFilter} onReviewWeekly={onReviewWeekly} />

        {list.length === 0 ? (
          <ListEmpty total={total} filter={filter} narrowed={narrowed} onClearAll={onClearAll} />
        ) : (
          <ul aria-label="Conversations" onKeyDown={onKeys}>
            {list.map((c) => {
              const badge = badgeOf(c, now)
              const open = c.id === openId
              return (
                <li key={c.id} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    data-conversation={c.id}
                    aria-current={open ? 'true' : undefined}
                    onClick={() => onOpen(c.id)}
                    className={cx('flex min-h-11 w-full flex-col gap-0.5 border-l-2 py-2.5 pl-3.5 pr-4 text-left', open ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-surface-2')}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {/* A reply nobody has opened yet. The words are for a screen reader; the dot is not colour alone, the line under it is the reply. */}
                        {c.counts.unseen > 0 && (
                          <span data-unseen className="inline-flex shrink-0 items-center">
                            <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
                            <span className="sr-only">{c.counts.unseen === 1 ? 'New reply.' : `${c.counts.unseen} new replies.`}</span>
                          </span>
                        )}
                        <span className="min-w-0 truncate text-sm font-semibold text-heading">{c.name}</span>
                      </span>
                      <span className="nums shrink-0 text-xs text-muted">{c.sent.length + c.replies.length > 0 ? whenShort(timeline(c).at(-1)!.at, new Date(now)) : ''}</span>
                    </span>
                    <span className="text-[13px] text-muted">{whoLine(c)}</span>
                    <span className="flex items-center justify-between gap-2">
                      <span className={cx('min-w-0 flex-1 truncate text-[13px]', c.counts.unseen > 0 ? 'font-semibold text-heading' : 'text-ink-soft')}>{newestLine(c)}</span>
                      {badge && (
                        <Pill tone={badge.tone} className="shrink-0">
                          {badge.label}
                        </Pill>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {filter === 'weekly' && <WeeklyDone />}
      </div>
    </div>
  )
}

function ListEmpty({ total, filter, narrowed, onClearAll }: { total: number; filter: ConversationFilter; narrowed: boolean; onClearAll: () => void }) {
  const data = useData()
  if (total === 0) {
    // A new firm: say what to do first, not only what is missing.
    return data.students.some((s) => !s.archived) ? (
      <Empty title="Nothing has been sent yet. Press “Write a message” to write one yourself. Reports, recaps and reminders you approve appear here too." />
    ) : (
      <Empty title="No messages yet. Messages are to a student or a parent, so add a student first.">
        <Link to="/app/students" className="tap-link font-semibold text-accent underline">
          Go to Students
        </Link>
      </Empty>
    )
  }
  const title =
    filter === 'scheduled'
      ? 'No reminders are due. They appear here when a task is close to its due date or late, according to your rules.'
      : filter === 'weekly'
        ? weeklyTextRows(data).length === 0 && data.weeklyTexts.length > 0
          ? 'All of this week’s texts are sent or skipped.'
          : 'No student needs a text this week. They appear here when something is late, due in the next 7 days, or a meeting is coming up.'
        : filter === 'approve'
          ? 'No message is waiting for your approval.'
          : filter === 'attention'
            ? 'Nothing needs attention. A message that fails, or a text your phone does not confirm, shows here.'
            : 'No messages match these filters.'
  return (
    <Empty title={title}>
      {filter === 'scheduled' && (
        <Link to="/app/settings#reminder-rules" className="tap-link font-semibold text-accent underline">
          See the rules
        </Link>
      )}
      {narrowed && <Button onClick={onClearAll}>Clear filters</Button>}
    </Empty>
  )
}

/** Above the rows, only when there is batch work: what used to head the Weekly texts and Scheduled reminders tabs. */
function BatchStrip({ queue, onFilter, onReviewWeekly }: { queue: ReminderDraft[]; onFilter: (filter: ConversationFilter) => void; onReviewWeekly: () => void }) {
  const data = useData()
  const toast = useToast()
  const sendMessage = useStore((s) => s.sendMessage)
  const progress = useWeeklyDrafting((s) => s.progress)
  const rows = weeklyTextRows(data)
  const undrafted = rows.filter((r) => !r.draft).length
  const waiting = queue.filter((r) => r.mode === 'needs_approval')
  const automatic = queue.filter((r) => r.mode === 'automatic')
  // Only what Platinum can send itself is queued. The rest stays in its thread to be copied.
  const sendable = automatic.filter((r) => canDeliver(r.message.channel))
  const byHand = automatic.length - sendable.length
  const runDailySend = () => {
    sendable.forEach((r) => sendMessage({ ...r.message, trigger: 'automatic' }))
    toast(`${sendable.length} ${sendable.length === 1 ? 'reminder is' : 'reminders are'} queued.${byHand > 0 ? ` ${byHand} ${byHand === 1 ? 'is' : 'are'} left for you to copy and send by hand.` : ''}`)
  }
  if (rows.length === 0 && !progress && automatic.length === 0 && waiting.length === 0) return null

  return (
    <div className="flex flex-col gap-3 border-b border-line bg-surface-2 p-3 text-sm sm:p-4">
      {(rows.length > 0 || progress) && (
        <div className="flex flex-col gap-1">
          <p className="font-semibold text-heading">
            {rows.length} weekly {rows.length === 1 ? 'text' : 'texts'} for this week
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {/* Secondary: each draft is still read and sent on its own. */}
            <Button onClick={() => void draftAllWeekly(rows).then(toast)} busy={Boolean(progress)} disabled={undrafted === 0}>
              {progress ? `Drafting ${progress.done} of ${progress.total}…` : undrafted ? `Draft all (${undrafted})` : 'All drafted'}
            </Button>
            {rows.length > 0 && (
              <Button variant="quiet" onClick={onReviewWeekly}>
                Review one by one
              </Button>
            )}
          </div>
          {progress && (
            <div className="flex flex-col gap-2 pt-1">
              <p role="status" className="text-[13px] text-ink-soft">
                Drafted {progress.done} of {progress.total}
                {progress.failed > 0 && `, ${progress.failed} could not be drafted`}. You can read the ones that are ready while the rest are prepared.
              </p>
              <ProgressBar label="Drafting the weekly texts" done={progress.done} total={progress.total} />
            </div>
          )}
          <Disclosure label="How weekly texts work" className="-mb-2">
            <div className="flex max-w-prose flex-col gap-2 pb-2 text-[13px] leading-relaxed text-ink-soft">
              <p>One short text per student: next meeting, late tasks, what is due, and their task link. You send each one from your own phone.</p>
              <p>
                Each week starts on {WEEKDAYS[data.firm.weeklyTextDay]} (
                <Link to="/app/settings#reminder-rules" className="tap-link font-medium text-accent hover:underline">
                  change the day
                </Link>
                ). Nothing is texted automatically.
              </p>
              <p>
                A student appears here when they have a late task, a task due in the next 7 days, or a meeting in the next 7 days, until you send or skip their text. Where “Also tell parent” is ticked, a separate short message to the parent is drafted as well, for you to
                approve on its own. The student link is added when the text is sent (shown as “[student link added when sent]” in the draft).
              </p>
            </div>
          </Disclosure>
        </div>
      )}
      {automatic.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="font-semibold text-heading">
            {automatic.length} {automatic.length === 1 ? 'reminder' : 'reminders'} scheduled
          </p>
          <p className="text-[13px] text-ink-soft">Rules set to “{REMINDER_MODE_LABEL.automatic}”. These wait until you press the button. Nothing goes out on a timer.</p>
          {sendable.length > 0 && (
            <Button className="self-start" onClick={runDailySend}>
              {byHand > 0 ? `Run the daily send now · ${sendable.length} of ${automatic.length}` : 'Run the daily send now'}
            </Button>
          )}
        </div>
      )}
      {waiting.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-soft">
          <span>
            {waiting.length} {waiting.length === 1 ? 'reminder' : 'reminders'} from rules set to “Ask me first” {waiting.length === 1 ? 'is' : 'are'} waiting for your approval.
          </span>
          <button type="button" className="tap-link font-semibold text-accent underline" onClick={() => onFilter('approve')}>
            Show what is to approve
          </button>
        </p>
      )}
    </div>
  )
}
