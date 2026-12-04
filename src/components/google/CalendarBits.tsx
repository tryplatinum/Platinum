// The small pieces that show Google Calendar beside Platinum's meetings: an
// event from Google with its label, "Link to a student", the question asked
// when a linked event was changed in Google, and the line under a meeting that
// is not on the calendar yet.
//
// Text from Google (an event's title and place) is shown as text and nothing
// more. It is never read as an instruction and never handed to the assistant.
// An event is not stored unless a counselor links it.

import { useState } from 'react'
import { onCalendar } from '../../lib/calendarState'
import { alreadyKept, googleChange, suggestStudent, type CalendarEvent, type GoogleChange } from '../../../shared/calendar'
import { removeMeetingFromCalendar, syncMeetingToCalendar } from '../../lib/calendarSync'
import { refusedWhileHeld } from '../../lib/heldGuard'
import { changeMeeting, removeMeeting, scheduleMeeting } from '../../lib/meetings'
import { formatDateLong, formatTime } from '../../lib/dates'
import { meetingName } from '../../lib/meetingName'
import { activeStudents, fullName } from '../../lib/derive'
import { calendarReady, useGoogleStatus } from '../../services/google'
import { useData, useStore } from '../../store/store'
import type { Meeting } from '../../types'
import { Dot } from '../Line'
import { Button, Field, Modal, ModalFooter, cx, inputClass, useConfirm, useToast } from '../ui'

/** Google events that are not already a Platinum meeting: neither tied to one, nor made by Platinum for one that still exists. */
export function looseEvents(events: CalendarEvent[], meetings: Meeting[]): CalendarEvent[] {
  const tied = new Set(meetings.map((m) => m.googleEventId).filter(Boolean))
  const ids = new Set(meetings.map((m) => m.id))
  return events.filter((e) => !e.cancelled && e.date && !tied.has(e.id) && !(e.madeFor && ids.has(e.madeFor)))
}

/** The change to ask about for one meeting, if Google has one the counselor has not already answered. */
export function changeFor(meeting: Meeting, events: CalendarEvent[]): { change: GoogleChange; event: CalendarEvent } | undefined {
  if (!meeting.googleEventId) return undefined
  // Only an event Google actually sent back is compared: one outside the days on screen says nothing.
  const event = events.find((e) => e.id === meeting.googleEventId)
  if (!event || alreadyKept(meeting.googleSync, event.updated)) return undefined
  const change = googleChange(meeting, event)
  return change ? { change, event } : undefined
}

/** One event from Google, marked as Google's, with the way to make it a meeting. */
export function GoogleEventRow({ event, className, noTime }: { event: CalendarEvent; className?: string; /** Where the time is already beside the row (Today's timeline). */ noTime?: boolean }) {
  const [linking, setLinking] = useState(false)
  return (
    <div data-google-event className={cx('flex min-w-0 items-start gap-2 text-left', className)}>
      {!noTime && (
        <span className="mt-[7px] shrink-0">
          <Dot kind="later" />
        </span>
      )}
      <span className="flex min-w-0 flex-col items-start">
        <span className="nums text-caption text-muted">{noTime ? 'Google' : `${event.time ? formatTime(event.time) : 'All day'} · Google`}</span>
        <span title={event.location} className="text-body break-words text-muted">
          {event.title}
        </span>
        {event.time && (
          <Button variant="text" onClick={() => setLinking(true)} aria-label={`Link “${event.title}” to a student`}>
            Link
          </Button>
        )}
      </span>
      {linking && <LinkEventModal event={event} onClose={() => setLinking(false)} />}
    </div>
  )
}

/** Makes a Google event a Platinum meeting for the student the counselor chooses. A name in the title is a suggestion, never a decision. */
function LinkEventModal({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const data = useData()
  const students = activeStudents(data)
  const suggested = suggestStudent(event.title, students)
  const [studentId, setStudentId] = useState(suggested?.id ?? '')
  // The title was typed in Google by whoever could write to the calendar. The counselor sees it and can change it before it becomes a meeting's title.
  const [title, setTitle] = useState(event.title)
  const toast = useToast()
  return (
    <Modal title="Link to a student" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const student = students.find((s) => s.id === studentId)
          if (!student || !event.time) return
          // Tied to the event that is already there. Platinum did not make it, and will never delete it.
          scheduleMeeting({ studentId, title: title.trim() || 'Meeting', date: event.date, time: event.time, durationMin: event.durationMin || 45, location: event.location, googleEventId: event.id, googleSync: 'linked' })
          toast(`“${title.trim() || 'Meeting'}” is now a meeting with ${student.firstName}.`)
          onClose()
        }}
      >
        <p className="text-body">
          <span className="text-row block">{event.title}</span>
          {formatDateLong(event.date)}
          {event.time && `, ${formatTime(event.time)}`}
        </p>
        <Field label="Student" hint={suggested ? 'Suggested from the title. Check first.' : 'The Google event is not changed.'}>
          <select data-autofocus className={inputClass} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
            <option value="">Choose a student…</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {fullName(s)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="About">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </Field>
        <ModalFooter className="mt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!studentId}>
            Link
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

/** "Changed in Google Calendar: now Tue 4:00 PM. Update the meeting?" Platinum never moves or removes a meeting by itself. */
export function GoogleChangeNote({ meeting, events, className, name }: { meeting: Meeting; events: CalendarEvent[]; className?: string; /** Whose meeting it is, where several are listed together. */ name?: string }) {
  const found = changeFor(meeting, events)
  const { setMeetingCalendar } = useStore.getState()
  const confirm = useConfirm()
  if (!found) return null
  const { change, event } = found
  const keep = () => setMeetingCalendar(meeting.id, { googleSync: `kept:${event.updated ?? ''}` })
  return (
    <div role="status" className={cx('flex flex-col items-start gap-1', className)}>
      <p className="text-caption text-warn">
        {name && <span>{name}: </span>}
        {change.kind === 'moved' ? (
          <>
            Changed in Google Calendar: now {formatDateLong(change.date)}, {formatTime(change.time)}
            {change.durationMin !== meeting.durationMin && `, ${change.durationMin} minutes`}. Update the meeting?
          </>
        ) : (
          'Cancelled in Google Calendar. Remove the meeting here too?'
        )}
      </p>
      <div className="flex flex-wrap gap-4">
        {change.kind === 'moved' ? (
          <Button variant="text" onClick={() => changeMeeting(meeting.id, { date: change.date, time: change.time, durationMin: change.durationMin })}>
            Update
          </Button>
        ) : (
          <Button
            variant="danger"
            onClick={async () => {
              if (refusedWhileHeld({ meeting: meeting.id }, 'this meeting')) return
              if (await confirm({ title: 'Remove meeting', body: 'Remove this meeting from Platinum? Its notes go with it. Tasks that came from it are kept.', action: 'Remove meeting' })) removeMeeting(meeting, { calendar: false })
            }}
          >
            Remove meeting
          </Button>
        )}
        <Button variant="text" onClick={keep}>
          Keep
        </Button>
      </div>
    </div>
  )
}

/** Under a scheduled meeting, when the calendar is on: whether its event is there, and Retry when it is not. */
export function CalendarLine({ meeting, className }: { meeting: Meeting; className?: string }) {
  const on = calendarReady(useGoogleStatus())
  const [busy, setBusy] = useState(false)
  if (!on || meeting.status !== 'scheduled') return null
  // On the calendar when the server said so, with or without the event id saved beside it (see calendarSync.ts).
  const there = onCalendar(meeting)
  if (there) return <p className={cx('text-caption text-muted', className)}>{meeting.googleSync === 'linked' ? 'Tied to an event on your Google Calendar.' : 'On your Google Calendar.'}</p>
  return (
    <p className={cx('text-caption flex flex-wrap items-center gap-x-2 text-warn', className)}>
      Not on your calendar yet.
      <Button
        variant="text"
        busy={busy}
        aria-label={`Put “${meetingName(meeting)}” on your Google Calendar`}
        onClick={() => {
          setBusy(true)
          void syncMeetingToCalendar(meeting.id).finally(() => setBusy(false))
        }}
      >
        Retry
      </Button>
    </p>
  )
}

export { removeMeetingFromCalendar, syncMeetingToCalendar }
