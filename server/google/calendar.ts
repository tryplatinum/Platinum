// The counselor's own Google Calendar: reading the events in a range, and
// keeping one event in step with one Platinum meeting.
//
// What this file may and may not do:
//   * It reads and writes the signed-in counselor's primary calendar only,
//     with the one permission in shared/calendar.ts.
//   * Every write goes through `write`, which refuses a body with a guest in
//     it and an address without sendUpdates=none. Google sends nobody
//     anything: a calendar invitation would be a message that skipped
//     approval, the outbox and the allowlist.
//   * An event's description is a link back to the meeting and nothing else.
//   * It only ever deletes an event that carries the mark Platinum put on it
//     when it made it.
//   * Events are read for the screen and returned. None is stored.
//   * Text that comes from Google (titles, places) is cut down and returned as
//     text. Nothing here hands it to a model.
//   * With MEET_LINKS=on, and only then, the event Platinum makes for a new
//     meeting may ask Google for a Meet (`meetRequest`, in the one shape
//     assertQuiet allows), when the firm meets on Google Meet or the
//     counselor pressed "Create Meet link". The link is returned to the
//     counselor's browser, which keeps it on the meeting. It is never logged
//     and never put in the event's text. Nothing here needs a permission
//     beyond calendar.events.owned.

import { randomBytes } from 'node:crypto'
import { CALENDAR_ID, CALENDAR_SCOPE, MADE_BY_KEY, SEND_UPDATES, assertQuiet, eventPayload, googleEvent, googleEventList, hasConference, meetOf, meetRequest, toCalendarEvent, wallEnd, type CalendarEvent, type CalendarRead, type GoogleEvent, type MeetAnswer } from '../../shared/calendar.js'
import type { Caller } from '../supabase.js'
import { google } from './config.js'
import { GoogleError, accessTokenFor, dropAccessToken } from './connection.js'
import { env } from '../env.js'

type SignedIn = Extract<Caller, { ok: true }>

export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3'
const EVENTS = `${CALENDAR_API}/calendars/${CALENDAR_ID}/events`

const unreachable = () => new GoogleError('google', 'Google Calendar could not be reached. Try again in a moment.', 502)

async function token(caller: SignedIn): Promise<string> {
  return accessTokenFor({ userId: caller.userId, firmId: caller.firmId }, CALENDAR_SCOPE)
}

/** One request to the Calendar API. A refused token is forgotten so the next call asks for a fresh one. */
async function call(caller: SignedIn, url: string, init: RequestInit = {}): Promise<Response> {
  const bearer = await token(caller)
  let res: Response
  try {
    res = await google.fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${bearer}` } })
  } catch {
    throw unreachable()
  }
  if (res.status === 401) {
    dropAccessToken(caller.userId)
    throw new GoogleError('reconnect', 'Google has ended this connection. Reconnect Google in Settings.', 409)
  }
  if (res.status === 403) throw new GoogleError('refused', 'Google did not allow that on this calendar.', 403)
  return res
}

/**
 * The one way this file changes the calendar. Silent, or it does not happen.
 * `conference`: the write asks for a Meet, or keeps the one the event has
 * (conferenceDataVersion=1); without it Google leaves any conference alone.
 */
async function write(caller: SignedIn, method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, conference = false): Promise<Response> {
  const url = `${EVENTS}${path}?sendUpdates=${SEND_UPDATES}${conference ? '&conferenceDataVersion=1' : ''}`
  assertQuiet(url, body)
  return call(caller, url, { method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
}

const dayBefore = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString()
}

/**
 * The counselor's events from `from` to `to` (both days included), as wall
 * clock times in the calendar's own time zone, which is how Google answers
 * when no other zone is asked for. Cancelled events are included, marked, so
 * a meeting tied to one can say so. Nothing is saved.
 */
export async function readCalendar(caller: SignedIn, range: { from: string; to: string }): Promise<CalendarRead> {
  if (range.to < range.from) throw new GoogleError('refused', 'That request was not understood.', 400)
  const events: CalendarEvent[] = []
  let timeZone = 'UTC'
  let pageToken: string | undefined
  // A day either side in UTC, so no zone is left out; the exact days are kept below.
  const query = { timeMin: dayBefore(range.from, -1), timeMax: dayBefore(range.to, 2), singleEvents: 'true', showDeleted: 'true', orderBy: 'startTime', maxResults: '250', fields: 'timeZone,nextPageToken,items(id,status,summary,location,updated,start,end,extendedProperties/private)' }
  for (let page = 0; page < 4; page++) {
    const res = await call(caller, `${EVENTS}?${new URLSearchParams({ ...query, ...(pageToken ? { pageToken } : {}) })}`)
    if (!res.ok) throw unreachable()
    const list = googleEventList.safeParse(await res.json().catch(() => undefined))
    if (!list.success) throw new GoogleError('google', 'Google Calendar gave an answer that could not be read.', 502)
    timeZone = list.data.timeZone
    for (const raw of list.data.items) {
      const parsed = googleEvent.safeParse(raw)
      const event = parsed.success ? toCalendarEvent(parsed.data) : undefined
      if (event && (event.cancelled || (event.date >= range.from && event.date <= range.to))) events.push(event)
    }
    pageToken = list.data.nextPageToken
    if (!pageToken) break
  }
  return { events, timeZone, readAt: new Date().toISOString() }
}

async function calendarZone(caller: SignedIn): Promise<string> {
  const res = await call(caller, `${EVENTS}?${new URLSearchParams({ maxResults: '1', fields: 'timeZone' })}`)
  const zone = res.ok ? googleEventList.pick({ timeZone: true }).safeParse(await res.json().catch(() => undefined)) : undefined
  if (!zone?.success) throw unreachable()
  return zone.data.timeZone
}

const EVENT_FIELDS = 'id,status,summary,location,updated,start,end,extendedProperties/private'
/** With MEET_LINKS=on an event is also read with its conference, so a change keeps it and its link can be read. */
const fieldsNow = () => (env.meetLinks() ? `${EVENT_FIELDS},hangoutLink,conferenceData` : EVENT_FIELDS)

/** The event with this id, or undefined when it is gone or was cancelled. */
async function eventNow(caller: SignedIn, id: string): Promise<GoogleEvent | undefined> {
  const res = await call(caller, `${EVENTS}/${encodeURIComponent(id)}?fields=${encodeURIComponent(fieldsNow())}`)
  if (res.status === 404 || res.status === 410) return undefined
  if (!res.ok) throw unreachable()
  const parsed = googleEvent.safeParse(await res.json().catch(() => undefined))
  return parsed.success && parsed.data.status !== 'cancelled' ? parsed.data : undefined
}

const madeFor = (event: GoogleEvent | undefined, meetingId: string) => event?.extendedProperties?.private?.[MADE_BY_KEY] === meetingId

/**
 * The event Platinum already made for this meeting, found by the mark it
 * carries. Asked only when the meeting itself does not point at a live event:
 * the id is saved by the browser after the event is made, so a second request
 * can arrive before it is there (Retry pressed again, or an answer that was
 * lost on the way back). It then brings that event up to date instead of
 * making another.
 */
async function eventMadeFor(caller: SignedIn, meetingId: string): Promise<GoogleEvent | undefined> {
  const query = { privateExtendedProperty: `${MADE_BY_KEY}=${meetingId}`, maxResults: '10', fields: `timeZone,items(${fieldsNow()})` }
  const res = await call(caller, `${EVENTS}?${new URLSearchParams(query)}`)
  if (!res.ok) throw unreachable()
  const list = googleEventList.safeParse(await res.json().catch(() => undefined))
  if (!list.success) throw new GoogleError('google', 'Google Calendar gave an answer that could not be read.', 502)
  for (const raw of list.data.items) {
    const parsed = googleEvent.safeParse(raw)
    // The mark is checked again here: the filter is Google's, the decision is ours.
    if (parsed.success && parsed.data.status !== 'cancelled' && madeFor(parsed.data, meetingId)) return parsed.data
  }
  return undefined
}

/** Where "back to the meeting in Platinum" points. No student name, no notes: an id in an address that needs a sign-in. */
function meetingLink(request: Request, studentId: string): string {
  const base = env.publicAppUrl() || new URL(request.url).origin.replace(/\/$/, '')
  return `${base}/app/meetings?student=${studentId}`
}

/** How long to wait before looking once more at a Meet Google is still making. Tests set it to 0. */
export const meetPause = { ms: 2000 }

/**
 * Whether this put should give the meeting a Meet: MEET_LINKS=on, the meeting
 * has no link yet, and either the counselor asked for one (`asked` true) or a
 * new event is being made for a firm that meets on Google Meet and the
 * counselor did not choose no Meet (`asked` false). A meeting that is only
 * being moved is never given a new one. Read as the caller, like the meeting.
 */
async function meetWanted(caller: SignedIn, meetingId: string, asked: boolean | undefined, making: boolean): Promise<boolean> {
  if (!env.meetLinks() || asked === false || (!asked && !making)) return false
  const own = await caller.client.from('meetings').select('video_link').eq('id', meetingId).eq('firm_id', caller.firmId).maybeSingle()
  if (own.error || !own.data || own.data.video_link) return false
  if (asked) return true
  const firm = await caller.client.from('firms').select('default_video_provider').eq('id', caller.firmId).maybeSingle()
  return !firm.error && firm.data?.default_video_provider === 'google_meet'
}

/** A Meet request's id: the meeting's, and a random part, so a request made again is a new one. */
const newRequestId = (meetingId: string) => `${meetingId}-${randomBytes(4).toString('hex')}`

/** The Meet on the event Google answered with. One still being made is looked at once more, about two seconds later. */
async function settleMeet(caller: SignedIn, event: GoogleEvent): Promise<MeetAnswer> {
  const first: MeetAnswer = meetOf(event) ?? { status: 'failed', reason: 'unreadable' }
  if (first.status !== 'pending') return first
  await new Promise((done) => setTimeout(done, meetPause.ms))
  try {
    const again = await eventNow(caller, event.id)
    return (again && meetOf(again)) ?? { status: 'pending' }
  } catch {
    // The event is saved; the browser asks once more later.
    return { status: 'pending' }
  }
}

/**
 * Makes the event for a meeting, or brings it up to date. The meeting and the
 * student's name are read with the caller's own sign-in, so a meeting in
 * another firm is simply not found. For an event that was made in Google and
 * tied to a meeting, only the time is changed: its title and text are the
 * counselor's.
 *
 * With MEET_LINKS=on: `meet` answers the Meet when one was wanted (made with
 * its link, still pending, or failed with a reason). Google refusing the Meet
 * never stops the event: it is written again without one. A change to an
 * event that has a conference passes conferenceDataVersion=1 and no
 * conferenceData, so the same link stays.
 */
export async function putEvent(caller: SignedIn, request: Request, meetingId: string, options: { meet?: boolean } = {}): Promise<{ eventId: string; sync: 'synced' | 'linked'; meet?: MeetAnswer }> {
  const found = await caller.client.from('meetings').select('id, student_id, title, date, time, duration_min, location, google_event_id').eq('id', meetingId).eq('firm_id', caller.firmId).maybeSingle()
  if (found.error) throw new Error(`reading the meeting failed: ${found.error.message}`)
  const meeting = found.data
  if (!meeting) throw new GoogleError('refused', 'That meeting was not found.', 404)
  const student = await caller.client.from('students').select('first_name, last_name').eq('id', meeting.student_id).eq('firm_id', caller.firmId).maybeSingle()
  if (student.error || !student.data) throw new GoogleError('refused', 'That meeting was not found.', 404)

  const zone = await calendarZone(caller)
  const payload = eventPayload({ id: meeting.id, title: meeting.title, date: meeting.date, time: meeting.time, durationMin: meeting.duration_min, location: meeting.location }, `${student.data.first_name} ${student.data.last_name}`.trim(), meetingLink(request, meeting.student_id), zone)

  const existing = (meeting.google_event_id ? await eventNow(caller, meeting.google_event_id) : undefined) ?? (await eventMadeFor(caller, meeting.id))
  // An event with a conference keeps it through every change (MEET_LINKS=on only; off, nothing here changes).
  const keep = env.meetLinks() && Boolean(existing && hasConference(existing))
  if (existing && !madeFor(existing, meeting.id)) {
    // Made in Google and tied to this meeting: move it, change nothing else.
    const end = wallEnd(meeting.date, meeting.time, meeting.duration_min)
    const res = await write(caller, 'PATCH', `/${encodeURIComponent(existing.id)}`, { start: { dateTime: `${meeting.date}T${meeting.time}:00`, timeZone: zone }, end: { dateTime: `${end.date}T${end.time}:00`, timeZone: zone } }, keep)
    if (!res.ok) throw unreachable()
    return { eventId: existing.id, sync: 'linked' }
  }
  const wanted = await meetWanted(caller, meeting.id, options.meet, !existing)
  const already = existing ? meetOf(existing) : undefined
  // A Meet already made, or being made, for this event is read, never asked for twice.
  const ask = wanted && (!already || already.status === 'failed')
  const method = existing ? 'PATCH' : 'POST'
  const path = existing ? `/${encodeURIComponent(existing.id)}` : ''
  let refused = false
  let res: Response | undefined
  if (ask) {
    try {
      res = await write(caller, method, path, { ...payload, conferenceData: meetRequest(newRequestId(meeting.id)) }, true)
    } catch (error) {
      if (!(error instanceof GoogleError) || error.code !== 'refused') throw error
    }
    // Google answered no to the request with the Meet in it, so nothing was made: the event is written without one.
    if (!res || (res.status >= 400 && res.status < 500)) {
      refused = true
      res = undefined
    }
  }
  res ??= await write(caller, method, path, payload, keep)
  if (!res.ok) throw unreachable()
  const saved = googleEvent.safeParse(await res.json().catch(() => undefined))
  if (!saved.success) throw new GoogleError('google', 'Google Calendar gave an answer that could not be read.', 502)
  const meet: MeetAnswer | undefined = refused ? { status: 'failed', reason: 'refused' } : wanted ? await settleMeet(caller, saved.data) : undefined
  return { eventId: saved.data.id, sync: 'synced', ...(meet ? { meet } : {}) }
}

/**
 * Removes the event Platinum made for a meeting that was cancelled here. An
 * event without Platinum's mark for that meeting is left exactly as it is:
 * Platinum never deletes what it did not create.
 */
export async function removeEvent(caller: SignedIn, input: { meetingId: string; eventId: string }): Promise<{ removed: boolean; reason?: 'gone' | 'not_ours' }> {
  const existing = await eventNow(caller, input.eventId)
  if (!existing) return { removed: false, reason: 'gone' }
  if (!madeFor(existing, input.meetingId)) return { removed: false, reason: 'not_ours' }
  const res = await write(caller, 'DELETE', `/${encodeURIComponent(existing.id)}`)
  if (!res.ok && res.status !== 404 && res.status !== 410) throw unreachable()
  return { removed: true }
}
