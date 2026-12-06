// Hours suggested from a counselor's own Google Calendar: which events of the
// last 14 days name a student or a parent, worked out by code on names. Used
// by the server (server/billingCalendar.ts) and the offline checks.
//
// An event's title is read here only to match a name. It is never part of the
// answer: a suggestion is an event id, a student, whether a parent was named,
// a day, a start time and minutes. Nothing here stores or logs anything.

/** How far back events are suggested, in days before the firm's today. */
export const SUGGEST_DAYS = 14
/** The most suggestions one call makes; the newest are kept. */
export const SUGGEST_MAX = 200
/** An event id the database takes: Google's letters, digits, "_" and "-", up to 200. */
export const EVENT_ID = /^[A-Za-z0-9_-]{1,200}$/

/** One event as readCalendar answers it: wall-clock day and time in the calendar's own zone. */
export interface SuggestEvent {
  id: string
  title: string
  date: string
  /** Absent for an all-day event. */
  time?: string
  durationMin?: number
  cancelled?: boolean
  /** Set when Platinum made the event for one of its meetings. */
  madeFor?: string
}

/** A student of the firm and their parents: ids and names only. */
export interface SuggestStudent {
  id: string
  firstName: string
  lastName: string
  localName?: string | null
  parents: { name: string; localName?: string | null }[]
}

/** What becomes one to_confirm entry. No title, no place, nothing else about the event. */
export interface CalendarSuggestion {
  eventId: string
  studentId: string
  /** True when a parent was named and no student: the "Family call or email" service. */
  parent: boolean
  /** The day and start time in the firm's time zone. */
  date: string
  startTime: string
  minutes: number
}

/** Letters and digits only, lower case, single spaces. */
const words = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Scripts written without spaces between words, where a name is found inside the text. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * Whether a title (already through `words`) names this person. A name in a
 * spaced script needs at least two words and is matched as whole words, so a
 * first name alone never matches; a name in Chinese (or another unspaced
 * script) is matched inside the title, two characters at least.
 */
function names(title: string, name: string | null | undefined): boolean {
  const n = words(name ?? '')
  if (!n) return false
  if (UNSPACED.test(n)) {
    const compact = n.replaceAll(' ', '')
    return compact.length >= 2 && title.replaceAll(' ', '').includes(compact)
  }
  return n.includes(' ') && ` ${title} `.includes(` ${n} `)
}

/**
 * The student an event is about: a student named by full name (or local name)
 * wins; otherwise a parent named (by name or local name) gives their student,
 * with `parent` true. Two different students named, or parents of two
 * different students and no student, is no one.
 */
export function studentFor(title: string, students: SuggestStudent[]): { studentId: string; parent: boolean } | undefined {
  const text = words(title)
  if (!text) return undefined
  const named = new Set(students.filter((s) => names(text, `${s.firstName} ${s.lastName}`) || names(text, s.localName)).map((s) => s.id))
  if (named.size === 1) return { studentId: [...named][0], parent: false }
  if (named.size > 1) return undefined
  const theirs = new Set(students.filter((s) => s.parents.some((p) => names(text, p.name) || names(text, p.localName))).map((s) => s.id))
  return theirs.size === 1 ? { studentId: [...theirs][0], parent: true } : undefined
}

// ── Time ────────────────────────────────────────────────────────────────────

const validZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The wall clock in `zone` at the instant `ms`. */
function wallAt(zone: string, ms: number): { date: string; time: string; asUtc: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  )
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const time = `${parts.hour}:${parts.minute}`
  return { date, time, asUtc: Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) }
}

/** The instant a wall-clock day and time in `zone` names (the earlier one when the clocks go back). */
function instantOf(date: string, time: string, zone: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, h, min)
  let at = wall - (wallAt(zone, wall).asUtc - wall)
  at = wall - (wallAt(zone, at).asUtc - at)
  return at
}

const dayBefore = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10)
}

/**
 * The suggestions among `events`: timed, not cancelled, not made by Platinum,
 * ended by `now`, at most 24 hours long, starting within the last 14 days of
 * the firm's calendar, and naming exactly one student (or one student's
 * parent). Lengths under 5 minutes count as 5. `calendarZone` is the zone the
 * events' wall-clock times are in; `firmZone` the firm's own. The newest 200.
 */
export function suggestFromEvents(events: SuggestEvent[], students: SuggestStudent[], zones: { calendarZone: string; firmZone: string }, now: Date = new Date()): CalendarSuggestion[] {
  if (!validZone(zones.firmZone)) return []
  const calendarZone = validZone(zones.calendarZone) ? zones.calendarZone : zones.firmZone
  const today = wallAt(zones.firmZone, now.getTime()).date
  const earliest = dayBefore(today, SUGGEST_DAYS)
  const seen = new Set<string>()
  const found: CalendarSuggestion[] = []
  for (const event of events) {
    if (event.cancelled || event.madeFor || !event.time || seen.has(event.id) || !EVENT_ID.test(event.id)) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(event.time)) continue
    const length = event.durationMin
    if (length === undefined || !Number.isInteger(length) || length <= 0 || length > 1440) continue
    const starts = instantOf(event.date, event.time, calendarZone)
    if (starts + length * 60_000 > now.getTime()) continue
    const wall = wallAt(zones.firmZone, starts)
    if (wall.date < earliest || wall.date > today) continue
    const who = studentFor(event.title, students)
    if (!who) continue
    seen.add(event.id)
    found.push({ eventId: event.id, studentId: who.studentId, parent: who.parent, date: wall.date, startTime: wall.time, minutes: Math.max(5, length) })
  }
  return found.sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime)).slice(0, SUGGEST_MAX)
}
