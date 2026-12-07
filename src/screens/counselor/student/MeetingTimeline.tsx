// The student's Meetings tab, main column, as a timeline (docs/meetings/PLAN.md
// 7.3): open promises on top, then each held meeting as a card, newest first
// (5, then More adds 20): its day, length, who held it, a two-line recap (the
// approved one, else the draft marked Draft), the tasks made from it and its
// promises with their state. Between each pair of cards, and above the newest,
// a "Between meetings" strip computed in code (src/lib/meetingTimeline.ts):
// tasks done and added, college list changes, essay versions saved, profile
// fields changed, messages sent, each linking to its place. No model is asked.
// "Summary for a handover or a parent question" builds the same as plain text
// to copy; nothing is sent. `?meeting=` (from Meetings › History, Today, a
// promise) opens that meeting's card and brings it into view.

import { ChevronDown, ChevronUp } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PAGE_FIRST, PAGE_MORE, promiseState } from '../../../../shared/meetingPromises'
import { MeetingReport } from '../../../components/meeting/MeetingReport'
import { MeetingReview } from '../../../components/meeting/MeetingReview'
import { PromiseList, usePromisesReady } from '../../../components/meeting/Promises'
import { TimelineSummary } from '../../../components/meeting/TimelineSummary'
import { Button, Empty, Section } from '../../../components/ui'
import { formatDate, formatDateLong, formatTime, todayISO } from '../../../lib/dates'
import { pendingInMeeting } from '../../../lib/derive'
import { meetingName } from '../../../lib/meetingName'
import { CHANGE_LABEL, betweenMeetings, gapAfter, heldBy, heldMeetings, nothingBetween, promisesOfMeeting, recapOf, tasksFromText, timelineInputs, timelineSummary, type Gap, type TimelineInputs } from '../../../lib/meetingTimeline'
import { useMeetingPromises, useStudentPromises } from '../../../services/meetingPromises'
import { useTimelineReads } from '../../../services/timelineReads'
import { useData, useStore } from '../../../store/store'
import type { Meeting, Student } from '../../../types'

/** How many cards are drawn for the meeting at `index` to be among them: 5, then 20 at a time. */
export const shownFor = (index: number): number => (index < PAGE_FIRST ? PAGE_FIRST : PAGE_FIRST + Math.ceil((index + 1 - PAGE_FIRST) / PAGE_MORE) * PAGE_MORE)

export function MeetingTimeline({ student, held: heldActions, onLog, onSchedule, canSchedule }: { student: Student; held: (m: Meeting) => ReactNode; onLog: () => void; onSchedule: () => void; canSchedule: boolean }) {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const today = todayISO()
  const held = useMemo(() => heldMeetings(data.meetings, student.id), [data.meetings, student.id])
  const [shown, setShown] = useState(PAGE_FIRST)
  // Open cards: the newest is open unless closed; any other only when opened.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const isOpen = (m: Meeting, i: number) => toggled[m.id] ?? i === 0
  const [summary, setSummary] = useState(false)

  // A meeting asked for by the address: its card is drawn and opened, and the page goes to it.
  const [params] = useSearchParams()
  const asked = params.get('meeting')
  const askedAt = asked ? held.findIndex((m) => m.id === asked) : -1
  const handled = useRef<string>(undefined)
  useEffect(() => {
    if (!asked || askedAt < 0 || handled.current === asked) return
    handled.current = asked
    setToggled((t) => ({ ...t, [asked]: true }))
    setShown((n) => Math.max(n, shownFor(askedAt)))
    // After the opened card is drawn: two frames.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-meeting-card="${CSS.escape(asked)}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      el.focus({ preventScroll: true })
    })))
    return () => cancelAnimationFrame(frame)
    // Once for each meeting asked for, as soon as the store holds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, askedAt >= 0])

  // Open and overdue promises of this student, overdue first: what is still owed from earlier meetings.
  const promisesReady = usePromisesReady()
  const promisesFailed = useMeetingPromises((s) => s.loaded && s.failed)
  const studentPromises = useStudentPromises(student.id)
  const taskOf = useMemo(() => new Map(data.tasks.map((t) => [t.id, t])), [data.tasks])
  const openPromises = promisesReady
    ? studentPromises
        .map((p) => ({ p, state: promiseState(p, p.taskId ? taskOf.get(p.taskId) : undefined, today) }))
        .filter((x) => x.state === 'open' || x.state === 'overdue')
        .sort((a, b) => (a.state === b.state ? 0 : a.state === 'overdue' ? -1 : 1))
        .map((x) => x.p)
    : []

  // What changed between meetings: the store, plus the student's activity lines and essay version stamps.
  const reads = useTimelineReads(student.id)
  const inputs: TimelineInputs = useMemo(() => timelineInputs(data, student, reads), [data, student, reads])
  const nowMs = Date.now()
  const visible = held.slice(0, shown)

  return (
    <div className="flex min-w-0 flex-col gap-12">
      {promisesFailed && (
        <p role="status" data-promises-failed className="text-caption -mb-8 text-muted">
          Promises could not be read just now. What was agreed shows as before; they come back when the page is opened again.
        </p>
      )}
      {openPromises.length > 0 && (
        <div data-open-promises>
          <Section title="Open promises" count={openPromises.length}>
            <div className="-mt-4 [&>ul]:border-t-0">
              <PromiseList promises={openPromises} student={() => student} where="student" label={`Open promises of ${student.firstName}`} />
            </div>
          </Section>
        </div>
      )}

      {held.length === 0 ? (
        <Empty title="No meetings yet.">
          <div className="flex flex-wrap gap-2">
            <Button onClick={onLog}>Log a meeting</Button>
            {canSchedule && (
              <Button variant="text" onClick={onSchedule}>
                Schedule
              </Button>
            )}
          </div>
        </Empty>
      ) : (
        <Section
          title="Meetings"
          count={held.length}
          action={
            <button type="button" data-open-summary className="text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={() => setSummary(true)}>
              Summary for a handover or a parent question
            </button>
          }
        >
          {reads.loaded && reads.failed && (
            <p role="status" className="text-caption mb-3 text-muted">
              Some changes between meetings could not be read. What is shown comes from this page’s own records.
            </p>
          )}
          <ol aria-label={`Meetings with ${student.firstName}, newest first`} className="flex flex-col">
            <Between gap={gapAfter(held[0], undefined, nowMs)} inputs={inputs} />
            {visible.map((m, i) => (
              <Fragment key={m.id}>
                <MeetingCard meeting={m} student={student} open={isOpen(m, i)} onToggle={() => setToggled((t) => ({ ...t, [m.id]: !isOpen(m, i) }))} me={me} actions={heldActions(m)} promisesReady={promisesReady} />
                {i + 1 < visible.length && <Between gap={gapAfter(held[i + 1], m, nowMs)} inputs={inputs} />}
              </Fragment>
            ))}
          </ol>
          {held.length > shown && (
            <div className="mt-4">
              <Button onClick={() => setShown(shown + PAGE_MORE)} aria-label={`Show ${Math.min(PAGE_MORE, held.length - shown)} more meetings`}>
                More ({held.length - shown} older)
              </Button>
            </div>
          )}
        </Section>
      )}
      {summary && <TimelineSummary title={`Summary: ${student.firstName} ${student.lastName}`} text={timelineSummary(held, promisesReady ? studentPromises : undefined, inputs, today, nowMs)} onClose={() => setSummary(false)} />}
    </div>
  )
}

/** One held meeting. Closed: what it was and what came of it. Open: the full report, or its review when drafts wait. */
function MeetingCard({ meeting: m, student, open, onToggle, me, actions, promisesReady }: { meeting: Meeting; student: Student; open: boolean; onToggle: () => void; me: string | undefined; actions: ReactNode; promisesReady: boolean }) {
  const data = useData()
  const studentPromises = useStudentPromises(student.id)
  const promises = promisesReady ? promisesOfMeeting(studentPromises, m.id) : []
  const recap = recapOf(m)
  const by = heldBy(m, me, data.firm.members)
  const tasks = tasksFromText(data.tasks, m.id)
  const waiting = pendingInMeeting(m)
  const reviewing = waiting > 0 || (!m.ai && !m.recap && Boolean(m.transcript))
  const headingId = `meeting-card-${m.id}`
  const facts = [`${formatDateLong(m.date)}${m.time ? `, ${formatTime(m.time)}` : ''}`, `${m.durationMin} min`, m.location, by && `Held by ${by === 'You' ? 'you' : by}`].filter(Boolean).join(' · ')
  return (
    <li data-meeting-card={m.id} tabIndex={-1} aria-labelledby={headingId} className="scroll-mt-6 border-b border-line py-4 focus:outline-none">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-64">
          <h3 id={headingId} className="text-body font-semibold text-heading">
            {meetingName(m)}
          </h3>
          <p className="text-caption text-muted">{facts}</p>
        </div>
        <div className="text-label flex flex-wrap items-center gap-x-4">
          <Button variant="text" onClick={onToggle} aria-expanded={open} aria-label={`${open ? 'Hide' : waiting > 0 ? 'Review' : 'View report of'} the ${formatDate(m.date)} meeting`}>
            {open ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
            {open ? 'Hide' : waiting > 0 ? 'Review' : 'View'}
          </Button>
          {actions}
        </div>
      </div>
      {waiting > 0 && <p className="text-caption mt-1 text-accent">{waiting} to review</p>}
      {recap ? (
        <p data-recap={recap.draft ? 'draft' : 'approved'} className="text-body mt-2 line-clamp-2">
          {recap.draft && <span className="text-caption mr-2 rounded-control bg-surface-2 px-1.5 py-0.5 font-semibold text-muted">Draft</span>}
          {recap.text}
        </p>
      ) : (
        <p className="text-caption mt-2 text-muted">No recap.</p>
      )}
      {tasks && <p className="text-caption mt-1 text-muted">{tasks}</p>}
      {!open && promises.length > 0 && (
        <div className="mt-3">
          <h4 className="text-caption font-semibold text-muted">What was agreed</h4>
          <PromiseList promises={promises} student={() => student} where="meeting" label={`What was agreed on ${formatDate(m.date)}`} />
        </div>
      )}
      {open && <div className="motion-rise mt-4 flex flex-col gap-3">{reviewing ? <MeetingReview meeting={m} student={student} /> : <MeetingReport meeting={m} student={student} />}</div>}
    </li>
  )
}

/** The strip after one meeting: what changed until the next one (or until now, above the newest). */
function Between({ gap, inputs }: { gap: Gap; inputs: TimelineInputs }) {
  const changes = betweenMeetings(gap, inputs)
  const span = gap.newer ? `${formatDate(gap.older.date)} to ${formatDate(gap.newer.date)}` : `since ${formatDate(gap.older.date)}`
  const title = gap.newer ? 'Between meetings' : 'Since the last meeting'
  return (
    <li data-between={gap.older.id} aria-label={`${title}, ${span}`} className="border-l-2 border-line py-3 pl-4">
      <p className="text-caption text-muted">
        <span className="font-semibold">{title}</span> · {span}
      </p>
      {changes.length === 0 ? (
        <p className="text-caption text-muted">{nothingBetween(gap)}</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-0.5">
          {changes.map((c, i) => (
            <li key={`${c.kind}-${i}`} data-change={c.kind} className="text-caption">
              <span className="text-muted">{CHANGE_LABEL[c.kind]}: </span>
              <Link to={c.to} className="inline-flex min-h-8 items-center text-ink hover:text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                {c.text}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
