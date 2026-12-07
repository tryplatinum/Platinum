// The roster: one line a student. A portrait and the name, who their progress
// waits on, the next deadline, progress as a small ring, and status as a dot
// and a word. Pressing a row opens the student in the peek beside the list;
// the button at the far right reminds whoever it waits on, or opens the
// student when it waits on the counselor; it is always drawn on a late row and
// on hover or focus on the others. Headings sort. On a phone the rows
// stack and a press goes to the student's page.

import { ArrowDown, ArrowUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { lateOrDue, shortOwner } from '../lib/comingUp'
import { daysFromToday, formatDate } from '../lib/dates'
import { dueText, fullName, lastReminder, type StudentSummary } from '../lib/derive'
import { firstDir, lastMeetingText, type SortDir, type StudentSortKey } from '../lib/studentViews'
import { newFromStudents } from '../lib/studentActivity'
import { useStudentActivity } from '../services/essayActivity'
import { useData } from '../store/store'
import { useRoomFor } from './motion'
import { usePeek } from './Peek'
import { Portrait } from './Portrait'
import { ReminderComposer } from './ReminderComposer'
import { Button, LinkButton, ProgressRing, Status, cx } from './ui'

/** A deadline is red only when it is late or this close; otherwise it is ink. */
const NEAR_DAYS = 3

/** Ticking students, for doing one thing to several of them. */
export interface Selection {
  ids: ReadonlySet<string>
  toggle: (id: string) => void
}

/** The order the rows are in, and how to change it. No `key` is the order given: most urgent first. */
export interface Sorting {
  key?: StudentSortKey
  dir: SortDir
  onSort: (key: StudentSortKey | undefined, dir?: SortDir) => void
}

/** What ascending and descending mean for each column, in words. */
export const SORT_WORDS: Record<StudentSortKey, [asc: string, desc: string]> = {
  student: ['A to Z', 'Z to A'],
  status: ['behind first', 'on track first'],
  progress: ['least done first', 'most done first'],
  deadline: ['soonest first', 'latest first'],
  waiting: ['most overdue first', 'due latest first'],
  meeting: ['longest ago first', 'most recent first'],
  review: ['fewest first', 'most first'],
}

/**
 * The columns: the tick box, the student, then five facts and the button. The
 * name takes 280px at most; what is left is shared by the five facts, so "Next
 * deadline" is never pressed against "Progress". The minimums and gaps add up to 890px.
 */
const GRID = 'grid grid-cols-[40px_minmax(160px,280px)_minmax(110px,1.4fr)_minmax(96px,1fr)_minmax(128px,1fr)_minmax(96px,1fr)_minmax(88px,1fr)_88px] items-center gap-x-3'

/** The least room the columns need. Narrower than this the rows stack. */
const ROSTER_MIN = 892

/**
 * The button on a row that is not late: it keeps its place and its turn in the
 * Tab order, and is drawn when the row is under the pointer, when the keyboard
 * is anywhere in the row, while its composer is open, and always on a screen
 * with no hover.
 */
const QUIET_ACT = 'opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none'

/** A row is late when the task it waits on is past due: the number "Waiting on" shows in red. */
const isLateRow = (s: StudentSummary) => (s.waitingOn?.daysLate ?? 0) > 0

/** The action column on a phone: the same width whichever button it holds, the button at its left edge. */
const ACT = 'flex w-[88px] shrink-0 justify-start'

export function StudentTable({ rows, select, sort }: { rows: StudentSummary[]; select?: Selection; sort?: Sorting }) {
  const box = useRef<HTMLDivElement>(null)
  const wide = useRoomFor(box, ROSTER_MIN)
  return <div ref={box}>{wide ? <Roster rows={rows} select={select} sort={sort} /> : <Stacked rows={rows} select={select} />}</div>
}

/** The tick box for one student. The whole 40px square is the target. */
function Tick({ s, select }: { s: StudentSummary; select: Selection }) {
  return (
    <label className="control flex w-10 shrink-0 cursor-pointer items-center justify-center rounded-control" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" className="h-5 w-5 opacity-60 checked:opacity-100" checked={select.ids.has(s.student.id)} onChange={() => select.toggle(s.student.id)} aria-label={`Select ${fullName(s.student)}`} />
    </label>
  )
}

/** "New from Kevin": an unread message in Platinum, or an essay the student moved that you have not opened since. */
function NewFrom({ s, fresh }: { s: StudentSummary; fresh: ReadonlySet<string> }) {
  if (!fresh.has(s.student.id)) return null
  return <span className="text-caption ml-2 whitespace-nowrap text-accent">New from {s.student.firstName}</span>
}

/** Who it waits on and how late: "Dad · 10 days late", "You · due Dec 6". The task's title is the tooltip, and is in the peek. */
function Waiting({ s }: { s: StudentSummary }) {
  const data = useData()
  const w = s.waitingOn
  if (!w) return <span className="text-caption text-muted">Nothing open</span>
  const reminded = lastReminder(data, w.task.id)
  return (
    <span className="text-caption block truncate text-muted" title={`${w.label}: ${w.task.title}${reminded ? `. Reminded ${formatDate(reminded.slice(0, 10))}` : ''}`}>
      {shortOwner(w.label)} · <span className={cx('nums', w.daysLate > 0 && 'text-bad')}>{lateOrDue(w.daysLate, w.task.dueDate)}</span>
    </span>
  )
}

/** The date only. What is due is the tooltip, and is in the peek. */
function Deadline({ s }: { s: StudentSummary }) {
  const d = s.nextDeadline
  if (!d) return <span className="text-caption text-muted">None</span>
  return (
    // Near or late is told by weight as well as colour, and in words to a screen reader.
    <span className={cx('nums text-caption whitespace-nowrap', daysFromToday(d.date) <= NEAR_DAYS ? 'text-bad font-semibold' : 'text-ink')} title={`${d.label}, ${dueText(d.date)}`}>
      {formatDate(d.date)}
      <span className="sr-only">, {d.label}, {dueText(d.date)}</span>
    </span>
  )
}

function Progress({ s }: { s: StudentSummary }) {
  const { done, total, late } = s.progress
  if (total === 0) return <span className="text-caption text-muted">No tasks</span>
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <ProgressRing done={done} total={total} />
      <span className="nums text-caption text-muted">
        {done}/{total}
      </span>
      {late > 0 && <span className="nums text-caption text-bad">{late} late</span>}
    </span>
  )
}

/** Remind the person it waits on, or open the student when it waits on the counselor. Always drawn on a late row; see QUIET_ACT for the others. */
function Act({ s, open, onToggle }: { s: StudentSummary; open: boolean; onToggle: () => void }) {
  const w = s.waitingOn
  if (!w) return null
  if (w.owner === 'counselor')
    return (
      <LinkButton to={`/app/students/${s.student.id}`} aria-label={`Open ${fullName(s.student)}`} onClick={(e) => e.stopPropagation()}>
        Open
      </LinkButton>
    )
  return (
    <Button
      aria-expanded={open}
      aria-label={`${w.owner === 'parent' ? 'Remind parent' : 'Remind student'}: ${fullName(s.student)}`}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      Remind
    </Button>
  )
}

// ── The roster ──────────────────────────────────────────────────────────────

/** A column heading. With `sort` it is a button: press to sort by the column, press again to reverse. `short` is the words drawn when the label is long; the label is still what is read. */
function Heading({ id, label, short, sort }: { id: StudentSortKey; label: string; short?: string; sort?: Sorting }) {
  const words = short ? (
    <>
      <span aria-hidden>{short}</span>
      <span className="sr-only">{label}</span>
    </>
  ) : (
    label
  )
  if (!sort)
    return (
      <span role="columnheader" className="text-caption text-muted" title={short ? label : undefined}>
        {words}
      </span>
    )
  const mine = sort.key === id
  const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <span role="columnheader" aria-sort={mine ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        title={`Sort by ${label.toLowerCase()}: ${SORT_WORDS[id][(mine ? sort.dir === 'asc' : firstDir(id) === 'desc') ? 1 : 0]}`}
        onClick={() => sort.onSort(id, mine ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDir(id))}
        className={cx('text-caption inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-control pointer-coarse:min-h-11 pointer-coarse:min-w-11', mine ? 'text-heading' : 'text-muted hover:text-heading')}
      >
        {words}
        {mine && <Icon size={14} strokeWidth={1.75} aria-hidden />}
      </button>
    </span>
  )
}

function Roster({ rows, select, sort }: { rows: StudentSummary[]; select?: Selection; sort?: Sorting }) {
  const peek = usePeek()
  const fresh = newFromStudents(useStudentActivity())
  const [reminding, setReminding] = useState<string>()
  return (
    <div role="table" aria-label="Students" data-roster>
      <div role="row" className={cx(GRID, 'border-b border-line pb-1')}>
        <span role="columnheader">
          <span className="sr-only">Select</span>
        </span>
        <Heading id="student" label="Student" sort={sort} />
        <Heading id="waiting" label="Waiting on" sort={sort} />
        <Heading id="deadline" label="Next deadline" sort={sort} />
        <Heading id="progress" label="Progress" sort={sort} />
        <Heading id="meeting" label="Days since last meeting" short="Last met" sort={sort} />
        <Heading id="status" label="Status" sort={sort} />
        <span role="columnheader">
          <span className="sr-only">Remind or open</span>
        </span>
      </div>
      {rows.map((s) => {
        const id = s.student.id
        const name = fullName(s.student)
        const open = reminding === id
        const met = lastMeetingText(s.lastMeeting?.date)
        return (
          <div key={id} role="rowgroup" className="border-b border-line">
            <div
              role="row"
              tabIndex={0}
              data-student-row={id}
              data-selected={peek.id === id}
              title={`${s.pendingApprovalCount} to review`}
              className={cx(GRID, 'group/row row min-h-[60px] cursor-pointer focus-visible:outline-offset-[-2px]')}
              onClick={() => peek.open(id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                e.preventDefault()
                peek.open(id)
              }}
            >
              <span role="cell">{select && <Tick s={s} select={select} />}</span>
              <span role="cell" className="flex min-w-0 items-center gap-3">
                <Portrait name={name} id={id} size={40} />
                <span className="min-w-0 truncate">
                  {/* The row is the way in. The name is a link too, so it can be opened in a new tab. */}
                  <Link
                    to={`/app/students/${id}`}
                    data-student-name
                    className="text-row hover:underline"
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey) return e.stopPropagation()
                      e.preventDefault()
                    }}
                  >
                    {name}
                  </Link>
                  {s.student.localName && <span className="text-caption ml-2 text-muted">{s.student.localName}</span>}
                  <NewFrom s={s} fresh={fresh} />
                </span>
              </span>
              <span role="cell" className="min-w-0">
                <Waiting s={s} />
              </span>
              <span role="cell">
                <Deadline s={s} />
              </span>
              <span role="cell">
                <Progress s={s} />
              </span>
              <span role="cell" data-last-met>
                <span className={cx('nums text-caption whitespace-nowrap', met.alert ? 'text-bad' : s.lastMeeting ? 'text-ink' : 'text-muted')}>{met.text}</span>
              </span>
              <span role="cell">
                <Status status={s.status} />
              </span>
              {/* A fixed column with the button at its left edge, so Remind and Open line up. */}
              <span role="cell" data-row-act={isLateRow(s) ? 'late' : 'quiet'} className={cx('flex justify-start', !isLateRow(s) && QUIET_ACT)}>
                <Act s={s} open={open} onToggle={() => setReminding(open ? undefined : id)} />
              </span>
            </div>
            {open && s.waitingOn && (
              <div className="motion-rise pb-4 pl-[52px]">
                <ReminderComposer student={s.student} task={s.waitingOn.task} onDone={() => setReminding(undefined)} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Stacked, where there is no room for columns ─────────────────────────────

function Stacked({ rows, select }: { rows: StudentSummary[]; select?: Selection }) {
  const peek = usePeek()
  const fresh = newFromStudents(useStudentActivity())
  const [reminding, setReminding] = useState<string>()
  return (
    <ul data-roster>
      {rows.map((s) => {
        const id = s.student.id
        const name = fullName(s.student)
        const open = reminding === id
        return (
          <li key={id} className="border-b border-line">
            <div className="group/row flex min-h-16 items-center gap-3 py-2">
              {select && <Tick s={s} select={select} />}
              <Link to={peek.href(id)} data-student-row={id} className="flex min-w-0 flex-1 items-center gap-3 self-stretch">
                <Portrait name={name} id={id} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-3">
                    <span className="text-row">{name}</span>
                    <Status status={s.status} />
                    <NewFrom s={s} fresh={fresh} />
                  </span>
                  <Waiting s={s} />
                </span>
              </Link>
              <span data-row-act={isLateRow(s) ? 'late' : 'quiet'} className={cx(ACT, !isLateRow(s) && QUIET_ACT)}>
                <Act s={s} open={open} onToggle={() => setReminding(open ? undefined : id)} />
              </span>
            </div>
            {open && s.waitingOn && (
              <div className="motion-rise pb-4">
                <ReminderComposer student={s.student} task={s.waitingOn.task} onDone={() => setReminding(undefined)} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
