// The students: status, progress, the next deadline, who things are waiting on,
// the last meeting and what is waiting to be reviewed. A table where there is
// room for one, each row one line high so more students fit on a screen, with
// headings that sort. Stacked cards on a phone, so nothing is off the side of
// the screen, with a select to sort by. A remind button opens a drafted
// reminder underneath. `StudentCards` with `brief` is the short list of who
// needs chasing.

import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { daysFromToday, formatDate } from '../lib/dates'
import { dueText, fullName, lastReminder, statusText, type StudentSummary } from '../lib/derive'
import { STUDENT_SORTS, firstDir, lastMeetingText, type SortDir, type StudentSortKey } from '../lib/studentViews'
import { useData } from '../store/store'
import { useRoomFor } from './motion'
import { ReminderComposer } from './ReminderComposer'
import { STATUS_DOT } from './today/StatusRing'
import { Button, LinkButton, ProgressWithCount, StatusPill, cx, inputBase } from './ui'

/** Deadlines this close are shown in the alert colour. */
const NEAR_DAYS = 10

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

export function StudentTable({ rows, select, sort }: { rows: StudentSummary[]; select?: Selection; sort?: Sorting }) {
  const box = useRef<HTMLDivElement>(null)
  const wide = useRoomFor(box, 720)
  return (
    <div ref={box} className="@container">
      {wide ? (
        <Table rows={rows} select={select} sort={sort} />
      ) : (
        <>
          {sort && <SortSelect sort={sort} />}
          <StudentCards rows={rows} select={select} />
        </>
      )}
    </div>
  )
}

/** Where there are cards and no headings to press: the same orders, as one select. */
function SortSelect({ sort }: { sort: Sorting }) {
  const value = sort.key ? `${sort.key}:${sort.dir}` : ''
  return (
    <div className="border-b border-line px-4 py-2 sm:px-5">
      <select
        aria-label="Sort students"
        className={cx(inputBase, 'w-full')}
        value={value}
        onChange={(e) => {
          const [key, dir] = e.target.value.split(':') as [StudentSortKey | '', SortDir]
          sort.onSort(key || undefined, dir)
        }}
      >
        <option value="">Most urgent first</option>
        {STUDENT_SORTS.flatMap((s) =>
          [firstDir(s.key), firstDir(s.key) === 'asc' ? 'desc' : 'asc'].map((dir) => (
            <option key={`${s.key}:${dir}`} value={`${s.key}:${dir}`}>
              {s.label}: {SORT_WORDS[s.key][dir === 'asc' ? 0 : 1]}
            </option>
          )),
        )}
      </select>
    </div>
  )
}

/** What ascending and descending mean for each column, in words. */
const SORT_WORDS: Record<StudentSortKey, [asc: string, desc: string]> = {
  student: ['A to Z', 'Z to A'],
  status: ['behind first', 'on track first'],
  progress: ['least done first', 'most done first'],
  deadline: ['soonest first', 'latest first'],
  waiting: ['most overdue first', 'due latest first'],
  meeting: ['longest ago first', 'most recent first'],
  review: ['fewest first', 'most first'],
}

/** The tick box for one student. The whole 44px square is the target. */
function Tick({ s, select }: { s: StudentSummary; select: Selection }) {
  return (
    <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-control hover:bg-surface-2">
      <input type="checkbox" className="h-5 w-5" checked={select.ids.has(s.student.id)} onChange={() => select.toggle(s.student.id)} aria-label={`Select ${fullName(s.student)}`} />
    </label>
  )
}

// ── The pieces both shapes share ────────────────────────────────────────────

function Progress({ s }: { s: StudentSummary }) {
  return s.progress.total > 0 ? <ProgressWithCount progress={s.progress} status={s.status} text={statusText(s)} /> : <span className="text-[13px] text-muted">No tasks yet</span>
}

/** Progress on one line: the count, a short bar that draws once, and how many are late. */
function ProgressLine({ s }: { s: StudentSummary }) {
  const { done, total, late } = s.progress
  if (total === 0) return <span className="text-[13px] text-muted">No tasks yet</span>
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="nums w-9 text-[13px] font-semibold">
        {done}/{total}
      </span>
      <span role="img" aria-label={`${done} of ${total} tasks done`} className="h-1.5 w-12 overflow-hidden rounded-full bg-track">
        <span className={cx('motion-bar-draw block h-full origin-left', STATUS_DOT[s.status])} style={{ transform: `scaleX(${done / total})` }} />
      </span>
      {late > 0 && <span className="nums text-xs font-semibold text-bad">{late} late</span>}
    </span>
  )
}

/** The next deadline on one line: the date, in the alert colour when it is near, then what is due. */
function DeadlineLine({ s }: { s: StudentSummary }) {
  const d = s.nextDeadline
  if (!d) return <span className="text-[13px] text-muted">No deadline set</span>
  const near = daysFromToday(d.date) <= NEAR_DAYS
  return (
    <span className="block truncate" title={`${d.label}, ${dueText(d.date)}`}>
      <span className={cx('nums font-semibold', near && 'text-bad')}>{formatDate(d.date)}</span>
      <span> · {d.label}</span>
      <span className="sr-only">, {dueText(d.date)}</span>
    </span>
  )
}

function LastMeeting({ s }: { s: StudentSummary }) {
  const { text, alert } = lastMeetingText(s.lastMeeting?.date)
  return <span className={cx('nums whitespace-nowrap text-[13px]', alert ? 'font-semibold text-bad' : s.lastMeeting ? 'text-ink' : 'text-muted')}>{text}</span>
}

/** How many drafts wait for review, as the way to them. */
function ToReview({ s }: { s: StudentSummary }) {
  const n = s.pendingApprovalCount
  if (n === 0) return <span className="nums text-[13px] text-muted">0</span>
  return (
    <Link to={`/app?student=${s.student.id}`} aria-label={`${n} to review for ${fullName(s.student)}`} className="tap-link nums font-semibold text-accent hover:underline">
      {n}
    </Link>
  )
}

/** What a student is waiting on, on one line: who, what, how late, and when they were last reminded. */
function WaitingLine({ s }: { s: StudentSummary }) {
  const data = useData()
  const w = s.waitingOn
  if (!w) return null
  const reminded = lastReminder(data, w.task.id)
  return (
    <>
      <span className="font-medium">{w.label}:</span> {w.task.title}{' '}
      <span className={w.daysLate > 0 ? 'font-semibold text-bad' : 'text-muted'}>· {w.daysLate > 0 ? `${w.daysLate} ${w.daysLate === 1 ? 'day' : 'days'} late` : `due ${formatDate(w.task.dueDate)}`}</span>
      {reminded && <span className="text-muted"> · reminded {formatDate(reminded.slice(0, 10))}</span>}
    </>
  )
}

/** Remind the person it waits on, or open the student when it waits on the counselor. */
function Act({ s, open, onToggle, className, short }: { s: StudentSummary; open: boolean; onToggle: () => void; className?: string; /** "Remind", where the line beside it says who. */ short?: boolean }) {
  const w = s.waitingOn
  if (!w) return null
  if (w.owner === 'counselor')
    return (
      <LinkButton to={`/app/students/${s.student.id}`} className={className} aria-label={`Open ${fullName(s.student)}`}>
        Open
      </LinkButton>
    )
  return (
    <Button variant={short ? 'secondary' : 'remind'} className={className} aria-expanded={open} aria-label={`${w.owner === 'parent' ? 'Remind parent' : 'Remind student'}: ${fullName(s.student)}`} onClick={onToggle}>
      {short ? 'Remind' : w.owner === 'parent' ? 'Remind parent' : 'Remind student'}
    </Button>
  )
}

// ── Stacked cards ───────────────────────────────────────────────────────────

/** The one line that says why a student is on the list: what they are waiting on, or the first reason. */
function why(s: StudentSummary): string {
  const w = s.waitingOn
  if (!w) return s.reasons[0] ?? statusText(s)
  return `${w.label}: ${w.task.title} · ${w.daysLate > 0 ? `${w.daysLate} ${w.daysLate === 1 ? 'day' : 'days'} late` : `due ${formatDate(w.task.dueDate)}`}`
}

/** `brief` is one compact row a student, for a short list of who needs chasing: name, status, why, and the button. */
export function StudentCards({ rows, brief = false, select }: { rows: StudentSummary[]; brief?: boolean; select?: Selection }) {
  const [reminding, setReminding] = useState<string>()
  return (
    <ul className="text-sm">
      {rows.map((s) => {
        const open = reminding === s.student.id
        if (brief)
          return (
            <li key={s.student.id} className="border-t border-line px-4 py-2.5 first:border-t-0 sm:px-5">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <Link to={`/app/students/${s.student.id}`} className="tap-link font-semibold text-heading hover:text-accent hover:underline">
                      {fullName(s.student)}
                    </Link>
                    <StatusPill status={s.status} />
                  </div>
                  <p className="truncate text-[13px] text-ink-soft" title={why(s)}>
                    {why(s)}
                  </p>
                </div>
                <Act s={s} open={open} short onToggle={() => setReminding(open ? undefined : s.student.id)} className="shrink-0" />
              </div>
              {open && s.waitingOn && (
                <div className="motion-rise mt-2">
                  <ReminderComposer student={s.student} task={s.waitingOn.task} onDone={() => setReminding(undefined)} />
                </div>
              )}
            </li>
          )
        // A phone card: who and the button on one line, progress, then the deadline and what it waits on as one line each.
        const d = s.nextDeadline
        const near = d ? daysFromToday(d.date) <= NEAR_DAYS : false
        return (
          <li key={s.student.id} className="flex flex-col gap-2 border-t border-line px-4 py-3 first:border-t-0 sm:px-5">
            <div className="flex items-center gap-3">
              {select && <Tick s={s} select={select} />}
              <div className="min-w-0 flex-1">
                <Link to={`/app/students/${s.student.id}`} className="tap-link font-semibold text-heading hover:text-accent hover:underline">
                  {fullName(s.student)}
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  Class of {s.student.gradYear}
                  <StatusPill status={s.status} />
                </div>
              </div>
              <Act s={s} open={open} short onToggle={() => setReminding(open ? undefined : s.student.id)} className="shrink-0" />
            </div>
            <Progress s={s} />
            <div className="text-[13px] leading-snug">
              <p className="truncate">
                <span className="text-muted">Last meeting: </span>
                <LastMeeting s={s} />
                <span className="text-muted"> · To review: </span>
                <ToReview s={s} />
              </p>
              <p className="truncate">
                <span className="text-muted">Next: </span>
                {d ? (
                  <>
                    <span className="font-medium">{d.label}</span> <span className={near ? 'font-semibold text-bad' : 'text-muted'}>· {formatDate(d.date)}, {dueText(d.date)}</span>
                  </>
                ) : (
                  <span className="text-muted">no deadline set</span>
                )}
              </p>
              <p className="line-clamp-2">
                <span className="text-muted">Waiting on: </span>
                {s.waitingOn ? <WaitingLine s={s} /> : <span className="text-muted">nothing open</span>}
              </p>
            </div>
            {open && s.waitingOn && (
              <div className="motion-rise">
                <ReminderComposer student={s.student} task={s.waitingOn.task} onDone={() => setReminding(undefined)} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ── Table ───────────────────────────────────────────────────────────────────

/** A column heading. With `sort` it is a button: press to sort by the column, press again to reverse. */
function Heading({ id, label, sort, className }: { id: StudentSortKey; label: string; sort?: Sorting; className?: string }) {
  if (!sort)
    return (
      <th scope="col" className={cx('px-3 py-3 font-semibold', className)}>
        {label}
      </th>
    )
  const mine = sort.key === id
  const Icon = !mine ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={mine ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cx('font-semibold', className)}>
      <button
        type="button"
        title={`Sort by ${label.toLowerCase()}: ${SORT_WORDS[id][(mine ? sort.dir === 'asc' : firstDir(id) === 'desc') ? 1 : 0]}`}
        onClick={() => sort.onSort(id, mine ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDir(id))}
        className={cx('inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-control px-2 hover:bg-chip', mine ? 'text-heading' : 'text-muted')}
      >
        {label}
        <Icon size={14} strokeWidth={2} aria-hidden className={mine ? 'text-accent' : 'opacity-60'} />
      </button>
    </th>
  )
}

/** The two columns that only fit a wide table. Below that they are a sort away, and on the student's page. */
const WIDE = 'hidden @min-[60rem]:table-cell'

function Table({ rows, select, sort }: { rows: StudentSummary[]; select?: Selection; sort?: Sorting }) {
  const data = useData()
  const [reminding, setReminding] = useState<string>()
  return (
    <div className="overflow-hidden rounded-card">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-surface-2 text-left text-xs text-muted">
            {select && (
              <th scope="col" className="w-11 pl-3">
                <span className="sr-only">Select</span>
              </th>
            )}
            <Heading id="student" label="Student" sort={sort} className={cx('w-[15%]', !select && 'pl-3')} />
            <Heading id="status" label="Status" sort={sort} className="w-px" />
            <Heading id="progress" label="Progress" sort={sort} className="w-px" />
            <Heading id="deadline" label="Next deadline" sort={sort} className="w-[18%]" />
            <Heading id="waiting" label="Waiting on" sort={sort} className="w-[40%]" />
            <th scope="col" className="w-px">
              <span className="sr-only">Remind or open</span>
            </th>
            <Heading id="meeting" label="Last meeting" sort={sort} className={cx('w-px', WIDE)} />
            <Heading id="review" label="To review" sort={sort} className={cx('w-px', WIDE)} />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const open = reminding === s.student.id
            const w = s.waitingOn
            const reminded = w && lastReminder(data, w.task.id)
            return (
              <Fragment key={s.student.id}>
                <tr className="border-t border-line align-middle transition-colors hover:bg-surface-2">
                  {select && (
                    <td className="pl-3">
                      <Tick s={s} select={select} />
                    </td>
                  )}
                  <td className={cx('max-w-0 truncate py-1.5 pr-3', select ? 'pl-3' : 'pl-5')}>
                    <Link to={`/app/students/${s.student.id}`} title={`${fullName(s.student)}, class of ${s.student.gradYear}`} className="tap-link font-semibold text-heading hover:text-accent hover:underline">
                      {fullName(s.student)}
                    </Link>
                    <span className="nums ml-1.5 hidden text-xs text-muted @min-[78rem]:inline" aria-label={`Class of ${s.student.gradYear}`}>
                      ’{String(s.student.gradYear).slice(2)}
                    </span>
                  </td>
                  <td className="px-2 py-1.5">
                    <StatusPill status={s.status} />
                  </td>
                  <td className="px-2 py-1.5">
                    <ProgressLine s={s} />
                  </td>
                  <td className="max-w-0 px-2 py-1.5">
                    <DeadlineLine s={s} />
                  </td>
                  <td className="max-w-0 px-2 py-1.5">
                    {w ? (
                      <span className="block truncate" title={`${w.label}: ${w.task.title}${reminded ? `. Reminded ${formatDate(reminded.slice(0, 10))}` : ''}`}>
                        <span className={w.daysLate > 0 ? 'font-semibold text-bad' : 'text-muted'}>{w.daysLate > 0 ? `${w.daysLate} ${w.daysLate === 1 ? 'day' : 'days'} late` : `Due ${formatDate(w.task.dueDate)}`}</span>
                        <span className="font-semibold"> · {w.label}:</span> {w.task.title}
                      </span>
                    ) : (
                      <span className="text-[13px] text-muted">Nothing open</span>
                    )}
                  </td>
                  <td className="py-1.5 pl-1 pr-3 text-right">
                    <Act s={s} open={open} short onToggle={() => setReminding(open ? undefined : s.student.id)} className="whitespace-nowrap" />
                  </td>
                  <td className={cx('px-2 py-1.5', WIDE)}>
                    <LastMeeting s={s} />
                  </td>
                  <td className={cx('py-1.5 pl-2 pr-5 text-right', WIDE)}>
                    <ToReview s={s} />
                  </td>
                </tr>
                {open && w && (
                  <tr>
                    <td colSpan={select ? 9 : 8} className="px-5 pb-4 pt-1">
                      <div className="motion-rise">
                        <ReminderComposer student={s.student} task={w.task} onDone={() => setReminding(undefined)} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
