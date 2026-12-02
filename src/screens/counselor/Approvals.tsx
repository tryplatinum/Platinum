// Inbox. Every AI draft and pending send is reviewed here (edited, approved or
// discarded) before anything leaves the firm. Files to file or check and draft
// college lists are here too.
//
// It is a triage view. The list is short rows in groups; choosing a row shows
// the whole draft, with its actions, beside the list where there is room and in
// place of it where there is not. Nothing is approved from the short row: the
// text of a message is always shown in full before it can be approved.
// `?item=` in the address holds the row that is open.
//
// On top of that, the list is sorted and narrowed the way a mail inbox is: tabs
// with counts (`?tab=`), a search, a sort (`?sort=`), and tick boxes to approve
// several at once through the same confirmation window as "Approve all". The
// logic is in lib/inbox.ts. Ticking a row never opens or approves it.
//
// The list column is kept quiet. "By student" is one heading for each student.
// A heading has a "Select all" tick and no button: approving several is always
// the selection bar's. A tick box shows when its row is pointed at or focused,
// and on every row once one is ticked; on a touch screen "Select" turns them
// on. The student and the sort are two small menus on one line.

import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApprovalCard, ApproveAll } from '../../components/ApprovalCard'
import { FileRow } from '../../components/files/FileRow'
import { FilingRow } from '../../components/files/FilingRow'
import { Menu, type MenuItem } from '../../components/files/browser/Menu'
import { InboxLine } from '../../components/InboxLine'
import { OnTheirWay } from '../../components/OnTheirWay'
import { MotionList, Reveal, focusPage, useLeaving, useRoomFor } from '../../components/motion'
import { Button, Card, Empty, LinkButton, PageHeader, Tabs, cx, inputBase, usePageTitle, useTab } from '../../components/ui'
import { formatTimestamp } from '../../lib/dates'
import { replyFromName } from '../../lib/conversations'
import { APPROVAL_TYPE_LABEL, activeStudents, findStudent, fullName } from '../../lib/derive'
import { isStoredFile } from '../../lib/files'
import { INBOX_SORTS, INBOX_TABS, inTab, inboxContents, inboxFlat, inboxGroups, inboxSize, rowAfter, searchInbox, tabCounts, visibleTabs, type InboxGroup, type InboxRow, type InboxSort } from '../../lib/inbox'
import { useData, useStore } from '../../store/store'
import type { Reply } from '../../types'

const FILES = 'files'
const LISTS = 'college-list-drafts'

/** "Parent update" is "parent-update" in the address. Kinds that read the same are one choice. */
const slug = (label: string) => label.toLowerCase().replace(/ /g, '-')
const KINDS: { value: string; label: string }[] = [
  ...[...new Set(Object.values(APPROVAL_TYPE_LABEL))].map((label) => ({ value: slug(label), label })),
  { value: FILES, label: 'Files' },
  { value: LISTS, label: 'College list drafts' },
]

/** What these kinds were called in addresses before they were renamed. */
const OLD_KIND: Record<string, string> = { recap: 'recap-for-student', 'thing-to-remember': 'note-to-self', report: 'parent-report', 'parent-copy': 'weekly-text-to-parent' }

/** Groups a counselor has closed. Kept for the session, so coming back finds the Inbox as it was left. */
const closedGroups = new Set<string>()

/** How each row was decided, so the row can say so while it leaves. A leaving row gets no new props; it reads this instead. */
const decided = new Map<string, string>()
const OUTCOME = { approved: 'Approved', copied: 'Copied', discarded: 'Discarded', skipped: 'Skipped' } as const

/** The list and the open draft sit side by side when the page is at least this wide. */
const TWO_PANES = 760

/** What the sort's button says. */
const SORT_WORDS: Record<InboxSort, string> = { student: 'Sorted by student', urgent: 'Most urgent first', newest: 'Newest first', oldest: 'Oldest first' }

/** A screen with nothing to point with: a tick box cannot show on hover there. */
function useTouch() {
  const [touch, setTouch] = useState(() => window.matchMedia('(hover: none)').matches)
  useEffect(() => {
    const query = window.matchMedia('(hover: none)')
    const read = () => setTouch(query.matches)
    query.addEventListener('change', read)
    return () => query.removeEventListener('change', read)
  }, [])
  return touch
}

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'))

/** What is open, and what it takes to keep it right as rows come and go. */
interface Selection {
  /** The rows there were, in order, the last time they changed. */
  keys: string[]
  /** The open row. */
  item?: string
  /** `?item=` as it was last read, to tell a change of address from a change made here. */
  asked?: string
  /** The open row that was last decided. If it comes back (Undo), it is opened again. */
  gone?: string
}

export default function Inbox() {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const studentId = params.get('student') || undefined
  // An address written before a kind was renamed still filters to it.
  const askedKind = OLD_KIND[params.get('kind') ?? ''] ?? params.get('kind')
  const kind = KINDS.some((k) => k.value === askedKind) ? askedKind : ''
  const asked = params.get('item') || undefined
  const student = studentId ? findStudent(data, studentId) : undefined
  usePageTitle('Inbox')
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const [query, setQuery] = useState('')
  const askedSort = params.get('sort')
  const sort: InboxSort = INBOX_SORTS.find((s) => s.value === askedSort)?.value ?? 'student'
  // Search, student, kind and tab go. The sort is how the list is read, not what is in it, and stays.
  const clearFilters = () => {
    setQuery('')
    setParams({ ...(asked ? { item: asked } : {}), ...(sort !== 'student' ? { sort } : {}) }, { replace: true })
  }

  const all = inboxContents(data, studentId)
  // The student, an old link's kind, and the search narrow what there is. The tabs sort that into piles, and count it.
  const narrowed = searchInbox(
    data,
    {
      approvals: all.approvals.filter((i) => !kind || slug(APPROVAL_TYPE_LABEL[i.kind]) === kind),
      toFile: !kind || kind === FILES ? all.toFile : [],
      toCheck: !kind || kind === FILES ? all.toCheck : [],
      listDrafts: !kind || kind === LISTS ? all.listDrafts : [],
      replies: kind ? [] : all.replies,
    },
    query,
  )
  const counts = tabCounts(narrowed)
  const everyTab = INBOX_TABS.map((t) => ({ ...t, count: counts[t.key] }))
  const tab = useTab(everyTab)
  // A tab with nothing in it is not shown, unless it is the one chosen.
  const tabs = visibleTabs(everyTab, tab)
  const shown = inTab(narrowed, tab)
  const count = inboxSize(shown)
  const filtered = Boolean(studentId || kind || query.trim() || tab !== 'all')
  const students = activeStudents(data)
  // By student: the groups. Any other sort: one flat list, each row naming its student.
  const flat = sort !== 'student'
  const groups = flat ? [] : inboxGroups(data, shown)
  const rows = flat ? inboxFlat(data, shown, sort) : groups.flatMap((g) => g.rows)
  const keys = rows.map((r) => r.key)

  // ── Ticked rows ── Only approvals can be ticked, and only the ticked rows still in the list count.
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set())
  const tick = (key: string) =>
    setTicks((was) => {
      const next = new Set(was)
      if (!next.delete(key)) next.add(key)
      return next
    })
  /** Ticks or unticks several at once: a heading's "Select all". */
  const tickAll = (some: string[], on: boolean) =>
    setTicks((was) => {
      const next = new Set(was)
      for (const key of some) if (on) next.add(key)
      else next.delete(key)
      return next
    })
  const tickedItems = rows.flatMap((r) => (r.item && ticks.has(r.key) ? [r.item] : []))
  // The boxes: on every row once one is ticked. Before that, on the row pointed at or focused; on a touch screen, after "Select".
  const touch = useTouch()
  const [selecting, setSelecting] = useState(false)
  const boxes: Ticks['show'] = tickedItems.length > 0 || (touch && selecting) ? 'always' : touch ? 'never' : 'hover'
  const canTick = rows.some((r) => r.item)

  // "/" puts the cursor in the search.
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // While a file is being sorted, ask the server how it is going, so it appears here by itself.
  const refreshFiles = useStore((s) => s.refreshFiles)
  const sorting = data.documents.filter((d) => isStoredFile(d) && d.fileStatus === 'sorting').length
  useEffect(() => {
    if (sorting === 0) return
    const timer = setInterval(() => void refreshFiles(), 4000)
    return () => clearInterval(timer)
  }, [sorting, refreshFiles])

  const [closed, setClosed] = useState(() => new Set(closedGroups))
  const toggle = (id: string) => {
    if (closedGroups.has(id)) closedGroups.delete(id)
    else closedGroups.add(id)
    setClosed(new Set(closedGroups))
  }
  /** The rows the arrow keys move through: a closed group is passed over. */
  const reachable = flat ? keys : groups.filter((g) => !closed.has(g.id)).flatMap((g) => g.rows.map((r) => r.key))

  const frame = useRef<HTMLDivElement>(null)
  const two = useRoomFor(frame, TWO_PANES)

  // ── What is open ──
  // Worked out while rendering, so a decided row is never shown for a frame
  // after it has gone: the next row takes its place in the same render.
  const [sel, setSel] = useState<Selection>({ keys: [], item: asked, asked })
  let next = sel
  if (asked !== next.asked) next = { ...next, asked, item: asked }
  if (keys.join('\n') !== next.keys.join('\n')) {
    let { item, gone } = next
    if (item && !keys.includes(item)) {
      // Decided, or filtered out: the row after it is opened. A link to something long gone opens nothing.
      if (next.keys.includes(item)) {
        gone = item
        item = rowAfter(next.keys, item, keys)
      } else if (next.keys.length > 0 || keys.length > 0) item = undefined
    } else if (gone && keys.includes(gone) && !next.keys.includes(gone)) {
      // Undo put it back. It is opened again, unless the counselor has gone back to the list on a phone.
      if (two || item) item = gone
      gone = undefined
    }
    next = { ...next, keys, item, gone }
  }
  // Beside the list there is always something open: the first row, on arrival.
  if (two && !next.item && keys.length > 0) next = { ...next, item: reachable[0] ?? keys[0] }
  if (next !== sel) setSel(next)
  const selected = rows.find((r) => r.key === next.item)

  // The address follows what is open, so a reload or a link lands on it.
  const leaving = params.has('google')
  useEffect(() => {
    // Back from Google's consent screen the page is on its way to Settings (Layout): the address is not ours to write.
    if (next.item === asked || leaving) return
    const to = new URLSearchParams(params)
    if (next.item) to.set('item', next.item)
    else to.delete('item')
    setParams(to, { replace: true })
  }, [next.item, asked, leaving]) // eslint-disable-line react-hooks/exhaustive-deps

  const byKeys = useRef(false)
  const listScroll = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const open = (key: string | undefined, how: 'press' | 'keys' = 'press') => {
    byKeys.current = how === 'keys'
    if (!two && key && !selected) listScroll.current = window.scrollY
    const to = new URLSearchParams(params)
    if (key) to.set('item', key)
    else to.delete('item')
    // On a phone a row is a step forward, so Back returns to the list.
    setParams(to, { replace: two || Boolean(selected && key) })
  }

  // Where there is one column, opening a row starts it at the top, and going back finds the list where it was.
  const alone = !two && Boolean(selected)
  const arrived = useRef(false)
  useLayoutEffect(() => {
    // Not on arrival: the page starts where the browser puts it.
    if (!arrived.current) {
      arrived.current = true
      return
    }
    if (two) return
    window.scrollTo(0, alone ? 0 : listScroll.current)
  }, [alone, two])

  // Focus goes to the open draft's heading only when the keyboard chose it.
  useEffect(() => {
    if (!byKeys.current) return
    byKeys.current = false
    heading.current?.focus({ preventScroll: true })
    document.querySelector(`[data-inbox-row="${CSS.escape(next.item ?? '')}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [next.item])

  // ── Keys ──
  const pane = useRef<HTMLDivElement>(null)
  const position = reachable.join('\n')
  useEffect(() => {
    if (!two) return
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open]') || e.altKey || e.shiftKey) return
      const press = (action: string) => pane.current?.querySelector<HTMLElement>(`[data-action="${action}"]`)?.click()
      // Plain Enter never approves.
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        press('approve')
        return
      }
      if (e.metaKey || e.ctrlKey) return
      const order = position ? position.split('\n') : []
      const step = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0
      if (step !== 0) {
        if (order.length === 0) return
        e.preventDefault()
        const at = next.item ? order.indexOf(next.item) : -1
        open(order[Math.min(order.length - 1, Math.max(0, at < 0 ? 0 : at + step))], 'keys')
      } else if (e.key === 'e') {
        e.preventDefault()
        press('edit')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // Subscribed again on every render: the handler reads what is on screen now.

  const kindLabel = KINDS.find((k) => k.value === kind)?.label
  const filters = (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input ref={search} type="search" aria-label="Search the Inbox" aria-keyshortcuts="/" placeholder="Search by student, recipient, kind or text" className={cx(inputBase, 'w-full pl-10')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-x-1">
        <MenuButton
          label="Filter by student"
          text={student ? fullName(student) : 'All students'}
          set={Boolean(student)}
          items={[
            { label: 'All students', current: !student, onChoose: () => setFilter('student', '') },
            // An archived student can still be named in the address.
            ...(student?.archived ? [student] : []).concat(students).map((s, i) => ({ label: fullName(s), current: s.id === student?.id, divide: i === 0, onChoose: () => setFilter('student', s.id) })),
          ]}
        />
        <MenuButton label="Sort" text={SORT_WORDS[sort]} set={sort !== 'student'} items={INBOX_SORTS.map((s) => ({ label: s.label, current: s.value === sort, onChoose: () => setFilter('sort', s.value === 'student' ? '' : s.value) }))} />
        {/* A kind comes only from a link made before the tabs: it can be seen and taken off, not chosen. */}
        {kindLabel && (
          <button type="button" onClick={() => setFilter('kind', '')} aria-label={`Remove the filter: ${kindLabel}`} className="inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-[13px] font-semibold text-accent hover:bg-accent-soft">
            {kindLabel}
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
        {filtered && (
          <button type="button" onClick={clearFilters} className={QUIET}>
            Clear filters
          </button>
        )}
        <span className="ml-auto flex items-center">
          {touch && canTick && (
            <button
              type="button"
              aria-pressed={selecting}
              onClick={() => {
                // Leaving it puts the list back as it was: nothing stays ticked out of sight.
                if (selecting) setTicks(new Set())
                setSelecting(!selecting)
              }}
              className={cx(QUIET, selecting && 'text-accent')}
            >
              {selecting ? 'Cancel' : 'Select'}
            </button>
          )}
          {two && <Keys />}
        </span>
      </div>
    </div>
  )

  /** Shown while any row is ticked: how many, the same "Approve all" over just those, and a way out. */
  const tickBar = tickedItems.length > 0 && (
    <div role="group" aria-label="Selected drafts" className="motion-fade flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card border border-accent-line bg-accent-soft py-1 pl-4 pr-1">
      <span role="status" className="nums mr-auto text-sm font-semibold text-heading">
        {tickedItems.length} selected
      </span>
      <ApproveAll items={tickedItems} ticked title={tickedItems.length === 1 ? 'Approve the selected draft?' : `Approve the ${tickedItems.length} selected drafts?`} />
      <Button variant="quiet" onClick={() => setTicks(new Set())}>
        Clear
      </Button>
    </div>
  )

  const nothing = (
    <Empty title={filtered ? 'Nothing to review matches these filters.' : 'Nothing to review. Drafts from meetings, reports, reminders and the assistant appear here for you to approve.'}>
      {filtered ? <Button onClick={clearFilters}>Clear filters</Button> : <LinkButton to="/app/today">Back to Today</LinkButton>}
    </Empty>
  )

  const select: Ticks = { ids: ticks, toggle: tick, all: tickAll, show: boxes }
  const list = flat ? (
    <MotionList as="div" stagger label="To review" itemClassName="border-b border-line last:border-b-0">
      {rows.map((row) => (
        <RowButton key={row.key} row={row} selected={row.key === selected?.key} onOpen={open} select={select} />
      ))}
    </MotionList>
  ) : (
    <MotionList as="div" stagger label="To review" itemClassName="border-b border-line last:border-b-0">
      {groups.map((g) => (
        <Group key={g.id} group={g} open={!closed.has(g.id)} onToggle={() => toggle(g.id)} selected={selected?.key} onOpen={open} select={select} />
      ))}
    </MotionList>
  )

  const detail = selected && (
    <OpenRow key={selected.key}>
      {/* In two panes the page keeps its own h1; alone, this is the page's heading. */}
      {two ? (
        <h2 ref={heading} tabIndex={-1} className="border-b border-line px-4 py-3 text-base focus:outline-none sm:px-5">
          {selected.label}
        </h2>
      ) : (
        <h1 ref={heading} tabIndex={-1} className="border-b border-line px-4 py-3 text-base focus:outline-none sm:px-5">
          {selected.label}
        </h1>
      )}
      <Detail row={selected} />
    </OpenRow>
  )

  // ── One column, a row open: the draft in place of the list ──
  if (alone && selected) {
    const at = keys.indexOf(selected.key)
    return (
      <div ref={frame} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="quiet" className="-ml-3" onClick={() => open(undefined)}>
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden />
            Back to Inbox
          </Button>
          <span className="nums text-[13px] text-muted">
            {at + 1} of {keys.length} to review
          </span>
        </div>
        <OnTheirWay />
        <Card>
          <div ref={pane} role="region" aria-label={selected.label} data-focus-home tabIndex={-1} className="focus:outline-none">
            {detail}
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div ref={frame} className={cx('flex min-w-0 flex-col gap-4', two && 'h-[calc(100dvh-57px-3rem)] min-h-[26rem] lg:h-[calc(100dvh-4rem)]')}>
      <PageHeader title="Inbox" above={student ? `Filtered to ${fullName(student)}` : undefined} sub={count === 0 ? 'Nothing to review.' : `${count} to review`} />
      <OnTheirWay />
      <Tabs tabs={tabs} label="What to review" counts="always" />

      {two ? (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,440px)_minmax(0,1fr)] gap-4">
          <div className="flex min-h-0 flex-col gap-3">
            {filters}
            {tickBar}
            <Card className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{count === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">Nothing in the list.</p> : list}</Card>
          </div>
          <Card className="min-h-0 overflow-y-auto overscroll-contain">
            <div ref={pane} role="region" aria-label={selected ? selected.label : 'Nothing is open'} data-focus-home tabIndex={-1} className="min-h-full focus:outline-none">
              {detail ?? <div className="motion-page flex min-h-full flex-col justify-center">{nothing}</div>}
            </div>
          </Card>
        </div>
      ) : (
        <>
          {/* Stays in view, under the bar at the top. */}
          <div className="sticky top-[57px] z-10 -mx-4 -my-2 flex flex-col gap-2 bg-canvas px-4 py-2 sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:px-0">
            {filters}
            {tickBar}
          </div>
          {count === 0 ? <Card className="motion-page">{nothing}</Card> : <Card>{list}</Card>}
        </>
      )}
    </div>
  )
}

/** The open draft. When it is decided while it holds focus, focus stays in its place for the next one. */
function OpenRow({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current
    return () => {
      if (!el?.contains(document.activeElement)) return
      const home = el.closest<HTMLElement>('[data-focus-home]')
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return
        if (home?.isConnected) home.focus({ preventScroll: true })
        else focusPage()
      })
    }
  }, [])
  return (
    <div ref={root} className="motion-fade">
      {children}
    </div>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line-strong px-1 font-sans text-xs font-semibold text-ink-soft">{children}</kbd>
}

/** A small text button: the menus, "Clear filters", "Select". */
const QUIET = 'inline-flex min-h-11 max-w-full items-center gap-1 rounded-control px-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2 hover:text-heading'

/** A choice of one, as a quiet button that says the choice and opens a menu of the others. */
function MenuButton({ label, text, items, set }: { label: string; text: string; items: MenuItem[]; /** Something other than the usual is chosen. */ set: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number }>()
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        aria-label={`${label}: ${text}`}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setAt({ x: box.left, y: box.bottom + 4 })
        }}
        className={cx(QUIET, 'min-w-0', set && 'text-accent')}
      >
        <span className="max-w-44 truncate">{text}</span>
        <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
      </button>
      {at && <Menu items={items} at={at} label={label} onClose={() => setAt(undefined)} />}
    </>
  )
}

/** "?": the keys, in a small window under the button. */
function Keys() {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  const keys: [ReactNode, string][] = [
    [<Kbd>/</Kbd>, 'Search'],
    [
      <>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> or <Kbd>J</Kbd> <Kbd>K</Kbd>
      </>,
      'Move',
    ],
    [<Kbd>E</Kbd>, 'Edit'],
    [
      <>
        <Kbd>⌘</Kbd> or <Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd>
      </>,
      'Approve',
    ],
  ]
  return (
    <span ref={root} className="relative">
      <button type="button" aria-label="Keyboard shortcuts" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className="inline-flex h-11 w-11 items-center justify-center rounded-control hover:bg-surface-2">
        <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full border border-line-strong text-[13px] font-semibold text-ink-soft">
          ?
        </span>
      </button>
      {open && (
        <div id={id} role="group" aria-label="Keyboard shortcuts" className="motion-fade absolute right-0 top-full z-20 mt-1 w-64 rounded-control border border-line-strong bg-surface p-3 shadow-float">
          <dl className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 text-[13px]">
            {keys.map(([key, does]) => (
              <div key={does} className="contents">
                <dt className="text-ink-soft">{does}</dt>
                <dd className="text-right text-muted">{key}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </span>
  )
}

/** Which rows are ticked, how to tick one or several, and when the boxes show. */
interface Ticks {
  ids: ReadonlySet<string>
  toggle: (key: string) => void
  all: (keys: string[], on: boolean) => void
  /** `hover`: on the row pointed at or focused. `always`: on every row. `never`: a touch screen before "Select". */
  show: 'hover' | 'always' | 'never'
}

/** The box's place at the start of a row or a heading. Hidden until pointed at or focused, it keeps its room, so nothing moves. */
function TickBox({ select, inside, ...box }: { select: Ticks; /** The hover group it answers to. */ inside: 'row' | 'head' } & React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) {
  const quiet = inside === 'row' ? 'opacity-0 focus-within:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100' : 'opacity-0 focus-within:opacity-100 group-focus-within/head:opacity-100 group-hover/head:opacity-100'
  return (
    <label className={cx('flex w-9 shrink-0 cursor-pointer items-center justify-end', select.show === 'hover' && quiet)}>
      <input type="checkbox" className="h-5 w-5" {...box} />
    </label>
  )
}

/** One group: its name opens and closes it. Its tick is "Select all": approving is the selection bar's. */
function Group({ group, open, onToggle, selected, onOpen, select }: { group: InboxGroup; open: boolean; onToggle: () => void; selected?: string; onOpen: (key: string) => void; select: Ticks }) {
  const bodyId = useId()
  const canTick = group.rows.flatMap((r) => (r.item ? [r.key] : []))
  const ticked = canTick.filter((k) => select.ids.has(k)).length
  const every = canTick.length > 0 && ticked === canTick.length
  return (
    <div>
      <div className="group/head flex items-center border-l-2 border-transparent bg-canvas pr-1">
        {select.show !== 'never' &&
          (canTick.length > 0 ? (
            <TickBox
              select={select}
              inside="head"
              title="Select all"
              aria-label={`Select all: ${group.name}`}
              checked={every}
              ref={(el) => {
                if (el) el.indeterminate = ticked > 0 && !every
              }}
              onChange={() => select.all(canTick, !every)}
            />
          ) : (
            <span className="w-9 shrink-0" />
          ))}
        <h2 className="min-w-0 flex-1 font-sans text-sm">
          <button type="button" aria-expanded={open} aria-controls={bodyId} aria-label={`${group.name}, ${group.rows.length}`} onClick={onToggle} className="flex min-h-11 w-full min-w-0 items-center gap-1.5 rounded-control px-2 text-left font-semibold text-heading hover:bg-surface-2">
            <ChevronRight size={20} strokeWidth={1.75} className="motion-chevron shrink-0 text-muted" aria-hidden />
            {/* One line: the name gives way, the count never does. */}
            <span className="min-w-0 truncate" title={group.name}>
              {group.name}
            </span>
            <span className="nums shrink-0 font-medium text-muted">· {group.rows.length}</span>
          </button>
        </h2>
        {group.id === 'files' && (
          <Link to="/app/documents" className="inline-flex min-h-11 shrink-0 items-center px-2 text-sm font-semibold text-accent hover:underline">
            Open Documents
          </Link>
        )}
      </div>
      <Reveal open={open} id={bodyId}>
        <MotionList label={group.name} itemClassName="border-t border-line">
          {group.rows.map((row) => (
            <RowButton key={row.key} row={row} selected={row.key === selected} onOpen={onOpen} select={select} />
          ))}
        </MotionList>
      </Reveal>
    </div>
  )
}

function RowButton({ row, selected: chosen, onOpen, select }: { row: InboxRow; selected: boolean; onOpen: (key: string) => void; select: Ticks }) {
  // A row on its way out is no longer the open one: the mark is on the next row at once, and does not travel.
  const leaving = useLeaving()
  const selected = chosen && !leaving
  return (
    <div className={cx('group/row flex items-stretch border-l-2 transition-none', selected ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-surface-2')}>
      {/* Only an approval can be ticked. Ticking is not opening: the box is beside the row's button, not inside it. */}
      {select.show !== 'never' && (row.item ? <TickBox select={select} inside="row" disabled={leaving} checked={select.ids.has(row.key)} onChange={() => select.toggle(row.key)} aria-label={`Select: ${row.label}`} /> : <span className="w-9 shrink-0" />)}
      <button type="button" data-inbox-row={row.key} aria-current={selected ? 'true' : undefined} aria-label={row.label} onClick={() => onOpen(row.key)} className={cx('flex min-h-11 min-w-0 flex-1 items-center py-2.5 pr-4 text-left', select.show === 'never' ? 'pl-4' : 'pl-3')}>
        <InboxLine row={row} className="flex-1" outcome={leaving ? decided.get(row.key) : undefined} />
      </button>
    </div>
  )
}

/**
 * A reply, whole. It was written by someone outside the firm, so it is shown as
 * plain text only. There is nothing to approve: it leaves the Inbox once its
 * thread has been opened, or when it is marked as read here.
 */
function ReplyDetail({ row, reply }: { row: InboxRow; reply: Reply }) {
  const markRepliesSeen = useStore((s) => s.markRepliesSeen)
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
      <p className="text-[13px] text-muted">
        <span className="font-semibold text-heading">{replyFromName(reply)}</span>
        {reply.fromName && ` · ${reply.fromAddress}`} · Email · {formatTimestamp(reply.receivedAt)}
      </p>
      {reply.body ? <p className="whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-line-strong px-4 py-2.5 text-sm leading-relaxed">{reply.body}</p> : <p className="text-sm text-muted">No text in this reply.</p>}
      {reply.attachments > 0 && (
        <p className="text-[13px] text-muted">
          {reply.attachments} {reply.attachments === 1 ? 'attachment' : 'attachments'}, open {reply.attachments === 1 ? 'it' : 'them'} in Gmail.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {row.to && (
          <LinkButton variant="primary" to={row.to}>
            Open the conversation
          </LinkButton>
        )}
        <Button
          onClick={() => {
            decided.set(row.key, 'Read')
            markRepliesSeen([reply.id])
          }}
        >
          Mark as read
        </Button>
      </div>
      <p className="text-[13px] text-muted">To answer, reply from your own email. Platinum does not send from here.</p>
    </div>
  )
}

/** The whole of one row: the shared approval card, the filing row, or the way into a list draft. */
function Detail({ row }: { row: InboxRow }) {
  const data = useData()
  const student = row.studentId ? findStudent(data, row.studentId) : undefined
  if (row.item) return <ApprovalCard item={row.item} primary showStudent onDecide={(how) => decided.set(row.key, OUTCOME[how])} />
  if (row.toFile)
    return (
      <div className="px-4 py-4 sm:px-5">
        <FilingRow doc={row.toFile} primary />
      </div>
    )
  if (row.toCheck) return <FileRow doc={row.toCheck} showStudent />
  if (row.reply) return <ReplyDetail row={row} reply={row.reply} />
  if (row.listDraft && student)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <span className="text-sm">
          <span className="font-semibold">{fullName(student)}</span>
          <span className="text-muted"> · drafted {formatTimestamp(row.listDraft.createdAt)}</span>
        </span>
        <LinkButton variant="primary" to={`/app/students/${student.id}/list-draft`} aria-label={`Open ${fullName(student)}’s college list draft`}>
          Open draft
        </LinkButton>
      </div>
    )
  return null
}
