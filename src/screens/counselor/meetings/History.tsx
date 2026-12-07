// Meetings › History: the signed-in counselor's own past meetings, and those
// nobody has claimed yet, newest first (docs/meetings/PLAN.md 7.1). "Find a
// student…" narrows it to one student (kept in `?student=`), with a line on
// how that student stands. Five rows, then "More" adds twenty at a time. A row
// opens the meeting on the student's Meetings tab. An unclaimed row says "No
// counselor set" and offers Claim. The decisions are in src/lib/meetingHistory.ts.

import { FileText, Headphones, Mic, Minus, Search, Upload, Video, X, type LucideIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Empty, cx, searchClass } from '../../../components/ui'
import { useRoomFor } from '../../../components/motion'
import { Portrait } from '../../../components/Portrait'
import { formatTime, parseISODate, todayISO } from '../../../lib/dates'
import { fullName } from '../../../lib/derive'
import { meetingName } from '../../../lib/meetingName'
import { CAPTURED_LABEL, FOLLOW_UP_LABEL, findStudents, historyRows, historyStudents, meetingHref, promiseParts, studentLine, type CapturedKind, type HistoryRow } from '../../../lib/meetingHistory'
import { PAGE_FIRST, PAGE_MORE, paged } from '../../../../shared/meetingPromises'
import { claimMeeting, useMeetingPromises } from '../../../services/meetingPromises'
import { useTranscripts } from '../../../services/transcripts'
import { useData, useStore } from '../../../store/store'
import type { ID, Student } from '../../../types'

const CAPTURED_ICON: Record<CapturedKind, LucideIcon> = {
  mic: Mic,
  call: Headphones,
  recorded: Mic,
  upload: Upload,
  zoom: Video,
  meet: Video,
  notes: FileText,
  none: Minus,
}

/** The least room the table's columns need. Narrower than this each meeting is two lines. */
const TABLE_MIN = 760

/** "Sat, Dec 5, 2026" */
const dayOf = (iso: string) => parseISODate(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

export function History() {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const transcripts = useTranscripts((s) => s.byMeeting)
  const promisesById = useMeetingPromises((s) => s.byId)
  const promisesReadable = useMeetingPromises((s) => s.available && s.loaded && !s.failed)
  const promisesFailed = useMeetingPromises((s) => s.loaded && s.failed)
  const [params, setParams] = useSearchParams()
  const today = todayISO()
  const tasks = new Map(data.tasks.map((t) => [t.id, t]))
  const all = historyRows({ data, transcripts, promises: promisesReadable ? Object.values(promisesById) : undefined, taskOf: (id) => (id ? tasks.get(id) : undefined), me, today })
  const studentId = params.get('student')
  const student = studentId ? data.students.find((s) => s.id === studentId) : undefined
  const rows = student ? all.filter((r) => r.student.id === student.id) : all
  const [shown, setShown] = useState(PAGE_FIRST)
  const page = paged(rows, shown)
  const box = useRef<HTMLDivElement>(null)
  const wide = useRoomFor(box, TABLE_MIN)

  const choose = (id: ID | undefined) => {
    const next = new URLSearchParams(params)
    if (id) next.set('student', id)
    else next.delete('student')
    next.delete('meeting')
    setParams(next, { replace: true })
    setShown(PAGE_FIRST)
  }

  return (
    <div className="flex flex-col gap-6">
      <FindStudent students={historyStudents(all)} chosen={student} onChoose={choose} />
      {student && (
        <p data-history-student-line className="nums text-body -mt-2 text-muted">
          {studentLine(rows, today)}
        </p>
      )}
      {promisesFailed && (
        <p role="status" data-promises-failed className="text-caption -mt-2 text-muted">
          Promises could not be read just now: each row counts what was agreed instead.
        </p>
      )}
      <div ref={box} className="min-w-0">
        {rows.length === 0 ? (
          <Empty title={student ? `No meetings with ${student.firstName} yet.` : 'No meetings held yet.'} />
        ) : wide ? (
          <HistoryTable rows={page.rows} />
        ) : (
          <HistoryList rows={page.rows} />
        )}
        {page.left > 0 && (
          <div className="flex min-h-12 items-center border-b border-line">
            <Button variant="text" data-history-more onClick={() => setShown(shown + PAGE_MORE)} aria-label={`More meetings: ${Math.min(PAGE_MORE, page.left)} of ${page.left} left`}>
              More
            </Button>
            <span className="nums text-caption ml-2 text-muted" aria-hidden>
              {page.left} more
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Find a student ──────────────────────────────────────────────────────────

function FindStudent({ students, chosen, onChoose }: { students: Student[]; chosen?: Student; onChoose: (id: ID | undefined) => void }) {
  const listId = useId()
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const found = open ? findStudents(students, typed) : []
  const nothing = open && typed.trim() !== '' && found.length === 0

  const pick = (id: ID) => {
    onChoose(id)
    setTyped('')
    setOpen(false)
    setActive(-1)
  }

  if (chosen)
    return (
      <div className="flex min-h-11 flex-wrap items-center gap-3 border-b border-line pb-3">
        <span className="text-caption text-muted">Student</span>
        <span data-history-chosen className="text-row inline-flex items-center gap-1 rounded-control bg-surface-2 py-1 pr-1 pl-3">
          {fullName(chosen)}
          <button
            type="button"
            aria-label="Clear student"
            title="Clear student"
            className="control inline-flex h-8 w-8 items-center justify-center rounded-control text-muted hover:text-heading pointer-coarse:h-11 pointer-coarse:w-11"
            onClick={() => {
              onChoose(undefined)
              requestAnimationFrame(() => input.current?.focus())
            }}
          >
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </span>
      </div>
    )

  return (
    <div className="relative max-w-[420px]">
      <label className="relative block">
        <span className="sr-only">Find a student</span>
        <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={input}
          className={searchClass}
          type="search"
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && found[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          placeholder="Find a student…"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value)
            setOpen(true)
            setActive(-1)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              if (typed || open) {
                e.preventDefault()
                setTyped('')
                setOpen(false)
              }
              return
            }
            if (!found.length) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1
              setActive(active < 0 ? (step > 0 ? 0 : found.length - 1) : (active + step + found.length) % found.length)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              pick(found[Math.max(0, active)].id)
            }
          }}
        />
      </label>
      {found.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Students" className="float motion-menu absolute inset-x-0 z-10 mt-1 overflow-hidden p-2">
          {found.map((s, i) => (
            <li key={s.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                tabIndex={-1}
                // Chosen before the input's blur closes the list.
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(s.id)
                }}
                className={cx('text-row flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-1 text-left hover:bg-surface-2', i === active && 'bg-surface-2')}
              >
                <Portrait name={fullName(s)} id={s.id} size={24} />
                {fullName(s)}
                {s.localName && <span className="text-caption text-muted">{s.localName}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {nothing && (
        <p role="status" className="text-caption mt-1 text-muted">
          No student matches “{typed.trim()}”.
        </p>
      )}
    </div>
  )
}

// ── The cells ───────────────────────────────────────────────────────────────

/** The icon, and its words: visible beside it where there is room, for a screen reader always. */
function Captured({ kind, words }: { kind: CapturedKind; words: boolean }) {
  const Icon = CAPTURED_ICON[kind]
  return (
    <span data-captured={kind} className="text-caption inline-flex min-w-0 items-center gap-2 text-muted" title={CAPTURED_LABEL[kind]}>
      <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
      <span className={words ? 'min-w-0' : 'sr-only'}>{CAPTURED_LABEL[kind]}</span>
    </span>
  )
}

function FollowUp({ row }: { row: HistoryRow }) {
  return <span className={cx('text-caption', row.followUp === 'waiting' ? 'text-accent' : row.followUp === 'none' ? 'text-muted' : 'text-ink')}>{FOLLOW_UP_LABEL[row.followUp]}</span>
}

function Promises({ row }: { row: HistoryRow }) {
  if (!row.promises) return <span className="nums text-caption text-muted">{row.agreed ? `${row.agreed} agreed` : 'None agreed'}</span>
  const parts = promiseParts(row.promises)
  if (parts.length === 0) return <span className="text-caption text-muted">None agreed</span>
  return (
    <span className="nums text-caption text-muted">
      {parts.map((p, i) => (
        <span key={p.text}>
          {i > 0 && ' · '}
          <span className={p.bad ? 'font-semibold text-bad' : undefined}>{p.text}</span>
        </span>
      ))}
    </span>
  )
}

/** "No counselor set" and Claim. Claiming makes the meeting this member's; someone quicker is said plainly. */
function Claim({ meetingId }: { meetingId: ID }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  return (
    <span className="text-caption flex flex-wrap items-center gap-x-2 text-muted">
      No counselor set
      <Button
        variant="text"
        busy={busy}
        data-history-claim={meetingId}
        onClick={async (e) => {
          e.stopPropagation()
          setBusy(true)
          setProblem(undefined)
          try {
            await claimMeeting(meetingId)
          } catch (err) {
            setProblem(err instanceof Error ? err.message : 'The meeting was not claimed. Check your connection and try again.')
          }
          setBusy(false)
        }}
      >
        Claim
      </Button>
      {problem && (
        <span role="alert" className="basis-full text-bad">
          {problem}
        </span>
      )}
    </span>
  )
}

// ── The table, where there is room ──────────────────────────────────────────

const HEAD = 'text-caption border-b border-line pb-2 pr-4 text-left font-normal text-muted'
const CELL = 'border-b border-line py-3 pr-4 align-top'

function HistoryTable({ rows }: { rows: HistoryRow[] }) {
  const navigate = useNavigate()
  return (
    <table data-history-table className="w-full border-collapse">
      <caption className="sr-only">Past meetings, newest first</caption>
      <thead>
        <tr>
          <th scope="col" className={HEAD}>
            Date and time
          </th>
          <th scope="col" className={HEAD}>
            Student
          </th>
          <th scope="col" className={cx(HEAD, 'text-right')}>
            Length
          </th>
          <th scope="col" className={HEAD}>
            Captured
          </th>
          <th scope="col" className={HEAD}>
            Follow-up
          </th>
          <th scope="col" className={cx(HEAD, 'pr-0')}>
            Promises
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.meeting.id}
            data-history-row={r.meeting.id}
            className="row cursor-pointer"
            // The date is the link for the keyboard and a screen reader; the whole row answers a pointer.
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('a, button')) return
              void navigate(meetingHref(r.meeting))
            }}
          >
            <td className={cx(CELL, 'whitespace-nowrap')}>
              <Link to={meetingHref(r.meeting)} className="nums text-row hover:underline">
                {dayOf(r.meeting.date)}
              </Link>
              <span className="nums text-caption block text-muted">{formatTime(r.meeting.time)}</span>
            </td>
            <td className={cx(CELL, 'min-w-0')}>
              <span className="flex min-w-0 items-start gap-3">
                <Portrait name={fullName(r.student)} id={r.student.id} size={28} />
                <span className="min-w-0">
                  <span className="text-row block">{fullName(r.student)}</span>
                  <span className="text-caption block text-muted">{meetingName(r.meeting)}</span>
                  {r.unclaimed && <Claim meetingId={r.meeting.id} />}
                </span>
              </span>
            </td>
            <td className={cx(CELL, 'nums text-caption whitespace-nowrap text-right text-muted')}>{r.meeting.durationMin} min</td>
            <td className={CELL}>
              <Captured kind={r.captured} words />
            </td>
            <td className={CELL}>
              <FollowUp row={r} />
            </td>
            <td className={cx(CELL, 'pr-0')}>
              <Promises row={r} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ── Two lines a meeting, on a phone ─────────────────────────────────────────

function HistoryList({ rows }: { rows: HistoryRow[] }) {
  return (
    <ul data-history-list aria-label="Past meetings, newest first" className="border-t border-line">
      {rows.map((r) => (
        <li key={r.meeting.id} data-history-row={r.meeting.id} className="border-b border-line py-3">
          <Link to={meetingHref(r.meeting)} className="flex min-h-11 min-w-0 items-center gap-3">
            <Portrait name={fullName(r.student)} id={r.student.id} size={28} />
            <span className="min-w-0 flex-1">
              <span className="text-row block truncate">{fullName(r.student)}</span>
              <span className="nums text-caption block text-muted">
                {dayOf(r.meeting.date)} · {formatTime(r.meeting.time)} · {r.meeting.durationMin} min
              </span>
            </span>
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-10">
            <Captured kind={r.captured} words={false} />
            <FollowUp row={r} />
            <Promises row={r} />
          </div>
          {r.unclaimed && (
            <div className="mt-1 pl-10">
              <Claim meetingId={r.meeting.id} />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
