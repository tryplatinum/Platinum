// Offline checks for hours suggested from Google Calendar: the matcher in
// shared/calendarSuggest.ts on a table of cases, suggest_calendar_entries() in
// the whole migration chain (PGlite), and POST /api/google billing_suggestions
// against an invented calendar and the in-memory Supabase stand-in. No keys,
// no network: any request to a real address fails the run.
//
//   node --import tsx scripts/test-billing-calendar.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { CALENDAR_SCOPE } from '../shared/calendar'
import { SUGGEST_MAX, studentFor, suggestFromEvents, type SuggestEvent, type SuggestStudent } from '../shared/calendarSuggest'
import { DRIVE_SCOPE } from '../shared/google'
import { chain, type Db } from './pgliteChain'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase'

let failed = 0
let count = 0
const out = (line: string) => process.stdout.write(`${line}\n`)
function check(name: string, pass: boolean, detail?: unknown): void {
  count++
  if (!pass) failed++
  out(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== undefined ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
}

const dayOf = (zone: string, at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
const plusDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// ── 1. The matcher ──────────────────────────────────────────────────────────
// Invented people only.

const PEOPLE: SuggestStudent[] = [
  { id: 's-daniel-kim', firstName: 'Daniel', lastName: 'Kim', localName: '金丹宁', parents: [{ name: 'Grace Kim' }] },
  { id: 's-mia-lin', firstName: 'Mia', lastName: 'Lin', parents: [{ name: 'Chen Shu-fen', localName: '陳淑芬' }, { name: 'Lin Wei-ming' }] },
  { id: 's-daniel-park', firstName: 'Daniel', lastName: 'Park', parents: [{ name: 'Robert Park' }] },
]
{
  const who = (title: string) => studentFor(title, PEOPLE)
  const is = (title: string, studentId: string, parent: boolean) => {
    const found = who(title)
    check(`“${title}” is ${parent ? 'a parent of ' : ''}${studentId}`, found?.studentId === studentId && found.parent === parent, found)
  }
  const none = (title: string, why: string) => check(`“${title}” is no one (${why})`, who(title) === undefined, who(title))
  is('Essay check-in with Daniel Kim', 's-daniel-kim', false)
  is('call w/ grace kim', 's-daniel-kim', true)
  is('  DANIEL   kim  — essays', 's-daniel-kim', false)
  is('Kim, Daniel? no: Daniel-Kim review', 's-daniel-kim', false)
  is('Call Chen Shu fen about the list', 's-mia-lin', true)
  is('和陳淑芬通話', 's-mia-lin', true)
  is('金丹宁 文书', 's-daniel-kim', false)
  is('Daniel Kim with Grace Kim', 's-daniel-kim', false)
  is('Mia Lin, then Robert Park', 's-mia-lin', false)
  is('Lin Wei-ming and Chen Shu-fen', 's-mia-lin', true)
  none('Daniel essay check-in', 'a first name alone')
  none('Mia', 'a first name alone')
  none('Daniel Kimball', 'whole words only')
  none('Daniel Kim and Mia Lin group session', 'two students')
  none('Daniel Kim / Daniel Park', 'two students')
  none('Grace Kim and Robert Park', 'parents of two students')
  none('Dentist', 'no name')
  none('', 'no title')
}

{
  const now = new Date('2026-12-06T20:00:00Z') // Dec 6, 12:00 in Los Angeles
  const LA = { calendarZone: 'America/Los_Angeles', firmZone: 'America/Los_Angeles' }
  const ev = (id: string, date: string, time: string | undefined, durationMin: number | undefined, title = 'Essay review with Daniel Kim', more: Partial<SuggestEvent> = {}): SuggestEvent => ({ id, title, date, time, durationMin, ...more })
  const run = (events: SuggestEvent[], zones = LA) => suggestFromEvents(events, PEOPLE, zones, now)
  const ids = (events: SuggestEvent[], zones = LA) => run(events, zones).map((s) => s.eventId)

  const one = run([ev('e1', '2026-12-05', '10:00', 60)])
  check('an ended event naming a student is one suggestion: event, student, day, start, minutes', JSON.stringify(one) === JSON.stringify([{ eventId: 'e1', studentId: 's-daniel-kim', parent: false, date: '2026-12-05', startTime: '10:00', minutes: 60 }]), one)
  check('…and nothing of its title', !/essay|review/i.test(JSON.stringify(one)))
  check('a parent named: the “Family call or email” kind', run([ev('e2', '2026-12-05', '15:30', 30, 'Call with Grace Kim')])[0]?.parent === true)
  check('an all-day event is skipped', ids([ev('e3', '2026-12-04', undefined, undefined)]).length === 0)
  check('a cancelled event is skipped', ids([ev('e4', '2026-12-04', '10:00', 30, undefined, { cancelled: true })]).length === 0)
  check('an event Platinum made for a meeting is skipped', ids([ev('e5', '2026-12-04', '10:00', 30, undefined, { madeFor: randomUUID() })]).length === 0)
  check('an event still to come is skipped', ids([ev('e6', '2026-12-06', '13:00', 30), ev('e6b', '2026-12-09', '10:00', 30)]).length === 0)
  check('an event under way (not yet ended) is skipped', ids([ev('e7', '2026-12-06', '11:45', 30)]).length === 0)
  check('an event that ended just now is suggested', ids([ev('e8', '2026-12-06', '11:00', 60)]).join() === 'e8')
  check('longer than 24 hours is skipped; exactly 24 hours is kept', ids([ev('e9', '2026-11-30', '09:00', 1500), ev('e10', '2026-12-03', '09:00', 1440)]).join() === 'e10')
  check('under 5 minutes counts as 5; no length at all is skipped', JSON.stringify(run([ev('e11', '2026-12-05', '09:00', 3), ev('e12', '2026-12-05', '10:00', 0), ev('e12b', '2026-12-05', '11:00', undefined)]).map((s) => [s.eventId, s.minutes])) === '[["e11",5]]')
  check('14 days back is the last day; 15 days back is skipped', ids([ev('e13', '2026-11-22', '09:00', 30), ev('e14', '2026-11-21', '23:00', 30)]).join() === 'e13')
  check('an event naming no one, or two students, is skipped', ids([ev('e15', '2026-12-05', '09:00', 30, 'Dentist'), ev('e16', '2026-12-05', '10:00', 30, 'Daniel Kim and Mia Lin')]).length === 0)
  check('an id the database would refuse is skipped', ids([ev('bad id!', '2026-12-05', '09:00', 30), ev('x'.repeat(201), '2026-12-05', '10:00', 30)]).length === 0)
  check('the same event twice is one suggestion', ids([ev('e17', '2026-12-05', '09:00', 30), ev('e17', '2026-12-05', '09:00', 30)]).join() === 'e17')

  // Time zones: the day and time are the firm's, whatever zone the calendar is in.
  const east = run([ev('tz1', '2026-12-06', '01:30', 30)], { calendarZone: 'America/New_York', firmZone: 'America/Los_Angeles' })[0]
  check('a calendar in New York, a firm in Los Angeles: 1:30 AM Dec 6 is 10:30 PM Dec 5 for the firm', east?.date === '2026-12-05' && east.startTime === '22:30', east)
  const west = suggestFromEvents([ev('tz2', '2026-12-05', '22:30', 30)], PEOPLE, { calendarZone: 'America/Los_Angeles', firmZone: 'America/New_York' }, new Date('2026-12-06T20:00:00Z'))[0]
  check('…and the other way: 10:30 PM Dec 5 in Los Angeles is 1:30 AM Dec 6 in New York', west?.date === '2026-12-06' && west.startTime === '01:30', west)
  const edge = suggestFromEvents([ev('tz3', '2026-11-22', '23:30', 30)], PEOPLE, { calendarZone: 'America/Los_Angeles', firmZone: 'America/New_York' }, new Date('2026-12-06T20:00:00Z'))
  check('the 14 days are counted on the firm’s calendar (Nov 22 11:30 PM in Los Angeles is Nov 23 in New York, inside)', edge[0]?.date === '2026-11-23', edge)
  // 2026-11-01 is the day the clocks go back in Los Angeles: 1:30 AM happens twice.
  const dst = suggestFromEvents([ev('tz4', '2026-11-01', '01:30', 60)], PEOPLE, LA, new Date('2026-11-02T20:00:00Z'))
  check('across the clocks going back, an event keeps its wall-clock day and time', dst.length === 1 && dst[0].date === '2026-11-01' && dst[0].startTime === '01:30' && dst[0].minutes === 60, dst)

  const many = Array.from({ length: 250 }, (_, i) => ev(`m${i}`, plusDays('2026-11-25', i % 10), `${String(8 + Math.floor(i / 10) % 12).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`, 15))
  const capped = run(many)
  check(`at most ${SUGGEST_MAX}, the newest`, capped.length === SUGGEST_MAX && capped.every((s, i) => i === 0 || `${capped[i - 1].date}${capped[i - 1].startTime}` >= `${s.date}${s.startTime}`))
}

// ── 2. The database: suggest_calendar_entries ───────────────────────────────

type Answer = { ok: true; value: unknown } | { ok: false; code?: string; message: string }
const { db } = await chain()
async function as(who: string, sql: string, params: unknown[] = []): Promise<Answer> {
  try {
    return await db.transaction(async (tx: Db) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'anon' || who === 'service' ? '' : who])
      await tx.exec(`set local role ${who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`)
      return { ok: true as const, value: (await tx.query<{ v: unknown }>(sql, params)).rows[0]?.v }
    })
  } catch (error) {
    const e = error as { code?: string; message?: string }
    return { ok: false, code: e.code, message: e.message ?? String(error) }
  }
}
async function must(who: string, sql: string, params: unknown[] = []): Promise<unknown> {
  const a = await as(who, sql, params)
  if (!a.ok) throw new Error(`${sql.slice(0, 80)}: ${a.code} ${a.message}`)
  return a.value
}
async function person(): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, `${id.slice(0, 8)}@people.example`])
  return id
}
async function firmWith(name: string) {
  const owner = await person()
  const counselor = await person()
  const id = (await must(owner, 'select public.create_firm($1, $2) v', [name, 'Avery Stone'])) as string
  await must('service', `insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [id, counselor])
  const student = randomUUID()
  await must('service', `insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Daniel', 'Kim', 2027)`, [student, id])
  return { id, owner, counselor, student }
}
{
  const A = await firmWith('Alder Test Counseling')
  const B = await firmWith('Birch Test Counseling')
  const today = dayOf('America/Los_Angeles', new Date())
  const yesterday = plusDays(today, -1)
  const event = (eventId: string, more: Record<string, unknown> = {}) => ({ eventId, studentId: A.student, parent: false, date: yesterday, startTime: '10:00', minutes: 45, ...more })
  const suggest = (who: string, events: unknown) => as(who, 'select public.suggest_calendar_entries($1::jsonb) v', [JSON.stringify(events)])
  const entries = async (eventId: string) => (await db.query<Record<string, unknown>>(`select e.*, s.key from public.time_entries e join public.billing_services s on s.id = e.service_id where e.calendar_event_id = $1 order by e.created_at`, [eventId])).rows

  const first = await suggest(A.counselor, [event('evt-1'), event('evt-2', { parent: true, minutes: 30, startTime: '15:30' })])
  check('db: two events make two to_confirm entries', first.ok && first.value === 2, first)
  const [e1] = await entries('evt-1')
  const [e2] = await entries('evt-2')
  check('db: the entry is the caller’s, source calendar, to_confirm, for the event’s day, time and minutes', e1?.counselor_id === A.counselor && e1.source === 'calendar' && e1.state === 'to_confirm' && String(e1.date instanceof Date ? e1.date.toISOString().slice(0, 10) : e1.date) === yesterday && e1.start_time === '10:00' && e1.minutes === 45, e1)
  check('db: the entry’s note is empty', e1?.note === '' && e2?.note === '')
  check('db: a student named is “Meeting”; a parent named is “Family call or email”', e1?.key === 'meeting' && e2?.key === 'family')
  const again = await suggest(A.counselor, [event('evt-1'), event('evt-2', { parent: true })])
  check('db: the same events again make nothing', again.ok && again.value === 0 && (await entries('evt-1')).length === 1 && (await entries('evt-2')).length === 1, again)
  const owner = await suggest(A.owner, [event('evt-1')])
  check('db: another counselor’s calendar may have the same event: one entry each', owner.ok && owner.value === 1 && (await entries('evt-1')).length === 2)

  await must(A.counselor, 'select public.skip_time_entry($1) v', [e1.id])
  const afterSkip = await suggest(A.counselor, [event('evt-1')])
  const kept = (await entries('evt-1')).filter((r) => r.counselor_id === A.counselor)
  check('db: a skipped one never comes back', afterSkip.ok && afterSkip.value === 0 && kept.length === 1 && kept[0].state === 'skipped', kept)

  await must('service', `insert into public.meetings (id, firm_id, student_id, title, date, time, duration_min, status, google_event_id) values ($1, $2, $3, 'Essay check-in', $4, '09:00', 45, 'scheduled', 'evt-meeting')`, [randomUUID(), A.id, A.student, yesterday])
  const meeting = await suggest(A.counselor, [event('evt-meeting')])
  check('db: a Platinum meeting’s own event is never suggested', meeting.ok && meeting.value === 0 && (await entries('evt-meeting')).length === 0, meeting)

  const other = await suggest(A.counselor, [event('evt-3'), event('evt-4', { studentId: B.student })])
  check('db: another firm’s student is refused, and nothing of the call is made', !other.ok && other.code === '42501' && (await entries('evt-3')).length === 0, other)
  const refusedAll = await Promise.all([
    suggest(A.counselor, [event('evt-5', { date: plusDays(today, 1) })]),
    suggest(A.counselor, [event('evt-5', { date: plusDays(today, -15) })]),
    suggest(A.counselor, [event('evt-5', { minutes: 4 })]),
    suggest(A.counselor, [event('evt-5', { minutes: 1441 })]),
    suggest(A.counselor, [event('evt-5', { eventId: 'x'.repeat(201) })]),
    suggest(A.counselor, [event('evt-5', { eventId: 'not an id' })]),
    suggest(A.counselor, [event('evt-5', { date: '2026-02-30' })]),
    suggest(A.counselor, [event('evt-5', { startTime: '25:00' })]),
    suggest(A.counselor, [event('evt-5', { parent: 'yes' })]),
    suggest(A.counselor, Array.from({ length: 201 }, (_, i) => event(`evt-many-${i}`))),
    suggest(A.counselor, { not: 'a list' }),
  ])
  check('db: a day to come, over 14 days back, under 5 or over 1440 minutes, a bad id, day, time or flag, over 200 events: refused', refusedAll.every((r) => !r.ok && r.code === '22023'), refusedAll.map((r) => (r.ok ? 'ran' : r.code)))
  check('db: …and none of them made anything', (await entries('evt-5')).length === 0 && (await entries('evt-many-0')).length === 0)
  check('db: 14 days back is still taken', (await suggest(A.counselor, [event('evt-6', { date: plusDays(today, -14) })])).ok)

  await must('service', 'update public.billing_settings set from_calendar = false where firm_id = $1', [A.id])
  const off = await suggest(A.counselor, [event('evt-7')])
  check('db: with “Suggest from Google Calendar” off, nothing is made', off.ok && off.value === 0 && (await entries('evt-7')).length === 0, off)
  await must('service', 'update public.billing_settings set from_calendar = true where firm_id = $1', [A.id])

  const stranger = await person()
  const anon = await suggest('anon', [event('evt-8')])
  const noFirm = await suggest(stranger, [event('evt-8')])
  check('db: not signed in, or in no firm: refused', !anon.ok && !noFirm.ok && (await entries('evt-8')).length === 0)
  const overview = (await must(A.counselor, 'select public.billing_overview() v')) as { entries: { calendarEventId?: string; source: string; note: string }[] }
  check('db: the counselor’s overview shows the suggestion as a calendar entry with no note', overview.entries.some((e) => e.calendarEventId === 'evt-2' && e.source === 'calendar' && e.note === ''))
}
await db.close()

// ── 3. The route: POST /api/google billing_suggestions ──────────────────────

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.GOOGLE_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
process.env.PUBLIC_APP_URL = 'https://app.example'
delete process.env.GOOGLE_FAKE
delete process.env.GOOGLE_FAKE_STATE
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY

const fake = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
// Everything the server logs in this part, to look for an event's title.
const logged: string[] = []
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  console[method] = (...args: unknown[]) => {
    logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
  }
}

const { google } = await import('../server/google/config.js')
const { fakeGoogle } = await import('../server/google/fakeDrive.js')
const { forgetAccessTokens } = await import('../server/google/connection.js')
const { encryptToken } = await import('../server/google/secrets.js')
const route = await import('../api/google.js')

const FIRM = '11111111-1111-4111-8111-111111111111'
const ME = '22222222-2222-4222-8222-222222222222'
const STUDENT = '44444444-4444-4444-8444-444444444444'
const OTHER_STUDENT = '44444444-4444-4444-8444-444444444445'
const MEETING = '77777777-7777-4777-8777-000000000001'
fake.table('firms').push({ id: FIRM, name: 'Alder Test Counseling', time_zone: 'America/Los_Angeles' })
fake.table('firm_members').push({ id: 'm1', firm_id: FIRM, user_id: ME, role: 'counselor', display_name: 'Dana Whitlock', created_at: '2026-09-01T00:00:00.000Z' })
fake.users.set('my-token', ME)
fake.people.set(ME, { email: 'dana@alder.example', confirmed: true })
fake.table('students').push({ id: STUDENT, firm_id: FIRM, first_name: 'Daniel', last_name: 'Kim', local_name: null, archived: false }, { id: OTHER_STUDENT, firm_id: FIRM, first_name: 'Mia', last_name: 'Lin', local_name: null, archived: false })
fake.table('parents').push({ id: randomUUID(), firm_id: FIRM, student_id: OTHER_STUDENT, name: 'Chen Shu-fen', local_name: '陳淑芬' })
const settings = { firm_id: FIRM, from_calendar: true }
fake.table('billing_settings').push(settings)

const today = dayOf('America/Los_Angeles', new Date())
const yesterday = plusDays(today, -1)
fake.table('meetings').push({ id: MEETING, firm_id: FIRM, student_id: STUDENT, title: 'Essay check-in', date: yesterday, time: '09:00', duration_min: 45, google_event_id: 'evt-linked' })

// The invented calendar: titles that must never leave the server.
const SECRET_TITLE = 'Essay worries with Daniel Kim'
const g = (id: string, summary: string, day: string, start: string, end: string, more: Record<string, unknown> = {}) => ({ id, status: 'confirmed', summary, start: { dateTime: `${day}T${start}:00-08:00` }, end: { dateTime: `${day}T${end}:00-08:00` }, ...more })
const CALENDAR = [
  g('evt-student', SECRET_TITLE, yesterday, '10:00', '10:45'),
  g('evt-parent', 'Call with Chen Shu-fen re: deposit', yesterday, '15:30', '16:00'),
  g('evt-made', 'Daniel Kim: Essay check-in', yesterday, '09:00', '09:45', { extendedProperties: { private: { platinumMeeting: MEETING } } }),
  g('evt-linked', 'Portfolio review with Daniel Kim', yesterday, '11:00', '11:30'),
  g('evt-nobody', 'Dentist', yesterday, '12:00', '12:30'),
]
let calendarReads = 0
google.fetch = (url, init) => {
  if (url.includes('/calendar/v3/')) {
    calendarReads++
    return Promise.resolve(new Response(JSON.stringify({ timeZone: 'America/Los_Angeles', items: CALENDAR }), { status: 200, headers: { 'content-type': 'application/json' } }))
  }
  return fakeGoogle(url, init)
}

const sent: unknown[] = []
fake.rpc('suggest_calendar_entries', (args) => {
  sent.push(args.p_events)
  return Array.isArray(args.p_events) ? args.p_events.length : 0
})
const connect = (scopes: string[] | undefined) => {
  const rows = fake.table('google_connections')
  rows.length = 0
  if (scopes) rows.push({ user_id: ME, firm_id: FIRM, google_address: 'dana.counselor@example.com', scopes, refresh_token_encrypted: encryptToken('fake-refresh-token', ME, process.env.GOOGLE_TOKEN_KEY!), connected_at: new Date().toISOString(), last_error: null })
  forgetAccessTokens()
}
let n = 0
async function ask(body: Record<string, unknown> = { action: 'billing_suggestions' }) {
  const response = await route.POST(new Request('http://localhost/api/google', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer my-token', 'x-forwarded-for': `10.9.0.${n++}` }, body: JSON.stringify(body) }))
  const text = await response.text()
  return { status: response.status, text, body: JSON.parse(text) as { ok: boolean; data?: { made?: number } } }
}

{
  connect(undefined)
  const none = await ask()
  check('route: a counselor with no Google connection gets 0, not an error, and nothing is read', none.status === 200 && none.body.data?.made === 0 && calendarReads === 0 && sent.length === 0, none.text)
  connect([DRIVE_SCOPE])
  const driveOnly = await ask()
  check('route: Google connected without the calendar: 0', driveOnly.status === 200 && driveOnly.body.data?.made === 0 && calendarReads === 0, driveOnly.text)

  connect([DRIVE_SCOPE, CALENDAR_SCOPE])
  settings.from_calendar = false
  const off = await ask()
  check('route: the firm’s switch off: 0, and the calendar is not read', off.status === 200 && off.body.data?.made === 0 && calendarReads === 0 && sent.length === 0, off.text)
  settings.from_calendar = true

  const made = await ask()
  const events = (sent[0] ?? []) as { eventId: string; studentId: string; parent: boolean }[]
  check('route: answers only how many were made', made.status === 200 && JSON.stringify(made.body.data) === JSON.stringify({ made: 2 }), made.text)
  check('route: the student’s event and the parent’s event are handed to the database', JSON.stringify(events.map((e) => [e.eventId, e.studentId, e.parent]).sort()) === JSON.stringify([['evt-parent', OTHER_STUDENT, true], ['evt-student', STUDENT, false]]), events)
  check('route: an event Platinum made, or one tied to a meeting, is never suggested', !events.some((e) => e.eventId === 'evt-made' || e.eventId === 'evt-linked'))
  check('route: what goes to the database is ids, a day, a time and minutes; no title', events.every((e) => JSON.stringify(Object.keys(e).sort()) === '["date","eventId","minutes","parent","startTime","studentId"]') && !/worries|deposit|Dentist|Essay/.test(JSON.stringify(sent)))
  check('route: the answer carries no title', !/worries|deposit|Dentist|Essay|Daniel|Shu-fen/.test(made.text))
  check('route: no title is logged', !logged.some((line) => /worries|deposit|Dentist|Shu-fen|Daniel Kim/.test(line)), logged)

  const extra = await ask({ action: 'billing_suggestions', from: '2026-01-01' })
  check('route: a body with anything else in it is refused', extra.status === 400, extra.text)
  const noToken = await route.POST(new Request('http://localhost/api/google', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.1.1' }, body: JSON.stringify({ action: 'billing_suggestions' }) }))
  check('route: not signed in is refused', noToken.status === 401)

  // Google refusing the read: an error for the browser to ignore, never a title.
  google.fetch = (url, init) => (url.includes('/calendar/v3/') ? Promise.resolve(new Response('{}', { status: 500 })) : fakeGoogle(url, init))
  const down = await ask()
  check('route: Google not answering is a quiet error, with nothing of an event in it', down.status >= 400 && down.body.ok === false && !/worries|deposit/.test(down.text), down.text)
}

out(`\n${count - failed} of ${count} passed`)
if (failed) process.exit(1)
