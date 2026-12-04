// Offline checks that the screens' work grows with the size of a firm, not
// with its square (item 4.5). Run on the large invented firm in
// preview.large.ts: 300 students, 3,000 tasks, 1,500 meetings, 5,000 messages.
//
// Each check counts how many times a function reads the rows of a list, by
// wrapping the list so every read of a row is counted. A function that looks
// rows up once per student reads the list hundreds of times over; one that
// groups them first reads it about once. Counts, not timings, so a busy
// machine cannot make a check fail.

import { buildLarge, LARGE } from '../preview.large'
import type { AppData } from '../src/types'
import { readFileSync } from 'node:fs'
import { allPendingApprovals, lastReminder, summarizeAll } from '../src/lib/derive'
import { followUps } from '../src/lib/today'
import { inboxContents, inboxGroups, inboxSize } from '../src/lib/inbox'
import { conversations } from '../src/lib/conversations'
import { reminderQueue } from '../src/lib/reminders'
import { formatDate, formatDateLong } from '../src/lib/dates'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}

const LISTS = ['tasks', 'meetings', 'colleges', 'outbox', 'documents', 'reports', 'students', 'activity'] as const
type Counted = (typeof LISTS)[number]

/** A copy of the firm whose big lists count every read of a row. */
function counted(data: AppData): { data: AppData; reads: Record<Counted, number>; reset: () => void } {
  const reads = Object.fromEntries(LISTS.map((k) => [k, 0])) as Record<Counted, number>
  const out = { ...data } as AppData
  for (const key of LISTS) {
    const list = data[key] as unknown as object[]
    ;(out as unknown as Record<string, unknown>)[key] = new Proxy(list, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) reads[key]++
        return Reflect.get(target, prop, receiver)
      },
    })
  }
  return { data: out, reads, reset: () => LISTS.forEach((k) => (reads[k] = 0)) }
}

const large = buildLarge('2026-12-04')
check('the large firm has the sizes it says', large.students.length === LARGE.students && large.tasks.length === LARGE.tasks && large.meetings.length === LARGE.meetings && large.outbox.length === LARGE.messages, { students: large.students.length, tasks: large.tasks.length, meetings: large.meetings.length, messages: large.outbox.length })
check('…and only invented addresses', large.students.every((s) => !s.email || s.email.endsWith('@example.com')) && large.students.every((s) => s.parents.every((p) => !p.email || p.email.endsWith('@example.com'))))
check('…and the same firm every time', JSON.stringify(buildLarge('2026-12-04').students.map((s) => s.id + s.firstName)) === JSON.stringify(large.students.map((s) => s.id + s.firstName)))

/** At most `times` reads of each row of a list, for the whole call. */
const within = (reads: number, length: number, times: number) => reads <= length * times

// The roster, Today and the student page all summarize every student.
{
  const c = counted(large)
  summarizeAll(c.data)
  check('summarizing every student reads each task a few times, not once per student', within(c.reads.tasks, large.tasks.length, 6), c.reads)
  check('…each meeting a few times', within(c.reads.meetings, large.meetings.length, 6), c.reads.meetings)
  check('…each college a few times', within(c.reads.colleges, large.colleges.length, 6), c.reads.colleges)
}

// The Inbox, Messages and the reminder queue look rows up by id: once per list, not once per row.
{
  const c = counted(large)
  const queue = reminderQueue(c.data)
  check('the reminder queue reads each student, task and message a few times', within(c.reads.students, large.students.length, 4) && within(c.reads.tasks, large.tasks.length, 4) && within(c.reads.outbox, large.outbox.length, 6), c.reads)
  c.reset()
  allPendingApprovals(c.data, queue)
  check('every waiting draft, with the reminders, reads each task a few times, not once per reminder', within(c.reads.tasks, large.tasks.length, 4) && within(c.reads.students, large.students.length, 4), c.reads)
  c.reset()
  inboxGroups(c.data, inboxContents(c.data))
  check('the Inbox reads each student a few times, not once per row', within(c.reads.students, large.students.length, 6) && within(c.reads.tasks, large.tasks.length, 4), c.reads)
  c.reset()
  conversations(c.data)
  check('Messages reads each student, report and task a few times, not once per message', within(c.reads.students, large.students.length, 8) && within(c.reads.reports, large.reports.length, 4) && within(c.reads.tasks, large.tasks.length, 4) && within(c.reads.outbox, large.outbox.length, 8), c.reads)
}

// Today's follow-ups say when each student was last reminded: one pass over the log, not one a student.
{
  const c = counted(large)
  const all = summarizeAll(large)
  c.reset()
  followUps(c.data, all)
  check('Today’s follow-ups read the message log about once', within(c.reads.outbox, large.outbox.length, 2), c.reads.outbox)
  const newest = new Map<string, string>()
  for (const m of large.outbox) {
    for (const t of large.tasks) if (!newest.has(t.id) && (m.taskId === t.id || m.dedupeKey?.includes(`:${t.id}:`))) newest.set(t.id, m.sentAt)
  }
  check('…and find the same last reminder for every task as a search of the log would', large.tasks.every((t) => lastReminder(large, t.id) === newest.get(t.id)))
}

// The Inbox is drawn in steps, so a firm with over a thousand drafts paints its first rows at once.
{
  const inbox = readFileSync(new URL('../src/screens/counselor/Approvals.tsx', import.meta.url), 'utf8')
  const growing = readFileSync(new URL('../src/components/useGrowing.ts', import.meta.url), 'utf8')
  check('the Inbox draws its rows and groups in steps, always including the open one', /useGrowing\(flat \? rows\.length : groups\.length, openAt\)/.test(inbox) && /rows\.slice\(0, drawn\)/.test(inbox) && /groups\.slice\(0, drawn\)/.test(inbox))
  check('…and every row is drawn in the end', /Math\.min\(total, need \+ STEP_ROWS\)/.test(growing) && /if \(need >= total\) return/.test(growing))
  check('the large firm’s Inbox has more rows than one step, so the steps are used', inboxSize(inboxContents(large)) > 60, inboxSize(inboxContents(large)))
}

// Dates: thousands are written on a large firm's screens. Each used to make a new formatter.
{
  const days = ['2026-12-04', '2025-01-31', '2027-02-28', '2026-03-08', '2026-11-01', '2024-02-29']
  const same = days.every((iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    const date = new Date(y!, m! - 1, d!)
    const thisYear = date.getFullYear() === new Date().getFullYear()
    return (
      formatDate(iso) === date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(thisYear ? {} : { year: 'numeric' }) }) &&
      formatDateLong(iso) === date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    )
  })
  check('a date reads exactly as before', same)
  const source = readFileSync(new URL('../src/lib/dates.ts', import.meta.url), 'utf8')
  check('…and is written with formatters made once, not one per date', !/toLocaleDateString/.test(source) && /new Intl\.DateTimeFormat/.test(source))
}

console.log(failed === 0 ? `\nAll ${count} size checks passed.` : `\n${failed} of ${count} size checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
