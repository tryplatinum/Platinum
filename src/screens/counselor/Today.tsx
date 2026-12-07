// Today: the overview a counselor opens first. A greeting, the application
// year as a line, four numbers in a row, then who is waiting on whom and what
// is waiting to be reviewed, with the day's schedule on the line, the caseload
// by status and the way to the assistant beside them. No cards: sections are a
// heading and space, rows sit between hairlines.
//
// Every number is worked out from data already loaded (lib/today.ts,
// lib/inbox.ts, lib/derive.ts): opening the page asks nobody for anything
// except the counselor's own calendar, when it is connected. Each control is
// the one used elsewhere, doing the same job. A draft is the Inbox's short row
// and opens in place to the whole card, so it is read in full before it is
// approved; a reminder is drafted by the same composer and waits in the Inbox.

import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { openAssistant } from '../../components/agent/AgentPanel'
import { ApprovalCard } from '../../components/ApprovalCard'
import { Menu, opensMenu, under } from '../../components/files/browser/Menu'
import { chooseFiles } from '../../components/files/Tray'
import { LogMeetingModal, MeetingFormModal, StudentFormModal } from '../../components/forms'
import { lateWords } from '../../components/InboxLine'
import { Spark } from '../../components/Logo'
import { MOD_KEY, MotionList, Reveal, useIsLaptop } from '../../components/motion'
import { OnTheirWay } from '../../components/OnTheirWay'
import { usePeek, usePeekList } from '../../components/Peek'
import { Portrait } from '../../components/Portrait'
import { Briefing } from '../../components/today/Briefing'
import { ALL_FOLLOW_UPS, FollowUpsCard } from '../../components/today/FollowUps'
import { GettingStarted, useGettingStartedShown } from '../../components/today/GettingStarted'
import { NoticedLine } from '../../components/today/NoticedLine'
import { PromisesDueCard } from '../../components/today/PromisesDue'
import { ScheduleCard } from '../../components/today/Schedule'
import { SeasonLine } from '../../components/today/SeasonLine'
import { StatusRing } from '../../components/today/StatusRing'
import { PageHelp } from '../../components/PageHelp'
import { Button, Columns, HeaderActions, Late, STATUS_DOT, STATUS_LABEL, Section, SectionLink, StatTile, cx, textSelectClass, usePageTitle } from '../../components/ui'
import { checkEssayDocsOnce } from '../../services/essayDoc'
import { formatDateLong, todayISO } from '../../lib/dates'
import { InventedLine } from '../../components/InventedLine'
import { gettingStarted } from '../../lib/gettingStarted'
import { findStudent, fullName, summarizeAll, type StudentStatus, type StudentSummary } from '../../lib/derive'
import { approvalRow, inboxContents, inboxSize, type InboxRow } from '../../lib/inbox'
import { assistantReady, caseload, classYears, followUps, greeting, meetingsForToday, seasonLine, slippingStudents, waitingSpread } from '../../lib/today'
import { useGoogleStatus } from '../../services/google'
import { useUnreadInApp } from '../../services/inAppMessages'
import { useData } from '../../store/store'
import type { ID } from '../../types'
import { useZoomRecordingsCheck } from '../../services/zoom'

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
  const unreadStudentMessages = useUnreadInApp()
  const slipping = slippingStudents(all)
  const meetings = meetingsForToday(data)
  const season = useMemo(() => seasonLine(data), [data])
  const chase = useMemo(() => followUps(data, all), [data, all])
  // The tile counts what the list under it shows: students waiting on someone, and how many of those are late.
  const lateRows = chase.filter((row) => row.daysLate > 0).length
  usePageTitle('Today')
  // Google Doc essays the student may have written in since anyone opened them: looked at in the background, never waited for.
  useEffect(() => checkEssayDocsOnce(), [])
  useZoomRecordingsCheck()
  // J and K in the peek move through the students in the order Follow-ups lists them.
  usePeekList(chase.map((row) => row.student.id))

  const close = () => setOpen(undefined)
  const none = all.length === 0
  const today = meetings.list.filter((m) => m.when === 'today').length
  const name = data.firm.counselorFirstName.trim()
  // The first hour's list: ticked from the firm's data, gone once it is done or hidden.
  const google = useGoogleStatus()
  const steps = useMemo(() => gettingStarted(data, google === undefined ? 'loading' : google.available ? google.connected : undefined), [data, google])
  const [startView, hideStarting] = useGettingStartedShown(steps)
  const starting = startView !== 'none'

  const schedule = <ScheduleCard meetings={meetings} onLog={(studentId, meetingId) => setOpen({ kind: 'log', studentId, meetingId })} onSchedule={() => setOpen({ kind: 'schedule' })} />
  const review = <ToReview waiting={waiting} inbox={inbox} />
  const follow = <FollowUpsCard rows={chase} />
  // What was agreed in my meetings that is overdue or due this week; nothing at all when there is none.
  const promised = <PromisesDueCard />
  const load = <Caseload all={all} />
  const assistant = <Assistant />

  return (
    <>
      <header data-page-header>
        <p className="text-caption mb-1 text-muted max-lg:pr-24">{formatDateLong(todayISO())}</p>
        {/* One row: the greeting, then the buttons on its baseline, the filled one last. Search is the sidebar's ("/" or ⌘K). */}
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-4">
          {/* Focus lands here when the page changes, so a screen reader says where it is. */}
          <h1 tabIndex={-1} className="text-display min-w-0 focus:outline-none">
            {greeting()}
            {name && `, ${name}`}
          </h1>
          {/* Below 640px: the filled button and "More". */}
          <HeaderActions help={<PageHelp page="today" />} className="flex-1 justify-end max-lg:basis-full max-lg:justify-start">
            <Button onClick={() => chooseFiles()} aria-label="Upload files">
              Upload
            </Button>
            {none ? (
              // With nobody to meet, the one thing to do is add the first student.
              <Button variant="primary" onClick={() => setOpen({ kind: 'student' })}>
                Add student
              </Button>
            ) : (
              <>
                <Button onClick={() => setOpen({ kind: 'student' })}>Add student</Button>
                <Button onClick={() => setOpen({ kind: 'schedule' })} aria-label="Schedule a meeting">
                  Schedule
                </Button>
                <Button variant="primary" onClick={() => setOpen({ kind: 'log' })} aria-label="Log a meeting">
                  Log meeting
                </Button>
              </>
            )}
          </HeaderActions>
        </div>
        <InventedLine className="mt-2" />
        {/* One thing worth saying, when there is one. Not on an empty firm, and not during the first hour's list. */}
        {!none && !starting && <NoticedLine className="mt-3" />}
      </header>

      <SeasonLine season={season} />
      {!none && !starting && <Briefing unreadStudentMessages={unreadStudentMessages} />}

      {starting && <GettingStarted steps={steps} done={startView === 'done'} onHide={hideStarting} onAddStudent={() => setOpen({ kind: 'student' })} onLogMeeting={() => setOpen({ kind: 'log' })} offerSample={none} />}

      {none ? (
        !starting && <NewFirm onAddStudent={() => setOpen({ kind: 'student' })} />
      ) : (
        <>
          <div data-number-row className="grid grid-cols-2 gap-x-6 border-y border-line max-lg:[&_a]:flex-wrap max-lg:[&_a]:gap-y-0 lg:grid-cols-4">
            <StatTile to="/app/meetings" value={today} label="Meetings" />
            <StatTile to="/app" value={waiting} label="To review" />
            <StatTile to={ALL_FOLLOW_UPS} value={chase.length} label="Follow-ups" chip={lateRows > 0 ? { text: `${lateRows} late`, tone: 'bad' } : undefined} />
            <StatTile to="/app/students?view=attention" value={slipping.length} label="Behind" tone="bad" />
          </div>
          {laptop ? (
            <Columns
              className="mt-4"
              main={
                <div className="flex min-w-0 flex-col gap-12">
                  {follow}
                  {promised}
                  {review}
                </div>
              }
              side={
                <div className="flex min-w-0 flex-col gap-12">
                  {schedule}
                  {load}
                  {assistant}
                </div>
              }
            />
          ) : (
            <div className="mt-4 flex flex-col gap-12">
              {schedule}
              {review}
              {follow}
              {promised}
              {load}
              {assistant}
            </div>
          )}
        </>
      )}

      {open?.kind === 'log' && <LogMeetingModal studentId={open.studentId} meetingId={open.meetingId} onClose={close} />}
      {open?.kind === 'schedule' && <MeetingFormModal studentId={open.studentId} onClose={close} />}
      {open?.kind === 'student' && <StudentFormModal onClose={close} />}
    </>
  )
}

/** A firm with no students and the list hidden: say what goes here, with the one button that fills it. */
function NewFirm({ onAddStudent }: { onAddStudent: () => void }) {
  return (
    <div data-empty className="flex flex-col items-start gap-4 py-2">
      <p className="text-lede text-muted">Your students, meetings and drafts will show here.</p>
      <Button onClick={onAddStudent}>Add student</Button>
    </div>
  )
}

// ── To review ───────────────────────────────────────────────────────────────

function ToReview({ waiting, inbox }: { waiting: number; inbox: ReturnType<typeof inboxContents> }) {
  const data = useData()
  const [open, setOpen] = useState<string>()
  const shown = waitingSpread(inbox.approvals, SHOWN).map((item) => approvalRow(data, item))
  return (
    <Section
      title="To review"
      action={
        <>
          {waiting > 0 && <SectionLink to={shown[0] ? `/app?item=${encodeURIComponent(shown[0].key)}` : '/app'}>Start review</SectionLink>}
          <SectionLink to="/app" aria-label="All to review">
            All
          </SectionLink>
        </>
      }
    >
      <OnTheirWay />
      {waiting === 0 && <p className="text-row -mt-4 flex min-h-12 items-center border-b border-line text-muted">All clear.</p>}
      {/* Straight under the heading its rule is the first row's top line. */}
      <MotionList className="border-t border-line [[data-heading-row]+&]:-mt-4 [[data-heading-row]+&]:border-t-0" itemClassName="border-b border-line" label="The oldest drafts, one for each student">
        {shown.map((row) => (
          <WaitingRow key={row.key} row={row} open={open === row.key} onToggle={() => setOpen(open === row.key ? undefined : row.key)} />
        ))}
      </MotionList>
    </Section>
  )
}

/** "Weekly text", "Parent update to Chen Chih-hao": the kind, and who it goes to when that is not the student. */
function whatItIs(row: InboxRow, studentNames: string): string {
  const kind = row.pill.replace(/ (to parent|for student)$/, '')
  const to = row.item?.toName
  return to && !studentNames.toLowerCase().includes(to.toLowerCase()) ? `${kind} to ${to}` : kind
}

/**
 * One line: who it is about, what it is in a few words, how late, and Review.
 * Review opens it in place to the whole draft, where it is read, edited and
 * approved. The name opens the student beside the page, as in Follow-ups.
 */
function WaitingRow({ row, open, onToggle }: { row: InboxRow; open: boolean; onToggle: () => void }) {
  const id = useId()
  const peek = usePeek()
  const student = findStudent(useData(), row.studentId ?? '')
  if (!row.item) return null
  const name = student ? fullName(student) : ''
  const what = whatItIs(row, student ? `${name} ${student.localName ?? ''}` : '')
  return (
    <div>
      <div className="row flex min-h-14 items-center gap-3">
        {student ? (
          <button type="button" onClick={() => peek.open(student.id)} aria-label={`${name}: ${what}`} className="flex min-h-10 min-w-0 flex-1 items-center gap-3 text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            <Portrait name={name} id={student.id} size={28} />
            <span className="flex min-w-0 flex-col">
              <span data-student-name className="text-row truncate">
                {name}
              </span>
              {/* On a phone what it is sits under the name, so neither is cut short. */}
              <span className="text-caption truncate text-muted sm:hidden">{what}</span>
            </span>
          </button>
        ) : (
          <span className="flex-1" />
        )}
        <span className="text-caption flex min-w-0 shrink items-baseline gap-1 text-muted">
          <span className={cx('truncate', student && 'max-sm:hidden')}>{what}</span>
          {row.daysLate !== undefined && <Late className="shrink-0 whitespace-nowrap sm:before:mr-1 sm:before:text-muted sm:before:content-['·']">{lateWords(row.daysLate)}</Late>}
        </span>
        <Button className="w-20" aria-expanded={open} aria-controls={id} aria-label={`Review: ${row.label}`} onClick={onToggle}>
          Review
        </Button>
      </div>
      <Reveal open={open} id={id}>
        <ApprovalCard item={row.item} hideKind className="pb-4 pt-1" />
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

function Caseload({ all }: { all: StudentSummary[] }) {
  const years = classYears(all)
  const [picked, setPicked] = useState<number>()
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  // A class year that has left the caseload falls back to everyone.
  const year = picked && years.includes(picked) ? picked : undefined
  const { total, parts } = caseload(all, year)
  return (
    <Section
      title="Caseload"
      action={
        years.length > 1 ? (
          <>
            <button type="button" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)} aria-label={`Class year: ${year ?? 'all'}`} className={cx(textSelectClass, 'inline-flex items-center gap-1')}>
              {year ?? 'All'}
              <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
            </button>
            {menu && <Menu label="Class year" at={menu} onClose={() => setMenu(undefined)} items={[{ label: 'All class years', current: !year, onChoose: () => setPicked(undefined) }, ...years.map((y) => ({ label: `Class of ${y}`, current: y === year, onChoose: () => setPicked(y) }))]} />}
          </>
        ) : undefined
      }
    >
      <div className="-mt-4 flex items-center gap-6">
        {/* Drawn again when the class year changes, as a new picture. */}
        <StatusRing key={year ?? 'all'} parts={parts} total={total} className="w-24 shrink-0" />
        <ul className="min-w-0 flex-1">
          {parts.map((p) => (
            <li key={p.status} className="border-b border-line">
              <Link to={studentsLink(p.status, year)} aria-label={`${p.count} ${STATUS_LABEL[p.status]}`} className="row text-caption flex min-h-10 items-center gap-2 text-muted pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                <span aria-hidden className={cx('h-2 w-2 shrink-0 rounded-full', STATUS_DOT[p.status])} />
                <span className={cx('flex-1', p.status === 'behind' && 'text-bad')}>{STATUS_LABEL[p.status]}</span>
                <span className="nums text-heading">{p.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

// ── Assistant ───────────────────────────────────────────────────────────────

/** One row that looks like the search field and opens the panel. What the assistant has drafted is counted under it. */
function Assistant() {
  const data = useData()
  const { drafts } = assistantReady(data)
  return (
    <Section
      title="Assistant"
      action={
        drafts > 0 ? (
          <SectionLink to="/app">
            <span className="nums">{drafts}</span>&nbsp;{drafts === 1 ? 'draft' : 'drafts'} waiting
          </SectionLink>
        ) : undefined
      }
    >
      <button type="button" onClick={() => openAssistant()} aria-keyshortcuts="Meta+J Control+J" className="text-label control flex w-full items-center gap-2 rounded-control bg-surface-2 px-3 text-left text-muted hover:text-heading">
        <Spark size={16} />
        <span className="flex-1">Ask the assistant</span>
        <span aria-hidden className="text-caption">
          {MOD_KEY}J
        </span>
      </button>
    </Section>
  )
}
