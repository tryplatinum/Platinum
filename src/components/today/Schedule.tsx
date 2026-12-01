// Today's schedule: one timeline of today's meetings and, when the calendar is
// connected, the counselor's own Google events, in time order. Meetings that
// were held and never logged come first, marked. A meeting keeps the actions it
// had: prepare the brief, open it, log it, review what came out of it.

import type { ReactNode } from 'react'
import type { CalendarEvent } from '../../../shared/calendar'
import { Link, useNavigate } from 'react-router-dom'
import { useCalendarEvents } from '../../lib/calendarSync'
import { addDays, formatDateLong, formatRelative, formatTime, todayISO } from '../../lib/dates'
import { fullName, pendingInMeeting } from '../../lib/derive'
import { todaySchedule, type ScheduleEntry, type TodayMeeting, type meetingsForToday } from '../../lib/today'
import { prepareBrief } from '../../services/workflows'
import { useData } from '../../store/store'
import type { ID } from '../../types'
import { CalendarLine, GoogleChangeNote, GoogleEventRow, looseEvents } from '../google/CalendarBits'
import { AiErrorNote, Button, Card, CardHeader, LinkButton, Pill, Thinking, cx, useAi } from '../ui'

export interface ScheduleActions {
  onLog: (studentId: ID, meetingId: ID) => void
  onSchedule: () => void
}

export function ScheduleCard({ meetings, ...actions }: { meetings: ReturnType<typeof meetingsForToday> } & ScheduleActions) {
  const data = useData()
  const today = todayISO()
  const tomorrow = addDays(today, 1)
  const google = useCalendarEvents(today, tomorrow)
  const loose = looseEvents(google.events, data.meetings)
  const { entries, tomorrow: meetingsTomorrow } = todaySchedule(meetings.list, loose, today)
  const eventsTomorrow = loose.filter((e) => e.date === tomorrow).length
  /** Tomorrow's meetings are not on the timeline, so a change Google has for one of them is said under it. */
  const linkedTomorrow = data.meetings.filter((m) => m.googleEventId && m.date === tomorrow)
  const { next } = meetings
  const later = [meetingsTomorrow > 0 && `${meetingsTomorrow} ${meetingsTomorrow === 1 ? 'meeting' : 'meetings'}`, eventsTomorrow > 0 && `${eventsTomorrow} Google ${eventsTomorrow === 1 ? 'event' : 'events'}`].filter(Boolean).join(' and ')

  return (
    <Card>
      <CardHeader
        size="section"
        className="px-4 py-2 sm:px-5"
        title="Today’s schedule"
        count={entries.length > 0 ? entries.length : undefined}
        action={
          <>
            {google.on && (
              <Button variant="quiet" busy={google.loading} onClick={google.refresh} aria-label="Refresh from Google Calendar">
                Refresh
              </Button>
            )}
            <Link to="/app/meetings?view=calendar" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline">
              Calendar
            </Link>
          </>
        }
      />
      <div className="border-t border-line">
        {google.error && (
          <p role="alert" className="px-4 pt-3 text-[13px] text-bad sm:px-5">
            {google.error}
          </p>
        )}
        {entries.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
            <p className="min-w-[12rem] flex-1 text-sm text-ink-soft">
              {google.loading ? 'Reading your calendar… ' : 'Nothing on today. '}
              {next ? (
                <>
                  Next:{' '}
                  <Link to={`/app/meetings?student=${next.student.id}`} className="tap-link font-semibold text-accent hover:underline">
                    {fullName(next.student)}
                  </Link>
                  , {formatDateLong(next.meeting.date)} at {formatTime(next.meeting.time)} ({formatRelative(next.meeting.date)}).
                </>
              ) : (
                meetingsTomorrow === 0 && 'No meeting is scheduled.'
              )}
            </p>
            <Button onClick={actions.onSchedule}>Schedule</Button>
          </div>
        ) : (
          <ol className="px-4 py-2 sm:px-5">
            {entries.map((entry, i) => (
              <Entry key={entry.key} entry={entry} last={i === entries.length - 1} events={google.events} {...actions} />
            ))}
          </ol>
        )}
        {(later || linkedTomorrow.length > 0) && (
          <div className="flex flex-col gap-2 border-t border-line px-4 py-2 sm:px-5">
            {later && (
              <p className="text-sm text-muted">
                Tomorrow: {later}.{' '}
                <Link to="/app/meetings" className="tap-link font-semibold text-accent hover:underline">
                  Meetings
                </Link>
              </p>
            )}
            {linkedTomorrow.map((m) => (
              <GoogleChangeNote key={m.id} meeting={m} events={google.events} name={m.title} />
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}

/** One stop on the timeline: the time, a dot on the rail, and what it is. */
function Entry({ entry, last, events, ...actions }: { entry: ScheduleEntry; last: boolean; /** What Google has, read once by the card. */ events: CalendarEvent[] } & ScheduleActions) {
  const unlogged = entry.kind === 'meeting' && entry.unlogged
  const earlier = entry.kind === 'meeting' && entry.item.when === 'earlier'
  return (
    <li className="grid grid-cols-[4.25rem_0.75rem_minmax(0,1fr)] gap-x-3">
      <div className="nums pt-2.5 text-[13px] font-semibold leading-5 text-heading">
        {entry.time ? formatTime(entry.time) : 'All day'}
        {earlier && <span className="block text-xs font-normal text-muted">{formatRelative(entry.item.meeting.date)}</span>}
      </div>
      <div aria-hidden className="relative">
        {/* The rail runs through every stop but stops at the last dot. */}
        <span className={cx('absolute left-1/2 top-0 -ml-px w-px bg-line', last ? 'h-4' : 'h-full')} />
        <span className={cx('absolute left-1/2 top-[13px] -ml-[5px] h-2.5 w-2.5 rounded-full border-2', unlogged ? 'border-warn-bar bg-warn-bar' : entry.kind === 'google' ? 'border-line-strong bg-surface' : 'border-accent bg-surface')} />
      </div>
      <div className="min-w-0 pb-3 pt-2">{entry.kind === 'meeting' ? <MeetingStop item={entry.item} events={events} {...actions} /> : <GoogleEventRow event={entry.event} noTime />}</div>
    </li>
  )
}

function MeetingStop({ item, events, onLog }: { item: TodayMeeting; events: CalendarEvent[] } & ScheduleActions) {
  const { meeting: m, student, over } = item
  const { busy, error, run } = useAi()
  const navigate = useNavigate()
  const page = `/app/meetings?student=${student.id}`
  const held = m.status === 'completed'
  const drafts = pendingInMeeting(m)
  /** Held, or its time has passed, and nothing was written down. */
  const unlogged = !m.transcript && (held || over)

  const state: ReactNode = held ? (
    drafts > 0 ? (
      <Pill tone="accent">Held · review ready</Pill>
    ) : m.transcript ? (
      <Pill tone="good">Held</Pill>
    ) : (
      <Pill tone="warn">Held · no notes</Pill>
    )
  ) : over ? (
    <Pill tone="warn">Not logged</Pill>
  ) : m.brief ? (
    <Pill tone="good">Brief ready</Pill>
  ) : (
    <Pill>No brief yet</Pill>
  )

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-[10rem] flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={`/app/students/${student.id}`} className="tap-link text-sm font-semibold text-heading hover:text-accent hover:underline">
            {fullName(student)}
          </Link>
          {state}
        </p>
        <p className="text-[13px] text-muted">
          {m.title}
          {m.location && ` · ${m.location}`}
        </p>
        <CalendarLine meeting={m} />
      </div>
      {unlogged ? (
        <Button variant="remind" onClick={() => onLog(student.id, m.id)}>
          Log this meeting
        </Button>
      ) : held ? (
        <LinkButton to={page}>{drafts > 0 ? 'Review' : 'Open'}</LinkButton>
      ) : m.brief ? (
        <LinkButton to={page}>Open brief</LinkButton>
      ) : (
        <Button
          busy={busy}
          onClick={() =>
            void run(async () => {
              await prepareBrief(m.id)
              navigate(page)
            })
          }
        >
          Prepare AI brief
        </Button>
      )}
      {(busy || error) && (
        <div className="basis-full">
          {busy && <Thinking inline label="AI is preparing the brief…" />}
          <AiErrorNote message={error} />
        </div>
      )}
      {m.googleEventId && <GoogleChangeNote meeting={m} events={events} className="basis-full" />}
    </div>
  )
}
