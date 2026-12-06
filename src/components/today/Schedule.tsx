// Today's schedule, on the line: today's meetings and, when the calendar is
// connected, the counselor's own Google events, in time order. Meetings that
// were held and never logged come first, with "Not logged" where the time
// would be. Each entry is one line: the time, the dot, the student, and one
// action with the handler it always had: prepare or open the brief, log it,
// review what came out of it. The meeting's title and place are the tooltip.

import { useEffect } from 'react'
import type { CalendarEvent } from '../../../shared/calendar'
import { Link, useNavigate } from 'react-router-dom'
import { useCalendarEvents } from '../../lib/calendarSync'
import { addDays, formatRelative, formatTime, todayISO } from '../../lib/dates'
import { meetingName } from '../../lib/meetingName'
import { fullName, pendingInMeeting } from '../../lib/derive'
import { notify } from '../../lib/notify'
import { isLogged, todaySchedule, type ScheduleEntry, type TodayMeeting, type meetingsForToday } from '../../lib/today'
import { prepareBrief } from '../../services/workflows'
import { useData } from '../../store/store'
import type { ID } from '../../types'
import { CalendarLine, GoogleChangeNote, GoogleEventRow, looseEvents } from '../google/CalendarBits'
import { Line, type DotKind, type LineEntry } from '../Line'
import { usePeek } from '../Peek'
import { Button, Section, SectionLink, useAi } from '../ui'
import { RecordButton } from '../meeting/Recorder'
import { AddTranscriptAnyButton } from '../meeting/AddTranscript'
import { TranscriptStatus } from '../meeting/Transcript'

export interface ScheduleActions {
  onLog: (studentId: ID, meetingId: ID) => void
  onSchedule: () => void
}

/** "3:00 PM" as "3:00": the whole time is in the tooltip. */
const shortTime = (time: string) => formatTime(time).replace(/ (AM|PM)$/, '')

const TEXT_LINK = 'text-label inline-flex min-h-8 items-center text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11'

export function ScheduleCard({ meetings, ...actions }: { meetings: ReturnType<typeof meetingsForToday> } & ScheduleActions) {
  const data = useData()
  const peek = usePeek()
  const today = todayISO()
  const tomorrow = addDays(today, 1)
  const google = useCalendarEvents(today, tomorrow)
  const loose = looseEvents(google.events, data.meetings)
  const { entries } = todaySchedule(meetings.list, loose, today)
  /** Tomorrow's meetings are not on the line, so a change Google has for one of them is said under it. */
  const linkedTomorrow = data.meetings.filter((m) => m.googleEventId && m.date === tomorrow)

  // The first meeting still to come is the next dot; one in progress is now.
  const firstAhead = entries.find((e) => e.kind === 'meeting' && !e.unlogged && e.item.meeting.status !== 'completed' && !e.item.over)?.key
  const clock = new Date().getHours() * 60 + new Date().getMinutes()
  const started = (time: string) => {
    const [h, m] = time.split(':').map(Number)
    return clock >= h * 60 + m
  }
  const kindOf = (e: ScheduleEntry): DotKind => {
    if (e.kind === 'google') return e.time && started(e.time) ? 'past' : 'later'
    if (e.unlogged) return 'late'
    if (e.item.meeting.status === 'completed' || e.item.over) return 'past'
    if (started(e.item.meeting.time)) return 'now'
    return e.key === firstAhead ? 'next' : 'later'
  }

  const lines: LineEntry[] = entries.map((e) => {
    if (e.kind === 'google') return { key: e.key, kind: kindOf(e), when: e.time ? shortTime(e.time) : 'All day', hint: [e.event.title, e.event.location].filter(Boolean).join(' · '), children: <GoogleEventRow event={e.event} noTime /> }
    const { meeting: m, student } = e.item
    const earlier = e.item.when === 'earlier'
    return {
      key: e.key,
      kind: kindOf(e),
      when: e.unlogged ? <span className="text-bad">Not logged</span> : shortTime(m.time),
      hint: [meetingName(m), m.location, earlier ? formatRelative(m.date) : formatTime(m.time)].filter(Boolean).join(' · '),
      title: (
        <button type="button" data-student-name onClick={() => peek.open(student.id)} className="max-w-full truncate text-left hover:text-accent">
          {fullName(student)}
        </button>
      ),
      action: <MeetingAction item={e.item} {...actions} />,
      children: (
        <>
          <CalendarLine meeting={m} />
          {m.googleEventId && <GoogleChangeNote meeting={m} events={google.events} />}
          {m.date === today && m.status === 'scheduled' && <RecordButton meeting={m} student={student} />}
          {m.date <= today && <TranscriptStatus meeting={m} student={student} />}
        </>
      ),
    }
  })

  return (
    <Section
      title="Schedule"
      action={
        <>
          {google.on && (
            <Button variant="text" busy={google.loading} onClick={google.refresh} aria-label="Refresh from Google Calendar">
              Refresh
            </Button>
          )}
          <Button variant="text" onClick={actions.onSchedule} aria-label="Schedule a meeting">
            Schedule
          </Button>
          <AddTranscriptAnyButton />
          <SectionLink to="/app/meetings?view=calendar">Calendar</SectionLink>
        </>
      }
    >
      {google.error && (
        <p role="alert" className="text-caption mb-2 text-bad">
          {google.error}
        </p>
      )}
      {entries.length === 0 ? (
        <p className="text-row -mt-4 flex min-h-12 items-center border-b border-line text-muted">Nothing today.</p>
      ) : (
        <Line times label="Today’s schedule" entries={lines} />
      )}
      {linkedTomorrow.map((m) => (
        <GoogleChangeNote key={m.id} meeting={m} events={google.events} name={meetingName(m)} className="mt-2" />
      ))}
    </Section>
  )
}

/** The one action a meeting has on the line. */
function MeetingAction({ item, onLog }: { item: TodayMeeting } & ScheduleActions) {
  const { meeting: m, student, over } = item
  const { busy, error, run } = useAi()
  const navigate = useNavigate()
  const page = `/app/meetings?student=${student.id}`
  const held = m.status === 'completed'
  const drafts = pendingInMeeting(m)
  // No draft is one sentence, said once, where every other failure is said.
  useEffect(() => {
    if (error) notify(`No brief was prepared. ${error}`)
  }, [error])
  const name = fullName(student)
  if (!isLogged(m) && (held || over))
    return (
      <Button variant="text" aria-label={`Log this meeting: ${name}`} onClick={() => onLog(student.id, m.id)}>
        Log
      </Button>
    )
  if (held)
    return (
      <Link to={page} className={TEXT_LINK} aria-label={`${drafts > 0 ? 'Review' : 'Open'}: ${name}`}>
        {drafts > 0 ? 'Review' : 'Open'}
      </Link>
    )
  if (m.brief)
    return (
      <Link to={page} className={TEXT_LINK} aria-label={`Open brief: ${name}`}>
        Brief
      </Link>
    )
  return (
    <Button
      variant="text"
      busy={busy}
      aria-label={`Prepare brief: ${name}`}
      onClick={() =>
        void run(async () => {
          await prepareBrief(m.id)
          void navigate(page)
        })
      }
    >
      Brief
    </Button>
  )
}

/** Kept for callers that list Google events themselves. */
export type { CalendarEvent }
