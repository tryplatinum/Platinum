// Meetings. "By student": a list of every student on the left, grouped by what
// needs doing and by the week of their next meeting (this week, next week,
// later), and that student's meeting work on the right: the review of new
// drafts as one document, or the next meeting, the last one's record and the
// meetings before it as a line. "Calendar": the week at a glance, as dots; a
// meeting still to come opens in place, with its brief and link. "History":
// your own past meetings and the unclaimed ones, newest first (meetings/History.tsx).

import { GoogleChangeNote, GoogleEventRow, looseEvents } from '../../components/google/CalendarBits'
import { useCalendarEvents } from '../../lib/calendarSync'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LogMeetingModal, MeetingFormModal } from '../../components/forms'
import { Dot, Line, type LineEntry } from '../../components/Line'
import { BriefCard } from '../../components/meeting/BriefCard'
import { MeetingPeek } from '../../components/meeting/MeetingPeek'
import { MeetingReport } from '../../components/meeting/MeetingReport'
import { MeetingReview, UndraftedMeeting } from '../../components/meeting/MeetingReview'
import { useIsLaptop } from '../../components/motion'
import { Portrait } from '../../components/Portrait'
import { PageHelp } from '../../components/PageHelp'
import { Button, Empty, Facts, LinkButton, PageHeader, Section, SectionLink, Status, TabPanel, Tabs, cx, searchClass, usePageTitle, useTab, type TabItem } from '../../components/ui'
import { addDays, formatDate, formatTime, parseISODate, todayISO, weekStart } from '../../lib/dates'
import { meetingList, type MeetingList } from '../../lib/meetingList'
import { meetingName, untitled } from '../../lib/meetingName'
import { fullName, meetingBuckets, pendingInMeeting, summarizeAll, type StudentSummary } from '../../lib/derive'
import { reminderQueue } from '../../lib/reminders'
import { useData } from '../../store/store'
import type { ID, Meeting } from '../../types'
import { useZoomRecordingsCheck } from '../../services/zoom'
import { History } from './meetings/History'

const VIEWS: TabItem<'students' | 'calendar' | 'history'>[] = [
  { key: 'students', label: 'By student' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'history', label: 'History' },
]

/** "Sat, Dec 5" */
const dayShort = (iso: string) => parseISODate(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
/** "Sat, Dec 5 · 4:30 PM" */
const when = (m: Meeting) => `${dayShort(m.date)} · ${formatTime(m.time)}`

export default function Meetings() {
  const data = useData()
  usePageTitle('Meetings')
  useZoomRecordingsCheck()
  const [params, setParams] = useSearchParams()
  // The older address, `?view=calendar`, still opens the Calendar: it is rewritten as `?tab=calendar`.
  const old = params.get('view')
  useEffect(() => {
    if (!old) return
    const next = new URLSearchParams(params)
    next.delete('view')
    if (old === 'calendar' && !next.get('tab')) next.set('tab', 'calendar')
    setParams(next, { replace: true })
  }, [old, params, setParams])
  const tab = useTab(VIEWS)
  const view = old === 'calendar' && !params.get('tab') ? 'calendar' : tab
  const [modal, setModal] = useState<{ kind: 'schedule' | 'log'; studentId?: ID } | undefined>(params.get('log') ? { kind: 'log' } : undefined)
  const summaries = summarizeAll(data)
  const laptop = useIsLaptop()
  // One filled button on the page. While a review is open it is the review's "Approve all";
  // otherwise it is Log meeting. Both header buttons act on the student whose meetings are open beside the list.
  const shown = view === 'students' ? chosen(summaries, params.get('student'), laptop, meetingList(data, summaries)) : undefined
  // A meeting chosen from the list is shown in place of the review.
  const reviewing = Boolean(shown?.lastMeeting && pendingInMeeting(shown.lastMeeting) > 0) && !params.get('meeting')
  // History's chosen student is the one the header's buttons act on there.
  const acting = shown?.student.id ?? (view === 'history' ? summaries.find((s) => s.student.id === params.get('student'))?.student.id : undefined)

  return (
    <>
      <PageHeader
        title="Meetings"
        rule
        beside={<Tabs tabs={VIEWS} label="Meetings view" />}
        actions={
          summaries.length > 0 && (
            <>
              <Button onClick={() => setModal({ kind: 'schedule', studentId: acting })}>Schedule</Button>
              <Button variant={reviewing ? 'quiet' : 'primary'} onClick={() => setModal({ kind: 'log', studentId: acting })}>
                Log meeting
              </Button>
            </>
          )
        }
        help={<PageHelp page="meetings" />}
      />

      {summaries.length === 0 ? (
        <Empty title="No meetings yet.">
          <p className="text-body -mt-2 max-w-[44ch] text-muted">Meetings you log or schedule will show here, student by student. A meeting needs a student first.</p>
          {/* The header has no buttons on a firm with no students, so this is the page's one filled button. */}
          <LinkButton variant="primary" to="/app/students">
            Add a student
          </LinkButton>
        </Empty>
      ) : (
        <TabPanel tab={view} label={view === 'calendar' ? 'Calendar' : view === 'history' ? 'History' : 'By student'}>
          {view === 'calendar' ? <Calendar summaries={summaries} onSchedule={(studentId) => setModal({ kind: 'schedule', studentId })} /> : view === 'history' ? <History /> : <ByStudent summaries={summaries} />}
        </TabPanel>
      )}

      {modal?.kind === 'schedule' && <MeetingFormModal studentId={modal.studentId} onClose={() => setModal(undefined)} />}
      {modal?.kind === 'log' && <LogMeetingModal studentId={modal.studentId} onClose={() => setModal(undefined)} />}
    </>
  )
}

// ── By student ──────────────────────────────────────────────────────────────

/** The student whose meetings are on the right: the one asked for, or on a laptop the first in the list. */
function chosen(summaries: StudentSummary[], asked: string | null, laptop: boolean, list: MeetingList): StudentSummary | undefined {
  const asking = summaries.find((s) => s.student.id === asked)
  if (asking || !laptop) return asking
  const firstId = list.review[0]?.student.id ?? list.thisWeek[0]?.studentId ?? list.nextWeek[0]?.studentId ?? list.later[0]?.student.id ?? list.unscheduled[0]?.student.id
  return summaries.find((s) => s.student.id === firstId)
}

function ByStudent({ summaries }: { summaries: StudentSummary[] }) {
  const data = useData()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const all = meetingList(data, summaries)
  const named = (id: ID) => {
    const s = summaries.find((x) => x.student.id === id)
    return Boolean(s) && fullName(s!.student).toLowerCase().includes(query.trim().toLowerCase())
  }
  const list: MeetingList = {
    review: all.review.filter((s) => named(s.student.id)),
    thisWeek: all.thisWeek.filter((m) => named(m.studentId)),
    nextWeek: all.nextWeek.filter((m) => named(m.studentId)),
    later: all.later.filter((s) => named(s.student.id)),
    unscheduled: all.unscheduled.filter((s) => named(s.student.id)),
  }
  const nothing = Object.values(list).every((rows) => rows.length === 0)
  const laptop = useIsLaptop()
  // On a laptop the list and one student are side by side, so one is always chosen.
  const selected = chosen(summaries, params.get('student'), laptop, all)
  // One meeting chosen from This week or Next week: it is the one shown on the right.
  const asked = params.get('meeting')
  const picked = asked && selected && data.meetings.some((m) => m.id === asked && m.studentId === selected.student.id && m.status === 'scheduled') ? asked : undefined
  // On anything narrower the list gives way to the chosen student, and comes back when asked for.
  const [changing, setChanging] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const changeButton = useRef<HTMLButtonElement>(null)
  const select = (id: ID, meetingId?: ID) => {
    const next = new URLSearchParams(params)
    next.set('student', id)
    if (meetingId) next.set('meeting', meetingId)
    else next.delete('meeting')
    setParams(next, { replace: true })
    setChanging(false)
    if (!laptop) {
      // The list this was pressed in is gone: go to the student it opened.
      window.scrollTo(0, 0)
      requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }))
    }
  }
  const showList = laptop || !selected || changing

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
      {/* On a phone the student's own row (in the panel) carries Change; this bar is there only while choosing another. */}
      {!laptop && selected && changing && (
        <div className="flex min-h-11 items-center justify-between gap-3 border-b border-line">
          <span className="text-row flex min-w-0 items-center gap-3">
            <Portrait name={fullName(selected.student)} id={selected.student.id} size={28} />
            {fullName(selected.student)}
          </span>
          <Button
            ref={changeButton}
            variant="text"
            aria-expanded={changing}
            aria-controls="meeting-students"
            onClick={() => {
              setChanging(!changing)
              if (!changing) requestAnimationFrame(() => search.current?.focus())
            }}
          >
            {changing ? 'Close' : 'Change'}
          </Button>
        </div>
      )}
      {showList && (
        <section aria-label="Students" id="meeting-students" className="motion-page flex min-w-0 flex-col gap-4 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-48px)]">
          <label className="relative block shrink-0">
            <span className="sr-only">Search students</span>
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input ref={search} className={searchClass} type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="-mx-3 flex min-h-0 flex-col gap-4 px-3 lg:overflow-y-auto">
            {(
              [
                ['To review', list.review, false],
                ['This week', list.thisWeek, true],
                ['Next week', list.nextWeek, true],
                ['Later', list.later, false],
                ['Not scheduled', list.unscheduled, false],
              ] as const
            ).map(([title, rows, always]) => {
              if (rows.length === 0 && !always) return null
              return (
                <div key={title} data-meeting-group={title}>
                  <div className="text-caption border-b border-line pb-2 text-muted">{title}</div>
                  {rows.length === 0 && <p className="text-caption flex min-h-10 items-center border-b border-line text-muted">{query.trim() ? 'No match.' : `No meetings ${title.toLowerCase()}.`}</p>}
                  {rows.map((row) => {
                    if ('studentId' in row) {
                      // One meeting of this week or next.
                      const s = summaries.find((x) => x.student.id === row.studentId)!
                      const active = picked ? picked === row.id : selected?.student.id === row.studentId && selected.nextMeeting?.id === row.id && !all.review.includes(selected)
                      return (
                        <button key={row.id} type="button" aria-current={active ? 'true' : undefined} data-meeting-row={row.id} onClick={() => select(row.studentId, row.id)} className="row flex min-h-14 w-full items-center gap-3 border-b border-line py-2 text-left">
                          <Portrait name={fullName(s.student)} id={s.student.id} size={28} />
                          <span className="min-w-0 flex-1">
                            <span className="text-row block truncate">{fullName(s.student)}</span>
                            <span className="nums text-caption block truncate text-muted">
                              {when(row)} · {meetingName(row)}
                            </span>
                          </span>
                        </button>
                      )
                    }
                    const s = row
                    const active = !picked && selected?.student.id === s.student.id
                    return (
                      <button key={s.student.id} type="button" aria-current={active ? 'true' : undefined} data-meeting-student={s.student.id} onClick={() => select(s.student.id)} className="row flex min-h-14 w-full items-center gap-3 border-b border-line py-2 text-left">
                        <Portrait name={fullName(s.student)} id={s.student.id} size={28} />
                        <span className="min-w-0 flex-1">
                          <span className="text-row block truncate">{fullName(s.student)}</span>
                          <span className="nums text-caption block truncate text-muted">{s.nextMeeting ? when(s.nextMeeting) : s.lastMeeting ? `Met ${formatDate(s.lastMeeting.date)}` : 'No meeting yet'}</span>
                        </span>
                        {title === 'To review' && <span className="text-caption shrink-0 text-accent">Review</span>}
                      </button>
                    )
                  })}
                </div>
              )
            })}
            {nothing && query.trim() && <p className="text-body text-muted">No student matches “{query}”.</p>}
          </div>
        </section>
      )}

      {selected && !(changing && !laptop) && (
        <div ref={panel} tabIndex={-1} className="min-w-0 focus:outline-none">
          <div key={selected.student.id} className="motion-page">
            <StudentMeetingPanel
              summary={selected}
              meetingId={picked}
              onShowAll={() => select(selected!.student.id)}
              change={
                laptop ? undefined : (
                  <Button
                    ref={changeButton}
                    variant="text"
                    aria-expanded={false}
                    aria-controls="meeting-students"
                    onClick={() => {
                      setChanging(true)
                      requestAnimationFrame(() => search.current?.focus())
                    }}
                  >
                    Change
                  </Button>
                )
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}

function StudentMeetingPanel({ summary, change, meetingId, onShowAll }: { summary: StudentSummary; /** On a phone: the button that opens the list of students, on the student's own row. */ change?: ReactNode; /** A meeting chosen from This week or Next week: shown here in place of the student's next one. */ meetingId?: ID; onShowAll: () => void }) {
  const data = useData()
  const student = summary.student
  const { upcoming: next, recent, past } = meetingBuckets(data, student.id)
  const picked = meetingId ? data.meetings.find((m) => m.id === meetingId) : undefined
  const upcoming = picked ?? next
  // With one meeting chosen, that meeting is the page: drafts waiting from the last one are a link away.
  const waiting = Boolean(recent && pendingInMeeting(recent) > 0)
  /** The last meeting, while its drafts are on screen for review. */
  const reviewing = waiting && !picked ? recent : undefined
  const reminders = reminderQueue(data).filter((r) => r.studentId === student.id)
  const [allPast, setAllPast] = useState(false)
  // The last meeting has its own section above; the line is the ones before it.
  const earlier: LineEntry[] = past.map((m) => ({
    key: m.id,
    kind: 'past',
    when: formatDate(m.date),
    title: meetingName(m),
    caption: [`${m.durationMin} min`, m.location, pendingInMeeting(m) > 0 && 'to review'].filter(Boolean).join(' · '),
  }))

  // Row 1: who. Row 2: when, as facts on one line. Each sits on a line.
  const head = (redraft?: ReactNode) => (
    <>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Portrait name={fullName(student)} id={student.id} size={28} />
          <h2 className="text-section min-w-0">
            <Link to={`/app/students/${student.id}`} className="hover:underline">
              {fullName(student)}
            </Link>
          </h2>
          <Status status={summary.status} />
        </div>
        {/* Log meeting and Schedule are the page header's, and act on this student. */}
        {(redraft || change) && (
          <div className="flex flex-wrap items-center gap-3">
            {redraft}
            {change}
          </div>
        )}
      </div>
      <Facts
        line
        className="nums"
        facts={[
          { label: recent ? 'Met' : '', value: recent ? dayShort(recent.date) : 'No meetings yet' },
          { label: next ? 'Next' : '', value: next ? `${dayShort(next.date)}, ${formatTime(next.time)}` : 'Nothing scheduled' },
          { label: '', value: reviewing ? meetingName(reviewing) : '', hide: !reviewing },
        ]}
      />
    </>
  )

  return (
    <div className="flex min-w-0 flex-col gap-12">
      {reviewing ? <MeetingReview meeting={reviewing} student={student} head={head} /> : <div>{head()}</div>}

      {!reviewing && (
        <>
          {picked && waiting && (
            <p className="text-body -mt-8 text-muted">
              Drafts from the last meeting are waiting.{' '}
              <button type="button" className="tap-link text-accent hover:underline" onClick={onShowAll}>
                Review them
              </button>
            </p>
          )}
          {upcoming && <BriefCard key={upcoming.id} meeting={upcoming} student={student} heading={upcoming.id === next?.id ? 'Next meeting' : `Meeting on ${dayShort(upcoming.date)}`} linkRow={picked ? 'always' : 'when_set'} linkActions />}
          {recent ? (
            !recent.ai && !recent.recap ? (
              <UndraftedMeeting meeting={recent} title="Last meeting" count={untitled(recent) ? dayShort(recent.date) : `${dayShort(recent.date)} · ${recent.title}`} />
            ) : (
              <Section title="Last meeting" count={untitled(recent) ? dayShort(recent.date) : `${dayShort(recent.date)} · ${recent.title}`}>
                <MeetingReport meeting={recent} student={student} />
              </Section>
            )
          ) : (
            <Empty title={`No meetings with ${student.firstName} yet.`} />
          )}
          <Section title="Reminders" count={reminders.length || undefined} action={reminders.length > 0 && <SectionLink to="/app/messages?tab=queue">Queue</SectionLink>}>
            {reminders.length === 0 ? (
              <p className="text-body text-muted">None due.</p>
            ) : (
              <ul className="-mt-4">
                {reminders.slice(0, 5).map((r) => (
                  <li key={r.key} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-2">
                    <span className="text-body min-w-0">
                      {r.taskTitle}
                      <span className="text-caption block text-muted">To {r.message.toName}</span>
                    </span>
                    <span className="text-caption shrink-0 text-muted">{r.mode === 'automatic' ? 'Sent automatically' : 'Waits for you'}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}

      {earlier.length > 0 && (
        <Section
          title="Past meetings"
          count={earlier.length}
          action={
            earlier.length > PAST_SHOWN && (
              <Button variant="text" aria-expanded={allPast} onClick={() => setAllPast(!allPast)}>
                {allPast ? 'Last three' : `All (${earlier.length})`}
              </Button>
            )
          }
        >
          <Line entries={allPast ? earlier : earlier.slice(0, PAST_SHOWN)} times label={`Past meetings with ${student.firstName}`} />
        </Section>
      )}
    </div>
  )
}

/** Past meetings start as the last three. */
const PAST_SHOWN = 3

// ── Calendar ────────────────────────────────────────────────────────────────

function Calendar({ summaries, onSchedule }: { summaries: StudentSummary[]; onSchedule: (studentId: ID) => void }) {
  const data = useData()
  const today = todayISO()
  const [offset, setOffset] = useState(0)
  const start = addDays(weekStart(today), offset * 7)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const byStudent = new Map(summaries.map((s) => [s.student.id, s]))
  const meetings = data.meetings
    .filter((m) => byStudent.has(m.studentId) && m.date >= days[0] && m.date <= days[6])
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  // The counselor's own Google events for the week on screen, read when it opens and on Refresh. None is stored.
  const google = useCalendarEvents(days[0], days[6])
  const loose = looseEvents(google.events, data.meetings)
  const unscheduled = summaries.filter((s) => !s.nextMeeting)
  const [peek, setPeek] = useState<ID>()

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <Button aria-label="Previous week" title="Previous week" className="w-10 px-0! pointer-coarse:w-11" onClick={() => setOffset(offset - 1)}>
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
            </Button>
            <Button aria-label="Next week" title="Next week" className="w-10 px-0! pointer-coarse:w-11" onClick={() => setOffset(offset + 1)}>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
            </Button>
            <h2 aria-live="polite" className="nums text-section ml-2">
              {formatDate(days[0])} to {formatDate(days[6])}
            </h2>
            {offset !== 0 && (
              <Button variant="text" className="ml-2" onClick={() => setOffset(0)}>
                This week
              </Button>
            )}
          </div>
          <p className="nums text-caption flex flex-wrap items-center gap-x-3 text-muted">
            {meetings.length} {meetings.length === 1 ? 'meeting' : 'meetings'}
            {google.on && (
              <>
                {' '}
                · {loose.length} from Google
                <Button variant="text" busy={google.loading} onClick={google.refresh} aria-label="Refresh from Google Calendar">
                  Refresh
                </Button>
              </>
            )}
          </p>
        </div>
        {google.error && (
          <p role="alert" className="text-body text-bad">
            {google.error} Your meetings here are unaffected.
          </p>
        )}

        {/* Seven columns where there is room for them, and one day under another where there is not. A day is a heading on a line and its dots; lines stand between the days, and today has the tint. */}
        <div className="@container border-b border-line">
          <div key={start} className="motion-page grid grid-cols-1 @min-[52rem]:grid-cols-7">
            {days.map((day) => {
              const isToday = day === today
              const list = meetings.filter((m) => m.date === day)
              return (
                <div
                  key={day}
                  data-day={day}
                  aria-current={isToday ? 'date' : undefined}
                  className={cx('flex min-w-0 flex-col gap-3 pb-4 @max-[52rem]:border-b @max-[52rem]:border-line @max-[52rem]:last:border-b-0 @min-[52rem]:min-h-[260px] @min-[52rem]:border-l @min-[52rem]:border-line @min-[52rem]:first:border-l-0', isToday && 'bg-accent-soft')}
                >
                  <div className={cx('text-caption flex min-h-10 items-center gap-2 border-b border-line px-3', isToday ? 'text-heading' : 'text-muted')}>
                    {isToday && <Dot kind="now" />}
                    {parseISODate(day).toLocaleDateString('en-US', { weekday: 'short' })} {parseISODate(day).getDate()}
                    {isToday && <span className="sr-only">, today</span>}
                  </div>
                  {list.length === 0 && loose.every((e) => e.date !== day) && <p className="text-caption px-3 text-muted @min-[52rem]:sr-only">No meetings</p>}
                  {list.map((m) => {
                    const s = byStudent.get(m.studentId)!
                    const held = m.status === 'completed'
                    const inside = (
                      <>
                        <span className="mt-[7px] shrink-0">
                          <Dot kind={held ? 'past' : s.status === 'behind' ? 'late' : 'next'} />
                        </span>
                        <span className="min-w-0">
                          <span className="nums text-caption block text-muted">{formatTime(m.time)}</span>
                          <span className="text-row block break-words group-hover:underline">{fullName(s.student)}</span>
                          <span className="text-caption block break-words text-muted">{held ? (pendingInMeeting(m) > 0 ? 'Held · to review' : 'Held') : m.brief ? 'Brief ready' : meetingName(m)}</span>
                        </span>
                      </>
                    )
                    const label = `${meetingName(m)}${m.location ? ` · ${m.location}` : ''}`
                    // A meeting that was held opens its record on the student's page. One still to come opens here, in place.
                    return held ? (
                      <Link key={m.id} to={`/app/meetings?student=${m.studentId}`} title={label} className="group flex min-w-0 items-start gap-2 px-3">
                        {inside}
                      </Link>
                    ) : (
                      <button key={m.id} type="button" data-calendar-meeting={m.id} title={label} aria-haspopup="dialog" onClick={() => setPeek(m.id)} className="group flex min-w-0 items-start gap-2 px-3 text-left">
                        {inside}
                      </button>
                    )
                  })}
                  {list.map((m) => (
                    <div key={`google-${m.id}`} className="px-3 empty:hidden">
                      <GoogleChangeNote meeting={m} events={google.events} name={byStudent.get(m.studentId)?.student.firstName} />
                    </div>
                  ))}
                  {loose
                    .filter((e) => e.date === day)
                    .map((e) => (
                      <GoogleEventRow key={e.id} event={e} className="px-3" />
                    ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <Section title={unscheduled.length === 0 ? 'Everyone has a meeting scheduled' : 'Not scheduled'} count={unscheduled.length || undefined}>
        {unscheduled.length > 0 && (
          <ul className="-mt-4">
            {unscheduled.map((s) => (
              <li key={s.student.id} className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-line py-2">
                <span className="flex min-w-0 items-center gap-3">
                  <Portrait name={fullName(s.student)} id={s.student.id} size={28} />
                  <span className="min-w-0">
                    <Link to={`/app/meetings?student=${s.student.id}`} className="text-row block hover:underline">
                      {fullName(s.student)}
                    </Link>
                    <span className="text-caption block text-muted">{s.lastMeeting ? `Met ${formatDate(s.lastMeeting.date)}` : 'Not met yet'}</span>
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  {s.status !== 'on_track' && <Status status={s.status} />}
                  <Button aria-label={`Schedule a meeting with ${fullName(s.student)}`} onClick={() => onSchedule(s.student.id)}>
                    Schedule
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {peek && <MeetingPeek meetingId={peek} onClose={() => setPeek(undefined)} />}
    </div>
  )
}
