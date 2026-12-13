// Offline checks for billing: the sums of shared/billing.ts on hand-built
// cases, the database giving the same answers (the whole migration chain in
// PGlite), nothing counted or billed twice, the invoice rules, who reads what,
// the parent's page, the preview's stand-in, and the source rules (no money
// near a prompt, a log line or a transport). No keys, no network.
//
//   node --import tsx scripts/test-billing.ts      (part of npm run test:notes)
//
// One line per group, every failing check under it, and a final count.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  addDays,
  amount,
  BillingOverview,
  DEFAULT_SETTINGS,
  dueFor,
  dueNow,
  effect,
  extraMinutes,
  flagsFor,
  flagText,
  invoiceStatus,
  isLow,
  minutesLeft,
  periodOf,
  planOf,
  rateFor,
  roundTo,
  stepMinutes,
  twinOf,
  usedOn,
  type BillingContext,
  type BillingService,
  type BillingSettings,
  type Invoice,
  type InvoiceLine,
  ParentInvoicePage,
  type StudentPlan,
  type TimeEntry,
} from '../shared/billing'
import { previewBillingBackend, previewInvoicePage } from '../preview.billing'
import { buildSeed } from '../src/data/seed'
import type { Meeting } from '../src/types'
import { chain, type Db } from './pgliteChain'

const ROOT = resolve(import.meta.dirname, '..')
const started = Date.now()

// ── Counting ────────────────────────────────────────────────────────────────

interface Group {
  name: string
  count: number
  failures: string[]
}
const groups: Group[] = []
let current: Group | undefined

function finish(): void {
  if (!current) return
  const g = current
  console.log(`${g.failures.length ? 'FAIL' : 'PASS'}  ${g.name}: ${g.count - g.failures.length} of ${g.count} checks`)
  current = undefined
}
function group(name: string): void {
  finish()
  current = { name, count: 0, failures: [] }
  groups.push(current)
}
const show = (detail: unknown) => (typeof detail === 'string' ? detail : JSON.stringify(detail))
function ok(name: string, pass: boolean, detail?: unknown): void {
  if (!current) group('Checks')
  const g = current as Group
  g.count++
  if (pass) return
  g.failures.push(name)
  console.log(`  FAIL  ${name}${detail !== undefined ? `  (${show(detail)})` : ''}`)
}
/** Deep equality, with what was found and what was wanted when they differ. */
function eq(name: string, actual: unknown, wanted: unknown): void {
  const pass = isDeepStrictEqual(actual, wanted)
  ok(name, pass, pass ? undefined : { actual, wanted })
}

// ── Building records for the sums ───────────────────────────────────────────

const TODAY = '2026-12-06'
const SERVICES: BillingService[] = [
  { id: 'meeting', name: 'Meeting', billable: true, order: 0, archived: false, key: 'meeting' },
  { id: 'essay', name: 'Essay review', billable: true, order: 1, archived: false },
  { id: 'list', name: 'College list research', billable: true, order: 2, archived: false },
  { id: 'family', name: 'Family call or email', billable: true, order: 3, archived: false, key: 'family' },
  { id: 'admin', name: 'Admin', billable: false, order: 4, archived: false },
]
const E = (id: string, p: Partial<TimeEntry> = {}): TimeEntry => ({
  id,
  studentId: 's1',
  counselorId: 'c1',
  serviceId: 'meeting',
  date: '2026-12-01',
  minutes: 60,
  note: '',
  source: 'manual',
  state: 'confirmed',
  billable: true,
  flags: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...p,
})
const P = (p: Partial<StudentPlan> = {}): StudentPlan => ({ id: 'p1', studentId: 's1', kind: 'hourly', name: 'Hourly', periodStart: '2026-08-18', active: true, ...p })
const ctx = (p: Partial<BillingContext> = {}): BillingContext => ({ today: TODAY, settings: DEFAULT_SETTINGS, services: SERVICES, entries: [], plans: [], ...p })
const settings = (p: Partial<BillingSettings>): BillingSettings => ({ ...DEFAULT_SETTINGS, ...p })
const invoiceOf = (p: Partial<Invoice>): Invoice => ({ id: 'i1', studentId: 's1', payerName: '', about: '', status: 'sent', lines: [], payments: [], createdAt: '', updatedAt: '', ...p })

// ── 1. The sums, pure ───────────────────────────────────────────────────────

group('1. The sums, pure')
{
  // Rate order: a frozen rate, then the service, then the student's plan, then the counselor. 0 counts as none.
  const rates = { byCounselor: { c1: 22000, c2: 16000 }, byService: { family: 12000, list: 0 } }
  const plans = [P({ id: 'pA', studentId: 's1', rateCents: 18500 }), P({ id: 'pB', studentId: 's3' }), P({ id: 'pC', studentId: 's4', rateCents: 0 })]
  const c = ctx({ rates, plans })
  eq('rate: the service’s rate comes before the plan’s', rateFor(E('r1', { serviceId: 'family' }), c), 12000)
  eq('rate: the plan’s rate comes before the counselor’s', rateFor(E('r2'), c), 18500)
  eq('rate: a service rate of 0 falls through to the plan', rateFor(E('r3', { serviceId: 'list' }), c), 18500)
  eq('rate: a plan with no rate falls through to the counselor', rateFor(E('r4', { studentId: 's3' }), c), 22000)
  eq('rate: a plan rate of 0 falls through to the counselor', rateFor(E('r5', { studentId: 's4', counselorId: 'c2' }), c), 16000)
  eq('rate: no plan, no service rate: the counselor’s', rateFor(E('r6', { studentId: 'nobody', counselorId: 'c2' }), c), 16000)
  eq('rate: none anywhere is 0', rateFor(E('r7', { studentId: 'nobody', counselorId: 'c9' }), c), 0)
  eq('rate: a frozen rate comes first, before even the service', rateFor(E('r8', { serviceId: 'family', rateCents: 9900 }), c), 9900)
  eq('rate: a frozen rate of 0 falls through', rateFor(E('r9', { serviceId: 'family', rateCents: 0 }), c), 12000)
  eq('rate: a counselor’s context (no rates, no plan prices) is 0', rateFor(E('r10'), ctx({ plans: [P()] })), 0)

  // Rounding: once, to whole cents.
  eq('amount: 45 min at $185 is 13875 cents (the prototype)', amount(E('a1', { minutes: 45 }), c), 13875)
  eq('amount: 25 min at $120 is 5000 cents', amount(E('a2', { minutes: 25, serviceId: 'family' }), c), 5000)
  eq('amount: 40 min at $200 rounds down once to 13333', amount(E('a3', { minutes: 40, rateCents: 20000 }), c), 13333)
  eq('amount: 20 min at $185 rounds up once to 6167', amount(E('a4', { minutes: 20 }), c), 6167)
  eq('amount: 50 min at $185 is 15417 (rate × minutes / 60, rounded once)', amount(E('a5', { minutes: 50 }), c), 15417)
  eq('amount: the minutes given replace the entry’s', amount(E('a6', { minutes: 90 }), c, 30), 9250)
  eq('roundTo: 52 to the nearest 15 is 45', roundTo(52, 15), 45)
  eq('roundTo: 53 to the nearest 15 is 60', roundTo(53, 15), 60)
  eq('roundTo: 8 to the nearest 5 is 10', roundTo(8, 5), 10)
  eq('roundTo: never under 5 (2 by 1, 3 by 15, 7 by 15)', [roundTo(2, 1), roundTo(3, 15), roundTo(7, 15)], [5, 5, 5])
  eq('roundTo: 1-minute steps keep the minutes', roundTo(37, 1), 37)
  eq('stepMinutes: up and down by the step', [stepMinutes(45, 15, 1), stepMinutes(45, 15, -1), stepMinutes(30, 5, -1)], [60, 30, 25])
  eq('stepMinutes: never under 5', [stepMinutes(10, 15, -1), stepMinutes(5, 5, -1), stepMinutes(5, 1, -1)], [5, 5, 5])

  // Balances.
  const pkg = P({ id: 'pk', kind: 'hours_package', includedMinutes: 600, periodStart: '2026-09-01' })
  const pkgEntries = [
    E('b0', { date: '2026-08-31', minutes: 120 }),
    E('b1', { date: '2026-09-10', minutes: 200 }),
    E('b2', { date: '2026-10-05', minutes: 100, state: 'invoiced' }),
    E('b3', { date: '2026-11-20', minutes: 60, state: 'to_confirm' }),
    E('b4', { date: '2026-11-21', minutes: 30, state: 'skipped' }),
    E('b5', { date: '2026-11-22', minutes: 45, billable: false }),
    E('b6', { date: '2026-11-23', minutes: 90, studentId: 's2' }),
    E('b7', { date: '2027-01-10', minutes: 30 }),
  ]
  eq('periodOf: a package without expiry runs from its start', periodOf(pkg, TODAY), { from: '2026-09-01' })
  eq('usedOn: a package counts confirmed and invoiced billable minutes of its student from its start (not to_confirm, skipped, unbillable, another student, before the start)', usedOn(pkg, pkgEntries, TODAY), 330)
  eq('minutesLeft: a package’s minutes less the used ones', minutesLeft(pkg, pkgEntries, TODAY), 270)
  const pkgExp = { ...pkg, expiresOn: '2026-12-31' }
  eq('periodOf: a package with expiry runs from its start to its last day', periodOf(pkgExp, TODAY), { from: '2026-09-01', to: '2026-12-31' })
  eq('usedOn: a package with expiry leaves out what comes after', usedOn(pkgExp, pkgEntries, TODAY), 300)
  eq('minutesLeft: below zero when over', minutesLeft({ ...pkg, includedMinutes: 300 }, pkgEntries, TODAY), -30)
  const hourly = P({ periodStart: '2026-09-09' })
  eq('periodOf: an hourly plan runs from its start', periodOf(hourly, TODAY), { from: '2026-09-09' })
  eq('periodOf: a fixed plan runs from its start', periodOf(P({ kind: 'fixed', periodStart: '2026-02-02' }), TODAY), { from: '2026-02-02' })
  eq('minutesLeft: undefined for hourly and fixed plans', [minutesLeft(hourly, pkgEntries, TODAY), minutesLeft(P({ kind: 'fixed' }), pkgEntries, TODAY)], [undefined, undefined])
  const ret = P({ id: 'rt', kind: 'retainer', includedMinutes: 240, periodStart: '2026-06-01' })
  const retEntries = [E('c1', { date: '2026-11-30', minutes: 300 }), E('c2', { date: '2026-12-01', minutes: 60 }), E('c3', { date: '2026-12-31', minutes: 30 }), E('c4', { date: '2027-01-01', minutes: 45 })]
  eq('periodOf: a retainer is the calendar month of today', periodOf(ret, TODAY), { from: '2026-12-01', to: '2026-12-31' })
  eq('periodOf: a retainer in February of a leap year', periodOf(ret, '2028-02-10'), { from: '2028-02-01', to: '2028-02-29' })
  eq('periodOf: a retainer that starts mid-month counts from its start', periodOf({ ...ret, periodStart: '2026-12-04' }, TODAY), { from: '2026-12-04', to: '2026-12-31' })
  eq('usedOn: a retainer counts only this month', usedOn(ret, retEntries, TODAY), 90)
  eq('minutesLeft: a retainer’s minutes this month', minutesLeft(ret, retEntries, TODAY), 150)
  eq('usedOn: next month the retainer starts again', usedOn(ret, retEntries, '2027-01-15'), 45)

  // Low hours, at each of the three levels.
  const p600 = P({ kind: 'hours_package', includedMinutes: 600 })
  eq('isLow 2h: 120 left is low, 121 is not', [isLow(p600, 120, settings({ lowLevel: '2h' })), isLow(p600, 121, settings({ lowLevel: '2h' }))], [true, false])
  eq('isLow 3h: 180 left is low, 181 is not', [isLow(p600, 180, settings({ lowLevel: '3h' })), isLow(p600, 181, settings({ lowLevel: '3h' }))], [true, false])
  eq('isLow 20%: a fifth of 600 (120) is low, 121 is not', [isLow(p600, 120, settings({ lowLevel: '20pct' })), isLow(p600, 121, settings({ lowLevel: '20pct' }))], [true, false])
  eq('isLow: 0 left is low; over (below 0) is not', [isLow(p600, 0, DEFAULT_SETTINGS), isLow(p600, -1, DEFAULT_SETTINGS)], [true, false])
  eq('isLow: only a package (a retainer or hourly plan is never low)', [isLow(ret, 30, DEFAULT_SETTINGS), isLow(hourly, 30, DEFAULT_SETTINGS)], [false, false])

  // Extra hours: the entry that crosses the line and the ones after, in order of date, start time (none last), createdAt, id.
  const small = P({ id: 'sm', kind: 'hours_package', includedMinutes: 120, periodStart: '2026-09-01' })
  const xs = [
    E('x1', { date: '2026-11-03', minutes: 90 }),
    E('x2', { date: '2026-11-04', minutes: 60, startTime: '16:00' }),
    E('x3', { date: '2026-11-04', minutes: 45 }),
    E('x4', { date: '2026-11-04', minutes: 15, startTime: '09:00' }),
    E('x5', { date: '2026-11-05', minutes: 30, state: 'to_confirm' }),
    E('x6', { date: '2026-11-06', minutes: 20, state: 'invoiced' }),
  ]
  eq('extraMinutes: inside the package is 0', [extraMinutes(xs[0], small, xs, TODAY), extraMinutes(xs[3], small, xs, TODAY)], [0, 0])
  eq('extraMinutes: the entry that crosses the line bills only its part past it (45 of 60)', extraMinutes(xs[1], small, xs, TODAY), 45)
  eq('extraMinutes: an entry after the line is all extra; no start time comes last in its day', extraMinutes(xs[2], small, xs, TODAY), 45)
  eq('extraMinutes: a to_confirm entry is 0; an invoiced one counts', [extraMinutes(xs[4], small, xs, TODAY), extraMinutes(xs[5], small, xs, TODAY)], [0, 20])
  const tie = P({ id: 'tie', kind: 'hours_package', includedMinutes: 60, periodStart: '2026-09-01' })
  const byCreated = [E('y2', { date: '2026-11-10', minutes: 45, createdAt: '2026-11-10T09:00:00.000Z' }), E('y1', { date: '2026-11-10', minutes: 45, createdAt: '2026-11-10T10:00:00.000Z' })]
  eq('extraMinutes: the same day with no start time goes by createdAt', [extraMinutes(byCreated[0], tie, byCreated, TODAY), extraMinutes(byCreated[1], tie, byCreated, TODAY)], [0, 30])
  const byId = [E('z2', { date: '2026-11-10', minutes: 45 }), E('z1', { date: '2026-11-10', minutes: 45 })]
  eq('extraMinutes: then by id', [extraMinutes(byId[1], tie, byId, TODAY), extraMinutes(byId[0], tie, byId, TODAY)], [0, 30])
  const expiring = { ...small, expiresOn: '2026-11-04' }
  eq('extraMinutes: an entry after a package’s expiry is not extra', extraMinutes(E('x7', { date: '2026-11-05', minutes: 200 }), expiring, [...xs, E('x7', { date: '2026-11-05', minutes: 200 })], TODAY), 0)
  const r120 = P({ id: 'r120', kind: 'retainer', includedMinutes: 120, periodStart: '2026-06-01' })
  const rs = [E('m1', { date: '2026-10-10', minutes: 100 }), E('m2', { date: '2026-10-20', minutes: 50 }), E('m3', { date: '2026-11-05', minutes: 100 }), E('m4', { date: '2026-12-02', minutes: 130 })]
  eq('extraMinutes: a retainer by the entry’s own month (October’s 150 of 120)', extraMinutes(rs[1], r120, rs, TODAY), 30)
  eq('extraMinutes: November starts again; December’s own', [extraMinutes(rs[2], r120, rs, TODAY), extraMinutes(rs[3], r120, rs, TODAY)], [0, 10])
  eq('extraMinutes: a retainer’s first month counts from its start', extraMinutes(rs[1], { ...r120, periodStart: '2026-10-15' }, rs, TODAY), 0)
  eq('extraMinutes: 0 for hourly and fixed plans', [extraMinutes(xs[2], P(), xs, TODAY), extraMinutes(xs[2], P({ kind: 'fixed' }), xs, TODAY)], [0, 0])

  // What confirming does, word for word.
  const kevinPlan = P({ id: 'kv', kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, priceCents: 380000, rateCents: 20000 })
  const kevinUsed = [E('k1', { date: '2026-09-01', minutes: 945 }), E('k2', { date: '2026-12-01', minutes: 60, serviceId: 'essay' })]
  const kevinWaiting = E('k3', { date: '2026-12-05', minutes: 45, state: 'to_confirm', startTime: '10:00' })
  const kc = ctx({ plans: [kevinPlan], entries: [...kevinUsed, kevinWaiting] })
  eq('Kevin (the prototype): 1200 included, 1005 used', [kevinPlan.includedMinutes, usedOn(kevinPlan, kc.entries, TODAY), minutesLeft(kevinPlan, kc.entries, TODAY)], [1200, 1005, 195])
  eq('effect: Kevin’s waiting 45 minutes: “2.5 h left after”, low', effect(kevinWaiting, kc, true), { text: '2.5 h left after', tone: 'warn' })
  eq('effect: the same words without amounts', effect(kevinWaiting, kc, false), { text: '2.5 h left after', tone: 'warn' })
  eq('effect: not billable: “Not billed”', effect(E('f1', { billable: false }), kc, true), { text: 'Not billed' })
  eq('effect: no plan: “No plan yet”, warn', effect(E('f2', { studentId: 'nobody' }), kc, true), { text: 'No plan yet', tone: 'warn' })
  eq('effect: fixed: “Tracked, not billed”', effect(E('f3'), ctx({ plans: [P({ kind: 'fixed' })] }), true), { text: 'Tracked, not billed' })
  const hc = ctx({ plans: [P({ rateCents: 18500 })], rates: { byCounselor: {}, byService: {} } })
  eq('effect: hourly with amounts: “$138.75 at $185/h”', effect(E('f4', { minutes: 45, state: 'to_confirm' }), hc, true), { text: '$138.75 at $185/h' })
  eq('effect: hourly, a whole amount: “$185 at $185/h”', effect(E('f5', { minutes: 60 }), hc, true), { text: '$185 at $185/h' })
  eq('effect: hourly without amounts: “Billed hourly”', effect(E('f6', { minutes: 45 }), hc, false), { text: 'Billed hourly' })
  const roomy = ctx({ plans: [kevinPlan], entries: [E('g1', { minutes: 600 })] })
  eq('effect: a confirmed entry with room: “10.0 h left”, no tone', effect(roomy.entries[0], roomy, true), { text: '10.0 h left' })
  const overC = ctx({ plans: [kevinPlan], entries: [...kevinUsed, { ...kevinWaiting, minutes: 240 }] })
  eq('effect: over the package: “0.75 h over the package”, bad', effect(overC.entries[2], overC, true), { text: '0.75 h over the package', tone: 'bad' })
  const zeroC = ctx({ plans: [kevinPlan], entries: [...kevinUsed, { ...kevinWaiting, minutes: 195 }] })
  eq('effect: exactly used up: “0.0 h left after”, low', effect(zeroC.entries[2], zeroC, true), { text: '0.0 h left after', tone: 'warn' })
  const rc = ctx({ plans: [ret], entries: retEntries })
  eq('effect: a retainer, waiting: “2.0 h left this month after”, never warn', effect(E('h1', { date: '2026-12-03', minutes: 30, state: 'to_confirm' }), rc, true), { text: '2.0 h left this month after' })
  eq('effect: a retainer, confirmed: “2.5 h left this month”', effect(retEntries[1], rc, true), { text: '2.5 h left this month' })
  eq('effect: over the month: “0.5 h over the month”, bad', effect(E('h2', { date: '2026-12-03', minutes: 180, state: 'to_confirm' }), rc, true), { text: '0.5 h over the month', tone: 'bad' })
  eq('effect: “1.0 h left” on a low package is warn even when confirmed', effect(E('h3', { minutes: 1140 }), ctx({ plans: [kevinPlan], entries: [E('h3', { minutes: 1140 })] }), true), { text: '1.0 h left', tone: 'warn' })

  // Flags.
  const late = { kind: 'late_notes' as const, bookedMin: 30, afterStartMin: 45 }
  const a = E('o1', { date: '2026-12-02', startTime: '16:00', minutes: 60, state: 'to_confirm', flags: [late, { kind: 'late_notes', bookedMin: 1, afterStartMin: 1 }] })
  const b = E('o2', { date: '2026-12-02', startTime: '16:30', minutes: 30, studentId: 's2' })
  const touching = E('o3', { date: '2026-12-02', startTime: '17:00', minutes: 30, studentId: 's3' })
  const sameStudent = E('o4', { date: '2026-12-03', startTime: '10:00', minutes: 60 })
  const sameStudent2 = E('o5', { date: '2026-12-03', startTime: '10:30', minutes: 30 })
  const otherCounselor = E('o6', { date: '2026-12-03', startTime: '10:15', minutes: 30, counselorId: 'c2', studentId: 's4' })
  const fc = ctx({ entries: [a, b, touching, sameStudent, sameStudent2, otherCounselor] })
  eq('flagsFor: a stored late_notes once, and an overlap with another student', flagsFor(a, fc), [late, { kind: 'overlap', withStudentId: 's2' }])
  eq('flagsFor: entries that only touch do not overlap', flagsFor(touching, fc), [])
  eq('flagsFor: an overlap with the same student names no one', flagsFor(sameStudent, fc), [{ kind: 'overlap' }])
  eq('flagsFor: another counselor’s entry is no overlap', flagsFor(otherCounselor, fc), [])
  eq('flagsFor: a skipped entry is no overlap', flagsFor(a, ctx({ entries: [a, { ...b, state: 'skipped' }] })), [late])
  eq('flagsFor: logged time (no start) never overlaps', flagsFor(E('o7', { date: '2026-12-02', minutes: 600 }), fc), [])
  const moved = E('o8', { flags: [{ kind: 'meeting_changed', what: 'moved' }] })
  eq('flagsFor: a stored meeting_changed is kept', flagsFor(moved, ctx()), [{ kind: 'meeting_changed', what: 'moved' }])
  const chloePlan = P({ id: 'ch', studentId: 's5', kind: 'hours_package', includedMinutes: 600 })
  const chloe = [E('q1', { studentId: 's5', date: '2026-10-01', minutes: 600 }), E('q2', { studentId: 's5', date: '2026-12-02', minutes: 30 })]
  eq('flagsFor: a confirmed entry past the package (Chloe): over_package 30 of 600', flagsFor(chloe[1], ctx({ plans: [chloePlan], entries: chloe })), [{ kind: 'over_package', overMin: 30, includedMin: 600 }])
  eq('flagsFor: a waiting entry that would take it past', flagsFor({ ...kevinWaiting, minutes: 240 }, overC), [{ kind: 'over_package', overMin: 45, includedMin: 1200 }])
  eq('flagsFor: an invoiced entry and one inside the package carry no over_package', [flagsFor({ ...chloe[1], state: 'invoiced' }, ctx({ plans: [chloePlan], entries: [chloe[0], { ...chloe[1], state: 'invoiced' }] })), flagsFor(chloe[0], ctx({ plans: [chloePlan], entries: chloe }))], [[], []])
  eq('flagsFor: no over_package on a retainer', flagsFor(E('h2', { date: '2026-12-03', minutes: 180, state: 'to_confirm' }), rc), [])
  eq('flagText: late notes', flagText(late), 'Booked for 30 min. Notes were logged 45 min after the start.')
  eq('flagText: late notes past an hour', flagText({ kind: 'late_notes', bookedMin: 60, afterStartMin: 90 }), 'Booked for 1 h. Notes were logged 1 h 30 min after the start.')
  eq('flagText: over the package', flagText({ kind: 'over_package', overMin: 30, includedMin: 600 }), 'Past the 10 hours in the package by 30 min.')
  eq('flagText: overlap', flagText({ kind: 'overlap', withStudentId: 's2' }), 'Overlaps another entry of yours that day.')
  eq('flagText: moved', flagText({ kind: 'meeting_changed', what: 'moved' }), 'The meeting was moved after this was confirmed.')
  eq('flagText: cancelled', flagText({ kind: 'meeting_changed', what: 'cancelled' }), 'The meeting was cancelled after this was confirmed.')

  // Twins.
  const tw = [E('t1', { studentId: 's2', serviceId: 'essay', date: '2026-12-02' }), E('t2', { studentId: 's2', serviceId: 'meeting', date: '2026-12-02', state: 'skipped' })]
  eq('twinOf: the same student, service and day', twinOf({ studentId: 's2', serviceId: 'essay', date: '2026-12-02' }, tw)?.id, 't1')
  eq('twinOf: a skipped entry is no twin; another day is none', [twinOf({ studentId: 's2', serviceId: 'meeting', date: '2026-12-02' }, tw), twinOf({ studentId: 's2', serviceId: 'essay', date: '2026-12-03' }, tw)], [undefined, undefined])

  // Invoice status, every branch.
  const st = (p: Partial<Parameters<typeof invoiceStatus>[0]>, today = TODAY) => invoiceStatus({ stored: 'approved', outbox: 'sent', dueOn: '2026-12-20', totalCents: 1000, paidCents: 0, ...p }, today)
  eq('invoiceStatus: void, whatever else', st({ stored: 'void', paidCents: 1000 }), 'void')
  eq('invoiceStatus: a stored draft', st({ stored: 'draft', outbox: undefined }), 'draft')
  eq('invoiceStatus: approved, its message undone: a draft again', [st({ outbox: 'cancelled' }), st({ outbox: 'cancelled', paidCents: 1000 })], ['draft', 'draft'])
  eq('invoiceStatus: its message failed, nothing paid: failed (“Not sent”), never a draft, never overdue', [st({ outbox: 'failed' }), st({ outbox: 'failed', dueOn: '2026-12-01' })], ['failed', 'failed'])
  eq('invoiceStatus: payments win over a failed send: paid in full is paid, some paid is part paid (past due too)', [st({ outbox: 'failed', paidCents: 1000 }), st({ outbox: 'failed', paidCents: 400 }), st({ outbox: 'failed', paidCents: 400, dueOn: '2026-12-01' })], ['paid', 'part_paid', 'part_paid'])
  eq('invoiceStatus: paid in full is paid, even while its message waits', [st({ paidCents: 1000 }), st({ paidCents: 1000, outbox: 'queued' })], ['paid', 'paid'])
  eq('invoiceStatus: waiting in the outbox: sending', [st({ outbox: undefined }), st({ outbox: 'queued' }), st({ outbox: 'sending' })], ['sending', 'sending', 'sending'])
  eq('invoiceStatus: sent', st({}), 'sent')
  eq('invoiceStatus: part paid', st({ paidCents: 400 }), 'part_paid')
  eq('invoiceStatus: past due with money owing: overdue (part paid too)', [st({ dueOn: '2026-12-05' }), st({ dueOn: '2026-12-05', paidCents: 400 })], ['overdue', 'overdue'])
  eq('invoiceStatus: due today is not overdue yet', st({ dueOn: TODAY }), 'sent')
  eq('invoiceStatus: a total of 0 is never paid', st({ totalCents: 0 }), 'sent')

  // What is due.
  const sophiaPlan = P({ id: 'ps', studentId: 'sS', rateCents: 18500, periodStart: '2026-09-09' })
  const nov = [
    E('e13', { studentId: 'sS', date: '2026-11-24', minutes: 60, startTime: '16:00' }),
    E('e14', { studentId: 'sS', date: '2026-11-19', minutes: 90, serviceId: 'list' }),
    E('e15', { studentId: 'sS', date: '2026-11-10', minutes: 60, startTime: '16:00' }),
    E('e8', { studentId: 'sS', date: '2026-11-30', minutes: 45, state: 'to_confirm' }),
    E('e9', { studentId: 'sS', date: '2026-11-30', minutes: 45, billable: false }),
    E('e3', { studentId: 'sS', date: '2026-12-03', minutes: 45 }),
    E('e0', { studentId: 'sS', date: '2026-09-01', minutes: 45 }),
  ]
  const sc = ctx({ plans: [sophiaPlan], entries: nov, rates: { byCounselor: {}, byService: {} } })
  eq("dueFor: Sophia’s November hours (the prototype’s lines)", dueFor(sophiaPlan, sc), [
    {
      key: 'hours:2026-11',
      planId: 'ps',
      studentId: 'sS',
      about: 'November hours',
      sub: 'Hourly · 3 confirmed entries in November · 3.5 h',
      entryIds: ['e15', 'e14', 'e13'],
      lines: [
        { label: 'Meeting, Nov 10', detail: '1.0 h at $185', cents: 18500, entryId: 'e15' },
        { label: 'College list research, Nov 19', detail: '1.5 h at $185', cents: 27750, entryId: 'e14' },
        { label: 'Meeting, Nov 24', detail: '1.0 h at $185', cents: 18500, entryId: 'e13' },
      ],
      totalCents: 64750,
      dueOn: '2026-12-20',
    },
  ])
  const two = dueFor(sophiaPlan, { ...sc, entries: [...nov, E('e16', { studentId: 'sS', date: '2026-10-30', minutes: 60 })] })
  eq('dueFor: hourly across two months: “Hours through November”', [two[0]?.about, two[0]?.sub, two[0]?.key], ['Hours through November', 'Hourly · 4 confirmed entries through November · 4.5 h', 'hours:2026-11'])
  eq('dueFor: one entry is “1 confirmed entry”', dueFor(sophiaPlan, { ...sc, entries: [nov[0]] })[0]?.sub, 'Hourly · 1 confirmed entry in November · 1.0 h')
  eq('dueFor: a taken key is left out', dueFor(sophiaPlan, { ...sc, invoices: [invoiceOf({ planId: 'ps', dueKey: 'hours:2026-11', status: 'paid' })] }), [])
  eq('dueFor: a void invoice does not take its key', dueFor(sophiaPlan, { ...sc, invoices: [invoiceOf({ planId: 'ps', dueKey: 'hours:2026-11', status: 'void' })] }).map((d) => d.key), ['hours:2026-11'])
  eq('dueFor: another plan’s invoice does not take it', dueFor(sophiaPlan, { ...sc, invoices: [invoiceOf({ planId: 'other', dueKey: 'hours:2026-11' })] }).map((d) => d.key), ['hours:2026-11'])
  eq('dueFor: a total of 0 is left out (no rate anywhere)', dueFor(P({ id: 'p0', studentId: 'sS', periodStart: '2026-09-09' }), { ...sc, plans: [P({ id: 'p0', studentId: 'sS', periodStart: '2026-09-09' })] }), [])
  eq('dueFor: a counselor’s context (no rates, no prices) has nothing due', dueFor(P({ studentId: 'sS' }), ctx({ entries: nov })), [])

  // Hours worked under one plan are never billed by another: a plan counts hours only from its kindSince.
  {
    const was = P({ id: 'ks', studentId: 'sS', rateCents: 18500, periodStart: '2026-09-09' })
    const keys = (plan: StudentPlan, c: BillingContext) => dueFor(plan, c).map((d) => [d.key, d.entryIds])
    eq('kindSince: a package changed to hourly today, same start: none of the hours before the change are due', keys({ ...was, kindSince: TODAY }, { ...sc, plans: [{ ...was, kindSince: TODAY }] }), [])
    eq('kindSince: changed on Nov 15: only the hours from that day on are due', keys({ ...was, kindSince: '2026-11-15' }, sc), [['hours:2026-11', ['e14', 'e13']]])
    eq('kindSince: on or before the start changes nothing', [keys({ ...was, kindSince: '2026-09-09' }, sc), keys({ ...was, kindSince: '2026-01-01' }, sc)], [keys(was, sc), keys(was, sc)])
    const pkg2 = P({ id: 'kp', kind: 'hours_package', includedMinutes: 600, periodStart: '2026-09-01', priceCents: 195000, rateCents: 20000 })
    const pkgE2 = [E('k1', { date: '2026-10-01', minutes: 500 }), E('k2', { date: '2026-11-10', minutes: 200, state: 'invoiced' }), E('k3', { date: '2026-11-20', minutes: 120 })]
    const left = (plan: StudentPlan) => [minutesLeft(plan, pkgE2, TODAY), periodOf(plan, TODAY).from]
    eq('kindSince: a package’s balance counts only from it (an hourly plan changed to a package on Nov 15)', [left(pkg2), left({ ...pkg2, kindSince: '2026-11-15' })], [[-220, '2026-09-01'], [480, '2026-11-15']])
    eq('kindSince: …and its extra hours too', [keys(pkg2, ctx({ plans: [pkg2], entries: pkgE2 })), keys({ ...pkg2, kindSince: '2026-11-15' }, ctx({ plans: [pkg2], entries: pkgE2 }))], [[['package', []], ['extra:2026-11', ['k3']]], [['package', []]]])
    const rt2 = P({ id: 'kr', kind: 'retainer', includedMinutes: 60, priceCents: 50000, periodStart: '2026-06-01', rateCents: 20000 })
    const rtE2 = [E('q1', { date: '2026-11-05', minutes: 60 }), E('q2', { date: '2026-11-20', minutes: 90 })]
    eq('kindSince: a retainer’s month starts no earlier than it', [extraMinutes(rtE2[1], rt2, rtE2, TODAY), extraMinutes(rtE2[1], { ...rt2, kindSince: '2026-11-15' }, rtE2, TODAY)], [90, 30])
  }

  const pk = P({ id: 'pk1', kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, priceCents: 380000, rateCents: 20000 })
  const pkE = [E('n1', { minutes: 1150, date: '2026-09-01' }), E('n2', { minutes: 90, date: '2026-11-10', serviceId: 'essay' }), E('n3', { minutes: 30, date: '2026-11-20', serviceId: 'family' }), E('n4', { minutes: 30, date: '2026-12-02' })]
  const pkC = ctx({ plans: [pk], entries: pkE, rates: { byCounselor: {}, byService: { family: 12000 } } })
  const pkDue = dueFor(pk, pkC)
  eq('dueFor: a package: its price, then extra hours through last month', pkDue.map((d) => d.key), ['package', 'extra:2026-11'])
  eq('dueFor: the package item', pkDue[0], { key: 'package', planId: 'pk1', studentId: 's1', about: '20-hour senior package', sub: 'Prepaid hours · paid up front', entryIds: [], lines: [{ label: '20-hour senior package', cents: 380000 }], totalCents: 380000, dueOn: '2026-12-20' })
  eq('dueFor: the extra item: the crossing entry’s part, then a later one at its own rate', [pkDue[1]?.about, pkDue[1]?.sub, pkDue[1]?.lines, pkDue[1]?.totalCents], [
    'Extra hours, November',
    '20-hour senior package · 1.17 h past the package',
    [
      { label: 'Essay review, Nov 10', detail: '0.67 h extra at $200', cents: 13333, entryId: 'n2' },
      { label: 'Family call or email, Nov 20', detail: '0.5 h extra at $120', cents: 6000, entryId: 'n3' },
    ],
    19333,
  ])
  eq('dueFor: whenOut hold bills no extra hours', dueFor(pk, { ...pkC, settings: settings({ whenOut: 'hold' }) }).map((d) => d.key), ['package'])
  eq('dueFor: a package priced 0, or with no price, has no package item', [dueFor({ ...pk, priceCents: 0 }, pkC).map((d) => d.key), dueFor({ ...pk, priceCents: undefined }, pkC).map((d) => d.key)], [['extra:2026-11'], ['extra:2026-11']])

  const fx = P({ id: 'fx', kind: 'fixed', name: 'Junior and senior comprehensive', priceCents: 950000, periodStart: '2026-02-02', payments: [{ due: '2026-02-02', cents: 350000 }, { due: '2026-12-15', cents: 300000 }, { due: '2027-03-01', cents: 300000 }] })
  eq('dueFor: fixed: each payment due within 14 days, or earlier', dueFor(fx, ctx({ plans: [fx] })).map((d) => [d.key, d.about, d.sub, d.dueOn]), [
    ['payment:1', 'Payment 1 of 3', 'Junior and senior comprehensive · due Feb 2', '2026-12-20'],
    ['payment:2', 'Payment 2 of 3', 'Junior and senior comprehensive · due Dec 15', '2026-12-20'],
  ])
  eq('dueFor: a fixed payment’s line', dueFor(fx, ctx({ plans: [fx], invoices: [invoiceOf({ planId: 'fx', dueKey: 'payment:1' })] })), [
    { key: 'payment:2', planId: 'fx', studentId: 's1', about: 'Payment 2 of 3', sub: 'Junior and senior comprehensive · due Dec 15', entryIds: [], lines: [{ label: 'Junior and senior comprehensive', detail: 'Payment 2 of 3', cents: 300000 }], totalCents: 300000, dueOn: '2026-12-20' },
  ])
  const edge = { ...fx, payments: [{ due: '2026-12-20', cents: 1000 }, { due: '2026-12-21', cents: 1000 }] }
  eq('dueFor: a payment exactly 14 days off is due, 15 days off is not', dueFor(edge, ctx({ plans: [edge] })).map((d) => d.key), ['payment:1'])
  eq('dueFor: with terms on receipt, a payment’s own later date is its due date', dueFor(fx, ctx({ plans: [fx], settings: settings({ termsDays: 0 }) })).map((d) => d.dueOn), ['2026-12-06', '2026-12-15'])
  eq('dueFor: with 30-day terms', dueFor(fx, ctx({ plans: [fx], settings: settings({ termsDays: 30 }) })).map((d) => d.dueOn), ['2027-01-05', '2027-01-05'])

  const rtn = P({ id: 'rn', kind: 'retainer', name: 'Monthly retainer', includedMinutes: 240, priceCents: 60000, periodStart: '2026-06-01', rateCents: 20000 })
  const rtnE = [E('w1', { date: '2026-11-03', minutes: 200 }), E('w2', { date: '2026-11-20', minutes: 90 }), E('w3', { date: '2026-12-02', minutes: 90 })]
  const rtnC = ctx({ plans: [rtn], entries: rtnE })
  eq('dueFor: a retainer: last month’s extra hours, then this month’s fee', dueFor(rtn, rtnC).map((d) => [d.key, d.about, d.sub, d.totalCents]), [
    ['extra:2026-11', 'Extra hours, November', 'Monthly retainer · 0.83 h past the month', 16667],
    ['retainer:2026-12', 'December retainer', 'Monthly retainer · December', 60000],
  ])
  eq('dueFor: the retainer line: “Monthly retainer, December”, “4 hours included”', dueFor(rtn, rtnC)[1]?.lines, [{ label: 'Monthly retainer, December', detail: '4 hours included', cents: 60000 }])
  eq('dueFor: “1 hour included”, and no detail without minutes', [dueFor({ ...rtn, includedMinutes: 60 }, ctx({ plans: [rtn] }))[0]?.lines[0]?.detail, dueFor({ ...rtn, includedMinutes: undefined }, ctx({ plans: [rtn] }))[0]?.lines[0]], ['1 hour included', { label: 'Monthly retainer, December', cents: 60000 }])
  eq('dueFor: a retainer that starts next month has no fee yet', dueFor({ ...rtn, periodStart: '2027-01-01' }, ctx({ plans: [rtn] })), [])
  eq('dueFor: a retainer with whenOut hold bills only the fee', dueFor(rtn, { ...rtnC, settings: settings({ whenOut: 'hold' }) }).map((d) => d.key), ['retainer:2026-12'])
  eq('dueNow: every active plan, in order; an inactive one is left out', dueNow(ctx({ plans: [rtn, { ...fx, active: false }, sophiaPlan], entries: [...rtnE, ...nov], rates: { byCounselor: {}, byService: {} } })).map((d) => `${d.planId} ${d.key}`), ['rn extra:2026-11', 'rn retainer:2026-12', 'ps hours:2026-11'])
}

// ── The database: helpers ───────────────────────────────────────────────────

type Row = Record<string, unknown>
type Answer = { ok: true; rows: Row[] } | { ok: false; code?: string; message: string }
/** A signed-in person (their auth user id), the browser's anonymous role, or the server's service role. */
type Who = string

const { db } = await chain()
const ROLLBACK = 'billing-check-rollback'

/** Runs one statement as `who`. With `keep` false it is rolled back whatever happens, so a probe changes nothing even when it is wrongly let through. */
async function run(who: Who, sql: string, params: unknown[] = [], keep = true): Promise<Answer> {
  let answer: Answer | undefined
  try {
    await db.transaction(async (tx: Db) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'anon' || who === 'service' ? '' : who])
      await tx.exec(`set local role ${who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`)
      answer = { ok: true, rows: (await tx.query<Row>(sql, params)).rows }
      if (!keep) throw new Error(ROLLBACK)
    })
  } catch (error) {
    const e = error as { code?: string; message?: string }
    if (e.message !== ROLLBACK) answer = { ok: false, code: e.code, message: e.message ?? String(error) }
  }
  return answer as Answer
}
const probe = (who: Who, sql: string, params: unknown[] = []) => run(who, sql, params, false)
/** The `v` column of the first row; throws when refused (for set-up, where a refusal is a broken test). */
async function v1<T = unknown>(who: Who, sql: string, params: unknown[] = []): Promise<T> {
  const a = await run(who, sql, params)
  if (!a.ok) throw new Error(`${sql.slice(0, 80)}: ${a.code} ${a.message}`)
  return a.rows[0]?.v as T
}
async function must(who: Who, sql: string, params: unknown[] = []): Promise<Row[]> {
  const a = await run(who, sql, params)
  if (!a.ok) throw new Error(`${sql.slice(0, 80)}: ${a.code} ${a.message}`)
  return a.rows
}
const svc = (sql: string, params: unknown[] = []) => must('service', sql, params)
const refused = (a: Answer) => !a.ok
/** Refused, or answered with no row. */
const nothing = (a: Answer) => !a.ok || a.rows.length === 0
const sha = (secret: string) => createHash('sha256').update(secret).digest('hex')
const newSecret = () => randomBytes(32).toString('base64url')

async function person(): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, `${id.slice(0, 8)}@people.example`])
  return id
}

const ym = (date: string) => date.slice(0, 7)
const prevMonth = (month: string) => ym(addDays(`${month}-01`, -1))
const dayIn = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`

interface Firm {
  id: string
  owner: string
  counselor: string
  today: string
  /** This month, last month and the month before, "2026-12". */
  T: string
  L: string
  L2: string
  service: Record<string, string>
}

async function overviewOf(user: string): Promise<BillingOverview> {
  const raw = await v1(user, 'select public.billing_overview() v')
  const read = BillingOverview.safeParse(raw)
  if (!read.success) throw new Error(`billing_overview does not fit the contract: ${read.error.message}`)
  return read.data
}
const ctxOf = (o: BillingOverview): BillingContext => ({ today: o.today, settings: o.settings, services: o.services, entries: o.entries, plans: o.plans, rates: o.rates, invoices: o.invoices })

async function makeFirm(name: string): Promise<Firm> {
  const owner = await person()
  const counselor = await person()
  const id = await v1<string>(owner, 'select public.create_firm($1, $2) v', [name, 'Avery Stone'])
  await svc(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [id, counselor])
  const o = await overviewOf(owner)
  // Billing has been on for a while, so the meetings seeded below are inside the window sync_meeting_entries looks at.
  await svc(`update public.billing_settings set created_at = created_at - interval '120 days' where firm_id = $1`, [id])
  const T = ym(o.today)
  const L = prevMonth(T)
  return { id, owner, counselor, today: o.today, T, L, L2: prevMonth(L), service: Object.fromEntries(o.services.map((s) => [s.name, s.id])) }
}
async function addStudent(f: Firm, first: string, last: string): Promise<{ id: string; parent: string }> {
  const id = randomUUID()
  const parent = randomUUID()
  await svc(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, $3, $4, 2027)`, [id, f.id, first, last])
  await svc(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email, is_primary) values ($1, $2, $3, $4, 'Mother', 'en', 'email', $5, true)`, [parent, f.id, id, `Mara ${last}`, `${last.toLowerCase()}.family@family.example`])
  return { id, parent }
}
interface PlanSpec {
  kind: StudentPlan['kind']
  name: string
  start: string
  included?: number
  expires?: string
  price?: number
  rate?: number
  payments?: { due: string; cents: number }[]
}
async function addPlan(f: Firm, s: { id: string; parent: string }, p: PlanSpec): Promise<string> {
  const id = randomUUID()
  await must(f.owner, `insert into public.student_plans (id, firm_id, student_id, kind, name, period_start, included_minutes, expires_on, payer_parent_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, f.id, s.id, p.kind, p.name, p.start, p.included ?? null, p.expires ?? null, s.parent])
  if (p.price !== undefined || p.rate !== undefined || p.payments !== undefined) {
    await must(f.owner, `insert into public.student_plan_terms (plan_id, firm_id, price_cents, rate_cents, payments) values ($1, $2, $3, $4, $5::jsonb)`, [id, f.id, p.price ?? null, p.rate ?? null, JSON.stringify(p.payments ?? [])])
  }
  return id
}
async function setRate(f: Firm, target: { counselor: string } | { service: string }, cents: number): Promise<void> {
  if ('counselor' in target) await must(f.owner, `insert into public.billing_rates (firm_id, counselor_id, rate_cents) values ($1, $2, $3)`, [f.id, target.counselor, cents])
  else await must(f.owner, `insert into public.billing_rates (firm_id, service_id, rate_cents) values ($1, $2, $3)`, [f.id, f.service[target.service], cents])
}
async function log(f: Firm, who: string, studentId: string, service: string, date: string, minutes: number, note = ''): Promise<TimeEntry> {
  const entry = await v1<TimeEntry>(who, 'select public.log_time($1::jsonb) v', [JSON.stringify({ studentId, serviceId: f.service[service], date, minutes, note })])
  // PGlite's clock moves in whole milliseconds (Postgres's in microseconds), so two entries logged back to back can share
  // created_at, and invoice lines on one day with no start time would then fall back to the random id for their order.
  // Waiting past the millisecond keeps "logged first, listed first", as on the real database.
  await new Promise((resolve) => setTimeout(resolve, 2))
  return entry
}
/** A meeting saved by `who` (so it is theirs), as the browser saves one. */
async function meeting(f: Firm, who: string, studentId: string, date: string, time: string, minutes: number, title = 'Check-in'): Promise<string> {
  const id = randomUUID()
  await must(who, `insert into public.meetings (id, firm_id, student_id, title, date, time, duration_min, status) values ($1, $2, $3, $4, $5, $6, $7, 'scheduled')`, [id, f.id, studentId, title, date, time, minutes])
  return id
}
async function draft(f: Firm, planId: string, key: string): Promise<string> {
  return v1<string>(f.owner, 'select public.draft_invoice($1, $2) v', [planId, key])
}
async function invoiceIn(f: Firm, invoiceId: string): Promise<Invoice> {
  const found = (await overviewOf(f.owner)).invoices?.find((i) => i.id === invoiceId)
  if (!found) throw new Error(`invoice ${invoiceId} is not in the owner’s overview`)
  return found
}
const MESSAGE = { channel: 'email', language: 'en', body: 'Invoice {number} is ready: {{invoice_link}}', approvedBy: 'Avery Stone' }
/**
 * The dispatcher's step for an invoice's email: with the row claimed
 * ('sending'), invoice_link_for_send keeps the hash of a new secret. The row
 * is put back where it was after, so the checks that follow see it as before.
 */
async function sendLink(outboxId: string, secret = newSecret()): Promise<string> {
  const [{ status }] = await svc('select status from public.outbox where id = $1', [outboxId])
  await svc(`update public.outbox set status = 'sending' where id = $1`, [outboxId])
  const [{ made }] = await svc('select public.invoice_link_for_send($1, $2) made', [outboxId, sha(secret)])
  await svc('update public.outbox set status = $2 where id = $1', [outboxId, status])
  if (made !== true) throw new Error('invoice_link_for_send refused')
  return sha(secret)
}
async function approve(f: Firm, invoiceId: string, secret = newSecret()): Promise<{ number: string; outboxId: string; hash: string }> {
  const inv = await invoiceIn(f, invoiceId)
  const r = await v1<{ number: string; outboxId: string }>(f.owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [invoiceId, JSON.stringify({ ...MESSAGE, toName: inv.payerName }), inv.updatedAt])
  return { ...r, hash: await sendLink(r.outboxId, secret) }
}
async function page(hash: string): Promise<ParentInvoicePage | null> {
  return v1<ParentInvoicePage | null>('service', 'select public.invoice_page($1) v', [hash])
}
const lineOf = (l: InvoiceLine) => ({ label: l.label, detail: l.detail ?? null, cents: l.cents, entryId: l.entryId ?? null })

/** What the stored parts of an invoice say its status is, by invoiceStatus. */
async function statusFromParts(f: Firm, invoiceId: string): Promise<{ shown?: string; computed: string }> {
  const [r] = await svc(
    `select i.status stored, o.status outbox, i.due_on::text due_on,
            (select coalesce(sum(l.cents), 0)::int from public.invoice_lines l where l.invoice_id = i.id) total,
            (select coalesce(sum(p.cents), 0)::int from public.payments p where p.invoice_id = i.id) paid
       from public.invoices i left join public.outbox o on o.id = i.outbox_id where i.id = $1`,
    [invoiceId],
  )
  const o = await overviewOf(f.owner)
  const computed = invoiceStatus({ stored: r.stored as 'draft' | 'approved' | 'void', outbox: (r.outbox ?? undefined) as Parameters<typeof invoiceStatus>[0]['outbox'], dueOn: (r.due_on ?? undefined) as string | undefined, totalCents: r.total as number, paidCents: r.paid as number }, o.today)
  return { shown: o.invoices?.find((i) => i.id === invoiceId)?.status, computed }
}

/** Every key a plan could be asked for, so the ones dueFor does not give can each be refused. */
const candidateKeys = (f: Firm) => [`hours:${f.L}`, `hours:${f.T}`, `hours:${f.L2}`, 'package', `extra:${f.L}`, `extra:${f.T}`, 'payment:0', 'payment:1', 'payment:2', 'payment:3', 'payment:4', `retainer:${f.T}`, `retainer:${f.L}`, 'hours', 'nonsense']

interface Case {
  label: string
  planId: string
  keys: string[]
}
/**
 * For one firm: dueNow from the owner's overview finds the keys each case
 * names; draft_invoice refuses every other key; each item's draft has the same
 * lines, about and due date; and where it may, the rate the database froze is
 * the one rateFor picks.
 */
async function sameAnswers(f: Firm, cases: Case[], frozenAsRateFor = true): Promise<Map<string, string>> {
  const o = await overviewOf(f.owner)
  const ctx0 = ctxOf(o)
  const due = dueNow(ctx0)
  if (frozenAsRateFor) {
    const wrong = o.entries.filter((e) => e.rateCents !== undefined && rateFor({ ...e, rateCents: undefined }, ctx0) !== e.rateCents).map((e) => ({ date: e.date, frozen: e.rateCents, rateFor: rateFor({ ...e, rateCents: undefined }, ctx0) }))
    ok(`${cases[0].label.split(':')[0]}: the rate the database froze on each confirmed entry is the one rateFor picks`, wrong.length === 0 && o.entries.some((e) => e.rateCents !== undefined), wrong)
  }
  for (const c of cases) {
    eq(`${c.label}: dueNow finds ${c.keys.join(', ') || 'nothing'}`, due.filter((d) => d.planId === c.planId).map((d) => d.key), c.keys)
    const others = candidateKeys(f).filter((k) => !c.keys.includes(k))
    const let_through: string[] = []
    for (const key of others) if (!refused(await probe(f.owner, 'select public.draft_invoice($1, $2) v', [c.planId, key]))) let_through.push(key)
    ok(`${c.label}: draft_invoice refuses every key dueFor does not give`, let_through.length === 0, let_through)
  }
  const drafted = new Map<string, string>()
  for (const item of due) drafted.set(`${item.planId} ${item.key}`, await draft(f, item.planId, item.key))
  const after = await overviewOf(f.owner)
  for (const item of due) {
    const c = cases.find((x) => x.planId === item.planId)
    const inv = after.invoices?.find((i) => i.id === drafted.get(`${item.planId} ${item.key}`))
    const label = `${c?.label ?? item.planId}: ${item.key}`
    eq(`${label}: draft_invoice makes the lines dueFor makes (label, detail, cents, entry)`, inv?.lines.map(lineOf), item.lines.map(lineOf))
    eq(`${label}: the same about and due date, a draft with the key`, [inv?.about, inv?.dueOn, inv?.status, inv?.dueKey, inv?.number], [item.about, item.dueOn, 'draft', item.key, undefined])
    const locked = after.entries.filter((e) => item.entryIds.includes(e.id))
    ok(`${label}: its entries are invoiced`, locked.length === item.entryIds.length && locked.every((e) => e.state === 'invoiced'))
  }
  // The parent's page reports the minutes left that minutesLeft works out, for every plan with minutes and an invoice to show.
  const ctx1 = ctxOf(after)
  for (const c of cases) {
    const plan = after.plans.find((p) => p.id === c.planId)
    if (!plan || (plan.kind !== 'hours_package' && plan.kind !== 'retainer')) continue
    const invId = [...drafted.entries()].find(([k]) => k.startsWith(`${c.planId} `))?.[1]
    if (!invId) continue
    const { hash } = await approve(f, invId)
    const pg = await page(hash)
    const left = minutesLeft(plan, ctx1.entries, ctx1.today)!
    eq(`${c.label}: invoice_page’s hours are minutesLeft, usedOn, periodOf and isLow`, pg?.hours, { leftMinutes: left, includedMinutes: plan.includedMinutes ?? 0, usedMinutes: usedOn(plan, ctx1.entries, ctx1.today), since: periodOf(plan, ctx1.today).from, perMonth: plan.kind === 'retainer', low: isLow(plan, left, after.settings) })
  }
  return drafted
}

// ── 2. The database gives the same answers as the sums ──────────────────────

group('2. The database gives the same answers as the sums')
{
  // Hourly: rates of every kind in play.
  const f = await makeFirm('Hourly Lane Counseling')
  await setRate(f, { counselor: f.owner }, 22000)
  await setRate(f, { counselor: f.counselor }, 16000)
  await setRate(f, { service: 'Family call or email' }, 12000)
  await setRate(f, { service: 'College list research' }, 0)
  const ava = await addStudent(f, 'Ava', 'Fernsby')
  const ben = await addStudent(f, 'Ben', 'Holloway')
  const cal = await addStudent(f, 'Cal', 'Ditmar')
  const avaPlan = await addPlan(f, ava, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L, 2), rate: 18500 })
  const benPlan = await addPlan(f, ben, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1) })
  const calPlan = await addPlan(f, cal, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  await log(f, f.counselor, ava.id, 'Meeting', dayIn(f.L, 1), 60) // before the plan's start
  await log(f, f.counselor, ava.id, 'Meeting', dayIn(f.L, 3), 60)
  await log(f, f.counselor, ava.id, 'Essay review', dayIn(f.L, 10), 45)
  await log(f, f.counselor, ava.id, 'Family call or email', dayIn(f.L, 10), 25)
  await log(f, f.counselor, ava.id, 'College list research', dayIn(f.L, 12), 50)
  await log(f, f.counselor, ava.id, 'Admin', dayIn(f.L, 12), 30)
  await log(f, f.counselor, ava.id, 'Meeting', dayIn(f.T, 1), 30) // this month
  const avaMeeting = await meeting(f, f.counselor, ava.id, dayIn(f.L, 10), '09:00', 45)
  await v1(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [avaMeeting])
  await meeting(f, f.counselor, ava.id, dayIn(f.L, 15), '11:00', 30) // made by sync, left to confirm
  await v1(f.counselor, 'select public.sync_meeting_entries() v')
  await log(f, f.counselor, ben.id, 'Meeting', dayIn(f.L2, 5), 60)
  await log(f, f.owner, ben.id, 'Essay review', dayIn(f.L, 6), 90)
  await log(f, f.owner, ben.id, 'Family call or email', dayIn(f.L, 7), 30)
  await log(f, f.counselor, cal.id, 'Essay review', dayIn(f.L, 4), 40)
  const o = await overviewOf(f.owner)
  ok('hourly: the overview fits the contract and the waiting meeting entry is there', o.entries.some((e) => e.studentId === ava.id && e.state === 'to_confirm'))
  // A rate changed after confirming: the frozen one still bills.
  await must(f.owner, 'update public.student_plan_terms set rate_cents = 30000 where plan_id = $1', [calPlan])
  const drafted = await sameAnswers(
    f,
    [
      { label: 'hourly: Ava (plan rate, one month)', planId: avaPlan, keys: [`hours:${f.L}`] },
      { label: 'hourly: Ben (counselor rates, two months)', planId: benPlan, keys: [`hours:${f.L}`] },
      { label: 'hourly: Cal (plan rate changed after confirming)', planId: calPlan, keys: [`hours:${f.L}`] },
    ],
    false,
  )
  const ctxNow = ctxOf(await overviewOf(f.owner))
  const avaInv = await invoiceIn(f, drafted.get(`${avaPlan} hours:${f.L}`) ?? '')
  const lastName = new Date(`${f.L}-01T00:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  eq('hourly: Ava’s lines, as written (a meeting at 09:00 first on its day, a service rate, a 0 service rate falling through)', avaInv.lines.map((l) => [l.label.split(',')[0], l.detail, l.cents]), [
    ['Meeting', '1.0 h at $185', 18500],
    ['Meeting', '0.75 h at $185', 13875],
    ['Essay review', '0.75 h at $185', 13875],
    ['Family call or email', '0.42 h at $120', 5000],
    ['College list research', '0.83 h at $185', 15417],
  ])
  eq('hourly: Ava’s about is the month’s hours', avaInv.about, `${lastName} hours`)
  const benInv = await invoiceIn(f, drafted.get(`${benPlan} hours:${f.L}`) ?? '')
  eq('hourly: Ben’s lines: the counselor’s, the owner’s and the service’s rate; “Hours through …”', [benInv.about, benInv.lines.map((l) => l.detail)], [`Hours through ${lastName}`, ['1.0 h at $160', '1.5 h at $220', '0.5 h at $120']])
  const calInv = await invoiceIn(f, drafted.get(`${calPlan} hours:${f.L}`) ?? '')
  eq('hourly: Cal is billed at the rate frozen when confirmed, not the new one', calInv.lines.map((l) => l.detail), ['0.67 h at $185'])
  ok('hourly: what is left (this month’s, the waiting one, before the start, unbillable) is not invoiced', ctxNow.entries.filter((e) => e.studentId === ava.id && e.state !== 'invoiced').length === 4)
}
{
  // Packages: a price, extra hours that cross the line mid-entry, an expiry, a price of 0.
  const f = await makeFirm('Package Row Counseling')
  await setRate(f, { counselor: f.counselor }, 16000)
  await setRate(f, { service: 'Family call or email' }, 12000)
  const dee = await addStudent(f, 'Dee', 'Marchetti')
  const eve = await addStudent(f, 'Eve', 'Pellow')
  const fay = await addStudent(f, 'Fay', 'Quarrie')
  const deePlan = await addPlan(f, dee, { kind: 'hours_package', name: '2-hour package', start: dayIn(f.L2, 1), included: 120, price: 40000, rate: 20000 })
  const evePlan = await addPlan(f, eve, { kind: 'hours_package', name: '1-hour package', start: dayIn(f.L2, 1), included: 60, price: 25000, rate: 20000, expires: dayIn(f.L, 15) })
  const fayPlan = await addPlan(f, fay, { kind: 'hours_package', name: 'Trial package', start: dayIn(f.L2, 1), included: 600, price: 0, rate: 20000 })
  await log(f, f.counselor, dee.id, 'Meeting', dayIn(f.L2, 10), 60)
  await log(f, f.counselor, dee.id, 'Essay review', dayIn(f.L, 4), 60) // no start time: after the meeting that day
  const deeMeeting = await meeting(f, f.counselor, dee.id, dayIn(f.L, 4), '09:00', 30)
  await v1(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [deeMeeting])
  await log(f, f.counselor, dee.id, 'Family call or email', dayIn(f.L, 8), 30)
  await log(f, f.counselor, dee.id, 'Meeting', dayIn(f.T, 1), 30)
  await log(f, f.counselor, eve.id, 'Essay review', dayIn(f.L, 5), 45)
  await log(f, f.counselor, eve.id, 'Essay review', dayIn(f.L, 10), 30)
  await log(f, f.counselor, eve.id, 'Essay review', dayIn(f.L, 20), 60) // after the expiry
  await log(f, f.counselor, fay.id, 'Essay review', dayIn(f.L, 5), 45)
  const drafted = await sameAnswers(f, [
    { label: 'package: Dee (crossing mid-entry)', planId: deePlan, keys: ['package', `extra:${f.L}`] },
    { label: 'package: Eve (with an expiry)', planId: evePlan, keys: ['package', `extra:${f.L}`] },
    { label: 'package: Fay (priced 0, inside its minutes)', planId: fayPlan, keys: [] },
  ])
  const deeExtra = await invoiceIn(f, drafted.get(`${deePlan} extra:${f.L}`) ?? '')
  eq('package: Dee’s extra lines, as written (45 of the essay review’s 60 minutes, then the call at its service rate)', deeExtra.lines.map((l) => [l.label.split(',')[0], l.detail, l.cents]), [
    ['Essay review', '0.75 h extra at $200', 15000],
    ['Family call or email', '0.5 h extra at $120', 6000],
  ])
  const evePage = await approve(f, drafted.get(`${evePlan} extra:${f.L}`) ?? '')
  eq('package: Eve’s extra is the part before the expiry only; her balance is below zero', [(await invoiceIn(f, drafted.get(`${evePlan} extra:${f.L}`) ?? '')).lines.map((l) => l.detail), (await page(evePage.hash))?.hours?.leftMinutes], [['0.25 h extra at $200'], -15])
}
{
  // Fixed: a payment due inside 14 days and one outside, terms on receipt.
  const f = await makeFirm('Fixed Court Counseling')
  await must(f.owner, 'update public.billing_settings set terms_days = 0 where firm_id = $1', [f.id])
  const gus = await addStudent(f, 'Gus', 'Ambrose')
  const gusPlan = await addPlan(f, gus, { kind: 'fixed', name: 'Junior and senior comprehensive', start: dayIn(f.L2, 1), price: 950000, payments: [{ due: dayIn(f.L2, 1), cents: 350000 }, { due: addDays(f.today, 10), cents: 300000 }, { due: addDays(f.today, 20), cents: 300000 }] })
  await log(f, f.counselor, gus.id, 'Meeting', dayIn(f.L, 3), 60)
  const drafted = await sameAnswers(f, [{ label: 'fixed: Gus', planId: gusPlan, keys: ['payment:1', 'payment:2'] }], false)
  const p2 = await invoiceIn(f, drafted.get(`${gusPlan} payment:2`) ?? '')
  eq('fixed: payment 2, as written, due on its own date', [p2.about, p2.lines.map(lineOf), p2.dueOn], ['Payment 2 of 3', [{ label: 'Junior and senior comprehensive', detail: 'Payment 2 of 3', cents: 300000, entryId: null }], addDays(f.today, 10)])
  ok('fixed: hours are tracked, never billed', (await overviewOf(f.owner)).entries.every((e) => e.state === 'confirmed'))
}
{
  // Retainers: a fee, last month's extra and the month before's, a rate from the counselor, one not started.
  const f = await makeFirm('Retainer Hill Counseling')
  await setRate(f, { counselor: f.counselor }, 16000)
  const hal = await addStudent(f, 'Hal', 'Brennick')
  const ivy = await addStudent(f, 'Ivy', 'Corwen')
  const jay = await addStudent(f, 'Jay', 'Dunmore')
  const halPlan = await addPlan(f, hal, { kind: 'retainer', name: 'Monthly retainer', start: dayIn(f.L2, 1), included: 120, price: 60000, rate: 20000 })
  const ivyPlan = await addPlan(f, ivy, { kind: 'retainer', name: 'Light retainer', start: dayIn(f.L2, 1), included: 90, price: 45000 })
  const jayPlan = await addPlan(f, jay, { kind: 'retainer', name: 'Monthly retainer', start: addDays(`${f.T}-01`, 40), included: 120, price: 60000 })
  await log(f, f.counselor, hal.id, 'Meeting', dayIn(f.L2, 5), 100)
  await log(f, f.counselor, hal.id, 'Essay review', dayIn(f.L2, 9), 50)
  await log(f, f.counselor, hal.id, 'Meeting', dayIn(f.L, 3), 90)
  await log(f, f.counselor, hal.id, 'Essay review', dayIn(f.L, 8), 60)
  await log(f, f.counselor, hal.id, 'Meeting', dayIn(f.T, 1), 60)
  await log(f, f.counselor, ivy.id, 'Meeting', dayIn(f.L, 6), 120)
  const drafted = await sameAnswers(f, [
    { label: 'retainer: Hal (two months over)', planId: halPlan, keys: [`extra:${f.L}`, `retainer:${f.T}`] },
    { label: 'retainer: Ivy (counselor rate, 1.5 hours)', planId: ivyPlan, keys: [`extra:${f.L}`, `retainer:${f.T}`] },
    { label: 'retainer: Jay (starts next month)', planId: jayPlan, keys: [] },
  ])
  const thisName = new Date(`${f.T}-01T00:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
  const halExtra = await invoiceIn(f, drafted.get(`${halPlan} extra:${f.L}`) ?? '')
  eq('retainer: Hal’s extra: each month by its own minutes', halExtra.lines.map((l) => [l.detail, l.cents]), [['0.5 h extra at $200', 10000], ['0.5 h extra at $200', 10000]])
  const ivyFee = await invoiceIn(f, drafted.get(`${ivyPlan} retainer:${f.T}`) ?? '')
  eq('retainer: Ivy’s fee line, as written', ivyFee.lines.map(lineOf), [{ label: `Light retainer, ${thisName}`, detail: '1.5 hours included', cents: 45000, entryId: null }])
}
{
  // whenOut hold: no extra hours, only the price and the fee.
  const f = await makeFirm('Hold Street Counseling')
  await must(f.owner, `update public.billing_settings set when_out = 'hold' where firm_id = $1`, [f.id])
  const kim = await addStudent(f, 'Kim', 'Eastwood')
  const lou = await addStudent(f, 'Lou', 'Farrant')
  const kimPlan = await addPlan(f, kim, { kind: 'hours_package', name: '1-hour package', start: dayIn(f.L2, 1), included: 60, price: 30000, rate: 20000 })
  const louPlan = await addPlan(f, lou, { kind: 'retainer', name: 'Monthly retainer', start: dayIn(f.L2, 1), included: 60, price: 50000, rate: 20000 })
  await log(f, f.counselor, kim.id, 'Meeting', dayIn(f.L, 3), 90)
  await log(f, f.counselor, lou.id, 'Meeting', dayIn(f.L, 3), 90)
  await sameAnswers(f, [
    { label: 'hold: Kim (package over)', planId: kimPlan, keys: ['package'] },
    { label: 'hold: Lou (retainer over)', planId: louPlan, keys: [`retainer:${f.T}`] },
  ])
}
{
  // Hours worked under one plan are never billed by another. The reviewer's probe first: a 10-hour package invoiced
  // at its price, then changed to Hourly with the same start. Then the same rule for a later change of kind (kind_since
  // moved back to the 15th of last month, as if the change was made then), a plan chosen afresh after an earlier one,
  // and a student's first plan, which keeps every hour from its start.
  const f = await makeFirm('Plan Change Counseling')
  await setRate(f, { counselor: f.counselor }, 16000)
  const planNow = async (id: string) => (await overviewOf(f.owner)).plans.find((p) => p.id === id) as StudentPlan
  const change = async (id: string, patch: Record<string, unknown>) => {
    const p = await planNow(id)
    return v1<string>(f.owner, 'select public.save_student_plan($1::jsonb, $2) v', [JSON.stringify({ id, studentId: p.studentId, kind: p.kind, name: p.name, includedMinutes: p.includedMinutes, periodStart: p.periodStart, expiresOn: p.expiresOn, payerParentId: p.payerParentId, priceCents: p.priceCents, rateCents: p.rateCents, payments: p.payments, ...patch }), p.updatedAt])
  }
  const choose = (s: { id: string; parent: string }, spec: Record<string, unknown>) => v1<string>(f.owner, 'select public.save_student_plan($1::jsonb) v', [JSON.stringify({ studentId: s.id, payerParentId: s.parent, ...spec })])
  const kindSince = async (id: string) => (await svc('select kind_since::text k from public.student_plans where id = $1', [id]))[0]?.k ?? null

  // Zed: the probe.
  const zed = await addStudent(f, 'Zed', 'Ashworth')
  const zedPlan = await choose(zed, { kind: 'hours_package', name: '10-hour package', includedMinutes: 600, periodStart: dayIn(f.L2, 1), priceCents: 195000, rateCents: 18500 })
  eq('a student’s first plan has no kind_since: it counts every hour from its start', await kindSince(zedPlan), null)
  await log(f, f.counselor, zed.id, 'Meeting', dayIn(f.L, 4), 60)
  await log(f, f.counselor, zed.id, 'Essay review', dayIn(f.L, 9), 60)
  const zedPackage = await draft(f, zedPlan, 'package')
  await approve(f, zedPackage)
  const zedLeft = minutesLeft(await planNow(zedPlan), (await overviewOf(f.owner)).entries, f.today)
  eq('(the package’s balance before any change: 8 hours left)', zedLeft, 480)
  await change(zedPlan, { name: 'Renamed package' })
  eq('a change that keeps the kind keeps kind_since, and the package’s balance', [await kindSince(zedPlan), minutesLeft(await planNow(zedPlan), (await overviewOf(f.owner)).entries, f.today)], [null, 480])
  await change(zedPlan, { kind: 'hourly', name: 'Hourly', includedMinutes: undefined, priceCents: undefined })
  eq('changing the kind sets kind_since to the firm’s today', [await kindSince(zedPlan), (await planNow(zedPlan)).kindSince], [f.today, f.today])
  const zedProbe = await probe(f.owner, 'select public.draft_invoice($1, $2) v', [zedPlan, `hours:${f.L}`])
  ok('the probe: a package invoiced at its price, then changed to Hourly with the same start: draft_invoice refuses the hours before the change', !zedProbe.ok && zedProbe.message === 'Nothing is due for that.', zedProbe.ok ? 'it drafted them again' : zedProbe.message)

  // Yan: a package changed to Hourly on the 15th of last month. Only the hours from then are the hourly plan's.
  const yan = await addStudent(f, 'Yan', 'Bexley')
  const yanPlan = await choose(yan, { kind: 'hours_package', name: '10-hour package', includedMinutes: 600, periodStart: dayIn(f.L2, 1), priceCents: 195000, rateCents: 18500 })
  await approve(f, await draft(f, yanPlan, 'package'))
  await log(f, f.counselor, yan.id, 'Meeting', dayIn(f.L, 5), 60) // under the package
  await change(yanPlan, { kind: 'hourly', name: 'Hourly', includedMinutes: undefined, priceCents: undefined })
  await svc('update public.student_plans set kind_since = $2 where id = $1', [yanPlan, dayIn(f.L, 15)])
  const yanAfter = await log(f, f.counselor, yan.id, 'Essay review', dayIn(f.L, 20), 45) // under the hourly plan

  // Xia: hourly changed to a 1-hour package on the 15th of last month; the hours before were hourly, never the package's.
  const xia = await addStudent(f, 'Xia', 'Corrigan')
  const xiaPlan = await choose(xia, { kind: 'hourly', name: 'Hourly', periodStart: dayIn(f.L2, 1), rateCents: 18500 })
  await log(f, f.counselor, xia.id, 'Meeting', dayIn(f.L2, 10), 120)
  await log(f, f.counselor, xia.id, 'Meeting', dayIn(f.L, 3), 60)
  await change(xiaPlan, { kind: 'hours_package', name: '1-hour package', includedMinutes: 60, priceCents: 30000, rateCents: 20000 })
  await svc('update public.student_plans set kind_since = $2 where id = $1', [xiaPlan, dayIn(f.L, 15)])
  await log(f, f.counselor, xia.id, 'Essay review', dayIn(f.L, 18), 90)

  // Vic: hourly changed to a retainer on the 10th of last month: that month's minutes count from the 10th.
  const vic = await addStudent(f, 'Vic', 'Dunholm')
  const vicPlan = await choose(vic, { kind: 'hourly', name: 'Hourly', periodStart: dayIn(f.L2, 1), rateCents: 18500 })
  await log(f, f.counselor, vic.id, 'Meeting', dayIn(f.L, 5), 60)
  await change(vicPlan, { kind: 'retainer', name: 'Monthly retainer', includedMinutes: 60, priceCents: 50000, rateCents: 20000 })
  await svc('update public.student_plans set kind_since = $2 where id = $1', [vicPlan, dayIn(f.L, 10)])
  await log(f, f.counselor, vic.id, 'Meeting', dayIn(f.L, 12), 90)

  // Wim: a plan chosen afresh, same start, after an hourly plan whose hours were never invoiced: those hours stay the old plan's.
  const wim = await addStudent(f, 'Wim', 'Eyre')
  const wimOld = await choose(wim, { kind: 'hourly', name: 'Hourly', periodStart: dayIn(f.L2, 1), rateCents: 18500 })
  await log(f, f.counselor, wim.id, 'Meeting', dayIn(f.L, 6), 60)
  const wimPlan = await choose(wim, { kind: 'hourly', name: 'Hourly', periodStart: dayIn(f.L2, 1), rateCents: 20000 })
  eq('a plan chosen afresh after an earlier one gets kind_since today; the earlier one stops being active', [await kindSince(wimPlan), (await planNow(wimOld)).active], [f.today, false])

  // Una: a first plan, chosen today with an earlier start, bills the hours since its start as before.
  const una = await addStudent(f, 'Una', 'Fairleigh')
  await log(f, f.counselor, una.id, 'Meeting', dayIn(f.L, 7), 60)
  const unaPlan = await choose(una, { kind: 'hourly', name: 'Hourly', periodStart: dayIn(f.L2, 1), rateCents: 18500 })

  const drafted = await sameAnswers(f, [
    { label: 'plan change: Zed (package changed to hourly today)', planId: zedPlan, keys: [] },
    { label: 'plan change: Yan (package changed to hourly on the 15th)', planId: yanPlan, keys: [`hours:${f.L}`] },
    { label: 'plan change: Xia (hourly changed to a package on the 15th)', planId: xiaPlan, keys: ['package', `extra:${f.L}`] },
    { label: 'plan change: Vic (hourly changed to a retainer on the 10th)', planId: vicPlan, keys: [`extra:${f.L}`, `retainer:${f.T}`] },
    { label: 'plan change: Wim (a plan chosen afresh after another)', planId: wimPlan, keys: [] },
    { label: 'plan change: Una (a first plan with an earlier start)', planId: unaPlan, keys: [`hours:${f.L}`] },
  ], false)
  const yanInv = await invoiceIn(f, drafted.get(`${yanPlan} hours:${f.L}`) ?? '')
  eq('plan change: the hours confirmed after the change are billed once, and only they', yanInv.lines.map((l) => [l.entryId, l.detail]), [[yanAfter.id, '0.75 h at $185']])
  eq('…and not again', refused(await probe(f.owner, 'select public.draft_invoice($1, $2) v', [yanPlan, `hours:${f.L}`])), true)
  eq('plan change: Xia’s extra is the 30 minutes past the package after the change only', (await invoiceIn(f, drafted.get(`${xiaPlan} extra:${f.L}`) ?? '')).lines.map((l) => l.detail), ['0.5 h extra at $200'])
  eq('plan change: Vic’s extra counts the month from the change', (await invoiceIn(f, drafted.get(`${vicPlan} extra:${f.L}`) ?? '')).lines.map((l) => l.detail), ['0.5 h extra at $200'])
  const left = await v1<{ leftMinutes: number } | null>('service', 'select public.student_hours_left($1, $2) v', [f.id, xia.id]).catch(() => 'off')
  ok('(student_hours_left is off for this firm, as by default)', left === null)
  await svc('update public.billing_settings set students_see_hours = true where firm_id = $1', [f.id])
  const after = await overviewOf(f.owner)
  eq('plan change: student_hours_left is minutesLeft from kind_since', (await v1<{ leftMinutes: number }>('service', 'select public.student_hours_left($1, $2) v', [f.id, xia.id]))?.leftMinutes, minutesLeft(after.plans.find((p) => p.id === xiaPlan) as StudentPlan, after.entries, after.today))
}
{
  // An invoice's status, from its stored parts, through its life.
  const f = await makeFirm('Status Way Counseling')
  const mo = await addStudent(f, 'Mo', 'Galloway')
  const plan = await addPlan(f, mo, { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 900000, payments: [{ due: dayIn(f.L2, 1), cents: 300000 }, { due: f.today, cents: 300000 }, { due: addDays(f.today, 5), cents: 300000 }] })
  const same = async (label: string, invoiceId: string, wanted: string) => {
    const { shown, computed } = await statusFromParts(f, invoiceId)
    eq(`status: ${label}: the overview’s status is invoiceStatus of its stored parts`, [shown, computed], [wanted, wanted])
  }
  const one = await draft(f, plan, 'payment:1')
  await same('a draft', one, 'draft')
  const a1 = await approve(f, one)
  await same('approved, its message waiting (queued)', one, 'sending')
  await svc(`update public.outbox set status = 'sending' where id = $1`, [a1.outboxId])
  await same('its message being sent', one, 'sending')
  await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [a1.outboxId])
  await same('sent', one, 'sent')
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [one, JSON.stringify({ cents: 100000, paidOn: f.today, method: 'check' })])
  await same('part paid', one, 'part_paid')
  await svc('update public.invoices set due_on = $2 where id = $1', [one, addDays(f.today, -1)])
  await same('past due with money owing', one, 'overdue')
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [one, JSON.stringify({ cents: 200000, paidOn: f.today, method: 'zelle' })])
  await same('paid', one, 'paid')
  const two = await draft(f, plan, 'payment:2')
  const a2 = await approve(f, two)
  await v1(f.owner, 'select public.cancel_message($1) v', [a2.outboxId])
  await same('approved, its message undone (cancelled): a draft again', two, 'draft')
  eq('status: …with the number it was given', (await invoiceIn(f, two)).number, a2.number)
  const three = await draft(f, plan, 'payment:3')
  const a3 = await approve(f, three)
  await svc(`update public.outbox set status = 'failed' where id = $1`, [a3.outboxId])
  await same('its message failed: failed (“Not sent”), not a draft', three, 'failed')
  ok('status: a failed invoice is not a draft: save_invoice_draft and delete_invoice_draft refuse it', refused(await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [three])) && refused(await probe(f.owner, 'select public.delete_invoice_draft($1) v', [three])))
  ok('status: …its parent page still answers', (await page(a3.hash))?.invoice.number === a3.number)
  await svc('update public.invoices set due_on = $2 where id = $1', [three, addDays(f.today, -1)])
  await same('its message failed and it is past due: still failed, never overdue (it may not have reached the family)', three, 'failed')
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [three, JSON.stringify({ cents: 1000, paidOn: f.today, method: 'zelle' })])
  await same('a failed invoice takes a payment: part paid (payments win over a failed send), not overdue', three, 'part_paid')
  ok('status: …and, with a payment on it, cannot be voided', refused(await probe(f.owner, 'select public.void_invoice($1) v', [three])))
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [three, JSON.stringify({ cents: 299000, paidOn: f.today, method: 'zelle' })])
  await same('the probe: a failed invoice paid in full is paid', three, 'paid')
  const again = await approve(f, two)
  eq('status: approving the undone one again keeps its number', again.number, a2.number)
  await svc(`update public.outbox set status = 'failed' where id = $1`, [again.outboxId])
  await v1(f.owner, 'select public.void_invoice($1) v', [two])
  await same('a failed invoice with no payment can be voided: void', two, 'void')
}

// ── 3. Nothing is counted or billed twice ───────────────────────────────────

group('3. Nothing is counted or billed twice')
{
  const f = await makeFirm('Once Only Counseling')
  const ned = await addStudent(f, 'Ned', 'Harrow')
  const plan = await addPlan(f, ned, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  const ended = await meeting(f, f.counselor, ned.id, addDays(f.today, -1), '10:00', 30)
  const future = await meeting(f, f.counselor, ned.id, addDays(f.today, 7), '10:00', 45)
  // Billing was turned on 120 days ago (makeFirm): a meeting 125 days back is inside the 14 days before that, one 140 days back is not.
  const inside = await meeting(f, f.counselor, ned.id, addDays(f.today, -125), '10:00', 30)
  const tooOld = await meeting(f, f.counselor, ned.id, addDays(f.today, -140), '10:00', 30)
  const made = [await v1<number>(f.counselor, 'select public.sync_meeting_entries() v'), await v1<number>(f.counselor, 'select public.sync_meeting_entries() v'), await v1<number>(f.owner, 'select public.sync_meeting_entries() v')]
  const count = async (sql: string, params: unknown[]) => Number((await svc(sql, params))[0].n)
  const entriesOf = async (m: string) => count('select count(*) n from public.time_entries where meeting_id = $1', [m])
  eq('sync_meeting_entries three times makes the entries once, then none', made, [2, 0, 0])
  eq('…one entry each for the ended meetings, none for the future one', [await entriesOf(ended), await entriesOf(inside), await entriesOf(future)], [1, 1, 0])
  eq('…and none for a meeting from before billing was turned on (more than 14 days before)', await entriesOf(tooOld), 0)
  await v1(f.owner, 'select public.confirm_meeting_entry($1, 30) v', [ended])
  eq('confirm_meeting_entry on a meeting that has its entry makes no second one', await count('select count(*) n from public.time_entries where meeting_id = $1', [ended]), 1)
  const insert = (meetingId: string | null, counselor: string, eventId: string | null) =>
    probe('service', `insert into public.time_entries (firm_id, student_id, counselor_id, service_id, date, minutes, source, meeting_id, calendar_event_id, state, billable) values ($1, $2, $3, $4, $5, 30, $6, $7, $8, 'to_confirm', true)`, [f.id, ned.id, counselor, f.service.Meeting, addDays(f.today, -1), meetingId ? 'meeting' : 'calendar', meetingId, eventId])
  const dupMeeting = await insert(ended, f.counselor, null)
  ok('a second entry for the same meeting is refused by its unique index', !dupMeeting.ok && dupMeeting.code === '23505' && /time_entries_meeting_idx/.test(dupMeeting.message), dupMeeting.ok ? 'it went in' : dupMeeting.message)
  await svc(`insert into public.time_entries (firm_id, student_id, counselor_id, service_id, date, minutes, source, calendar_event_id, state, billable) values ($1, $2, $3, $4, $5, 30, 'calendar', 'event-family-call', 'to_confirm', true)`, [f.id, ned.id, f.counselor, f.service['Family call or email'], addDays(f.today, -2)])
  const dupEvent = await insert(null, f.counselor, 'event-family-call')
  ok('a second entry for the same counselor and calendar event is refused by its unique index', !dupEvent.ok && dupEvent.code === '23505' && /time_entries_calendar_idx/.test(dupEvent.message), dupEvent.ok ? 'it went in' : dupEvent.message)
  ok('…another counselor may have the same event', (await insert(null, f.owner, 'event-family-call')).ok)

  const e1 = await log(f, f.counselor, ned.id, 'Essay review', dayIn(f.L, 5), 60)
  await log(f, f.counselor, ned.id, 'Essay review', dayIn(f.L, 6), 30)
  const inv = await draft(f, plan, `hours:${f.L}`)
  const dupLine = await probe('service', `insert into public.invoice_lines (firm_id, invoice_id, label, cents, time_entry_id) values ($1, $2, 'Again', 100, $3)`, [f.id, inv, e1.id])
  ok('a second invoice line for the same entry is refused by its unique index', !dupLine.ok && dupLine.code === '23505' && /invoice_lines_entry_idx/.test(dupLine.message), dupLine.ok ? 'it went in' : dupLine.message)
  eq('each entry is on one line', Number((await svc('select count(*) n from public.invoice_lines where time_entry_id = $1', [e1.id]))[0].n), 1)
  const again = await probe(f.owner, 'select public.draft_invoice($1, $2) v', [plan, `hours:${f.L}`])
  ok('a second draft_invoice of the same key is refused', refused(again), again.ok ? 'it ran' : '')
  const dupKey = await probe('service', `insert into public.invoices (firm_id, student_id, plan_id, due_key, status) values ($1, $2, $3, $4, 'draft')`, [f.id, ned.id, plan, `hours:${f.L}`])
  ok('…and a second live invoice with that key is refused by its unique index', !dupKey.ok && dupKey.code === '23505', dupKey.ok ? 'it went in' : dupKey.message)

  // Numbers.
  const pay = await addPlan(f, await addStudent(f, 'Ora', 'Ingle'), { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 600000, payments: [{ due: dayIn(f.L2, 1), cents: 200000 }, { due: f.today, cents: 200000 }, { due: addDays(f.today, 3), cents: 200000 }] })
  const n1 = await approve(f, inv)
  const d2 = await draft(f, pay, 'payment:1')
  const n2 = await approve(f, d2)
  eq('invoice numbers go INV-0001, INV-0002 in order', [n1.number, n2.number], ['INV-0001', 'INV-0002'])
  const d3 = await draft(f, pay, 'payment:2')
  const n3 = await approve(f, d3)
  await v1(f.owner, 'select public.cancel_message($1) v', [n3.outboxId])
  await v1(f.owner, 'select public.delete_invoice_draft($1) v', [d3])
  const d4 = await draft(f, pay, 'payment:3')
  const n4 = await approve(f, d4)
  eq('a number is never reused, even when its draft is deleted', [n3.number, n4.number], ['INV-0003', 'INV-0004'])
  const g = await makeFirm('Second Firm Counseling')
  const pia = await addStudent(g, 'Pia', 'Jessop')
  const gPlan = await addPlan(g, pia, { kind: 'fixed', name: 'Comprehensive', start: dayIn(g.L2, 1), price: 100000, payments: [{ due: g.today, cents: 100000 }] })
  eq('a second firm starts at INV-0001', (await approve(g, await draft(g, gPlan, 'payment:1'))).number, 'INV-0001')
}
{
  // "Log a meeting" follows the "Meetings become hours" switch, and never logs a day that has not come.
  const f = await makeFirm('Switch Lane Counseling')
  const tia = await addStudent(f, 'Tia', 'Varden')
  const entriesOf = async (m: string) => Number((await svc('select count(*) n from public.time_entries where meeting_id = $1', [m]))[0].n)
  const ahead = await meeting(f, f.counselor, tia.id, addDays(f.today, 20), '10:00', 45)
  const tomorrow = await meeting(f, f.counselor, tia.id, addDays(f.today, 1), '10:00', 45)
  for (const [label, m] of [['20 days ahead', ahead], ['tomorrow', tomorrow]] as const) {
    const r = await probe(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [m])
    ok(`confirm_meeting_entry refuses a meeting ${label} with log_time’s words and 22023, and makes nothing`, !r.ok && r.code === '22023' && r.message === 'Time can’t be logged for a day that hasn’t come yet.' && (await entriesOf(m)) === 0, r.ok ? 'it ran' : `${r.code} ${r.message}`)
  }
  const logged = await log(f, f.counselor, tia.id, 'Meeting', f.today, 30).catch((e: Error) => e.message)
  const loggedAhead = await probe(f.counselor, 'select public.log_time($1::jsonb) v', [JSON.stringify({ studentId: tia.id, serviceId: f.service.Meeting, date: addDays(f.today, 1), minutes: 30, note: '' })])
  ok('…the same words and code as log_time’s own refusal', typeof logged !== 'string' && !loggedAhead.ok && loggedAhead.code === '22023' && loggedAhead.message === 'Time can’t be logged for a day that hasn’t come yet.', loggedAhead.ok ? 'it ran' : loggedAhead.message)
  const laterToday = await meeting(f, f.counselor, tia.id, f.today, '23:59', 30)
  eq('a meeting later today is logged and confirmed (its day has come)', (await v1<TimeEntry>(f.counselor, 'select public.confirm_meeting_entry($1, 30) v', [laterToday]))?.state, 'confirmed')

  // An entry made by sync while the switch was on, then the switch turned off.
  const before = await meeting(f, f.counselor, tia.id, addDays(f.today, -2), '10:00', 30)
  eq('(sync makes its entry while the switch is on)', await v1<number>(f.counselor, 'select public.sync_meeting_entries() v'), 1)
  await svc('update public.billing_settings set from_meetings = false where firm_id = $1', [f.id])
  const quiet = await meeting(f, f.counselor, tia.id, addDays(f.today, -1), '10:00', 45)
  eq('switch off: sync_meeting_entries makes nothing', await v1<number>(f.counselor, 'select public.sync_meeting_entries() v'), 0)
  const offAnswer = await run(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [quiet])
  ok('switch off: confirm_meeting_entry answers null, without an error, and makes no entry', offAnswer.ok && offAnswer.rows[0]?.v === null && (await entriesOf(quiet)) === 0, offAnswer.ok ? offAnswer.rows[0]?.v : offAnswer.message)
  ok('…for an owner too', (await v1(f.owner, 'select public.confirm_meeting_entry($1, 45) v', [quiet])) === null && (await entriesOf(quiet)) === 0)
  const kept = await v1<TimeEntry>(f.counselor, 'select public.confirm_meeting_entry($1, 40) v', [before])
  eq('switch off: an entry made before the switch was turned off is still confirmed', [kept?.state, kept?.minutes, await entriesOf(before)], ['confirmed', 40, 1])
  const offAhead = await probe(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [ahead])
  ok('switch off: a meeting whose day has not come is still refused', !offAhead.ok && offAhead.code === '22023', offAhead.ok ? 'it ran' : offAhead.message)
  ok('…and the browser takes the null answer as “nothing made”, not a failure', /confirmMeeting\(meetingId, minutes\) \{\n\s+return write\(\(\) => db\(\)\.rpc\('confirm_meeting_entry'/.test(readFileSync(join(ROOT, 'src/services/billingBackend.ts'), 'utf8')))
}

// ── 4. Invoices' rules ──────────────────────────────────────────────────────

group('4. Invoices’ rules')
{
  const f = await makeFirm('Rules Road Counseling')
  const quin = await addStudent(f, 'Quin', 'Kestrel')
  const plan = await addPlan(f, quin, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  const e1 = await log(f, f.counselor, quin.id, 'Essay review', dayIn(f.L, 5), 60)
  const e2 = await log(f, f.counselor, quin.id, 'Meeting', dayIn(f.L, 6), 30)
  const key = `hours:${f.L}`
  const stateOf = async (id: string) => (await svc('select state from public.time_entries where id = $1', [id]))[0]?.state

  const d1 = await draft(f, plan, key)
  const editLocked = await probe(f.counselor, `select public.edit_time_entry($1, '{"note": "x"}'::jsonb, now()) v`, [e1.id])
  const deleteLocked = await probe(f.owner, `select public.edit_time_entry($1, '{"delete": true}'::jsonb, now()) v`, [e1.id])
  ok('an invoiced entry refuses edit_time_entry, even from an owner', refused(editLocked) && refused(await probe(f.owner, `select public.edit_time_entry($1, '{"minutes": 30}'::jsonb, now()) v`, [e1.id])))
  ok('…and refuses delete', refused(deleteLocked))
  await v1(f.owner, 'select public.delete_invoice_draft($1) v', [d1])
  eq('deleting a draft releases its entries', [await stateOf(e1.id), await stateOf(e2.id)], ['confirmed', 'confirmed'])

  const e3 = await log(f, f.counselor, quin.id, 'Meeting', dayIn(f.T, 1), 15)
  const stale = await probe(f.counselor, `select public.edit_time_entry($1, '{"note": "x"}'::jsonb, '2000-01-01') v`, [e3.id])
  ok('edit_time_entry with an older p_updated_at is refused with PT409', !stale.ok && stale.code === 'PT409', stale.ok ? 'it ran' : stale.code)
  const d2 = await draft(f, plan, key)
  const staleDraft = await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, '2000-01-01') v`, [d2])
  ok('save_invoice_draft with an older p_updated_at is refused with PT409', !staleDraft.ok && staleDraft.code === 'PT409', staleDraft.ok ? 'it ran' : staleDraft.code)
  const staleApprove = await probe(f.owner, `select public.approve_invoice($1, $2::jsonb, '2000-01-01') v`, [d2, JSON.stringify({ ...MESSAGE, toName: 'Mara Kestrel' })])
  ok('approve_invoice with an older p_updated_at is refused with PT409', !staleApprove.ok && staleApprove.code === 'PT409', staleApprove.ok ? 'it ran' : staleApprove.code)
  const d2Now = await invoiceIn(f, d2)
  const saved = await v1<Invoice>(f.owner, 'select public.save_invoice_draft($1, $2::jsonb, null, $3) v', [d2, JSON.stringify([d2Now.lines[0]]), d2Now.updatedAt])
  ok('save_invoice_draft drops a line and gives its entry back', saved.lines.length === 1 && (await stateOf(e2.id)) === 'confirmed' && (await stateOf(e1.id)) === 'invoiced')
  const overSaved = await probe(f.owner, 'select public.save_invoice_draft($1, $2::jsonb, null, now()) v', [d2, JSON.stringify([{ label: 'Meeting', cents: 100, entryId: e2.id }])])
  ok('…and refuses a line for an entry the draft does not hold', refused(overSaved))

  // Approve goes through queue_message.
  const direct = await probe(f.owner, 'select public.queue_message($1::jsonb) v', [JSON.stringify({ studentId: quin.id, toKind: 'parent', parentId: quin.parent, toName: 'Mara Kestrel', channel: 'email', language: 'en', kind: 'invoice', body: 'Pay this.' })])
  ok('a direct queue_message of kind invoice is refused, even from an owner', !direct.ok && direct.code === '42501', direct.ok ? 'it ran' : direct.message)
  const d2Saved = await invoiceIn(f, d2)
  const secret = newSecret()
  const approved = await v1<{ number: string; outboxId: string }>(f.owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [d2, JSON.stringify({ ...MESSAGE, channel: 'text', toName: 'Mara Kestrel' }), d2Saved.updatedAt])
  const [ob] = await svc('select kind, status, channel, body, parent_id, to_kind, trigger from public.outbox where id = $1', [approved.outboxId])
  eq('approve_invoice queues one outbox row: kind invoice, queued, by email (whatever was asked), to the payer, {number} filled in', ob, { kind: 'invoice', status: 'queued', channel: 'email', body: `Invoice ${approved.number} is ready: {{invoice_link}}`, parent_id: quin.parent, to_kind: 'parent', trigger: 'approved' })
  // Every member reads Activity: a counselor without prices must not learn from it who was invoiced, or when.
  ok('…with no Activity line (every member reads Activity)', Number((await svc(`select count(*) n from public.activity where firm_id = $1 and text ilike '%invoice%'`, [f.id]))[0].n) === 0)
  ok('…and nothing else in the outbox for it', Number((await svc(`select count(*) n from public.outbox where firm_id = $1`, [f.id]))[0].n) === 1)
  const whileSending = await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [d2])
  ok('an approved invoice refuses save_invoice_draft while its message waits', refused(whileSending))
  ok('…and no link yet: it is made when the email is sent', Number((await svc('select count(*) n from public.invoice_links where invoice_id = $1', [d2]))[0].n) === 0)
  await sendLink(approved.outboxId, secret)
  await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [approved.outboxId])
  const whenSent = await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [d2])
  ok('a sent invoice refuses save_invoice_draft', refused(whenSent))
  ok('…and delete_invoice_draft', refused(await probe(f.owner, 'select public.delete_invoice_draft($1) v', [d2])))
  ok('…and a second approve_invoice', refused(await probe(f.owner, `select public.approve_invoice($1, $2::jsonb, now()) v`, [d2, JSON.stringify({ ...MESSAGE, toName: 'M' })])))

  // Void, of a sent invoice with no payment on it.
  ok('the parent’s link works before the void', (await page(sha(secret)))?.invoice.number === approved.number)
  await v1(f.owner, 'select public.void_invoice($1) v', [d2])
  eq('void releases the entries (confirmed again)', await stateOf(e1.id), 'confirmed')
  eq('…each line keeps the entry it billed as history only', (await svc('select time_entry_id, released_entry_id from public.invoice_lines where invoice_id = $1', [d2])).map((r) => [r.time_entry_id, r.released_entry_id]), [[null, e1.id]])
  ok('…revokes the link', (await page(sha(secret))) === null && Number((await svc('select count(*) n from public.invoice_links where invoice_id = $1 and revoked_at is null', [d2]))[0].n) === 0)
  {
    // A void that cancels a message still waiting writes no Activity line either.
    const waiting = await draft(f, await addPlan(f, await addStudent(f, 'Wes', 'Halloran'), { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100, payments: [{ due: f.today, cents: 100 }] }), 'payment:1')
    const w = await approve(f, waiting)
    await v1(f.owner, 'select public.void_invoice($1) v', [waiting])
    ok('…and voiding an invoice whose email still waits cancels it with no Activity line', (await svc('select status from public.outbox where id = $1', [w.outboxId]))[0].status === 'cancelled' && Number((await svc(`select count(*) n from public.activity where firm_id = $1 and text ilike '%invoice%'`, [f.id]))[0].n) === 0)
  }
  const redraft = await draft(f, plan, key).catch((e: Error) => e.message)
  ok('…and the same key can be drafted again', typeof redraft === 'string' && /^[0-9a-f-]{36}$/.test(redraft), redraft)
  ok('void refuses a draft', refused(await probe(f.owner, 'select public.void_invoice($1) v', [redraft])))
  const a = await approve(f, redraft)
  await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [a.outboxId])

  // Payments.
  const total = (await invoiceIn(f, redraft)).lines.reduce((n, l) => n + l.cents, 0)
  const over = await probe(f.owner, 'select public.record_payment($1, $2::jsonb) v', [redraft, JSON.stringify({ cents: total + 1, paidOn: f.today, method: 'zelle' })])
  ok('record_payment refuses more than is owed', refused(over))
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [redraft, JSON.stringify({ cents: total - 500, paidOn: f.today, method: 'check' })])
  ok('…and, after a part payment, more than what is still owed', refused(await probe(f.owner, 'select public.record_payment($1, $2::jsonb) v', [redraft, JSON.stringify({ cents: 501, paidOn: f.today, method: 'zelle' })])))
  const d3 = await draft(f, plan, `hours:${f.T}`).catch(() => undefined)
  ok('(this month’s hours are not due yet)', d3 === undefined)
  ok('record_payment refuses a draft', refused(await probe(f.owner, 'select public.record_payment($1, $2::jsonb) v', [(await draft(f, await addPlan(f, await addStudent(f, 'Rae', 'Linden'), { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100, payments: [{ due: f.today, cents: 100 }] }), 'payment:1')), JSON.stringify({ cents: 1, paidOn: f.today, method: 'cash' })])))

  // A part-paid invoice is never voided: the reissue would bill again what was paid.
  const partVoid = await probe(f.owner, 'select public.void_invoice($1) v', [redraft])
  ok('void refuses a part-paid hourly invoice, with 22023 and its words', !partVoid.ok && partVoid.code === '22023' && partVoid.message === 'An invoice with a payment on it can’t be voided.', partVoid.ok ? 'it ran' : `${partVoid.code} ${partVoid.message}`)
  eq('…its entries stay invoiced, its link stays on, and it is not void', [await stateOf(e1.id), await stateOf(e2.id), (await page(a.hash))?.invoice.paidCents, (await svc('select status from public.invoices where id = $1', [redraft]))[0].status], ['invoiced', 'invoiced', total - 500, 'approved'])
  ok('…and its hours cannot be drafted again', refused(await probe(f.owner, 'select public.draft_invoice($1, $2) v', [plan, key])))
  {
    // The probe: a fixed plan of one $1,000 payment, $400 paid, then a void and a second draft.
    const pia = await addStudent(f, 'Pia', 'Orland')
    const fixedPlan = await addPlan(f, pia, { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100000, payments: [{ due: f.today, cents: 100000 }] })
    const inv = await draft(f, fixedPlan, 'payment:1')
    const sent = await approve(f, inv)
    await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [sent.outboxId])
    await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [inv, JSON.stringify({ cents: 40000, paidOn: f.today, method: 'zelle' })])
    const tried = await probe(f.owner, 'select public.void_invoice($1) v', [inv])
    ok('fixed plan, $400 of $1,000 paid: void is refused with 22023 and its words', !tried.ok && tried.code === '22023' && tried.message === 'An invoice with a payment on it can’t be voided.', tried.ok ? 'it ran' : `${tried.code} ${tried.message}`)
    ok('…the same payment cannot be drafted again', refused(await probe(f.owner, 'select public.draft_invoice($1, $2) v', [fixedPlan, 'payment:1'])))
    eq('…and the invoice and the family’s page are as before: part paid, $400 of $1,000', [(await invoiceIn(f, inv)).status, (await page(sent.hash))?.invoice.paidCents, (await page(sent.hash))?.invoice.totalCents], ['part_paid', 40000, 100000])
    // As the student link: an archived student's link opens nothing, the same way a revoked one does.
    await svc('update public.students set archived = true where id = $1', [pia.id])
    ok('invoice_page answers null once the student is archived', (await page(sent.hash)) === null)
    await svc('update public.students set archived = false where id = $1', [pia.id])
    ok('…and the page again once the student is not', (await page(sent.hash))?.invoice.number === sent.number)
  }
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [redraft, JSON.stringify({ cents: 500, paidOn: f.today, method: 'card' })])
  const paidVoid = await probe(f.owner, 'select public.void_invoice($1) v', [redraft])
  ok('void refuses a paid invoice, with the same words', !paidVoid.ok && paidVoid.message === 'An invoice with a payment on it can’t be voided.', paidVoid.ok ? 'it ran' : paidVoid.message)
  eq('revoke_invoice_link turns off the link', [await v1(f.owner, 'select public.revoke_invoice_link($1) v', [redraft]), await page(a.hash)], [1, null])

  // Plans: save_student_plan, inactive plans, the payments' shape.
  const sal = await addStudent(f, 'Sal', 'Moberly')
  const oldPlan = await addPlan(f, sal, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  await log(f, f.counselor, sal.id, 'Meeting', dayIn(f.L, 5), 60)
  const planInput = { studentId: sal.id, kind: 'hours_package', name: '10-hour package', includedMinutes: 600, periodStart: f.today, payerParentId: sal.parent, priceCents: 195000, rateCents: 20000 }
  ok('a counselor cannot save_student_plan', refused(await probe(f.counselor, 'select public.save_student_plan($1::jsonb) v', [JSON.stringify(planInput)])))
  const newPlan = await v1<string>(f.owner, 'select public.save_student_plan($1::jsonb) v', [JSON.stringify(planInput)])
  const salPlans = await svc('select id, active from public.student_plans where student_id = $1', [sal.id])
  ok('save_student_plan makes the new plan the active one and the old one inactive', salPlans.find((r) => r.id === newPlan)?.active === true && salPlans.find((r) => r.id === oldPlan)?.active === false, salPlans)
  eq('…with its terms in the same call', Object.values((await svc('select price_cents, rate_cents from public.student_plan_terms where plan_id = $1', [newPlan]))[0] ?? {}), [195000, 20000])
  ok('draft_invoice refuses a plan that is not active', refused(await probe(f.owner, 'select public.draft_invoice($1, $2) v', [oldPlan, `hours:${f.L}`])))
  const planNow = (await overviewOf(f.owner)).plans.find((x) => x.id === newPlan)
  const stalePlan = await probe(f.owner, `select public.save_student_plan($1::jsonb, '2000-01-01') v`, [JSON.stringify({ ...planInput, id: newPlan, name: 'Renamed' })])
  ok('save_student_plan over a newer row is refused with PT409', !stalePlan.ok && stalePlan.code === 'PT409', stalePlan.ok ? 'it ran' : stalePlan.code)
  ok('…and with the row’s own time it saves', (await probe(f.owner, 'select public.save_student_plan($1::jsonb, $2) v', [JSON.stringify({ ...planInput, id: newPlan, name: 'Renamed' }), planNow?.updatedAt])).ok)
  const badPays = [[{ due: f.today, cents: 1.5 }], [{ due: '2026-02-30', cents: 100 }], [{ due: f.today }], [{ due: f.today, cents: -1 }], { due: f.today, cents: 1 }]
  const takenPays: string[] = []
  for (const pays of badPays) {
    if ((await probe(f.owner, 'select public.save_student_plan($1::jsonb) v', [JSON.stringify({ ...planInput, kind: 'fixed', payments: pays })])).ok) takenPays.push(`save_student_plan ${JSON.stringify(pays)}`)
    if ((await probe('service', 'update public.student_plan_terms set payments = $2::jsonb where plan_id = $1', [newPlan, JSON.stringify(pays)])).ok) takenPays.push(`student_plan_terms ${JSON.stringify(pays)}`)
  }
  for (const pays of [[{ on: 'start', cents: 0.5 }], [{ on: '13', cents: 100 }], [{ on: 'start', cents: -1 }], [{ on: 'start' }]]) {
    if ((await probe(f.owner, `insert into public.plan_templates (firm_id, name, kind, payments) values ($1, 'Odd', 'fixed', $2::jsonb)`, [f.id, JSON.stringify(pays)])).ok) takenPays.push(`plan_templates ${JSON.stringify(pays)}`)
  }
  eq('payments that are not whole cents on a real day (or a start / MM-DD) are refused, in plans and templates', takenPays, [])

  // A repeat with the same client id saves once; no hours in the future.
  const loggedId = randomUUID()
  const logBody = JSON.stringify({ id: loggedId, studentId: sal.id, serviceId: f.service['Essay review'], date: f.today, minutes: 30, note: '' })
  const firstLog = await v1<TimeEntry>(f.counselor, 'select public.log_time($1::jsonb) v', [logBody])
  const secondLog = await probe(f.counselor, 'select public.log_time($1::jsonb) v', [logBody])
  ok('log_time twice with the same id saves one entry', firstLog.id === loggedId && secondLog.ok && Number((await svc('select count(*) n from public.time_entries where id = $1', [loggedId]))[0].n) === 1, secondLog.ok ? undefined : secondLog.message)
  const laterLog = await probe(f.counselor, 'select public.log_time($1::jsonb) v', [JSON.stringify({ studentId: sal.id, serviceId: f.service['Essay review'], date: addDays(f.today, 1), minutes: 30, note: '' })])
  ok('log_time refuses a day later than the firm’s today', refused(laterLog))
  const moveTo = (date: string) => probe(f.counselor, 'select public.edit_time_entry($1, $2::jsonb, $3) v', [loggedId, JSON.stringify({ date }), firstLog.updatedAt])
  const laterEdit = await moveTo(addDays(f.today, 1))
  ok('edit_time_entry refuses moving an entry to a day later than the firm’s today, with log_time’s words and code', !laterEdit.ok && !laterLog.ok && laterEdit.code === '22023' && laterEdit.code === laterLog.code && laterEdit.message === laterLog.message, laterEdit)
  ok('…and still moves it to an earlier day', (await moveTo(addDays(f.today, -1))).ok)

  // Payments while sending, a repeat with the same id, and a payment that keeps a draft from going.
  const tia = await addStudent(f, 'Tia', 'Norwood')
  const tiaPlan = await addPlan(f, tia, { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 200000, payments: [{ due: f.today, cents: 100000 }, { due: f.today, cents: 100000 }] })
  const ti = await draft(f, tiaPlan, 'payment:1')
  const ta = await approve(f, ti)
  ok('record_payment is refused while the invoice is sending', refused(await probe(f.owner, 'select public.record_payment($1, $2::jsonb) v', [ti, JSON.stringify({ cents: 100, paidOn: f.today, method: 'cash' })])))
  await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [ta.outboxId])
  const payId = randomUUID()
  const payBody = JSON.stringify({ id: payId, cents: 1000, paidOn: f.today, method: 'zelle' })
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [ti, payBody])
  const payAgain = await probe(f.owner, 'select public.record_payment($1, $2::jsonb) v', [ti, payBody])
  eq('record_payment twice with the same id records it once', [payAgain.ok, Object.values((await svc('select count(*)::int n, sum(cents)::int c from public.payments where invoice_id = $1', [ti]))[0])], [true, [1, 1000]])
  await svc(`update public.outbox set status = 'cancelled' where id = $1`, [ta.outboxId])
  ok('an invoice with a payment on it is neither deleted nor saved as a draft', refused(await probe(f.owner, 'select public.delete_invoice_draft($1) v', [ti])) && refused(await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [ti])))

  // An approved invoice whose outbox row is gone is not a draft.
  const tg = await draft(f, tiaPlan, 'payment:2')
  const tga = await approve(f, tg)
  await svc('delete from public.outbox where id = $1', [tga.outboxId])
  ok('an approved invoice whose message row is gone is not a draft: it is not saved, deleted or approved again', refused(await probe(f.owner, `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [tg])) && refused(await probe(f.owner, 'select public.delete_invoice_draft($1) v', [tg])) && refused(await probe(f.owner, 'select public.approve_invoice($1, $2::jsonb, now()) v', [tg, JSON.stringify({ ...MESSAGE, toName: 'M' })])))
  const goneStatus = await statusFromParts(f, tg)
  eq('…it shows as invoiceStatus says (sending)', [goneStatus.shown, goneStatus.computed], ['sending', 'sending'])

  // A payer with no email address.
  const uli = await addStudent(f, 'Uli', 'Ponder')
  await svc('update public.parents set email = null where id = $1', [uli.parent])
  const ud = await draft(f, await addPlan(f, uli, { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100, payments: [{ due: f.today, cents: 100 }] }), 'payment:1')
  const noEmail = await probe(f.owner, 'select public.approve_invoice($1, $2::jsonb, now()) v', [ud, JSON.stringify({ ...MESSAGE, channel: 'text', toName: 'Mara Ponder' })])
  ok('approve_invoice refuses a payer with no email address (it never sends by text)', refused(noEmail) && (await svc('select number from public.invoices where id = $1', [ud]))[0].number === null)
}

{
  // A waiting entry whose meeting moved to a day that has not come is never confirmed.
  const f = await makeFirm('Moved Day Counseling')
  const ada = await addStudent(f, 'Ada', 'Greaves')
  const moved = await meeting(f, f.counselor, ada.id, addDays(f.today, -2), '10:00', 30)
  const stays = await meeting(f, f.counselor, ada.id, addDays(f.today, -3), '10:00', 45)
  await v1(f.counselor, 'select public.sync_meeting_entries() v')
  await svc('update public.meetings set date = $2 where id = $1', [moved, addDays(f.today, 3)])
  await v1(f.counselor, 'select public.sync_meeting_entries() v')
  const entryOf = async (m: string) => (await svc('select id, state, date::text d from public.time_entries where meeting_id = $1', [m]))[0] as { id: string; state: string; d: string }
  const ahead = await entryOf(moved)
  eq('(sync moved the waiting entry to its meeting’s new day)', [ahead.state, ahead.d], ['to_confirm', addDays(f.today, 3)])
  const alone = await probe(f.counselor, 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: ahead.id, minutes: 30 }])])
  ok('confirm_time_entries refuses an entry whose day has not come, alone, with log_time’s words and 22023', !alone.ok && alone.code === '22023' && alone.message === 'Time can’t be logged for a day that hasn’t come yet.', alone.ok ? 'it ran' : `${alone.code} ${alone.message}`)
  const owners = await probe(f.owner, 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: ahead.id, minutes: 30 }])])
  ok('…for an owner too', !owners.ok && owners.code === '22023')
  const both = await v1<TimeEntry[]>(f.counselor, 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: ahead.id, minutes: 30 }, { id: (await entryOf(stays)).id, minutes: 45 }])])
  eq('…and among others leaves it out: the others are confirmed, it stays waiting and is not answered', [both.map((e) => e.meetingId), (await entryOf(stays)).state, (await entryOf(moved)).state], [[stays], 'confirmed', 'to_confirm'])
}
{
  // A total of $0 is neither saved on a draft nor approved.
  const f = await makeFirm('Zero Total Counseling')
  const bo = await addStudent(f, 'Bo', 'Harker')
  const plan = await addPlan(f, bo, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  await log(f, f.counselor, bo.id, 'Meeting', dayIn(f.L, 5), 60)
  const d = await draft(f, plan, `hours:${f.L}`)
  const inv = await invoiceIn(f, d)
  const zero = await probe(f.owner, 'select public.save_invoice_draft($1, $2::jsonb, null, $3) v', [d, JSON.stringify(inv.lines.map((l) => ({ ...l, cents: 0 }))), inv.updatedAt])
  ok('save_invoice_draft refuses lines edited to $0, in words', !zero.ok && zero.code === '22023' && zero.message === 'An invoice needs a total above $0.', zero.ok ? 'it saved' : `${zero.code} ${zero.message}`)
  const none = await probe(f.owner, `select public.save_invoice_draft($1, '[]'::jsonb, null, $2) v`, [d, inv.updatedAt])
  ok('…and no lines at all', !none.ok && none.message === 'An invoice needs a total above $0.', none.ok ? 'it saved' : none.message)
  ok('…and still saves a total above $0', (await probe(f.owner, 'select public.save_invoice_draft($1, $2::jsonb, null, $3) v', [d, JSON.stringify(inv.lines.map((l) => ({ ...l, cents: 1 }))), inv.updatedAt])).ok)
  await svc('update public.invoice_lines set cents = 0 where invoice_id = $1', [d])
  const now = await invoiceIn(f, d)
  const approveZero = await probe(f.owner, 'select public.approve_invoice($1, $2::jsonb, $3) v', [d, JSON.stringify({ ...MESSAGE, toName: now.payerName }), now.updatedAt])
  ok('approve_invoice refuses a draft whose total is $0, in the same words, and gives no number', !approveZero.ok && approveZero.message === 'An invoice needs a total above $0.' && (await svc('select number from public.invoices where id = $1', [d]))[0].number === null, approveZero.ok ? 'it approved' : approveZero.message)
}

// ── 5. A counselor's token reads no money ───────────────────────────────────

group('5. A counselor’s token reads no money')
{
  const f = await makeFirm('Access Point Counseling')
  const other = await makeFirm('Elsewhere Advising')
  const sid = await addStudent(f, 'Sid', 'Varley')
  await setRate(f, { counselor: f.counselor }, 16000)
  await setRate(f, { service: 'Family call or email' }, 12000)
  await must(f.owner, `insert into public.plan_templates (firm_id, name, kind, price_cents, included_minutes, rate_cents) values ($1, '10-hour package', 'hours_package', 195000, 600, 20000)`, [f.id])
  await must(f.owner, `update public.billing_settings set pay_text = 'Pay by check to the firm.' where firm_id = $1`, [f.id])
  const plan = await addPlan(f, sid, { kind: 'hourly', name: 'Hourly', start: dayIn(f.L2, 1), rate: 18500 })
  const ownersLogged = await log(f, f.owner, sid.id, 'Essay review', dayIn(f.L, 4), 60)
  const counselorsLogged = await log(f, f.counselor, sid.id, 'Meeting', dayIn(f.L, 5), 45)
  const ownersMeeting = await meeting(f, f.owner, sid.id, addDays(f.today, -1), '09:00', 30)
  const mineMeeting = await meeting(f, f.counselor, sid.id, addDays(f.today, -1), '11:00', 30)
  const mineMeeting2 = await meeting(f, f.counselor, sid.id, addDays(f.today, -2), '11:00', 30)
  await v1(f.counselor, 'select public.sync_meeting_entries() v')
  const entryOf = async (meetingId: string) => (await svc('select id, updated_at from public.time_entries where meeting_id = $1', [meetingId]))[0] as { id: string; updated_at: string }
  const inv = await draft(f, plan, `hours:${f.L}`)
  const sent = await approve(f, inv)
  const paidInv = await draft(f, await addPlan(f, await addStudent(f, 'Ula', 'Brightwater'), { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100000, payments: [{ due: f.today, cents: 100000 }] }), 'payment:1')
  const paidSent = await approve(f, paidInv)
  await svc(`update public.outbox set status = 'sent', sent_at = now() where id = $1`, [paidSent.outboxId])
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [paidInv, JSON.stringify({ cents: 1000, paidOn: f.today, method: 'cash' })])
  const draftLeft = await draft(f, await addPlan(f, await addStudent(f, 'Tam', 'Wexley'), { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100000, payments: [{ due: f.today, cents: 100000 }] }), 'payment:1')
  const studentUser = await person()
  await svc('insert into public.student_accounts (user_id, firm_id, student_id) values ($1, $2, $3)', [studentUser, f.id, sid.id])

  const MONEY = ['billing_rates', 'time_entry_amounts', 'plan_templates', 'student_plan_terms', 'invoices', 'invoice_lines', 'payments', 'invoice_links', 'meeting_counselors']
  const ALL = [...MONEY, 'billing_settings', 'billing_services', 'time_entries', 'student_plans']
  const reads = async (who: Who, tables: string[]) => {
    const seen: string[] = []
    for (const t of tables) {
      const a = await probe(who, `select * from public.${t} where firm_id = $1`, [f.id])
      if (!nothing(a)) seen.push(t)
    }
    return seen
  }
  // An entry's invoice number is the owner-only invoices table's, and sequential: it tells how many invoices the firm has sent.
  const MONEY_KEYS = ['rateCents', 'priceCents', 'payments', 'rates', 'invoices', 'templates', 'payText', 'invoiceNumber']
  const keysIn = (value: unknown, keys: string[]) => keys.filter((k) => JSON.stringify(value).includes(`"${k}"`))
  const ownerCalls = (who: Who) => [
    ['draft_invoice', 'select public.draft_invoice($1, $2) v', [plan, `hours:${f.L}`]],
    ['approve_invoice', 'select public.approve_invoice($1, $2::jsonb, now()) v', [draftLeft, JSON.stringify({ ...MESSAGE, toName: 'M' })]],
    ['void_invoice', 'select public.void_invoice($1) v', [inv]],
    ['record_payment', 'select public.record_payment($1, $2::jsonb) v', [inv, JSON.stringify({ cents: 1, paidOn: f.today, method: 'cash' })]],
    ['save_invoice_draft', `select public.save_invoice_draft($1, '[{"label": "X", "cents": 1}]'::jsonb, null, now()) v`, [draftLeft]],
    ['delete_invoice_draft', 'select public.delete_invoice_draft($1) v', [draftLeft]],
    ['revoke_invoice_link', 'select public.revoke_invoice_link($1) v', [inv]],
  ].map(([name, sql, params]) => ({ who, name: name as string, sql: sql as string, params: params as unknown[] }))
  const letThrough = async (calls: { who: Who; name: string; sql: string; params: unknown[] }[]) => {
    const through: string[] = []
    for (const c of calls) if (!refused(await probe(c.who, c.sql, c.params))) through.push(c.name)
    return through
  }

  eq('a counselor selects no row of any money table (switch off)', await reads(f.counselor, MONEY), [])
  ok('a counselor cannot select billing_settings.invoice_counter', refused(await probe(f.counselor, 'select invoice_counter from public.billing_settings')))
  ok('…nor billing_settings.pay_text (nor can an owner, directly)', refused(await probe(f.counselor, 'select pay_text from public.billing_settings')) && refused(await probe(f.owner, 'select pay_text from public.billing_settings')))
  ok('…but reads the rest of the settings', (await probe(f.counselor, 'select round_step from public.billing_settings where firm_id = $1', [f.id])).ok)
  const co = await overviewOf(f.counselor)
  eq('a counselor’s overview (switch off) carries no money key', keysIn(co, MONEY_KEYS), [])
  eq('…and says so: counselor, amounts false', [co.role, co.amounts], ['counselor', false])
  ok('…but has the hours (minutes, no rate) and the plans (no price)', co.entries.length > 0 && co.plans.length > 0 && co.entries.every((e) => e.rateCents === undefined))
  ok('…and an invoiced entry says only that it is invoiced: no invoice number', co.entries.some((e) => e.state === 'invoiced') && co.entries.every((e) => e.invoiceNumber === undefined))
  ok('…while the owner reads the number on the same entries', (await overviewOf(f.owner)).entries.some((e) => e.state === 'invoiced' && e.invoiceNumber === sent.number))
  {
    // A write answers the entry too: log_time sent again with the id of their own entry, now invoiced, answers that entry.
    const again = await probe(f.counselor, 'select public.log_time($1::jsonb) v', [JSON.stringify({ id: counselorsLogged.id, studentId: sid.id, serviceId: f.service.Meeting, date: dayIn(f.L, 5), minutes: 45, note: '' })])
    const entry = again.ok ? (again.rows[0]?.v as TimeEntry | undefined) : undefined
    ok('…and a write’s answer about an invoiced entry carries no number either', entry?.id === counselorsLogged.id && entry.state === 'invoiced' && entry.invoiceNumber === undefined, again)
  }
  ok('a counselor cannot see the invoice’s outbox row (switch off)', nothing(await probe(f.counselor, 'select 1 from public.outbox where id = $1', [sent.outboxId])))
  const cancel = await probe(f.counselor, 'select public.cancel_message($1) v', [sent.outboxId])
  ok('a counselor cannot cancel_message the invoice (switch off)', !cancel.ok && cancel.code === '42501', cancel.ok ? 'it ran' : cancel.message)
  eq('a counselor calls no owner function (switch off)', await letThrough(ownerCalls(f.counselor)), [])

  await must(f.owner, 'update public.billing_settings set counselors_see_amounts = true where firm_id = $1', [f.id])
  const co2 = await overviewOf(f.counselor)
  eq('switch on: the counselor’s overview has rates and invoices, never templates or the pay text', [co2.amounts, co2.rates !== undefined, co2.invoices !== undefined, keysIn(co2, ['templates', 'payText'])], [true, true, true, []])
  ok('switch on: an invoiced entry carries its invoice number', co2.entries.some((e) => e.state === 'invoiced' && e.invoiceNumber === sent.number))
  eq('switch on: the counselor still selects no row of any money table', await reads(f.counselor, MONEY), [])
  eq('switch on: the counselor still calls no owner function', await letThrough(ownerCalls(f.counselor)), [])
  const cancelOn = await probe(f.counselor, 'select public.cancel_message($1) v', [sent.outboxId])
  ok('switch on: the counselor still cannot cancel_message the invoice', !cancelOn.ok && cancelOn.code === '42501', cancelOn.ok ? 'it ran' : cancelOn.message)
  const writes = [
    ['billing_settings', 'update public.billing_settings set counselors_see_amounts = false, round_step = 1 where firm_id = $1 returning firm_id', [f.id]],
    ['billing_settings pay text', `update public.billing_settings set pay_text = 'Pay me instead.' where firm_id = $1 returning firm_id`, [f.id]],
    ['billing_rates', 'insert into public.billing_rates (firm_id, counselor_id, rate_cents) values ($1, $2, 99999) returning id', [f.id, f.owner]],
    ['billing_rates update', 'update public.billing_rates set rate_cents = 1 where firm_id = $1 returning id', [f.id]],
    ['student_plan_terms', 'update public.student_plan_terms set rate_cents = 1 where plan_id = $1 returning plan_id', [plan]],
    ['student_plans', `update public.student_plans set name = 'Changed' where id = $1 returning id`, [plan]],
    ['plan_templates', `insert into public.plan_templates (firm_id, name, kind) values ($1, 'Mine', 'hourly') returning id`, [f.id]],
    ['billing_services', `insert into public.billing_services (firm_id, name) values ($1, 'Mine') returning id`, [f.id]],
    ['time_entries', 'update public.time_entries set minutes = 999 where firm_id = $1 returning id', [f.id]],
    ['invoices', `update public.invoices set status = 'void' where firm_id = $1 returning id`, [f.id]],
  ] as const
  const wrote: string[] = []
  for (const [name, sql, params] of writes) if (!nothing(await probe(f.counselor, sql, [...params]))) wrote.push(name)
  eq('switch on: the counselor writes no billing setting, rate, term, plan, template, service, entry or invoice', wrote, [])
  ok('switch on: the counselor reads the invoice’s outbox row (as the switch says) but the owner’s settings are unchanged', (await probe(f.counselor, 'select 1 from public.outbox where id = $1', [sent.outboxId])).ok && Number((await svc('select round_step n from public.billing_settings where firm_id = $1', [f.id]))[0].n) === 15)
  await must(f.owner, 'update public.billing_settings set counselors_see_amounts = false where firm_id = $1', [f.id])

  // A counselor's own entries only.
  const ownersWaiting = await entryOf(ownersMeeting)
  const mine = await entryOf(mineMeeting)
  const mine2 = await entryOf(mineMeeting2)
  const notMine = [
    ['confirm', 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: ownersWaiting.id, minutes: 30 }])]],
    ['skip', 'select public.skip_time_entry($1) v', [ownersWaiting.id]],
    ['edit', `select public.edit_time_entry($1, '{"note": "x"}'::jsonb, now()) v`, [ownersWaiting.id]],
    ['edit logged', `select public.edit_time_entry($1, '{"minutes": 15}'::jsonb, now()) v`, [ownersLogged.id]],
    ['delete', `select public.edit_time_entry($1, '{"delete": true}'::jsonb, now()) v`, [ownersWaiting.id]],
  ] as const
  const did: string[] = []
  for (const [name, sql, params] of notMine) if (!refused(await probe(f.counselor, sql, [...params]))) did.push(name)
  eq('a counselor cannot confirm, skip, edit or delete an owner’s entry', did, [])
  ok('a counselor confirms their own', (await probe(f.counselor, 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: mine.id, minutes: 30 }])])).ok)
  ok('…skips their own', (await probe(f.counselor, 'select public.skip_time_entry($1) v', [mine2.id])).ok)
  ok('…and edits their own', (await probe(f.counselor, `select public.edit_time_entry($1, '{"note": "Mine"}'::jsonb, now()) v`, [mine.id])).ok)
  const ownersLater = await meeting(f, f.owner, sid.id, addDays(f.today, -1), '15:00', 30)
  const made = await run(f.counselor, 'select public.confirm_meeting_entry($1, 45) v', [ownersLater])
  const madeRow = (await svc('select state, counselor_id, minutes from public.time_entries where meeting_id = $1', [ownersLater]))[0]
  ok('“Log a meeting” on an owner’s meeting by a counselor makes its entry and leaves it to confirm, with no error', made.ok && madeRow?.state === 'to_confirm' && madeRow.counselor_id === f.owner && madeRow.minutes === 30, made.ok ? (madeRow ?? 'no entry') : made.message)
  ok('an owner may confirm a counselor’s entry', (await probe(f.owner, 'select public.confirm_time_entries($1::jsonb) v', [JSON.stringify([{ id: mine.id, minutes: 30 }])])).ok)

  // A student's own sign-in, the anonymous role, another firm's owner.
  const everyCall = (who: Who) => [
    { who, name: 'sync_meeting_entries', sql: 'select public.sync_meeting_entries() v', params: [] as unknown[] },
    { who, name: 'billing_overview', sql: 'select public.billing_overview() v', params: [] },
    { who, name: 'confirm_time_entries', sql: 'select public.confirm_time_entries($1::jsonb) v', params: [JSON.stringify([{ id: ownersWaiting.id, minutes: 30 }])] },
    { who, name: 'confirm_meeting_entry', sql: 'select public.confirm_meeting_entry($1, 30) v', params: [ownersMeeting] },
    { who, name: 'skip_time_entry', sql: 'select public.skip_time_entry($1) v', params: [ownersWaiting.id] },
    { who, name: 'log_time', sql: 'select public.log_time($1::jsonb) v', params: [JSON.stringify({ studentId: sid.id, serviceId: f.service.Meeting, date: f.today, minutes: 30, note: '' })] },
    { who, name: 'edit_time_entry', sql: `select public.edit_time_entry($1, '{"note": "x"}'::jsonb, now()) v`, params: [ownersLogged.id] },
    ...ownerCalls(who),
    { who, name: 'invoice_page', sql: 'select public.invoice_page($1) v', params: [sent.hash] },
    { who, name: 'cancel_message', sql: 'select public.cancel_message($1) v', params: [sent.outboxId] },
  ]
  eq('a student’s own sign-in reads nothing from any billing table', await reads(studentUser, ALL), [])
  eq('…and is refused by every billing function', await letThrough(everyCall(studentUser)), [])
  eq('anon reads nothing from any billing table', await reads('anon', ALL), [])
  eq('…and is refused by every billing function', await letThrough(everyCall('anon')), [])
  ok('invoice_page cannot be executed by authenticated (an owner) or anon', refused(await probe(f.owner, 'select public.invoice_page($1) v', [sent.hash])) && refused(await probe('anon', 'select public.invoice_page($1) v', [sent.hash])))
  const helpers = ['billing_rate_for_($1)', 'billing_line_rate_($1)', 'billing_freeze_rate_($1)', 'billing_extra_minutes_($1, $1)', 'billing_invoice_status_($1, current_date)', 'billing_invoice_json_($1, current_date)', 'billing_today_($1)', 'billing_amounts_($1)', 'billing_ensure_($1)', 'billing_is_draft_($1)', 'billing_meeting_entry_($1)']
  const helperThrough: string[] = []
  for (const h of helpers) if (!refused(await probe(f.owner, `select public.${h}`, [inv]))) helperThrough.push(h)
  eq('the database’s own helpers cannot be called by a signed-in person', helperThrough, [])
  eq('another firm’s owner reads nothing of this firm', await reads(other.owner, ALL), [])
  const otherCalls = everyCall(other.owner).filter((c) => !['sync_meeting_entries', 'billing_overview', 'invoice_page'].includes(c.name))
  eq('…and every function refuses them this firm’s records', await letThrough(otherCalls), [])
  const theirs = JSON.stringify(await overviewOf(other.owner))
  ok('…and their own overview carries nothing of this firm', ![f.id, sid.id, plan, inv, ownersLogged.id].some((id) => theirs.includes(id)))
}

// ── 6. A family never sees a note ───────────────────────────────────────────

group('6. A family never sees a note')
{
  const f = await makeFirm('Family Gate Counseling')
  const uma = await addStudent(f, 'Uma', 'Ravensworth')
  const vic = await addStudent(f, 'Vic', 'Ostrander')
  const umaPlan = await addPlan(f, uma, { kind: 'hours_package', name: '10-hour package', start: dayIn(f.L2, 1), included: 600, price: 195000, rate: 20000 })
  const vicPlan = await addPlan(f, vic, { kind: 'hours_package', name: '10-hour package', start: dayIn(f.L2, 1), included: 600, price: 195000, rate: 20000 })
  await setRate(f, { counselor: f.counselor }, 17300)
  await log(f, f.counselor, uma.id, 'Essay review', dayIn(f.L, 3), 60, 'Zebrafinch private remark')
  await log(f, f.counselor, uma.id, 'Meeting', dayIn(f.L, 9), 45, 'Marmalade family worry')
  const umaMeeting = await meeting(f, f.counselor, uma.id, dayIn(f.L, 12), '15:00', 30, 'Quillwort meeting title')
  await v1(f.counselor, 'select public.confirm_meeting_entry($1, 30) v', [umaMeeting])
  await log(f, f.counselor, vic.id, 'Essay review', dayIn(f.L, 4), 90, 'Thistledown other family note')
  const vicInv = await draft(f, vicPlan, 'package')
  await approve(f, vicInv)
  const umaInv = await draft(f, umaPlan, 'package')
  const a = await approve(f, umaInv)
  const pg = await page(a.hash)
  const text = JSON.stringify(pg)
  ok('invoice_page answers the invoice', pg?.invoice.number === a.number && pg.studentFirstName === 'Uma')
  eq('…with none of the entries’ notes (logged notes and a meeting’s title)', ['Zebrafinch', 'Marmalade', 'Quillwort'].filter((n) => text.includes(n)), [])
  eq('…no rate: no rateCents, no rate table, no counselor’s rate', ['rateCents', 'rates', '"note"', '17300', '20000'].filter((n) => text.includes(n)), [])
  eq('…and nothing of the other student of the firm', ['Vic', 'Ostrander', vic.id, vic.parent, vicPlan, vicInv, 'Thistledown'].filter((n) => text.includes(n)), [])
  ok('…its recent hours are day, service and minutes only', Array.isArray(pg?.recent) && (pg?.recent?.length ?? 0) === 3 && (pg?.recent ?? []).every((r) => isDeepStrictEqual(Object.keys(r).sort(), ['date', 'minutes', 'service'])))
  eq('…and what was paid on it: nothing yet', pg?.invoice.paidCents, 0)
  await svc(`update public.outbox set status = 'sent' where id = $1`, [a.outboxId])
  await v1(f.owner, 'select public.record_payment($1, $2::jsonb) v', [umaInv, JSON.stringify({ cents: 50000, paidOn: f.today, method: 'zelle' })])
  const partPaid = await page(a.hash)
  eq('part paid: invoice_page answers what was paid, in whole cents, and the invoice is not paid', [partPaid?.invoice.paidCents, partPaid?.invoice.totalCents, partPaid?.invoice.paid], [50000, 195000, false])
  ok('…and the answer still fits ParentInvoicePage, with nothing beyond it', ParentInvoicePage.safeParse(partPaid).success && isDeepStrictEqual(Object.keys(partPaid?.invoice ?? {}).sort(), ['dueOn', 'issuedOn', 'lines', 'number', 'paid', 'paidCents', 'payerName', 'totalCents']))
  await must(f.owner, 'update public.billing_settings set parents_see_hours = false where firm_id = $1', [f.id])
  const quiet = await page(a.hash)
  ok('with “Parents see the hours” off there is no recent', quiet !== null && quiet.recent === undefined && !JSON.stringify(quiet).includes('"recent"'))
  ok('an unknown hash answers null', (await page(sha(newSecret()))) === null)
  ok('a malformed hash answers null', (await page('not-a-hash')) === null)
  await v1(f.owner, 'select public.revoke_invoice_link($1) v', [umaInv])
  ok('a revoked hash answers null', (await page(a.hash)) === null)
  const w = await addStudent(f, 'Wes', 'Abernathy')
  const wPlan = await addPlan(f, w, { kind: 'fixed', name: 'Comprehensive', start: dayIn(f.L2, 1), price: 100000, payments: [{ due: f.today, cents: 50000 }, { due: f.today, cents: 50000 }] })
  const wd = await draft(f, wPlan, 'payment:1')
  const wa = await approve(f, wd)
  await v1(f.owner, 'select public.cancel_message($1) v', [wa.outboxId])
  ok('a draft (approved, its message undone) answers null', (await page(wa.hash)) === null)
  const wv = await draft(f, wPlan, 'payment:2')
  const wva = await approve(f, wv)
  ok('…(it answers while sending)', (await page(wva.hash)) !== null)
  await v1(f.owner, 'select public.void_invoice($1) v', [wv])
  ok('a void invoice answers null', (await page(wva.hash)) === null)
}

await db.close()

// ── 7. The preview backend holds the same rules ─────────────────────────────

group('7. The preview backend holds the same rules')
{
  const seed = buildSeed()
  const students = seed.students
  const sid = (first: string) => students.find((s) => s.firstName === first)?.id ?? first
  const today = '2026-12-06'
  const owner = previewBillingBackend({ role: 'owner', empty: false, students, today })
  const o = await owner.overview()
  ok('the owner’s overview fits the contract', BillingOverview.safeParse(o).success)
  if (!o) throw new Error('the preview gave no overview')
  const c0 = ctxOf(o)
  const entry = (id: string) => o.entries.find((e) => e.id === id) as TimeEntry
  const kevinPlan = planOf(sid('Kevin'), o.plans) as StudentPlan
  eq('Kevin: 1200 minutes, 195 left (the prototype)', [kevinPlan.includedMinutes, minutesLeft(kevinPlan, o.entries, today)], [1200, 195])
  eq('Kevin’s waiting meeting: “2.5 h left after”, and its late-notes flag', [effect(entry('e1'), c0, true), flagsFor(entry('e1'), c0).map(flagText)], [{ text: '2.5 h left after', tone: 'warn' }, ['Booked for 30 min. Notes were logged 45 min after the start.']])
  eq('Sophia’s waiting meeting: “$138.75 at $185/h”', effect(entry('e3'), c0, true), { text: '$138.75 at $185/h' })
  ok('Chloe’s essay comments: “Past the 10 hours in the package by 30 min.”', flagsFor(entry('e11'), c0).map(flagText).includes('Past the 10 hours in the package by 30 min.'))
  eq('Emily’s admin entry: “Not billed”; Emily’s meeting: “Tracked, not billed”', [effect(entry('e9'), c0, true).text, effect(entry('e2'), c0, true).text], ['Not billed', 'Tracked, not billed'])
  const emily = o.invoices?.find((i) => i.id === 'inv-draft-emily')
  eq('Emily’s draft: Payment 2 of 3, $3,000, due Dec 15, no number yet', [emily?.status, emily?.number, emily?.about, emily?.lines.map(lineOf), emily?.dueOn], ['draft', undefined, 'Payment 2 of 3', [{ label: 'Junior and senior comprehensive', detail: 'Payment 2 of 3', cents: 300000, entryId: null }], '2026-12-15'])
  // As invoice_link_for_send and invoice_page: a family's link works for 90 days from the send, then shows as off.
  eq('a sample link sent more than 90 days ago (INV-0037) shows as off; one sent 61 days ago (INV-0039) is on', [o.invoices?.find((i) => i.number === 'INV-0037')?.linkRevoked, o.invoices?.find((i) => i.number === 'INV-0039')?.linkRevoked], [true, false])
  const parentPage = previewInvoicePage(newSecret())
  ok('the preview’s parent page carries what was paid (INV-0039, paid in full)', parentPage?.invoice.paidCents === parentPage?.invoice.totalCents && parentPage?.invoice.paid === true)
  {
    // As invoice_page: an archived student's link opens nothing, as a revoked one. The stand-in made last answers the page.
    const secret = newSecret()
    previewBillingBackend({ role: 'owner', empty: false, students: students.map((x) => (x.id === sid('Aarav') ? { ...x, archived: true } : x)), today })
    ok('preview: an archived student’s invoice page opens nothing', previewInvoicePage(secret) === undefined)
    let archivedNow = false
    previewBillingBackend({ role: 'owner', empty: false, students, today, archived: (id) => archivedNow && id === sid('Aarav') })
    const opened = previewInvoicePage(secret)
    archivedNow = true
    ok('preview: …nor once the page archives the student', opened?.invoice.number === 'INV-0039' && previewInvoicePage(secret) === undefined)
  }
  // A calendar entry keeps no event title: the sample's has an empty note, as the database gives it.
  ok('the sample’s calendar entries carry no event title', o.entries.some((e) => e.source === 'calendar') && o.entries.filter((e) => e.source === 'calendar').every((e) => e.note === ''))
  eq('the preview’s parent page opens the live one, with the student’s first name only', [parentPage?.invoice.number, parentPage?.studentFirstName, 'studentName' in (parentPage?.invoice ?? {}) || JSON.stringify(parentPage ?? {}).includes(`Aarav ${students.find((x) => x.id === sid('Aarav'))?.lastName}`)], ['INV-0039', 'Aarav', false])
  const inv38 = o.invoices?.find((i) => i.number === 'INV-0038')
  eq('INV-0038 is overdue, as the prototype shows it', [inv38?.status, inv38?.about, inv38?.lines.map((l) => [l.label, l.detail, l.cents])], ['overdue', 'October hours', [['Meeting, Oct 22', '1.0 h at $160', 16000], ['Essay review, Oct 26', '1.5 h at $160', 24000]]])
  eq('INV-0040 (December retainer) is sent; INV-0039 and INV-0037 are paid', [o.invoices?.find((i) => i.number === 'INV-0040')?.status, o.invoices?.find((i) => i.number === 'INV-0039')?.status, o.invoices?.find((i) => i.number === 'INV-0037')?.status], ['sent', 'paid', 'paid'])
  const due = dueNow(c0)
  const sophia = due.find((d) => d.studentId === sid('Sophia'))
  // The prototype's draft held the three entries before its week; with real dates the essay comments of Mon, Nov 30 are November's too.
  eq('Sophia’s November hours are ready, with the prototype’s three lines first', [sophia?.key, sophia?.about, sophia?.lines.slice(0, 3).map((l) => [l.label, l.detail, l.cents])], [
    'hours:2026-11',
    'November hours',
    [
      ['Meeting, Nov 10', '1.0 h at $185', 18500],
      ['College list research, Nov 19', '1.5 h at $185', 27750],
      ['Meeting, Nov 24', '1.0 h at $185', 18500],
    ],
  ])
  ok('nothing already invoiced or drafted shows as ready again (no Emily payment 2, no Kevin package)', !due.some((d) => (d.studentId === sid('Emily') && d.key === 'payment:2') || (d.studentId === sid('Kevin') && d.key === 'package')))

  // Draft, approve, void, pay.
  if (sophia) {
    const d1 = await owner.draftInvoice(sophia.planId, sophia.key)
    ok('the owner drafts Sophia’s hours; a second draft of the same key is refused', d1.ok && !(await owner.draftInvoice(sophia.planId, sophia.key)).ok)
    const id1 = d1.ok ? d1.value : ''
    let now = (await owner.overview()) as BillingOverview
    ok('…its entries are invoiced', sophia.entryIds.every((e) => now.entries.find((x) => x.id === e)?.state === 'invoiced'))
    const locked = now.entries.find((x) => x.id === sophia.entryIds[0]) as TimeEntry
    ok('…an invoiced entry refuses edits and removal', !(await owner.editEntry(locked.id, { minutes: 30 }, locked.updatedAt)).ok && !(await owner.removeEntry(locked.id, locked.updatedAt)).ok)
    eq('…the draft’s lines are dueFor’s', now.invoices?.find((i) => i.id === id1)?.lines.map(lineOf), sophia.lines.map(lineOf))
    const deleted = await owner.deleteDraft(id1)
    now = (await owner.overview()) as BillingOverview
    ok('deleting the draft releases its entries (each confirmed again)', deleted.ok && sophia.entryIds.every((e) => now.entries.find((x) => x.id === e)?.state === 'confirmed'))
    const d2 = await owner.draftInvoice(sophia.planId, sophia.key)
    const id2 = d2.ok ? d2.value : ''
    const emilyNow = now.invoices?.find((i) => i.id === 'inv-draft-emily') as Invoice
    const a1 = await owner.approveInvoice(emilyNow.id, { body: 'Invoice {number} is ready: {{invoice_link}}' }, emilyNow.updatedAt)
    const sophiaDraft = ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === id2) as Invoice
    const a2 = await owner.approveInvoice(id2, { body: 'Invoice {number} is ready: {{invoice_link}}' }, sophiaDraft.updatedAt)
    eq('approving gives the next numbers in order: Emily INV-0041, Sophia INV-0042', [a1.ok && a1.value.number, a2.ok && a2.value.number], ['INV-0041', 'INV-0042'])
    ok('…and fills {number} in the message', owner.inspect().messages.some((m) => m.body === 'Invoice INV-0042 is ready: {{invoice_link}}' && m.kind === 'invoice'))
    ok('…a stale approve is refused', !(await owner.approveInvoice(id2, {}, 'old')).ok)
    eq('…Sophia’s invoice is sending', ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === id2)?.status, 'sending')
    owner.messageUndone(a2.ok ? a2.value.outboxId : '')
    const undone = ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === id2) as Invoice
    eq('its message undone, it is a draft again with its number', [undone.status, undone.number], ['draft', 'INV-0042'])
    const a3 = await owner.approveInvoice(id2, { body: 'x {{invoice_link}}' }, undone.updatedAt)
    eq('…approved again it keeps its number', a3.ok && a3.value.number, 'INV-0042')
    owner.messageUndone(a3.ok ? a3.value.outboxId : '', 'failed')
    const failedNow = ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === id2) as Invoice
    eq('its message failed, it shows failed (“Not sent”), keeps its number, and is not a draft', [failedNow.status, failedNow.number, (await owner.saveDraft(id2, failedNow.lines, failedNow.dueOn, failedNow.updatedAt)).ok, (await owner.deleteDraft(id2)).ok], ['failed', 'INV-0042', false, false])
    ok('void releases its entries and shows void', (await owner.voidInvoice(id2)).ok && (await (async () => {
      const v = (await owner.overview()) as BillingOverview
      return v.invoices?.find((i) => i.id === id2)?.status === 'void' && sophia.entryIds.every((e) => v.entries.find((x) => x.id === e)?.state === 'confirmed')
    })()))
    ok('…and the same key can be drafted again', (await owner.draftInvoice(sophia.planId, sophia.key)).ok)
    const v = (await owner.overview()) as BillingOverview
    const daniel = v.invoices?.find((i) => i.number === 'INV-0038') as Invoice
    ok('record payment refuses more than is owed', !(await owner.recordPayment(daniel.id, { cents: 40001, paidOn: today, method: 'zelle' })).ok)
    ok('a part payment on the overdue invoice leaves it overdue', (await owner.recordPayment(daniel.id, { cents: 10000, paidOn: today, method: 'zelle' })).ok && ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === daniel.id)?.status === 'overdue')
    const partVoid = await owner.voidInvoice(daniel.id)
    ok('a part-paid invoice cannot be voided, in the database’s words', !partVoid.ok && partVoid.message === 'An invoice with a payment on it can’t be voided.', partVoid.ok ? 'it voided' : partVoid.message)
    ok('…and it stays as it was, its entries still invoiced', await (async () => {
      const after = (await owner.overview()) as BillingOverview
      const inv = after.invoices?.find((i) => i.id === daniel.id)
      return inv?.status === 'overdue' && inv.lines.every((l) => !l.entryId || after.entries.find((e) => e.id === l.entryId)?.state === 'invoiced')
    })())
    ok('paying the rest makes it paid', (await owner.recordPayment(daniel.id, { cents: 30000, paidOn: today, method: 'check' })).ok && ((await owner.overview()) as BillingOverview).invoices?.find((i) => i.id === daniel.id)?.status === 'paid')
    ok('a paid invoice cannot be voided', !(await owner.voidInvoice(daniel.id)).ok)
    ok('a sent invoice’s draft cannot be saved or deleted', !(await owner.saveDraft(daniel.id, daniel.lines, daniel.dueOn, daniel.updatedAt)).ok && !(await owner.deleteDraft(daniel.id)).ok)
  }

  // One entry per meeting: a meeting that ends while the page is open is made once, a future one never.
  {
    const realNow = Date.now
    const pad = (n: number) => String(n).padStart(2, '0')
    const at = new Date(realNow() + 2 * 60_000)
    const local = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
    const base = { title: 'Check-in', status: 'scheduled' as const, studentId: sid('Mia') }
    const meetings: Meeting[] = [
      { ...base, id: 'preview-ended', date: local, time: `${pad(at.getHours())}:${pad(at.getMinutes())}`, durationMin: 1 },
      { ...base, id: 'preview-future', date: addDays(local, 7), time: '10:00', durationMin: 45 },
    ]
    const live = previewBillingBackend({ role: 'owner', empty: false, students, today, meetings: () => meetings })
    Date.now = () => realNow() + 10 * 60_000
    try {
      const made = [await live.syncMeetings(), await live.syncMeetings(), await live.syncMeetings()]
      const mine = live.inspect().entries.filter((e) => e.meetingId === 'preview-ended' || e.meetingId === 'preview-future')
      eq('preview: syncing three times makes one entry for the meeting that ended, none for the future one', [made, mine.map((e) => [e.meetingId, e.state])], [[1, 0, 0], [['preview-ended', 'to_confirm']]])
      await live.confirmMeeting('preview-ended', 30)
      await live.confirmMeeting('preview-ended', 45)
      eq('preview: “Log a meeting” twice still leaves one entry for it', live.inspect().entries.filter((e) => e.meetingId === 'preview-ended').length, 1)
      const ahead = await live.confirmMeeting('preview-future', 45)
      ok('preview: “Log a meeting” for a meeting whose day has not come is refused, as log_time, and makes nothing', !ahead.ok && ahead.message === (await live.logTime({ studentId: sid('Mia'), serviceId: 'svc-meeting', date: addDays(today, 1), minutes: 30, note: '' }).then((r) => (r.ok ? '' : r.message))) && !live.inspect().entries.some((e) => e.meetingId === 'preview-future'))
      // An entry made while the switch was on (Kevin's waiting meeting), then the switch turned off.
      const waiting = live.inspect().entries.find((e) => e.id === 'e1')
      meetings.push({ ...base, id: 'preview-off', date: addDays(today, -1), time: '10:00', durationMin: 45 })
      ok('(the switch turns off)', (await live.saveSettings({ fromMeetings: false })).ok && waiting?.state === 'to_confirm' && Boolean(waiting.meetingId))
      const off = await live.confirmMeeting('preview-off', 45)
      ok('preview: switch off, “Log a meeting” makes nothing and is not refused', off.ok && !live.inspect().entries.some((e) => e.meetingId === 'preview-off'))
      await live.confirmMeeting(waiting?.meetingId ?? '', 40)
      eq('preview: switch off, an entry made before is still confirmed', [live.inspect().entries.find((e) => e.id === 'e1')?.state, live.inspect().entries.find((e) => e.id === 'e1')?.minutes], ['confirmed', 40])
    } finally {
      Date.now = realNow
    }
  }

  // The counselor: own hours only, no money, no owner writes.
  const counselor = previewBillingBackend({ role: 'counselor', empty: false, students, today })
  const co = (await counselor.overview()) as BillingOverview
  ok('the counselor’s overview fits the contract', BillingOverview.safeParse(co).success)
  const MONEY_KEYS = ['rateCents', 'priceCents', 'payments', 'rates', 'invoices', 'templates', 'payText', 'invoiceNumber']
  ok('the counselor’s overview has invoiced entries (whose numbers it leaves out)', co.entries.some((e) => e.state === 'invoiced'))
  eq('the counselor’s overview carries no money key', MONEY_KEYS.filter((k) => JSON.stringify(co).includes(`"${k}"`)), [])
  eq('…amounts false', co.amounts, false)
  const theirs = co.entries.find((e) => e.id === 'e12') as TimeEntry
  ok('the counselor cannot confirm, skip, edit or remove another counselor’s entry', !(await counselor.confirm([{ id: 'e12', minutes: 45 }])).ok && !(await counselor.skip('e12')).ok && !(await counselor.editEntry('e12', { note: 'x' }, theirs.updatedAt)).ok && !(await counselor.removeEntry('e10', (co.entries.find((e) => e.id === 'e10') as TimeEntry).updatedAt)).ok)
  ok('…confirms their own', (await counselor.confirm([{ id: 'e1', minutes: 45 }])).ok)
  const e6 = co.entries.find((e) => e.id === 'e6') as TimeEntry
  ok('…never moves their own to a day that has not come, as edit_time_entry', !(await counselor.editEntry('e6', { date: addDays(today, 1) }, e6.updatedAt)).ok && (await counselor.editEntry('e6', { date: addDays(e6.date, -1) }, e6.updatedAt)).ok)
  ok('…and skips their own', (await counselor.skip('e4')).ok)
  const ownerOnly = async (b: typeof counselor) => {
    const through: string[] = []
    const tries: [string, () => Promise<{ ok: boolean }>][] = [
      ['saveSettings', () => b.saveSettings({ roundStep: 5 })],
      ['saveService', () => b.saveService({ name: 'Mine', billable: true })],
      ['saveRate', () => b.saveRate({ counselorId: 'u3' }, 1)],
      ['saveTemplate', () => b.saveTemplate({ name: 'Mine', kind: 'hourly' })],
      ['savePlan', () => b.savePlan({ studentId: sid('Mia'), kind: 'hourly', name: 'Hourly', periodStart: today })],
      ['draftInvoice', () => b.draftInvoice('plan-sophia', 'hours:2026-11')],
      ['saveDraft', () => b.saveDraft('inv-draft-emily', [{ label: 'X', cents: 1 }], undefined, 'x')],
      ['deleteDraft', () => b.deleteDraft('inv-draft-emily')],
      ['approveInvoice', () => b.approveInvoice('inv-draft-emily', {}, 'x')],
      ['voidInvoice', () => b.voidInvoice('inv-0040')],
      ['recordPayment', () => b.recordPayment('inv-0038', { cents: 1, paidOn: today, method: 'cash' })],
      ['revokeLink', () => b.revokeLink('inv-0037')],
    ]
    for (const [name, attempt] of tries) if ((await attempt()).ok) through.push(name)
    return through
  }
  eq('the counselor is refused every owner write', await ownerOnly(counselor), [])
  const priced = previewBillingBackend({ role: 'counselor', empty: false, students, today, counselorsSeeAmounts: true })
  const po = (await priced.overview()) as BillingOverview
  eq('with prices on, the counselor reads rates and invoices but never templates or the pay text (as billing_overview answers)', [po.amounts, po.rates !== undefined, po.invoices !== undefined, po.templates === undefined, po.settings.payText === undefined], [true, true, true, true, true])
  eq('…and is still refused every owner write', await ownerOnly(priced), [])

  {
    // As save_student_plan: hours worked under one plan are never billed by another.
    const b = previewBillingBackend({ role: 'owner', empty: false, students, today })
    const view = async () => (await b.overview()) as BillingOverview
    const chloe = (await view()).plans.find((p) => p.id === 'plan-chloe') as StudentPlan
    const chloeHours = (await view()).entries.filter((e) => e.studentId === chloe.studentId && e.state === 'confirmed' && e.date < `${today.slice(0, 7)}-01`)
    ok('(Chloe’s package, invoiced at its price, has confirmed hours from before this month)', chloeHours.length > 0 && Boolean((await view()).invoices?.some((i) => i.planId === chloe.id && i.dueKey === 'package')))
    const saved = await b.savePlan({ id: chloe.id, updatedAt: chloe.updatedAt, studentId: chloe.studentId, kind: 'hourly', name: 'Hourly', periodStart: chloe.periodStart, payerParentId: chloe.payerParentId, rateCents: 18500 })
    const afterChange = await view()
    const changed = afterChange.plans.find((p) => p.id === chloe.id) as StudentPlan
    eq('preview: the probe: Chloe’s package changed to Hourly with the same start gets kindSince today, and none of her hours are ready to invoice', [saved.ok, changed.kind, changed.kindSince, dueFor(changed, ctxOf(afterChange)).map((d) => d.key)], [true, 'hourly', today, []])
    ok('preview: …and draftInvoice refuses them', !(await b.draftInvoice(chloe.id, `hours:${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}`)).ok)
    const renamed = await b.savePlan({ id: chloe.id, updatedAt: changed.updatedAt, studentId: chloe.studentId, kind: 'hourly', name: 'Hourly, renamed', periodStart: chloe.periodStart, payerParentId: chloe.payerParentId, rateCents: 18500 })
    eq('preview: a change that keeps the kind keeps kindSince', [renamed.ok, (await view()).plans.find((p) => p.id === chloe.id)?.kindSince], [true, today])
    const kevin = (await view()).plans.find((p) => p.id === 'plan-kevin') as StudentPlan
    const leftBefore = minutesLeft(kevin, (await view()).entries, today)
    ok('preview: a package never changed keeps its balance and has no kindSince', kevin.kindSince === undefined && leftBefore === 195)
    await b.savePlan({ studentId: kevin.studentId, kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, periodStart: kevin.periodStart, payerParentId: kevin.payerParentId, priceCents: 380000, rateCents: 20000 })
    const fresh = planOf(kevin.studentId, (await view()).plans) as StudentPlan
    eq('preview: a plan chosen afresh after an earlier one counts from today: the earlier plan’s hours are not its', [fresh.id !== kevin.id, fresh.kindSince, minutesLeft(fresh, (await view()).entries, today)], [true, today, 1200])
  }
  {
    // As billing_invoice_status_: payments win over a failed send.
    const b = previewBillingBackend({ role: 'owner', empty: false, students, today })
    const emily = ((await b.overview()) as BillingOverview).invoices?.find((i) => i.id === 'inv-draft-emily') as Invoice
    const a = await b.approveInvoice(emily.id, { body: 'Invoice {number}: {{invoice_link}}' }, emily.updatedAt)
    b.messageUndone(a.ok ? a.value.outboxId : '', 'failed')
    const status = async () => ((await b.overview()) as BillingOverview).invoices?.find((i) => i.id === emily.id)?.status
    const shown = [await status()]
    await b.recordPayment(emily.id, { cents: 100000, paidOn: today, method: 'zelle' })
    shown.push(await status())
    await b.recordPayment(emily.id, { cents: 200000, paidOn: today, method: 'zelle' })
    shown.push(await status())
    eq('preview: a failed send reads Not sent, then Part paid, then Paid once paid in full', shown, ['failed', 'part_paid', 'paid'])
  }
  {
    // As save_invoice_draft: a total of $0 is refused, in the database's words.
    const b = previewBillingBackend({ role: 'owner', empty: false, students, today })
    const emily = ((await b.overview()) as BillingOverview).invoices?.find((i) => i.id === 'inv-draft-emily') as Invoice
    const zero = await b.saveDraft(emily.id, emily.lines.map((l) => ({ ...l, cents: 0 })), emily.dueOn, emily.updatedAt)
    const none = await b.saveDraft(emily.id, [], emily.dueOn, emily.updatedAt)
    eq('preview: saveDraft refuses a total of $0 (and no lines), as save_invoice_draft', [zero.ok ? '' : zero.message, none.ok ? '' : none.message], ['An invoice needs a total above $0.', 'An invoice needs a total above $0.'])
    ok('preview: …and still saves one above $0', (await b.saveDraft(emily.id, emily.lines, emily.dueOn, emily.updatedAt)).ok)
  }
  {
    // As confirm_time_entries: an entry whose day has not come is left out, and refused alone.
    const realNow = Date.now
    const pad = (n: number) => String(n).padStart(2, '0')
    const at = new Date(realNow() + 2 * 60_000)
    const local = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
    const meetings: Meeting[] = [{ id: 'preview-ahead', title: 'Check-in', status: 'scheduled', studentId: sid('Kevin'), date: local, time: `${pad(at.getHours())}:${pad(at.getMinutes())}`, durationMin: 1 }]
    // The page's day is the one before the meeting's, so its entry's day has not come.
    const b = previewBillingBackend({ role: 'owner', empty: false, students, today: addDays(local, -1), meetings: () => meetings })
    Date.now = () => realNow() + 10 * 60_000
    try {
      await b.syncMeetings()
    } finally {
      Date.now = realNow
    }
    const ahead = b.inspect().entries.find((e) => e.meetingId === 'preview-ahead') as TimeEntry
    const alone = await b.confirm([{ id: ahead?.id ?? '', minutes: 30 }])
    const both = await b.confirm([{ id: ahead?.id ?? '', minutes: 30 }, { id: 'e1', minutes: 45 }])
    eq('preview: confirm refuses an entry whose day has not come alone, and leaves it out among others', [ahead?.state, alone.ok ? '' : alone.message, both.ok, b.inspect().entries.find((e) => e.id === ahead?.id)?.state, b.inspect().entries.find((e) => e.id === 'e1')?.state], ['to_confirm', 'Hours are logged for today or a day before.', true, 'to_confirm', 'confirmed'])
  }
}

// ── 8. Source rules ─────────────────────────────────────────────────────────

group('8. Source rules')
{
  const walk = (dir: string): string[] => {
    const at = join(ROOT, dir)
    if (!existsSync(at)) return []
    if (statSync(at).isFile()) return [dir]
    return readdirSync(at).flatMap((name) => walk(join(dir, name)))
  }
  const code = (files: string[]) => files.filter((f) => /\.(ts|tsx)$/.test(f))
  const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
  const all = code(['src', 'server', 'api', 'shared'].flatMap(walk))

  // What makes a model call or builds what goes into one: the assistant, the prompts, the model client and everything that imports them.
  const MODEL = /anthropicClient|from ['"][./]*(?:server\/)?(?:claude|prompts|profilePrompt|promisePrompt)(?:\.js)?['"]|from ['"][./]*agent\//
  const promptFiles = new Set([
    ...all.filter((f) => /^server\/(agent|essays)\//.test(f) || /prompt/i.test(f) || /^server\/(claude|anthropicClient)\.ts$/.test(f)),
    ...all.filter((f) => (f.startsWith('server/') || f.startsWith('api/')) && MODEL.test(read(f))),
    ...['shared/contract.ts', 'shared/agent.ts', 'shared/essayAi.ts', 'src/services/ai.ts', 'src/services/aiClient.ts', 'src/services/agentClient.ts', 'src/lib/facts.ts'].filter((f) => existsSync(join(ROOT, f))),
  ])
  ok(`the files that build a model prompt or the assistant’s tools were found (${promptFiles.size})`, promptFiles.has('server/agent/tools.ts') && promptFiles.has('server/prompts.ts') && promptFiles.has('server/essays/prompts.ts') && promptFiles.has('api/ai.ts'), [...promptFiles])
  const BILLING_WORDS = /shared\/billing|rate_cents|price_cents|time_entries|\binvoices\b|rateCents|priceCents/
  eq('no prompt or assistant file imports shared/billing or names rates, prices, time entries or invoices', [...promptFiles].filter((f) => BILLING_WORDS.test(read(f))), [])

  const billingFiles = [...all, ...(existsSync(join(ROOT, 'preview.billing.ts')) ? ['preview.billing.ts'] : [])].filter((f) => /billing|invoice/i.test(f))
  ok(`the billing files were found (${billingFiles.length})`, billingFiles.includes('shared/billing.ts') && billingFiles.includes('src/services/billing.ts'), billingFiles)
  const loggedMoney = billingFiles.flatMap((f) =>
    read(f)
      .split('\n')
      .map((line, i) => ({ f, i: i + 1, line }))
      .filter(({ line }) => /\b(log|logEvent|logError|console\.\w+)\s*\(/.test(line) && /cents|rate|price|amount/i.test(line)),
  )
  eq('no billing file passes an amount, a rate or a price to a log line', loggedMoney.map(({ f, i }) => `${f}:${i}`), [])
  eq('no billing file imports server/log', billingFiles.filter((f) => /from ['"][./]*(?:server\/)?log(?:\.js)?['"]/.test(read(f))), [])
  const TRANSPORT = /from ['"][^'"]*transport[^'"]*['"]|import\(['"][^'"]*transport/
  eq('no billing file imports a transport', billingFiles.filter((f) => TRANSPORT.test(read(f))), [])
  eq('only the dispatcher (and the fixed wake email and the early access notice) imports a transport', all.filter((f) => !f.startsWith('server/transport/') && TRANSPORT.test(read(f))).sort(), ['server/dispatch.ts', 'server/earlyAccess.ts', 'server/phoneGateway/wake.ts'])
  const sums = read('shared/billing.ts')
  ok('shared/billing.ts reads no clock: no Date.now(), no new Date() without an argument', !/Date\.now\s*\(/.test(sums) && !/new Date\(\s*\)/.test(sums))
  ok('shared/billing.ts makes no network call and reads no store', !/\bfetch\s*\(|from ['"][^'"]*(store|supabase|services)/.test(sums))
  eq('nothing under src/ or server/ reads preview.billing', all.filter((f) => /preview\.billing/.test(read(f))), [])
  // relative() keeps the paths above readable when a check fails.
  ok('(paths are read from the repository root)', relative(ROOT, join(ROOT, 'shared/billing.ts')) === 'shared/billing.ts')
}

finish()
const total = groups.reduce((n, g) => n + g.count, 0)
const failedCount = groups.reduce((n, g) => n + g.failures.length, 0)
const seconds = ((Date.now() - started) / 1000).toFixed(1)
console.log(failedCount ? `\n${failedCount} of ${total} billing checks FAILED (${seconds} s).` : `\nAll ${total} billing checks passed (${seconds} s).`)
process.exit(failedCount ? 1 : 0)
