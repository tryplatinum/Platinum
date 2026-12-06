// The left pane of Messages: search with the kind filter at its end, the text filters on one row, and one
// row per person with the student's portrait. The batch work (this week's
// texts, reminders) is on the Queue tab (Queue.tsx).

import { ListFilter, Search, X } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { KIND_LABEL, badgeOf, newestLine, notSentLine, timeline, whenShort, whoLine, type Conversation, type ConversationFilter } from '../../lib/conversations'
import { weeklyTextRows } from '../../lib/derive'
import { useData } from '../../store/store'
import type { OutboxKind } from '../../types'
import { Portrait } from '../Portrait'
import { Button, Empty, LinkButton, ScrollRow, StateDot, cx, searchClass } from '../ui'

const FILTERS: { value: ConversationFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'approve', label: 'Drafts' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'weekly', label: 'Weekly' },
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
  // The weekly filter is reached from the Queue's "Review one by one": it shows while it is on or has something in it.
  const filters = FILTERS.filter((f) => f.value !== 'weekly' || filter === 'weekly' || counts.weekly > 0)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="relative shrink-0">
        <label className="block">
          <span className="sr-only">Search messages</span>
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input type="search" className={cx(searchClass, 'pr-11')} placeholder="Search" value={query} onChange={(e) => onQuery(e.target.value)} />
        </label>
        {/* "Filter by kind", as an icon at the end of the search field. The choices are the browser's own menu, so a keyboard and a phone open it the usual way. */}
        <span title={kind ? `Filter by kind: ${KIND_LABEL[kind as OutboxKind] ?? kind}` : 'Filter by kind'} className={cx('absolute right-0 top-0 flex h-full w-10 items-center justify-center rounded-control has-[:focus-visible]:shadow-[0_0_0_2px_var(--color-accent)]', kind ? 'text-accent' : 'text-muted hover:text-heading')}>
          <ListFilter size={16} strokeWidth={1.75} aria-hidden />
          {kind && <span aria-hidden className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
          <select data-kind-filter aria-label="Filter by kind" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={kind} onChange={(e) => onKind(e.target.value)}>
            <option value="">Every kind</option>
            {(Object.keys(KIND_LABEL) as OutboxKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </span>
      </div>
      {/* One row, never two: it scrolls sideways before it wraps. */}
      <ScrollRow role="group" aria-label="Show" data-filter-row watch={filter} outerClassName="-mb-1 shrink-0 border-b border-line" className="items-center gap-x-3">
        {filters.map((f) => {
          const on = filter === f.value
          const count = f.value === 'all' ? 0 : counts[f.value]
          return (
            <button key={f.value} type="button" aria-pressed={on} onClick={() => onFilter(f.value)} className={cx('text-label -mb-px inline-flex min-h-10 shrink-0 items-center gap-1 whitespace-nowrap border-b-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11', on ? 'border-heading text-heading' : 'border-transparent text-muted hover:text-heading')}>
              {f.label}
              {/* On a phone only the chosen filter shows its number, so all five fit one row. */}
              {count > 0 && <span className={cx('nums text-caption', on ? 'text-heading' : 'text-muted max-sm:hidden')}>{count}</span>}
            </button>
          )
        })}
      </ScrollRow>
      {(studentName || kind) && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 border-b border-line pb-1">
          {kind && (
            <button type="button" onClick={() => onKind('')} className="text-label inline-flex min-h-8 items-center gap-1 text-heading hover:text-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label={`Showing only ${KIND_LABEL[kind as OutboxKind] ?? kind}. Show every kind.`}>
              {KIND_LABEL[kind as OutboxKind] ?? kind}
              <X size={16} strokeWidth={1.75} aria-hidden />
            </button>
          )}
          {studentName && (
            <button type="button" onClick={onClearStudent} className="text-label inline-flex min-h-8 items-center gap-1 text-heading hover:text-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-label={`Showing ${studentName} and parents. Show everyone.`}>
              {studentName} and parents
              <X size={16} strokeWidth={1.75} aria-hidden />
            </button>
          )}
        </div>
      )}

      {/* The rows scroll by themselves, so the search and the filters stay in reach. */}
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3">
        {list.length === 0 ? (
          <ListEmpty total={total} filter={filter} narrowed={narrowed} onClearAll={onClearAll} />
        ) : (
          <ul aria-label="Conversations" onKeyDown={onKeys}>
            {list.map((c) => {
              const badge = badgeOf(c, now)
              // An older message that did not go: said after the state, which is the newest message's.
              const notSent = notSentLine(c)
              const open = c.id === openId
              return (
                <li key={c.id}>
                  <button type="button" data-conversation={c.id} aria-current={open ? 'true' : undefined} onClick={() => onOpen(c.id)} className="row flex min-h-16 w-full items-center gap-3 border-b border-line py-2 text-left">
                    {/* The person's own initials, on their student's colour: a parent and their student read as one family. */}
                    <Portrait name={c.name} id={c.student?.id ?? c.id} size={28} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="flex min-w-0 items-baseline gap-2">
                          {/* A reply nobody has opened yet. The words are for a screen reader; the dot is not colour alone, the line under it is the reply. */}
                          {c.counts.unseen + (c.counts.inAppUnread ?? 0) > 0 && (
                            <span data-unseen className="inline-flex shrink-0 items-center self-center">
                              <span aria-hidden className="h-2 w-2 rounded-full bg-accent" />
                              <span className="sr-only">{newWords(c.counts.unseen, c.counts.inAppUnread ?? 0)}</span>
                            </span>
                          )}
                          <span className="text-row min-w-0 truncate">{c.name}</span>
                          <span className="text-caption shrink-0 text-muted">{whoLine(c)}</span>
                        </span>
                        <span className="nums text-caption shrink-0 text-muted">{c.sent.length + c.replies.length + (c.inApp?.length ?? 0) > 0 ? whenShort(timeline(c).at(-1)!.at, new Date(now)) : ''}</span>
                      </span>
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cx('text-caption min-w-0 flex-1 truncate', c.counts.unseen + (c.counts.inAppUnread ?? 0) > 0 ? 'text-heading' : 'text-muted')}>{clip(newestLine(c))}</span>
                        {(badge || notSent) && (
                          <span data-row-status className="nums flex shrink-0 items-baseline gap-2">
                            {badge && <StateDot tone={badge.tone}>{badge.label}</StateDot>}
                            {notSent && (badge ? <span data-not-sent className="text-caption text-bad">{notSent}</span> : <StateDot tone="bad">{notSent}</StateDot>)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The start of a line, cut at a word, for a row that shows one line of it. The whole message is in the thread, one press away. */
function clip(text: string, max = 56): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:，。、]+$/, '')}…`
}

function ListEmpty({ total, filter, narrowed, onClearAll }: { total: number; filter: ConversationFilter; narrowed: boolean; onClearAll: () => void }) {
  const data = useData()
  if (total === 0) {
    // A new firm: say what to do first, not only what is missing.
    return data.students.some((s) => !s.archived) ? (
      <Empty title="No messages yet.">
        <p className="text-body -mt-2 text-muted">Each person you write to, or approve a message for, gets a row here.</p>
      </Empty>
    ) : (
      <Empty title="No messages yet.">
        <p className="text-body -mt-2 text-muted">Each person you write to, or approve a message for, gets a row here. A message needs a student first.</p>
        <LinkButton to="/app/students">Add a student</LinkButton>
      </Empty>
    )
  }
  const title =
    filter === 'weekly'
        ? weeklyTextRows(data).length === 0 && data.weeklyTexts.length > 0
          ? 'This week’s texts are done.'
          : 'No student needs a text this week.'
        : filter === 'approve'
          ? 'No drafts.'
          : filter === 'attention'
            ? 'Nothing needs attention.'
            : 'No messages match.'
  return (
    <Empty title={title}>
      {narrowed && <Button onClick={onClearAll}>Clear filters</Button>}
    </Empty>
  )
}

/** What the dot says to a screen reader: email replies and messages in Platinum nobody has read. */
function newWords(replies: number, inApp: number): string {
  const parts = [replies === 1 ? 'New reply.' : replies > 1 ? `${replies} new replies.` : '', inApp === 1 ? 'New message in Platinum.' : inApp > 1 ? `${inApp} new messages in Platinum.` : '']
  return parts.filter(Boolean).join(' ')
}
