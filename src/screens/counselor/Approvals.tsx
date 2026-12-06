// Inbox. Every AI draft and pending send is reviewed here (edited, approved or
// discarded) before anything leaves the firm. Files to file or check, draft
// college lists and unread replies are here too.
//
// It is a flow: decide one thing and the next is open at once. The list is on
// the left, short rows under one heading for each student; the reading pane on
// the right shows the whole of the open row, a message on Paper, with its
// buttons in a bar that stays at the bottom and their keys printed on them.
// Nothing is approved from the short row: the text of a message is always
// shown in full before it can be approved. `?item=` holds the open row.
//
// The list is narrowed the way a mail inbox is: tabs with counts (`?tab=`), a
// search, a student and a sort (`?sort=`) as two text menus, and tick boxes to
// approve several at once through the same confirmation as ever. A tick box
// is on every row, muted until ticked; on a touch screen "Select" turns
// them on. Ticking never opens or approves.
// Below 1024px there is one column: the list, and a row opens in its place.

import { ChevronDown, ChevronLeft, ChevronUp, Paperclip, Search, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApprovalCard, ApproveAll, isPaperItem } from '../../components/ApprovalCard'
import { FileRow } from '../../components/files/FileRow'
import { FilingRow } from '../../components/files/FilingRow'
import { Menu, opensMenu, under, type MenuItem } from '../../components/files/browser/Menu'
import { InboxLine } from '../../components/InboxLine'
import { StudentsActivity } from '../../components/inbox/StudentsActivity'
import { TranscriptsReady, useDraftNotices, useTranscriptsWaiting } from '../../components/inbox/TranscriptsReady'
import { useStudentActivity } from '../../services/essayActivity'
import { SPARK_PATH, Spark } from '../../components/Logo'
import { OnTheirWay } from '../../components/OnTheirWay'
import { MotionList, Reveal, focusPage, reducedMotion, useLeaving, useRoomFor } from '../../components/motion'
import { usePeek } from '../../components/Peek'
import { useGrowing } from '../../components/useGrowing'
import { Portrait } from '../../components/Portrait'
import { PageHelp } from '../../components/PageHelp'
import { Button, DecisionBar, IconButton, LinkButton, PageHeader, Paper, SectionLink, Tabs, cx, searchClass, usePageTitle, useTab } from '../../components/ui'
import { formatTimestamp } from '../../lib/dates'
import { replyFromName } from '../../lib/conversations'
import { APPROVAL_TYPE_LABEL, activeStudents, findStudent, fullName } from '../../lib/derive'
import { isStoredFile } from '../../lib/files'
import { INBOX_SORTS, INBOX_TABS, inTab, inboxContents, inboxFlat, inboxGroups, inboxSize, rowAfter, searchInbox, tabCounts, visibleTabs, type InboxGroup, type InboxRow, type InboxSort } from '../../lib/inbox'
import { APPROVE_RULE } from '../../lib/approveRule'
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
const TWO_PANES = 700

/** What the sort's button says. */
const SORT_WORDS: Record<InboxSort, string> = { student: 'By student', urgent: 'Most urgent', newest: 'Newest', oldest: 'Oldest' }

/** A screen with nothing to point with: the tick boxes wait for "Select" there, so a row keeps its width. */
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
  // New from students: counted here, one row a student or an essay, never one a message.
  const activity = useStudentActivity().filter((r) => !studentId || r.studentId === studentId)
  const everyTab = INBOX_TABS.map((t) => ({ ...t, count: t.key === 'students' ? activity.length : counts[t.key] }))
  const tab = useTab(everyTab)
  // A tab with nothing in it is not shown, unless it is the one chosen.
  const tabs = visibleTabs(everyTab, tab)
  const shown = inTab(narrowed, tab)
  const count = inboxSize(shown)
  // Ready transcripts with no drafts yet: rows of their own above the list, on All only (no text of them is shown).
  const transcripts = [...useTranscriptsWaiting(studentId), ...useDraftNotices(studentId).map((n) => n.t)]
  const transcriptRows = tab === 'all' && !kind && !query.trim() ? <TranscriptsReady studentId={studentId} /> : null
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
  // The boxes: on every row, muted until ticked. On a touch screen, after "Select".
  const touch = useTouch()
  const [selecting, setSelecting] = useState(false)
  const boxes: Ticks['show'] = tickedItems.length > 0 || !touch || selecting ? 'always' : 'never'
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
  /** The row Undo has just put back: it returns the way it left. */
  const back = useRef<string>(undefined)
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
      if (two || item) {
        item = gone
        back.current = gone
      }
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
      } else if (e.key === 'x') {
        // Ticks the open row. Only an approval can be ticked.
        const row = rows.find((r) => r.key === next.item)
        if (!row?.item) return
        e.preventDefault()
        tick(row.key)
      } else if (e.key === 'Escape' && ticks.size > 0) {
        e.preventDefault()
        setTicks(new Set())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // Subscribed again on every render: the handler reads what is on screen now.

  const kindLabel = KINDS.find((k) => k.value === kind)?.label
  const peek = usePeek()

  /** Shown while any row is ticked, in place of the search: how many, the same "Approve all" over just those, and a way out. */
  const tickBar = tickedItems.length > 0 && (
    <div role="group" aria-label="Selected drafts" className="motion-fade flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
      <span role="status" className="nums text-label mr-auto text-heading">
        {tickedItems.length} selected
      </span>
      <ApproveAll items={tickedItems} ticked primary title={tickedItems.length === 1 ? 'Approve the selected draft?' : `Approve the ${tickedItems.length} selected drafts?`} />
      <Button variant="text" onClick={() => setTicks(new Set())}>
        Clear
      </Button>
    </div>
  )

  const filters = (
    <div className="flex flex-col gap-1">
      {tickBar || (
        <div className="relative">
          <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input ref={search} type="search" aria-label="Search the Inbox" aria-keyshortcuts="/" placeholder="Search" className={searchClass} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4">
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
          <button type="button" onClick={() => setFilter('kind', '')} aria-label={`Remove the filter: ${kindLabel}`} className={cx(QUIET, 'text-accent')}>
            {kindLabel}
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
        {filtered && (
          <button type="button" onClick={clearFilters} className={cx(QUIET, 'text-accent')}>
            Clear filters
          </button>
        )}
        {touch && canTick && (
          <button
            type="button"
            aria-pressed={selecting}
            onClick={() => {
              // Leaving it puts the list back as it was: nothing stays ticked out of sight.
              if (selecting) setTicks(new Set())
              setSelecting(!selecting)
            }}
            className={cx(QUIET, 'ml-auto', selecting && 'text-accent')}
          >
            {selecting ? 'Cancel' : 'Select'}
          </button>
        )}
      </div>
    </div>
  )

  /** Nothing left on this tab: the spark, drawn once, and two words. With a search or a filter on, the way back out. */
  const nothing =
    studentId || kind || query.trim() ? (
      <div className="flex flex-col items-start gap-4">
        <p className="text-lede text-muted">Nothing matches.</p>
        <Button onClick={clearFilters}>Clear filters</Button>
      </div>
    ) : (
      <div data-zero className="flex flex-col items-start gap-3">
        <Spark size={24} motion="draw" className="[--spark-draw:600ms]" />
        <p className="text-lede text-muted">All clear.</p>
        <p data-approve-rule className="text-body max-w-[44ch] text-muted">{APPROVE_RULE}</p>
        {/* A firm that has not had a draft yet: what will show here, and the step that brings the first one. */}
        {data.outbox.length === 0 && (
          activeStudents(data).length === 0 ? (
            <>
              <p className="text-body max-w-[44ch] text-muted">Drafts for you to approve will show here. They are written after you log a meeting with a student.</p>
              <LinkButton to="/app/students">Add a student</LinkButton>
            </>
          ) : data.meetings.some((m) => m.status === 'completed') ? null : (
            <>
              <p className="text-body max-w-[44ch] text-muted">Drafts for you to approve will show here. They are written after you log a meeting with your notes.</p>
              <LinkButton to="/app/meetings?log=1">Log meeting</LinkButton>
            </>
          )
        )}
      </div>
    )

  const select: Ticks = { ids: ticks, toggle: tick, all: tickAll, show: boxes }
  // A large firm's Inbox is drawn in steps (useGrowing): the open row's group, or row, is always drawn.
  const openAt = selected ? (flat ? rows.indexOf(selected) : groups.findIndex((g) => g.rows.includes(selected))) : -1
  const drawn = useGrowing(flat ? rows.length : groups.length, openAt)
  const list = flat ? (
    <MotionList as="div" stagger label="To review" itemClassName="border-b border-line">
      {rows.slice(0, drawn).map((row) => (
        <RowButton key={row.key} row={row} selected={row.key === selected?.key} onOpen={open} select={select} />
      ))}
    </MotionList>
  ) : (
    <MotionList as="div" stagger label="To review">
      {groups.slice(0, drawn).map((g) => (
        <Group key={g.id} group={g} open={!closed.has(g.id)} onToggle={() => toggle(g.id)} selected={selected?.key} onOpen={open} select={select} />
      ))}
    </MotionList>
  )

  const pane = useRef<HTMLDivElement>(null)
  const at = selected ? keys.indexOf(selected.key) : -1
  const step = (by: 1 | -1) => {
    const order = reachable.length > 0 ? reachable : keys
    const here = selected ? order.indexOf(selected.key) : -1
    open(order[Math.min(order.length - 1, Math.max(0, here + by))], 'keys')
  }
  const selectedStudent = selected?.studentId ? findStudent(data, selected.studentId) : undefined
  const title = selected ? (selected.item ? `${selected.pill}${selected.item.toName ? ` to ${selected.item.toName}` : ''}` : selected.label.split(', ')[0]) : ''
  const Heading = two ? 'h2' : 'h1'
  // The next draft waits for the one before it to leave.
  const [arrival] = useState(() => ({ delay: 0, at: 0 }))
  const detail = selected && (
    <OpenRow key={selected.key} returned={back.current === selected.key} delay={Date.now() - arrival.at < 200 ? arrival.delay : 0}>
      <div data-heading-row className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line pb-3">
        {/* In two panes the page keeps its own h1; alone, this is the page's heading. */}
        <Heading ref={heading} tabIndex={-1} className="text-section min-w-0 outline-none">
          {title}
        </Heading>
        {selectedStudent && (
          <button type="button" onClick={() => peek.open(selectedStudent.id)} className="text-label min-h-8 text-accent hover:underline">
            {fullName(selectedStudent)}
          </button>
        )}
        <span className="ml-auto flex items-center gap-1">
          <span className="nums text-caption text-muted">
            {at + 1} of {keys.length}
          </span>
          {two && (
            <>
              <IconButton label="Previous" disabled={at <= 0} onClick={() => step(-1)} className="!h-8 !min-h-8 !w-8">
                <ChevronUp size={16} strokeWidth={1.75} aria-hidden />
              </IconButton>
              <IconButton label="Next" disabled={at >= keys.length - 1} onClick={() => step(1)} className="!h-8 !min-h-8 !w-8">
                <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
              </IconButton>
            </>
          )}
        </span>
      </div>
      <Detail
        row={selected}
        primary={tickedItems.length === 0}
        keys={two}
        onDecide={(how) => {
          decided.set(selected.key, how)
          const approved = how === 'Approved' || how === 'Copied'
          const paper = Boolean(selected.item && isPaperItem(selected.item))
          arrival.at = Date.now()
          arrival.delay = approved && paper && !reducedMotion() ? 240 : 0
          if (approved) stamp(pane.current, paper)
        }}
      />
    </OpenRow>
  )
  // Said once it has been shown: the next row is not the one that came back.
  useEffect(() => {
    back.current = undefined
  }, [next.item])

  const help = <PageHelp page="inbox" />
  const tabRow = <Tabs tabs={tabs} label="What to review" counts="always" />

  // ── Students: what is new from them, in a list of its own ──
  if (tab === 'students') {
    return (
      <div ref={frame} className="flex min-w-0 flex-col gap-4">
        <PageHeader title="Inbox" above={student ? `Filtered to ${fullName(student)}` : undefined} below={tabRow} rule help={help} />
        <div className="motion-page max-w-3xl">
          <StudentsActivity rows={activity} />
        </div>
      </div>
    )
  }

  // ── One column, a row open: the draft in place of the list ──
  if (alone && selected) {
    return (
      <div ref={frame} className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 max-lg:pr-24">
          <Button variant="text" onClick={() => open(undefined)}>
            <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
            Back
          </Button>
        </div>
        <OnTheirWay />
        <div ref={pane} role="region" aria-label={selected.label} data-focus-home tabIndex={-1} className="flex min-h-[calc(100dvh-56px)] flex-col focus:outline-none">
          {detail}
        </div>
      </div>
    )
  }

  return (
    <div ref={frame} className={cx('flex min-w-0 flex-col', two ? 'h-[calc(100dvh-136px)] min-h-[480px] gap-6' : 'gap-4')}>
      {/* The tabs sit on the header's line. */}
      <PageHeader title="Inbox" above={student ? `Filtered to ${fullName(student)}` : undefined} below={tabRow} rule help={help} />

      {two ? (
        <div className="grid min-h-0 flex-1 grid-cols-[380px_minmax(0,1fr)]">
          <div className="flex min-h-0 flex-col gap-2 border-r border-line pr-6">
            <OnTheirWay />
            {transcriptRows}
            {filters}
            <div className="-mx-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">{list}</div>
          </div>
          <div ref={pane} role="region" aria-label={selected ? selected.label : 'Nothing is open'} data-focus-home tabIndex={-1} className="flex min-h-0 flex-col overflow-y-auto overscroll-contain pl-8 focus:outline-none">
            {detail ?? <div className="motion-page">{nothing}</div>}
          </div>
        </div>
      ) : (
        <>
          <OnTheirWay />
          {transcriptRows}
          {/* Stays in view while the list scrolls under it. */}
          <div className="sticky top-0 z-10 -my-2 bg-surface py-2">{filters}</div>
          {count === 0 ? transcriptRows && transcripts.length > 0 ? null : <div className="motion-page">{nothing}</div> : list}
        </>
      )}
    </div>
  )
}

/**
 * The approval stamp. A picture of the draft as it was stays where it was for
 * a moment: on Paper the spark draws at its top right and fills, then the
 * sheet moves 16px to the right and fades. Anything else just moves away.
 * Nothing waits for it: the decision is already made and the next draft is
 * already open beneath. Nothing in the picture can be pressed or read.
 */
function stamp(pane: HTMLElement | null, paper: boolean): void {
  const el = pane?.querySelector<HTMLElement>('[data-stamp]')
  if (!pane || !el || reducedMotion()) return
  const frame = pane.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  const wrap = document.createElement('div')
  wrap.setAttribute('aria-hidden', 'true')
  wrap.inert = true
  wrap.dataset.stampGhost = paper ? 'paper' : 'plain'
  wrap.style.cssText = `position:fixed;z-index:15;pointer-events:none;overflow:hidden;left:${frame.left}px;top:${frame.top}px;width:${frame.width + 24}px;height:${frame.height}px`
  const copy = el.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[id]').forEach((part) => part.removeAttribute('id'))
  copy.style.cssText = `position:absolute;left:${box.left - frame.left}px;top:${box.top - frame.top}px;width:${box.width}px`
  copy.classList.add(paper ? 'motion-stamp-out' : 'motion-stamp-out-now')
  const sheet = paper ? copy.querySelector<HTMLElement>('[data-paper]') : null
  if (sheet) {
    // The spark that says "approved" takes the place of the one that said "drafted".
    sheet.querySelectorAll<HTMLElement>('[data-spark]').forEach((mark) => (mark.style.visibility = 'hidden'))
    const NS = 'http://www.w3.org/2000/svg'
    const mark = document.createElementNS(NS, 'svg')
    mark.setAttribute('viewBox', '0 0 24 24')
    mark.setAttribute('width', '20')
    mark.setAttribute('height', '20')
    mark.setAttribute('fill', 'currentColor')
    mark.setAttribute('class', 'motion-spark-draw text-primary')
    mark.style.cssText = 'position:absolute;right:20px;top:20px'
    const path = document.createElementNS(NS, 'path')
    path.setAttribute('pathLength', '1')
    path.setAttribute('d', SPARK_PATH)
    mark.append(path)
    sheet.style.position = 'relative'
    sheet.append(mark)
  }
  wrap.append(copy)
  document.body.append(wrap)
  setTimeout(() => wrap.remove(), paper ? 460 : 220)
}

/** The open draft. It rises in after the one before it; one that Undo brings back returns the way it left. When it is decided while it holds focus, focus stays in its place for the next one. */
function OpenRow({ children, returned, delay }: { children: ReactNode; returned: boolean; delay: number }) {
  const root = useRef<HTMLDivElement>(null)
  // Fixed when it appears: a later render must not start the arrival again.
  const [how] = useState({ returned, delay })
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
    <div ref={root} data-open-row className={cx('flex min-h-full flex-1 flex-col', how.returned ? 'motion-stamp-back' : 'motion-next-in')} style={how.delay ? { animationDelay: `${how.delay}ms`, animationFillMode: 'backwards' } : undefined}>
      {children}
    </div>
  )
}

/** A small text button: the menus, "Clear", "Select". */
const QUIET = 'text-label inline-flex min-h-8 max-w-full items-center gap-1 rounded-control text-muted hover:text-heading pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** A choice of one, as text that says the choice and opens a menu of the others. */
function MenuButton({ label, text, items, set }: { label: string; text: string; items: MenuItem[]; /** Something other than the usual is chosen. */ set: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number }>()
  return (
    <>
      <button type="button" {...opensMenu((el) => setAt(under(el)))} aria-expanded={Boolean(at)} aria-label={`${label}: ${text}`} className={cx(QUIET, 'min-w-0', set && 'text-accent')}>
        <span className="max-w-44 truncate">{text}</span>
        <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden />
      </button>
      {at && <Menu items={items} at={at} label={label} onClose={() => setAt(undefined)} />}
    </>
  )
}

/** Which rows are ticked, how to tick one or several, and when the boxes show. */
interface Ticks {
  ids: ReadonlySet<string>
  toggle: (key: string) => void
  all: (keys: string[], on: boolean) => void
  /** `always`: on every row. `never`: a touch screen before "Select". */
  show: 'always' | 'never'
}

/** The box's place at the start of a row or a heading. Always there, muted until it is ticked, pointed at or focused. */
function TickBox(box: React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) {
  return (
    <label className="flex h-10 w-7 shrink-0 cursor-pointer items-center">
      <input type="checkbox" className="h-4 w-4 opacity-60 checked:opacity-100 indeterminate:opacity-100 hover:opacity-100 focus-visible:opacity-100" {...box} />
    </label>
  )
}

/** One group: a portrait, the student's name and how many. Its name opens and closes it. Its tick is "Select all": approving is the selection bar's. */
function Group({ group, open, onToggle, selected, onOpen, select }: { group: InboxGroup; open: boolean; onToggle: () => void; selected?: string; onOpen: (key: string) => void; select: Ticks }) {
  const bodyId = useId()
  const canTick = group.rows.flatMap((r) => (r.item ? [r.key] : []))
  const ticked = canTick.filter((k) => select.ids.has(k)).length
  const every = canTick.length > 0 && ticked === canTick.length
  return (
    <div>
      <div data-heading-row className="group/head sticky top-0 z-[1] flex items-center border-b border-line bg-surface">
        {select.show !== 'never' &&
          (canTick.length > 0 ? (
            <TickBox
              title="Select all"
              aria-label={`Select all: ${group.name}`}
              checked={every}
              ref={(el) => {
                if (el) el.indeterminate = ticked > 0 && !every
              }}
              onChange={() => select.all(canTick, !every)}
            />
          ) : (
            <span className="w-7 shrink-0" />
          ))}
        <h2 className="min-w-0 flex-1 font-sans">
          <button type="button" aria-expanded={open} aria-controls={bodyId} aria-label={`${group.name}, ${group.rows.length}`} onClick={onToggle} className="flex min-h-10 w-full min-w-0 items-center gap-2 text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            {group.studentId && <Portrait name={group.name} id={group.studentId} size={24} />}
            {/* One line: the name gives way, the count never does. */}
            <span className="text-label min-w-0 truncate text-heading" title={group.name}>
              {group.name}
            </span>
            <span className="nums text-caption shrink-0 text-muted">{group.rows.length}</span>
          </button>
        </h2>
        {group.id === 'files' && <SectionLink to="/app/documents">Documents</SectionLink>}
      </div>
      <Reveal open={open} id={bodyId}>
        <MotionList label={group.name} itemClassName="border-b border-line">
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
    <div data-selected={selected} className="row group/row flex min-h-16 items-center">
      {/* Only an approval can be ticked. Ticking is not opening: the box is beside the row's button, not inside it. */}
      {select.show !== 'never' && (row.item ? <TickBox disabled={leaving} checked={select.ids.has(row.key)} onChange={() => select.toggle(row.key)} aria-label={`Select: ${row.label}`} /> : <span className="w-7 shrink-0" />)}
      <button type="button" data-inbox-row={row.key} aria-current={selected ? 'true' : undefined} aria-label={row.label} onClick={() => onOpen(row.key)} className="flex min-h-16 min-w-0 flex-1 items-center py-2 text-left">
        <InboxLine row={row} className="flex-1" outcome={leaving ? decided.get(row.key) : undefined} />
      </button>
    </div>
  )
}

/** The bar that stays at the bottom of the reading pane, for the rows that are not approvals. */
function PaneBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <DecisionBar note={note} label="Decide this row">
      <div data-action-bar className="contents">
        {children}
      </div>
    </DecisionBar>
  )
}

/**
 * A reply, whole. It was written by someone outside the firm, so it is shown as
 * plain text only. There is nothing to approve: it leaves the Inbox once its
 * thread has been opened, or when it is marked as read here.
 */
function ReplyDetail({ row, reply, onDecide }: { row: InboxRow; reply: Reply; onDecide: (how: string) => void }) {
  const markRepliesSeen = useStore((s) => s.markRepliesSeen)
  return (
    <>
      <div className="flex flex-col gap-3 pb-6" data-stamp="plain">
        <Paper
          to={
            <>
              From {replyFromName(reply)}
              {reply.fromName && ` · ${reply.fromAddress}`} · Email · {formatTimestamp(reply.receivedAt)}
            </>
          }
        >
          {reply.body || <span className="text-muted">No text in this reply.</span>}
        </Paper>
        {reply.attachments > 0 && (
          <p data-attachments className="text-row flex min-h-10 max-w-[680px] items-center gap-3 border-b border-line text-ink">
            <Paperclip size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
            {reply.attachments} {reply.attachments === 1 ? 'attachment' : 'attachments'} in Gmail
          </p>
        )}
      </div>
      <PaneBar>
        {row.to && (
          <LinkButton variant="primary" data-action="approve" to={row.to}>
            Open the conversation
          </LinkButton>
        )}
        <Button
          onClick={() => {
            onDecide('Read')
            markRepliesSeen([reply.id])
          }}
        >
          Mark as read
        </Button>
      </PaneBar>
    </>
  )
}

/** The whole of one row: the shared approval card, the filing row, or the way into a list draft. */
function Detail({ row, primary, keys, onDecide }: { row: InboxRow; /** Nothing is ticked: this row's decision is the one filled button. */ primary: boolean; /** The keys work here (two panes), so they are printed on the buttons. */ keys: boolean; onDecide: (how: string) => void }) {
  const data = useData()
  const student = row.studentId ? findStudent(data, row.studentId) : undefined
  if (row.item) return <ApprovalCard item={row.item} primary={primary} bar keys={keys} onDecide={(how) => onDecide(OUTCOME[how])} />
  if (row.toFile) return <FilingRow doc={row.toFile} primary />
  if (row.toCheck) return <FileRow doc={row.toCheck} showStudent />
  if (row.reply) return <ReplyDetail row={row} reply={row.reply} onDecide={onDecide} />
  if (row.listDraft && student)
    return (
      <>
        <p className="text-body pb-6" data-stamp="plain">
          Drafted {formatTimestamp(row.listDraft.createdAt)}
        </p>
        <PaneBar>
          <LinkButton variant="primary" data-action="approve" to={`/app/students/${student.id}/list-draft`} aria-label={`Open ${fullName(student)}’s college list draft`}>
            Open draft
          </LinkButton>
        </PaneBar>
      </>
    )
  return null
}
