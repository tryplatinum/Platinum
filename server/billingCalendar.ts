// Hours suggested from the caller's own Google Calendar ("Suggest from Google
// Calendar" in Billing's Setup). POST /api/google billing_suggestions.
//
// Reads the last 14 days with the existing readCalendar, leaves out
// Platinum's own meetings, matches titles to the firm's students and parents
// by code (shared/calendarSuggest.ts), and hands the matches to
// suggest_calendar_entries() with the caller's own token, which makes one
// to_confirm entry per event for this counselor. The answer is only how many
// were made: no title, place or time of an event leaves the server, and
// nothing about an event is logged or stored beyond the entry itself (its
// note stays empty).
//
// Quiet by design: no Google on this server, no calendar connection, or the
// firm's switch off, and it makes nothing and answers 0.

import { CALENDAR_SCOPE } from '../shared/calendar.js'
import { DEFAULT_TIME_ZONE } from '../shared/consent.js'
import { SUGGEST_DAYS, suggestFromEvents, type SuggestStudent } from '../shared/calendarSuggest.js'
import { readCalendar } from './google/calendar.js'
import { GoogleError, googleAvailable, scopesOf } from './google/connection.js'
import type { Member } from './http.js'

type DbError = { code?: string; message?: string } | null
type Rows<T> = PromiseLike<{ data: T[] | null; error: DbError }>
interface Query<T> extends Rows<T> {
  eq(column: string, value: unknown): Query<T>
  gte(column: string, value: unknown): Query<T>
  not(column: string, operator: string, value: unknown): Query<T>
  maybeSingle(): PromiseLike<{ data: T | null; error: DbError }>
}
/** The caller's own client, for the billing table and function the generated types do not have yet. */
interface Untyped {
  from<T>(table: string): { select(columns: string): Query<T> }
  rpc(fn: 'suggest_calendar_entries', args: { p_events: unknown }): PromiseLike<{ data: unknown; error: DbError }>
}

const NONE = { made: 0 }

const dayBefore = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10)
}
const todayIn = (zone: string, now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/** Makes this counselor's suggestions. Answers how many entries were made. */
export async function suggestCalendarEntries(caller: Member, now: Date = new Date()): Promise<{ made: number }> {
  if (!googleAvailable()) return NONE
  const scopes = await scopesOf(caller)
  if (!scopes.includes(CALENDAR_SCOPE)) return NONE
  const db = caller.client as unknown as Untyped

  const settings = await db.from<{ from_calendar: boolean }>('billing_settings').select('from_calendar').eq('firm_id', caller.firmId).maybeSingle()
  // No row yet, or no table (the migration not pushed): nothing to do.
  if (settings.error || !settings.data?.from_calendar) return NONE
  const firm = await caller.client.from('firms').select('time_zone').eq('id', caller.firmId).maybeSingle()
  const firmZone = !firm.error && typeof firm.data?.time_zone === 'string' && firm.data.time_zone ? firm.data.time_zone : DEFAULT_TIME_ZONE

  // A day more on each side, for a calendar in another zone than the firm's; the matcher keeps the exact 14 days.
  const today = todayIn(firmZone, now)
  const from = dayBefore(today, SUGGEST_DAYS + 1)
  let read
  try {
    read = await readCalendar(caller, { from, to: dayBefore(today, -1) })
  } catch (error) {
    if (error instanceof GoogleError && error.code === 'not_connected') return NONE
    throw error
  }

  const [students, parents, meetings] = await Promise.all([
    db.from<{ id: string; first_name: string; last_name: string; local_name: string | null }>('students').select('id, first_name, last_name, local_name').eq('firm_id', caller.firmId).eq('archived', false),
    db.from<{ student_id: string; name: string; local_name: string | null }>('parents').select('student_id, name, local_name').eq('firm_id', caller.firmId),
    db.from<{ google_event_id: string | null }>('meetings').select('google_event_id').eq('firm_id', caller.firmId).gte('date', dayBefore(from, 1)).not('google_event_id', 'is', null),
  ])
  if (students.error || parents.error || meetings.error) throw new Error('reading the firm’s students for calendar suggestions failed')

  // Platinum's meetings: the events it made (marked) and the ones tied to a meeting.
  const ofMeetings = new Set((meetings.data ?? []).map((m) => m.google_event_id).filter((id): id is string => Boolean(id)))
  const people: SuggestStudent[] = (students.data ?? []).map((s) => ({
    id: s.id,
    firstName: s.first_name,
    lastName: s.last_name,
    localName: s.local_name,
    parents: (parents.data ?? []).filter((p) => p.student_id === s.id).map((p) => ({ name: p.name, localName: p.local_name })),
  }))
  const events = read.events.filter((e) => !ofMeetings.has(e.id))
  const found = suggestFromEvents(events, people, { calendarZone: read.timeZone, firmZone }, now)
  if (!found.length) return NONE

  const made = await db.rpc('suggest_calendar_entries', { p_events: found })
  if (made.error) throw new Error(`calendar suggestions were not saved (${made.error.code ?? 'no code'})`)
  return { made: typeof made.data === 'number' ? made.data : 0 }
}
