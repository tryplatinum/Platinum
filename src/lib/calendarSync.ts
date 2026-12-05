// Keeping a meeting and its Google Calendar event in step, from the browser.
// The server does the talking to Google (api/google); this asks it to, after
// the meeting itself has been saved, and records the answer on the meeting.
//
// A meeting never waits for Google. If Google refuses or cannot be reached the
// meeting is saved all the same and is marked "failed", which the screen shows
// as "Not on your calendar yet" with Retry. With the calendar turned off none
// of this runs.
//
// With MEET_LINKS=on the server may answer the meeting's Google Meet link with
// its event. The link is kept on the meeting (video_link, provider
// 'google_meet', the conference id). One Google is still making is asked
// about once more, 5 seconds later. When no link comes the meeting simply has
// none, and its card offers "Add link".

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { isMeetLink, type CalendarEvent, type CalendarRead, type MeetAnswer } from '../../shared/calendar'
import { validateVideoLink } from '../../shared/meetingLinks'
import { calendarReady, callGoogle, googleStatusNow, loadGoogleStatus, useGoogleStatus } from '../services/google'
import { attempt, useStore } from '../store/store'
import type { ID, Meeting } from '../types'
import { notify } from './notify'
import { oneAtATime } from './oneAtATime'

type PutAnswer = { eventId: string; sync: 'synced' | 'linked'; meet?: MeetAnswer }

/** How long before a Meet Google is still making is asked about once more. Tests shorten it. */
export const meetRecheck = { ms: 5000 }

/** Meetings whose Meet link has stopped coming: made and kept, or not made. A notice waiting for the link stops waiting. */
const meetSettled = new Set<ID>()
/** False once no Meet link will come for this meeting from the request now under way. */
export const meetLinkComing = (meetingId: ID) => !meetSettled.has(meetingId)

/**
 * Whether the calendar can be used, asking the server first when no screen has
 * yet. The connection is only loaded by a screen that shows something of
 * Google's, so a meeting approved from the Inbox or the assistant's panel
 * right after the app opens would otherwise be taken for "calendar off" and
 * never reach the calendar.
 */
async function calendarOn(): Promise<boolean> {
  if (!googleStatusNow()) await loadGoogleStatus()
  return calendarReady(googleStatusNow())
}

/**
 * Makes or updates the event for a meeting. Resolves when the answer is on the
 * meeting; never rejects. One request at a time for each meeting: Retry
 * pressed twice, or from two places on the screen, asks the server once.
 */
export const syncMeetingToCalendar: (meetingId: ID) => Promise<void> = oneAtATime(putMeetingOnCalendar)

/** What the Schedule dialog chose about a Meet for a new meeting, kept until its event has been put on the calendar. */
const meetChosen = new Map<ID, boolean>()
/** Called before the meeting's first sync: true asks for a Meet whatever the firm's default, false asks for none. */
export const chooseMeet = (meetingId: ID, meet: boolean) => void meetChosen.set(meetingId, meet)

async function putMeetingOnCalendar(meetingId: ID): Promise<void> {
  // Until this request has answered, a Meet link may still come.
  meetSettled.delete(meetingId)
  if (!(await calendarOn())) return void meetSettled.add(meetingId)
  const store = useStore.getState()
  // The server reads the meeting from the database, so it has to be there first.
  await store.whenSaved()
  if (!useStore.getState().data.meetings.some((m) => m.id === meetingId)) return void meetSettled.add(meetingId)
  try {
    const chosen = meetChosen.get(meetingId)
    const { eventId, sync, meet } = await callGoogle<PutAnswer>('calendar_put', { meetingId, ...(chosen === undefined ? {} : { meet: chosen }) })
    meetChosen.delete(meetingId)
    await recordEvent(meetingId, eventId, sync)
    await takeMeet(meetingId, meet)
    // Still being made: asked about once more, later, without holding up the next change to this meeting.
    if (meet?.status === 'pending') setTimeout(() => void lookAgain(meetingId), meetRecheck.ms)
  } catch {
    useStore.getState().setMeetingCalendar(meetingId, { googleSync: 'failed' })
    meetSettled.add(meetingId)
  }
}

/** The one second look at a Meet that was still being made, unless the meeting has gone or has a link by now. */
async function lookAgain(meetingId: ID): Promise<void> {
  const meeting = useStore.getState().data.meetings.find((m) => m.id === meetingId)
  if (!meeting || meeting.videoLink) return void meetSettled.add(meetingId)
  await createMeetLink(meetingId)
}

/** Puts the server's answer about the event on the meeting. */
async function recordEvent(meetingId: ID, eventId: string, sync: PutAnswer['sync']): Promise<void> {
  // Saved quietly: a database that refuses the event id (one without migration 20261212000001, whose
  // check on the column could never pass) must not leave a "not saved" notice that no retry can clear.
  // Then the state alone is saved: the event is on the calendar, and the server finds it again by its
  // mark, so a later Retry or an edit never makes a second one.
  const saved = await attempt(() => useStore.getState().setMeetingCalendar(meetingId, { googleEventId: eventId, googleSync: sync }))
  if (!saved.ok) await attempt(() => useStore.getState().setMeetingCalendar(meetingId, { googleSync: sync }))
}

/**
 * Keeps a Meet link Google made on the meeting: https on meet.google.com only,
 * and never over a link the meeting already has. Anything but "pending" ends
 * the wait for it.
 */
async function takeMeet(meetingId: ID, meet: MeetAnswer | undefined): Promise<void> {
  if (meet?.status === 'pending') return
  const meeting = useStore.getState().data.meetings.find((m) => m.id === meetingId)
  const checked = meet?.status === 'made' ? validateVideoLink(meet.link) : undefined
  if (meet?.status === 'made' && meeting && !meeting.videoLink && checked?.ok && isMeetLink(checked.link)) {
    const link = checked.link
    await attempt(() => useStore.getState().setMeetingCalendar(meetingId, { videoLink: link, videoProvider: 'google_meet', videoExternalId: meet.conferenceId }))
  }
  meetSettled.add(meetingId)
}

/**
 * "Create Meet link" on a meeting's card, and the second look at a Meet that
 * was still being made: the server is asked for this meeting's Meet whatever
 * the firm's default. It reads one the event already has before it asks for
 * a new one. Resolves with what Google answered; never rejects.
 */
export const createMeetLink: (meetingId: ID) => Promise<MeetAnswer> = oneAtATime(askForMeet)

async function askForMeet(meetingId: ID): Promise<MeetAnswer> {
  const unreadable: MeetAnswer = { status: 'failed', reason: 'unreadable' }
  if (!(await calendarOn())) {
    meetSettled.add(meetingId)
    return unreadable
  }
  await useStore.getState().whenSaved()
  try {
    const { eventId, sync, meet } = await callGoogle<PutAnswer>('calendar_put', { meetingId, meet: true })
    await recordEvent(meetingId, eventId, sync)
    const answer = meet ?? unreadable
    await takeMeet(meetingId, answer.status === 'pending' ? undefined : answer)
    return answer
  } catch {
    meetSettled.add(meetingId)
    return { status: 'failed', reason: 'refused' }
  }
}

/** After a meeting is cancelled here: removes the event Platinum made for it. An event it did not make is left on the calendar. */
export async function removeMeetingFromCalendar(meeting: Pick<Meeting, 'id' | 'googleEventId'>): Promise<void> {
  if (!meeting.googleEventId || !(await calendarOn())) return
  try {
    const { removed, reason } = await callGoogle<{ removed: boolean; reason?: string }>('calendar_remove', { meetingId: meeting.id, eventId: meeting.googleEventId })
    if (!removed && reason === 'not_ours') notify('The meeting is removed here. Its event was made in Google Calendar, so it is still on your calendar.')
  } catch {
    notify('The meeting is removed here, but its event could not be removed from Google Calendar. Remove it there.')
  }
}

// ── Reading the calendar for a screen ───────────────────────────────────────

let lastRead: string | undefined
const readListeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  readListeners.add(listener)
  return () => readListeners.delete(listener)
}
/** When the calendar was last read in this tab, for Settings. */
export const useLastCalendarRead = () => useSyncExternalStore(subscribe, () => lastRead)

export interface CalendarView {
  /** True when the calendar is turned on for this connection. */
  on: boolean
  events: CalendarEvent[]
  timeZone?: string
  loading: boolean
  error?: string
  refresh: () => void
}

/**
 * The counselor's Google events from `from` to `to`, read when the screen
 * opens and when Refresh is pressed. Nothing is polled and nothing is stored:
 * leaving the screen forgets them.
 */
export function useCalendarEvents(from: string, to: string): CalendarView {
  const on = calendarReady(useGoogleStatus())
  const [read, setRead] = useState<CalendarRead>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!on) return
    let live = true
    setLoading(true)
    setError(undefined)
    callGoogle<CalendarRead>('calendar_events', { from, to })
      .then((answer) => {
        if (!live) return
        setRead(answer)
        lastRead = answer.readAt
        readListeners.forEach((l) => l())
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'Google Calendar could not be read.'))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [on, from, to, turn])
  const refresh = useCallback(() => setTurn((n) => n + 1), [])
  return { on, events: on ? (read?.events ?? []) : [], timeZone: read?.timeZone, loading, error, refresh }
}
