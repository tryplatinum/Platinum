// Today: the overview a counselor opens first. A greeting and the day in one
// sentence, the application year as a line, four numbers, then the day's
// schedule, what is waiting to be reviewed, who is waiting on whom, the
// caseload by status, and what the assistant has ready.
//
// Every number is worked out from data already loaded (lib/today.ts,
// lib/inbox.ts, lib/derive.ts): opening the page asks nobody for anything
// except the counselor's own calendar, when it is connected. Each control is
// the one used elsewhere, doing the same job. A draft is the Inbox's short row
// and opens in place to the whole card, so it is read in full before it is
// approved; a reminder is drafted by the same composer and waits in the Inbox.

import { ChevronRight } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { openAssistant } from '../../components/agent/AgentPanel'
import { ApprovalCard } from '../../components/ApprovalCard'
import { chooseFiles } from '../../components/files/Tray'
import { LogMeetingModal, MeetingFormModal, StudentFormModal } from '../../components/forms'
import { InboxLine } from '../../components/InboxLine'
import { Spark } from '../../components/Logo'
import { MotionList, Reveal, useIsLaptop } from '../../components/motion'
import { OnTheirWay } from '../../components/OnTheirWay'
import { FollowUpsCard } from '../../components/today/FollowUps'
import { Guilloche } from '../../components/today/Guilloche'
import { QuickFind } from '../../components/today/QuickFind'
import { ScheduleCard } from '../../components/today/Schedule'
import { SeasonLine } from '../../components/today/SeasonLine'
import { STATUS_DOT, StatusRing } from '../../components/today/StatusRing'
import { Button, Card, CardHeader, Empty, STATUS_LABEL, StatTile, cx, inputBase, usePageTitle } from '../../components/ui'
import { formatDateLong, todayISO } from '../../lib/dates'
import { findStudent, fullName, summarizeAll, type StudentStatus, type StudentSummary } from '../../lib/derive'
import { approvalRow, inboxContents, inboxSize, type InboxRow } from '../../lib/inbox'
import { assistantReady, caseload, classYears, daySentence, followUpCounts, followUps, greeting, meetingsForToday, seasonLine, shareText, slippingStudents, waitingSpread } from '../../lib/today'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'

/** Enough to clear a few before the first meeting, and no more than a screen. */
const SHOWN = 3

type Open = { kind: 'log'; studentId?: ID; meetingId?: ID } | { kind: 'schedule'; studentId?: ID } | { kind: 'student' }

export default function Today() {
  const data = useData()
  const [open, setOpen] = useState<Open>()
  const laptop = useIsLaptop()
  const all = useMemo(() => summarizeAll(data), [data])
  const inbox = inboxContents(data)
  const waiting = inboxSize(inbox)
  const slipping = slippingStudents(all)
  const meetings = meetingsForToday(data)
  const season = useMemo(() => seasonLine(data), [data])
  const chase = useMemo(() => followUps(data, all), [data, all])
  const owed = followUpCounts(data)
  usePageTitle('Today')

  const close = () => setOpen(undefined)
  const none = all.length === 0
  const today = meetings.list.filter((m) => m.when === 'today').length
  const name = data.firm.counselorFirstName.trim()

  const schedule = <ScheduleCard meetings={meetings} onLog={(studentId, meetingId) => setOpen({ kind: 'log', studentId, meetingId })} onSchedule={() => setOpen({ kind: 'schedule' })} />
  const review = <WaitingCard waiting={waiting} inbox={inbox} />
  const follow = <FollowUpsCard rows={chase} />
  const load = <CaseloadCard all={all} />
  const assistant = <AssistantCard />

  return (
    <>
      <header className="relative">
        {/* The engraving bleeds to the top and the right edge of the page, and is cut off there. */}
        <div aria-hidden className="pointer-events-none absolute -right-4 -top-6 bottom-[-4.5rem] left-0 overflow-hidden sm:-right-6 lg:-right-10 lg:-top-8">
          <Guilloche className="engraving-fade absolute -right-40 -top-44 h-[30rem] w-[30rem] lg:-right-24 lg:-top-48 lg:h-[40rem] lg:w-[40rem]" />
        </div>
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="mb-1 text-[13px] text-muted">{formatDateLong(todayISO())}</p>
            {/* Focus lands here when the page changes, so a screen reader says where it is. */}
            <h1 tabIndex={-1} className="text-[28px] font-semibold leading-tight tracking-tight focus:outline-none">
              {greeting()}
              {name && `, ${name}`}
            </h1>
            <p className="mt-1 text-sm text-ink-soft">{none ? 'No students yet. Add the first one to start the day here.' : daySentence({ meetings: today, toReview: waiting, attention: slipping.length })}</p>
          </div>
          <div className="flex min-w-0 flex-col gap-2 lg:w-[30rem] lg:items-end">
            {!none && <QuickFind className="w-full" />}
            <div className="flex w-full flex-wrap gap-2 lg:justify-end">
              <Button variant="primary" disabled={none} onClick={() => setOpen({ kind: 'log' })}>
                Log a meeting
              </Button>
              <Button disabled={none} onClick={() => setOpen({ kind: 'schedule' })}>
                Schedule
              </Button>
              <Button onClick={() => setOpen({ kind: 'student' })}>Add student</Button>
              <Button onClick={() => chooseFiles()}>Upload files</Button>
            </div>
          </div>
        </div>
      </header>

      <SeasonLine season={season} className="relative" />

      {none ? (
        <NewFirm onAdd={() => setOpen({ kind: 'student' })} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
            <StatTile to="/app/meetings" value={today} label={today === 1 ? 'Meeting today' : 'Meetings today'} />
            <StatTile to="/app" value={waiting} label="To review" />
            <StatTile to="/app/students?sort=waiting" value={owed.open} label="Follow-ups" chip={owed.overdue > 0 ? { text: `${owed.overdue} overdue`, tone: 'bad' } : undefined} />
            <StatTile to="/app/students?view=attention" value={slipping.length} label="Needs attention" tone={slipping.some((s) => s.status === 'behind') ? 'bad' : slipping.length > 0 ? 'warn' : undefined} />
          </div>
          {laptop ? (
            <div className="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] items-start gap-6">
              <div className="flex min-w-0 flex-col gap-6">
                {follow}
                {review}
              </div>
              <div className="flex min-w-0 flex-col gap-6">
                {schedule}
                {load}
                {assistant}
              </div>
            </div>
          ) : (
            <>
              {schedule}
              {review}
              {follow}
              {load}
              {assistant}
            </>
          )}
        </>
      )}

      {open?.kind === 'log' && <LogMeetingModal studentId={open.studentId} meetingId={open.meetingId} onClose={close} />}
      {open?.kind === 'schedule' && <MeetingFormModal studentId={open.studentId} onClose={close} />}
      {open?.kind === 'student' && <StudentFormModal onClose={close} />}
    </>
  )
}

function NewFirm({ onAdd }: { onAdd: () => void }) {
  const loadSample = useStore((s) => s.loadSample)
  return (
    <Card>
      <Empty title="No students yet. Add your first student to start, or load the invented sample caseload to look around. Meetings, drafts to review, follow-ups and the caseload appear here once there is a student.">
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={onAdd}>
            Add student
          </Button>
          <Button onClick={loadSample}>Load the sample caseload</Button>
        </div>
      </Empty>
    </Card>
  )
}

// ── To review ───────────────────────────────────────────────────────────────

function WaitingCard({ waiting, inbox }: { waiting: number; inbox: ReturnType<typeof inboxContents> }) {
  const data = useData()
  const [open, setOpen] = useState<string>()
  const shown = waitingSpread(inbox.approvals, SHOWN).map((item) => approvalRow(data, item))
  const files = inbox.toFile.length + inbox.toCheck.length
  const lists = inbox.listDrafts.length
  const rest = [files > 0 && `${files} ${files === 1 ? 'file' : 'files'} to file or check`, lists > 0 && `${lists} college list ${lists === 1 ? 'draft' : 'drafts'}`].filter(Boolean)
  return (
    <Card>
      <CardHeader
        size="section"
        className="px-4 py-2 sm:px-5"
        title="To review"
        count={waiting}
        action={
          <Link to="/app" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">
            Open the Inbox
          </Link>
        }
      />
      <OnTheirWay className="border-t border-line px-4 py-3 sm:px-5" />
      {waiting === 0 && (
        <div className="border-t border-line">
          <Empty title="Nothing to review." />
        </div>
      )}
      <MotionList itemClassName="border-t border-line" label="The oldest drafts, one for each student">
        {shown.map((row) => (
          <WaitingRow key={row.key} row={row} open={open === row.key} onToggle={() => setOpen(open === row.key ? undefined : row.key)} />
        ))}
      </MotionList>
      {waiting > shown.length && (
        <p className="border-t border-line px-4 py-1 text-sm text-muted sm:px-5">
          {shown.length > 0 && 'Oldest first, one per student. '}
          {rest.length > 0 && `Also ${rest.join(' and ')}. `}
          <Link to="/app" className="tap-link font-semibold text-accent hover:underline">
            {shown.length > 0 ? `All ${waiting} in the Inbox` : 'See them in the Inbox'}
          </Link>
        </p>
      )}
    </Card>
  )
}

/** The Inbox's short row. Its name opens the whole card in place, where it is read, edited and approved. */
function WaitingRow({ row, open, onToggle }: { row: InboxRow; open: boolean; onToggle: () => void }) {
  const id = useId()
  const student = findStudent(useData(), row.studentId ?? '')
  if (!row.item) return null
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} aria-label={row.label} onClick={onToggle} className="flex min-h-11 w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-surface-2 sm:px-5">
        <InboxLine row={row} student={student && fullName(student)} className="flex-1" />
        <ChevronRight size={20} strokeWidth={1.75} className="motion-chevron shrink-0 text-muted" aria-hidden />
      </button>
      <Reveal open={open} id={id}>
        <ApprovalCard item={row.item} className="border-t border-line bg-canvas" />
      </Reveal>
    </div>
  )
}

// ── Caseload ────────────────────────────────────────────────────────────────

/** Where a status row leads: the Students view that lists those students. */
function studentsLink(status: StudentStatus, year?: number): string {
  const attention = status === 'behind' || status === 'slipping'
  if (year) return `/app/students?view=class-${year}&sort=status${attention ? '' : '&dir=desc'}`
  return attention ? '/app/students?view=attention' : '/app/students?sort=status&dir=desc'
}

function CaseloadCard({ all }: { all: StudentSummary[] }) {
  const years = classYears(all)
  const [picked, setPicked] = useState<number>()
  // A class year that has left the caseload falls back to everyone.
  const year = picked && years.includes(picked) ? picked : undefined
  const { total, parts } = caseload(all, year)
  return (
    <Card>
      <CardHeader
        size="section"
        className="px-4 py-2 sm:px-5"
        title="Caseload"
        action={
          years.length > 1 ? (
            <select aria-label="Class year" className={cx(inputBase, 'min-w-0')} value={year ?? ''} onChange={(e) => setPicked(Number(e.target.value) || undefined)}>
              <option value="">All class years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  Class of {y}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line px-4 py-4 sm:px-5">
        {/* Drawn again when the class year changes, as a new picture. */}
        <StatusRing key={year ?? 'all'} parts={parts} total={total} className="mx-auto w-32 shrink-0" />
        <ul className="min-w-[13rem] flex-1">
          {parts.map((p) => (
            <li key={p.status} className="border-t border-line first:border-t-0">
              <Link to={studentsLink(p.status, year)} className="flex min-h-11 items-center gap-2.5 rounded-control text-sm hover:bg-surface-2">
                <span aria-hidden className={cx('ml-1 h-2.5 w-2.5 shrink-0 rounded-full', STATUS_DOT[p.status])} />
                <span className="flex-1 font-semibold text-heading">{STATUS_LABEL[p.status]}</span>
                <span className="nums text-ink-soft">
                  {p.count} {p.count === 1 ? 'student' : 'students'}
                </span>
                <span className="nums w-10 pr-1 text-right text-muted">{shareText(p.share)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

// ── Assistant ───────────────────────────────────────────────────────────────

function AssistantCard() {
  const data = useData()
  const { drafts, briefs } = assistantReady(data)
  return (
    <Card>
      <CardHeader
        size="section"
        className="px-4 py-2 sm:px-5"
        title={
          <span className="inline-flex items-center gap-2">
            <Spark size={16} />
            Assistant
          </span>
        }
        action={<Button onClick={() => openAssistant()}>Open Assistant</Button>}
      />
      <div className="border-t border-line px-4 py-3 text-sm sm:px-5">
        {drafts === 0 && briefs === 0 ? (
          <p className="text-ink-soft">Ask it who to chase first, what is waiting for review, or who you are meeting this week. Anything it drafts waits in the Inbox for you to approve.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {drafts > 0 && (
              <li>
                <span className="nums font-semibold text-heading">{drafts}</span> {drafts === 1 ? 'draft' : 'drafts'} from the assistant waiting for review.{' '}
                <Link to="/app" className="tap-link font-semibold text-accent hover:underline">
                  Open the Inbox
                </Link>
              </li>
            )}
            {briefs > 0 && (
              <li>
                <span className="nums font-semibold text-heading">{briefs}</span> {briefs === 1 ? 'brief' : 'briefs'} prepared for today’s meetings.
              </li>
            )}
          </ul>
        )}
      </div>
    </Card>
  )
}
