// The preview's stand-in for the billing tables and functions. PREVIEW ONLY:
// preview.tsx imports this, and nothing under src/ may.
//
// It answers as the database functions do, with the sums of shared/billing.ts,
// so every billing screen can be worked through with no project: one entry per
// meeting, one invoice line per entry, a counselor changes only their own
// hours, owner-only writes are refused for a counselor, an invoiced entry
// cannot be changed, voiding releases entries, the same thing is never
// drafted twice, and numbers go on from the sample's highest.
//
// The sample is the firm of the approved design, with real dates counted from
// `today` so the screens read the same whatever day it is. Nothing is kept
// past a reload, and nothing leaves the page.

import type { StudentHoursLeft } from './shared/studentApi'
import {
  addDays,
  dueFor,
  ENTRY_MIN_MINUTES,
  EntryPatch,
  invoicePaid,
  invoiceStatus,
  invoiceTotal,
  INVOICE_SECRET,
  isLow,
  InvoiceLine as InvoiceLineSchema,
  LogTimeInput as LogTimeSchema,
  minutesLeft,
  monthName,
  periodOf,
  PlanInput as PlanInputSchema,
  PlanTemplate as PlanTemplateSchema,
  rateFor,
  serviceName,
  shortDay,
  usedOn,
  BillingSettings as SettingsSchema,
  DEFAULT_SERVICES,
  DEFAULT_SETTINGS,
  type BillingContext,
  type BillingOverview,
  type BillingRates,
  type BillingResult,
  type BillingService,
  type BillingSettings,
  type Invoice,
  type InvoiceLine,
  type ParentInvoicePage,
  type Payment,
  type PaymentMethod,
  type PlanKind,
  type PlanTemplate,
  type StudentPlan,
  type TimeEntry,
} from './shared/billing'
import { INVOICE_LINK_PLACEHOLDER } from './shared/dispatch'
import { UNDO_SECONDS } from './shared/outbox'
import type { BillingBackend } from './src/services/billingBackend'
import type { ISODate } from './src/lib/dates'
import type { Meeting, OutboxStatus, Student } from './src/types'

export interface PreviewBillingOptions {
  role: 'owner' | 'counselor'
  empty: boolean
  students: Student[]
  today: ISODate
  /** The page's meetings now, for "made when each meeting ended" and "Log a meeting". */
  meetings?: () => Meeting[]
  /** Whether the page has archived this student since it opened: the parent's invoice page then opens nothing. */
  archived?: (studentId: string) => boolean
  /** The status of an outbox message in the page, when the page holds it. */
  outboxStatus?: (outboxId: string) => OutboxStatus | undefined
  /** `&prices=1`: the firm has "Counselors see prices" on, so a counselor's screens can be seen with amounts. */
  counselorsSeeAmounts?: boolean
  /** `&studenthours=1`: the firm has "Students see hours left" on, so the student's page shows the line. */
  studentsSeeHours?: boolean
  /** Called when something changed by itself (an invoice's hold ended), so the screens read again. */
  onChange?: () => void
  /** The page's own outbox: an approved invoice's email is queued there, as approve_invoice calls queue_message, so its Undo and its send work. */
  queue?: (payload: Record<string, unknown>) => void
}

export interface PreviewBillingBackend extends BillingBackend {
  /** The email that carried an invoice was undone in the outbox (or failed): the invoice is a draft again, with its number. */
  messageUndone(outboxId: string, status?: 'cancelled' | 'failed'): void
  /** What the stand-in holds, for a script. */
  inspect(): { entries: TimeEntry[]; invoices: Invoice[]; plans: StudentPlan[]; messages: Record<string, unknown>[] }
}

/** The signed-in person in the preview, an owner or (account=counselor) a counselor. */
const ME = 'u'
const FIRM_NAME = 'Alder & Vine College Counseling'
/** The sample firm's members, by id, as preview.tsx lists them. */
export const PREVIEW_MEMBERS: Record<string, string> = { u: 'Sarah Lindqvist', u2: 'Marcus Oyelaran', u3: 'Dana Whitlock', u4: 'Priya Raman' }
/** The day the approved design was drawn on; every sample date keeps its distance from it. */
const DRAWN_ON = '2026-12-06'

const SAVE_FAILED = 'Couldn’t save. Try again.'
const OWNER_ONLY = 'Only an owner can do that.'
const NOT_YOURS = 'You can change only your own hours.'
const STALE = 'Someone else changed this just before you.'
const FUTURE_DAY = 'Hours are logged for today or a day before.'
/** As save_invoice_draft and approve_invoice. */
const ZERO_TOTAL = 'An invoice needs a total above $0.'
/** As invoice_link_for_send: a family's link works for 90 days from the send. */
const LINK_DAYS = 90

type Stored = 'draft' | 'approved' | 'void'
interface InvoiceRow extends Omit<Invoice, 'status'> {
  stored: Stored
  /** Where its message stands, as the outbox would say. */
  outbox?: OutboxStatus
  approvedAt?: number
  link?: { hash: string; revoked: boolean; expiresOn: string }
  /** Approved and not sent yet: as the dispatcher does, the family's link is made when the message is sent. */
  linkOnSend?: boolean
}
type PlanRow = StudentPlan & { templateId?: string }

const refuse = <T = undefined>(message: string, stale?: boolean): BillingResult<T> => (stale ? { ok: false, message, stale } : { ok: false, message })
const ok = <T = undefined>(value?: T): BillingResult<T> => ({ ok: true, value: value as T })

const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000
const daysBetween = (from: string, to: string) => Math.round(dayNumber(to) - dayNumber(from))
const monthStart = (date: string) => `${date.slice(0, 8)}01`
const later = (a: string, b: string) => (a > b ? a : b)
/** A copy without the named fields. */
function without<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...row }
  for (const key of keys) delete copy[key]
  return copy
}
const isMinutes = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= ENTRY_MIN_MINUTES && n <= 24 * 60

let current: { invoices: () => InvoiceRow[]; page: (number?: string) => ParentInvoicePage | undefined; hoursLeft: (studentId: string) => StudentHoursLeft | undefined } | undefined

export function previewBillingBackend(options: PreviewBillingOptions): PreviewBillingBackend {
  const { role, today } = options
  const owner = role === 'owner'
  const opened = Date.now()
  let last = 0
  /** A save time that always moves forward, so "saved over a newer row" can be told apart. */
  const stamp = () => {
    last = Math.max(Date.now(), last + 1)
    return new Date(last).toISOString()
  }
  let made = 0
  /** Ids made in this session: "-new-" is in no seeded id, so they never clash with one. */
  const newId = (kind: string) => `${kind}-new-${++made}`

  /** A date of the drawn sample, moved to the same distance from today. */
  const on = (drawn: string) => addDays(today, daysBetween(DRAWN_ON, drawn))
  /** The design's `order`: days from the Monday before the day it was drawn on. */
  const ordered = (order: number) => addDays(today, order - 6)

  const student = (first: string) => options.students.find((s) => s.firstName === first)
  const payerOf = (s: Student, written: string) => {
    const name = written.replace(/\s*\(.*\)$/, '')
    return s.parents.find((p) => p.name === name) ?? s.parents.find((p) => p.isPrimary) ?? s.parents[0]
  }

  // ── The firm's records ─────────────────────────────────────────────────────

  let settings: BillingSettings = options.empty
    ? { ...DEFAULT_SETTINGS, updatedAt: stamp() }
    : { ...DEFAULT_SETTINGS, counselorsSeeAmounts: options.counselorsSeeAmounts ?? false, parentsSeeHours: true, studentsSeeHours: options.studentsSeeHours ?? false, fromMeetings: true, fromCalendar: true, roundStep: 15, idleMinutes: 30, payText: 'Pay by Zelle to billing@alderandvine.example, or by check to Alder & Vine College Counseling.', updatedAt: stamp() }

  const SERVICE_IDS = ['svc-meeting', 'svc-essay', 'svc-list', 'svc-app', 'svc-family', 'svc-admin']
  let services: BillingService[] = DEFAULT_SERVICES.map((s, i) => ({ id: SERVICE_IDS[i] ?? `svc-${i}`, name: s.name, billable: s.billable, order: i, archived: false, ...(s.key ? { key: s.key } : {}) }))
  const serviceByKey = (key: string) => services.find((s) => s.id === `svc-${key}`)!

  let rates: BillingRates = options.empty ? { byCounselor: {}, byService: {} } : { byCounselor: { u: 22000, u2: 22000, u3: 16000, u4: 14000 }, byService: { 'svc-family': 12000 } }

  let templates: PlanTemplate[] = options.empty
    ? []
    : [
        { id: 'tpl-1', name: 'Hourly', kind: 'hourly', archived: false, order: 0, updatedAt: stamp() },
        { id: 'tpl-2', name: '10-hour package', kind: 'hours_package', priceCents: 195000, includedMinutes: 600, rateCents: 20000, archived: false, order: 1, updatedAt: stamp() },
        { id: 'tpl-3', name: '20-hour senior package', kind: 'hours_package', priceCents: 380000, includedMinutes: 1200, rateCents: 20000, archived: false, order: 2, updatedAt: stamp() },
        { id: 'tpl-4', name: 'Junior and senior comprehensive', kind: 'fixed', priceCents: 950000, payments: [{ on: 'start', cents: 350000 }, { on: '12-15', cents: 300000 }, { on: '03-01', cents: 300000 }], archived: false, order: 3, updatedAt: stamp() },
        { id: 'tpl-5', name: 'Monthly retainer', kind: 'retainer', priceCents: 60000, includedMinutes: 240, archived: false, order: 4, updatedAt: stamp() },
      ]

  let plans: PlanRow[] = []
  let entries: TimeEntry[] = []
  let invoices: InvoiceRow[] = []
  /** The highest number given so far: the sample's goes to INV-0040. */
  let counter = 0
  const messages: Record<string, unknown>[] = []

  if (!options.empty) {
    // The plans, as the design has them: student, kind, name, payer, start, price, minutes, minutes used before this week, rate, template.
    const PLANS: [string, PlanKind, string, string, string, number | undefined, number | undefined, number, number | undefined, string][] = [
      ['Kevin', 'hours_package', '20-hour senior package', 'Zhang Wei (Dad)', '2026-08-18', 380000, 1200, 945, 20000, 'tpl-3'],
      ['Emily', 'fixed', 'Junior and senior comprehensive', 'Chen Chih-hao (Dad)', '2026-02-02', 950000, undefined, 1890, undefined, 'tpl-4'],
      ['Sophia', 'hourly', 'Hourly', 'Elena Martinez (Mom)', '2026-09-09', undefined, undefined, 0, 18500, 'tpl-1'],
      ['Jason', 'retainer', 'Monthly retainer', 'Wu Jianguo (Dad)', '2026-06-01', 60000, 240, 90, undefined, 'tpl-5'],
      ['Aarav', 'hours_package', '10-hour package', 'Priya Patel (Mom)', '2026-10-06', 195000, 600, 240, 20000, 'tpl-2'],
      ['Daniel', 'hourly', 'Hourly', 'Kim Soo-jin (Mom)', '2026-09-22', undefined, undefined, 0, 18500, 'tpl-1'],
      ['Chloe', 'hours_package', '10-hour package', 'Wang Lei (Dad)', '2026-07-14', 195000, 600, 600, 20000, 'tpl-2'],
      ['Grace', 'fixed', 'Junior and senior comprehensive', 'Huang Mei (Mom)', '2026-01-12', 950000, undefined, 2460, undefined, 'tpl-4'],
      ['Ethan', 'hourly', 'Hourly', 'Parent', '2026-11-03', undefined, undefined, 0, 18500, 'tpl-1'],
    ]
    const PAYMENTS: Record<string, [string, number][]> = {
      Emily: [['2026-02-02', 350000], ['2026-12-15', 300000], ['2027-03-01', 300000]],
      Grace: [['2026-01-12', 350000], ['2026-06-01', 300000], ['2026-10-01', 300000]],
    }
    const opening: Record<string, number> = {}
    for (const [first, kind, name, payer, started, price, included, used, rate, templateId] of PLANS) {
      const s = student(first)
      if (!s) continue
      opening[s.id] = used
      plans.push({
        id: `plan-${first.toLowerCase()}`,
        studentId: s.id,
        kind,
        name,
        includedMinutes: included,
        periodStart: on(started),
        payerParentId: payerOf(s, payer)?.id,
        active: true,
        updatedAt: stamp(),
        priceCents: price,
        rateCents: rate,
        payments: PAYMENTS[first]?.map(([due, cents]) => ({ due: on(due), cents })),
        templateId,
      })
    }

    // The entries of the design. Its `order` places most of them; two older ones keep their written days.
    type Drawn = [id: string, first: string, counselor: string, service: string, date: string, minutes: number, note: string, source: TimeEntry['source'], state: 'to_confirm' | 'confirmed' | 'invoiced', extra?: Partial<TimeEntry>]
    const DRAWN: Drawn[] = [
      ['e1', 'Kevin', 'u', 'meeting', ordered(5), 45, 'Weekly check-in: ED2 decision and essay triage', 'meeting', 'to_confirm', { startTime: '10:00', flags: [{ kind: 'late_notes', bookedMin: 30, afterStartMin: 45 }] }],
      ['e2', 'Emily', 'u', 'meeting', ordered(4), 60, 'Spring course selection', 'meeting', 'to_confirm', { startTime: '16:00' }],
      ['e3', 'Sophia', 'u', 'meeting', ordered(3), 45, 'UC application walk-through', 'meeting', 'to_confirm', { startTime: '16:00' }],
      ['e4', 'Jason', 'u', 'meeting', ordered(2), 30, 'Monthly check-in', 'meeting', 'to_confirm', { startTime: '17:00' }],
      // A calendar entry keeps no event title: its note is empty, and the screens say where it came from.
      ['e5', 'Sophia', 'u', 'family', ordered(2), 30, '', 'calendar', 'to_confirm', { startTime: '15:30', calendarEventId: 'preview-event-1' }],
      ['e6', 'Kevin', 'u', 'essay', ordered(1), 60, 'Personal statement, third draft', 'manual', 'confirmed', { startTime: '18:00' }],
      ['e7', 'Aarav', 'u', 'meeting', ordered(1), 45, 'Activities list', 'meeting', 'confirmed', { startTime: '16:00' }],
      ['e8', 'Sophia', 'u', 'essay', ordered(0), 45, 'UC PIQ 2 comments', 'manual', 'confirmed'],
      ['e9', 'Emily', 'u', 'admin', ordered(0), 30, 'Transcript request follow-up', 'manual', 'confirmed'],
      ['e10', 'Daniel', 'u3', 'meeting', ordered(3), 60, 'UC final check', 'meeting', 'confirmed', { startTime: '15:00' }],
      ['e11', 'Chloe', 'u3', 'essay', ordered(2), 30, 'Supplement comments', 'manual', 'confirmed'],
      ['e12', 'Ethan', 'u4', 'meeting', ordered(1), 45, 'First meeting', 'meeting', 'to_confirm', { startTime: '15:00' }],
      ['e13', 'Sophia', 'u', 'meeting', ordered(-6), 60, 'College list review', 'meeting', 'confirmed', { startTime: '16:00' }],
      ['e14', 'Sophia', 'u', 'list', ordered(-11), 90, 'Reach and target research', 'manual', 'confirmed'],
      ['e15', 'Sophia', 'u', 'meeting', ordered(-20), 60, 'Fall check-in', 'meeting', 'confirmed', { startTime: '16:00' }],
      // Billed on the overdue invoice, at the rate they were confirmed at.
      ['e16', 'Daniel', 'u3', 'meeting', on('2026-10-22'), 60, 'Essay planning', 'meeting', 'invoiced', { startTime: '15:00', rateCents: 16000 }],
      ['e17', 'Daniel', 'u3', 'essay', on('2026-10-26'), 90, 'Personal statement comments', 'manual', 'invoiced', { rateCents: 16000 }],
      ['e18', 'Kevin', 'u', 'meeting', ordered(-8), 60, 'Essay triage', 'meeting', 'confirmed', { startTime: '16:00' }],
      ['e19', 'Kevin', 'u', 'app', ordered(-12), 45, 'UC activities section', 'manual', 'confirmed'],
    ]
    // Within a day the screens show the latest start first, then the latest made: start times and made times
    // are chosen so each day reads in the design's order, and no two of one counselor's entries overlap.
    let meetingN = 0
    for (const [n, [id, first, counselor, service, date, minutes, note, source, state, extra]] of DRAWN.entries()) {
      const s = student(first)
      if (!s) continue
      const svc = serviceByKey(service)
      const at = `${date}T20:00:${String(59 - n).padStart(2, '0')}.000Z`
      entries.push({ id, studentId: s.id, counselorId: counselor, serviceId: svc.id, date, minutes, note, source, state, billable: svc.billable, flags: [], createdAt: at, updatedAt: at, ...(source === 'meeting' ? { meetingId: `preview-meeting-${++meetingN}` } : {}), ...extra })
    }

    // What each plan had used before the design's week, as real history: confirmed meetings inside the plan's
    // period, dated before the week's first day. The design's own older entries (e13 on) are part of that use.
    const EARLIER = new Set(['e13', 'e14', 'e15', 'e16', 'e17', 'e18', 'e19'])
    const weekStart = ordered(0)
    const NOTES = ['Check-in', 'Essay planning', 'College list review', 'Application planning', 'Activities and honors', 'Interview practice']
    const COUNSELOR: Record<string, string> = { Kevin: 'u', Emily: 'u', Jason: 'u', Aarav: 'u', Chloe: 'u3', Grace: 'u2' }
    for (const plan of [...plans]) {
      const first = options.students.find((s) => s.id === plan.studentId)?.firstName ?? ''
      const before = entries.filter((e) => e.studentId === plan.studentId && e.billable && e.state !== 'to_confirm' && EARLIER.has(e.id))
      const total = (opening[plan.studentId] ?? 0) - before.reduce((n, e) => n + e.minutes, 0)
      if (total <= 0) continue
      const from = plan.kind === 'retainer' ? later(monthStart(today), plan.periodStart) : addDays(plan.periodStart, 1)
      const to = addDays(weekStart, -1)
      // A retainer early in the month has no day for it before the week: it starts the month with less used.
      if (from > to) continue
      const chunk = total >= 1500 ? 120 : total > 600 ? 90 : 60
      const n = Math.ceil(total / chunk)
      const span = daysBetween(from, to) + 1
      const svc = serviceByKey('meeting')
      for (let i = 0; i < n; i++) {
        const date = addDays(from, Math.floor(((i + 0.5) * span) / n))
        const at = `${date}T19:00:00.000Z`
        entries.push({ id: `h-${first.toLowerCase()}-${i + 1}`, studentId: plan.studentId, counselorId: COUNSELOR[first] ?? 'u', serviceId: svc.id, date, minutes: i === n - 1 ? total - chunk * (n - 1) : chunk, note: NOTES[i % NOTES.length], source: 'manual', state: 'confirmed', billable: true, flags: [], createdAt: at, updatedAt: at })
      }
    }

    // Every confirmed billable entry has the rate it was confirmed at.
    const ctx = fullContext()
    entries = entries.map((e) => (e.state !== 'to_confirm' && e.billable && e.rateCents === undefined ? { ...e, rateCents: rateFor(e, ctx) } : e))

    // The invoices: the design's six, and four older paid ones so nothing already billed shows as ready again.
    const planOfFirst = (first: string) => plans.find((p) => p.id === `plan-${first.toLowerCase()}`)
    const invoice = (number: string, first: string, about: string, dueKey: string, issued: string, due: string, lines: InvoiceLine[], paid?: [string, PaymentMethod]): void => {
      const plan = planOfFirst(first)
      const s = student(first)
      if (!plan || !s) return
      const payer = s.parents.find((p) => p.id === plan.payerParentId)
      const at = `${issued}T17:00:00.000Z`
      const total = lines.reduce((n, l) => n + l.cents, 0)
      invoices.push({
        id: `inv-${number.slice(4)}`,
        number,
        studentId: s.id,
        planId: plan.id,
        payerParentId: payer?.id,
        payerName: payer?.name ?? '',
        about,
        dueKey,
        issuedOn: issued,
        dueOn: due,
        stored: 'approved',
        outbox: 'sent',
        outboxId: `preview-invoice-message-${number.slice(4)}`,
        link: { hash: '', revoked: false, expiresOn: addDays(issued, LINK_DAYS) },
        lines: lines.map((l, i) => ({ ...l, id: `line-${number.slice(4)}-${i + 1}` })),
        payments: paid ? [{ id: `pay-${number.slice(4)}`, cents: total, paidOn: paid[0], method: paid[1] }] : [],
        createdAt: at,
        updatedAt: at,
      })
      counter = Math.max(counter, Number(number.slice(4)))
    }
    const fixed = 'Junior and senior comprehensive'
    invoice('INV-0032', 'Grace', 'Payment 1 of 3', 'payment:1', on('2026-01-12'), on('2026-01-26'), [{ label: fixed, detail: 'Payment 1 of 3', cents: 350000 }], [on('2026-01-20'), 'check'])
    invoice('INV-0033', 'Emily', 'Payment 1 of 3', 'payment:1', on('2026-02-02'), on('2026-02-16'), [{ label: fixed, detail: 'Payment 1 of 3', cents: 350000 }], [on('2026-02-09'), 'zelle'])
    invoice('INV-0034', 'Grace', 'Payment 2 of 3', 'payment:2', on('2026-06-01'), on('2026-06-15'), [{ label: fixed, detail: 'Payment 2 of 3', cents: 300000 }], [on('2026-06-10'), 'check'])
    invoice('INV-0035', 'Chloe', '10-hour package', 'package', on('2026-07-14'), on('2026-07-28'), [{ label: '10-hour package', cents: 195000 }], [on('2026-07-21'), 'zelle'])
    invoice('INV-0036', 'Grace', 'Payment 3 of 3', 'payment:3', on('2026-10-01'), on('2026-10-15'), [{ label: fixed, detail: 'Payment 3 of 3', cents: 300000 }], [on('2026-10-08'), 'check'])
    invoice('INV-0037', 'Kevin', '20-hour senior package', 'package', on('2026-08-18'), on('2026-09-01'), [{ label: '20-hour senior package', cents: 380000 }], [on('2026-08-25'), 'zelle'])
    invoice('INV-0038', 'Daniel', 'October hours', `hours:${on('2026-10-26').slice(0, 7)}`, on('2026-11-01'), on('2026-11-15'), [
      { label: `Meeting, ${shortDay(on('2026-10-22'))}`, detail: '1.0 h at $160', cents: 16000, entryId: 'e16' },
      { label: `Essay review, ${shortDay(on('2026-10-26'))}`, detail: '1.5 h at $160', cents: 24000, entryId: 'e17' },
    ])
    invoice('INV-0039', 'Aarav', '10-hour package', 'package', on('2026-10-06'), on('2026-10-20'), [{ label: '10-hour package', cents: 195000 }], [on('2026-10-13'), 'zelle'])
    // This month's retainer, issued on the first of the month at the earliest.
    const retainerIssued = later(on('2026-12-01'), monthStart(today))
    invoice('INV-0040', 'Jason', `${monthName(today)} retainer`, `retainer:${today.slice(0, 7)}`, retainerIssued, addDays(retainerIssued, 14), [{ label: `Monthly retainer, ${monthName(today)}`, detail: '4 hours included', cents: 60000 }])
    // Emily's second payment, drafted and waiting. A draft has no number until it is approved.
    const emily = planOfFirst('Emily')
    const emilyStudent = student('Emily')
    if (emily && emilyStudent) {
      const payer = emilyStudent.parents.find((p) => p.id === emily.payerParentId)
      const at = `${on('2026-12-01')}T17:00:00.000Z`
      invoices.push({ id: 'inv-draft-emily', studentId: emilyStudent.id, planId: emily.id, payerParentId: payer?.id, payerName: payer?.name ?? '', about: 'Payment 2 of 3', dueKey: 'payment:2', issuedOn: on('2026-12-01'), dueOn: on('2026-12-15'), stored: 'draft', lines: [{ id: 'line-draft-emily-1', label: fixed, detail: 'Payment 2 of 3', cents: 300000 }], payments: [], createdAt: at, updatedAt: at })
    }
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  function outboxOf(i: InvoiceRow): OutboxStatus | undefined {
    if (i.stored !== 'approved') return undefined
    const inPage = i.outboxId ? options.outboxStatus?.(i.outboxId) : undefined
    if (inPage) return inPage
    if (i.outbox === 'queued' && i.approvedAt !== undefined && Date.now() >= i.approvedAt + UNDO_SECONDS * 1000) return 'sent'
    return i.outbox
  }
  /** As invoice_link_for_send: once the message is sent, the family has a link (the preview's fixed sample one), for 90 days. */
  function linkOf(i: InvoiceRow): InvoiceRow['link'] {
    return i.linkOnSend && outboxOf(i) === 'sent' ? { hash: '', revoked: false, expiresOn: addDays(today, LINK_DAYS) } : i.link
  }
  /** As invoice_page: a link opens nothing once it is revoked or has expired. */
  const linkOff = (link: NonNullable<InvoiceRow['link']>) => link.revoked || link.expiresOn <= today
  function viewInvoice(i: InvoiceRow): Invoice {
    const rest = without(i, 'stored', 'outbox', 'approvedAt', 'link', 'linkOnSend')
    const link = linkOf(i)
    return { ...rest, linkRevoked: link ? linkOff(link) : undefined, status: invoiceStatus({ stored: i.stored, outbox: outboxOf(i), dueOn: i.dueOn, totalCents: invoiceTotal(i), paidCents: invoicePaid(i) }, today) }
  }
  /** The invoice an entry is locked to, if any. */
  function invoiceOfEntry(entryId: string): InvoiceRow | undefined {
    return invoices.find((i) => i.stored !== 'void' && i.lines.some((l) => l.entryId === entryId))
  }
  function viewEntry(e: TimeEntry): TimeEntry {
    const number = e.state === 'invoiced' ? invoiceOfEntry(e.id)?.number : undefined
    const rest = without(e, 'invoiceNumber')
    return number ? { ...rest, invoiceNumber: number } : rest
  }
  /** Everything, as an owner reads it: for the sums inside this stand-in. */
  function fullContext(): BillingContext {
    return { today, settings, services, entries: entries.filter((e) => e.state !== 'skipped').map(viewEntry), plans: plans.map((p) => without(p, 'templateId')), rates, invoices: invoices.map(viewInvoice) }
  }
  const amounts = () => owner || settings.counselorsSeeAmounts

  // ── Rules every write holds ────────────────────────────────────────────────

  const entry = (id: string) => entries.find((e) => e.id === id && e.state !== 'skipped')
  const mayChange = (e: TimeEntry) => owner || e.counselorId === ME
  const frozenRate = (e: TimeEntry) => (e.billable ? rateFor({ ...e, rateCents: undefined }, fullContext()) : undefined)
  const touch = (e: TimeEntry, patch: Partial<TimeEntry>): TimeEntry => ({ ...e, ...patch, updatedAt: stamp() })
  const replace = (next: TimeEntry) => (entries = entries.map((e) => (e.id === next.id ? next : e)))
  const studentKnown = (id: string) => options.students.some((s) => s.id === id)
  const invoice = (id: string) => invoices.find((i) => i.id === id)
  const shownStatus = (i: InvoiceRow) => viewInvoice(i).status
  const setInvoice = (next: InvoiceRow) => (invoices = invoices.map((i) => (i.id === next.id ? next : i)))
  /** Entries named by a draft's lines go back to confirmed. */
  const release = (ids: string[]) => {
    for (const id of ids) {
      const e = entries.find((x) => x.id === id)
      if (e && e.state === 'invoiced') replace(touch(e, { state: 'confirmed' }))
    }
  }

  function confirmOne(e: TimeEntry, minutes: number): TimeEntry {
    const next = { ...e, state: 'confirmed' as const, minutes, flags: e.flags.filter((f) => f.kind !== 'late_notes') }
    return touch(next, { rateCents: frozenRate(next) })
  }

  function meetingEnd(m: Meeting): number {
    const [h, min] = (m.time || '00:00').split(':').map(Number)
    const [y, mo, d] = m.date.split('-').map(Number)
    return new Date(y, mo - 1, d, h || 0, min || 0).getTime() + m.durationMin * 60_000
  }
  function meetingEntry(m: Meeting, state: 'to_confirm' | 'confirmed', minutes: number): TimeEntry {
    const svc = services.find((s) => s.key === 'meeting') ?? services[0]
    const at = stamp()
    const made: TimeEntry = { id: newId('entry'), studentId: m.studentId, counselorId: ME, serviceId: svc.id, date: m.date, startTime: /^\d{2}:\d{2}$/.test(m.time) ? m.time : undefined, minutes, note: m.title.slice(0, 300), source: 'meeting', meetingId: m.id, state, billable: svc.billable, flags: [], createdAt: at, updatedAt: at }
    return state === 'confirmed' ? { ...made, rateCents: frozenRate(made) } : made
  }

  const backend: PreviewBillingBackend = {
    available: async () => true,

    async overview(): Promise<BillingOverview> {
      const money = amounts()
      const ctx = fullContext()
      const { payText, ...plain } = settings
      return {
        role,
        amounts: money,
        today,
        // The pay text is an owner's only, also when counselors see prices.
        settings: owner ? { ...plain, ...(payText !== undefined ? { payText } : {}) } : plain,
        services: [...services].sort((a, b) => a.order - b.order),
        // As billing_entry_json_: the invoice's number, like the rate, only for someone who may read money.
        entries: money ? ctx.entries : ctx.entries.map((e) => without(e, 'rateCents', 'invoiceNumber')),
        plans: money ? ctx.plans : ctx.plans.map((p) => without(p, 'priceCents', 'rateCents', 'payments')),
        ...(money ? { rates, invoices: ctx.invoices ?? [] } : {}),
        ...(owner ? { templates: [...templates].sort((a, b) => a.order - b.order) } : {}),
      }
    },

    async syncMeetings() {
      if (!settings.fromMeetings || !options.meetings) return 0
      const now = Date.now()
      let n = 0
      for (const m of options.meetings()) {
        const end = meetingEnd(m)
        // Only meetings that end while this page is open: the sample's own already have theirs.
        if (end <= opened || end > now || !studentKnown(m.studentId) || entries.some((e) => e.meetingId === m.id)) continue
        entries.push(meetingEntry(m, 'to_confirm', Math.max(ENTRY_MIN_MINUTES, m.durationMin)))
        n++
      }
      return n
    },

    async confirm(list) {
      const found: [TimeEntry, number][] = []
      for (const { id, minutes } of list) {
        const e = entry(id)
        if (!e) return refuse('That entry is not there any more.')
        if (!mayChange(e)) return refuse(NOT_YOURS)
        if (e.state !== 'to_confirm') return refuse('That entry is already confirmed.')
        // As confirm_time_entries: an entry whose day has not come is left out, and refused when it is the only one asked for.
        if (e.date > today) {
          if (list.length === 1) return refuse(FUTURE_DAY)
          continue
        }
        if (!isMinutes(minutes)) return refuse(`An entry is at least ${ENTRY_MIN_MINUTES} minutes.`)
        found.push([e, minutes])
      }
      for (const [e, minutes] of found) replace(confirmOne(e, minutes))
      return ok()
    },

    async confirmMeeting(meetingId, minutes) {
      if (!isMinutes(minutes)) return refuse(`An entry is at least ${ENTRY_MIN_MINUTES} minutes.`)
      const e = entries.find((x) => x.meetingId === meetingId)
      const m = options.meetings?.().find((x) => x.id === meetingId)
      // As confirm_meeting_entry: never for a meeting whose day has not come, as log_time.
      if (m && m.date > today) return refuse(FUTURE_DAY)
      if (!e) {
        if (!m || !studentKnown(m.studentId)) return refuse('That meeting is not there any more.')
        // As confirm_meeting_entry: with "Meetings become hours" off, nothing is made and nothing is refused.
        if (!settings.fromMeetings) return ok()
        entries.push(meetingEntry(m, 'confirmed', minutes))
        return ok()
      }
      // As confirm_meeting_entry: only a waiting entry of the caller's own (or any, for an owner) is confirmed.
      // One already confirmed, skipped or invoiced, or someone else's, is left as it is.
      if (e.state === 'to_confirm' && mayChange(e)) replace(confirmOne(e, minutes))
      return ok()
    },

    async skip(entryId) {
      const e = entry(entryId)
      if (!e) return refuse('That entry is not there any more.')
      if (!mayChange(e)) return refuse(NOT_YOURS)
      if (e.state !== 'to_confirm') return refuse('Only an entry waiting to be confirmed can be skipped.')
      replace(touch(e, { state: 'skipped' }))
      return ok()
    },

    async logTime(input, id) {
      // The same save sent again is already saved.
      if (id && entries.some((e) => e.id === id)) return ok()
      const read = LogTimeSchema.safeParse(input)
      if (!read.success || !isMinutes(read.data.minutes)) return refuse(SAVE_FAILED)
      if (read.data.date > today) return refuse(FUTURE_DAY)
      const svc = services.find((s) => s.id === read.data.serviceId && !s.archived)
      if (!svc || !studentKnown(read.data.studentId)) return refuse(SAVE_FAILED)
      const at = stamp()
      const made: TimeEntry = { id: id ?? newId('entry'), studentId: read.data.studentId, counselorId: ME, serviceId: svc.id, date: read.data.date, minutes: read.data.minutes, note: read.data.note.trim(), source: 'manual', state: 'confirmed', billable: svc.billable, flags: [], createdAt: at, updatedAt: at }
      entries.push({ ...made, rateCents: frozenRate(made) })
      return ok()
    },

    async editEntry(entryId, patch, updatedAt) {
      const e = entry(entryId)
      if (!e) return refuse('That entry is not there any more.')
      if (!mayChange(e)) return refuse(NOT_YOURS)
      if (e.state === 'invoiced') return refuse('This entry is on an invoice. Void the invoice to change it.')
      if (e.updatedAt !== updatedAt) return refuse(STALE, true)
      const read = EntryPatch.safeParse(patch)
      if (!read.success || (read.data.minutes !== undefined && !isMinutes(read.data.minutes))) return refuse(SAVE_FAILED)
      // As edit_time_entry: never moved to a day that has not come.
      if (read.data.date !== undefined && read.data.date !== e.date && read.data.date > today) return refuse(FUTURE_DAY)
      const svc = read.data.serviceId ? services.find((s) => s.id === read.data.serviceId && !s.archived) : undefined
      if (read.data.serviceId && !svc) return refuse(SAVE_FAILED)
      const next = { ...e, ...read.data, ...(read.data.note !== undefined ? { note: read.data.note.trim() } : {}), ...(svc ? { billable: svc.billable } : {}) }
      // A confirmed entry whose service changed is at that service's rate.
      replace(touch(next, e.state === 'confirmed' && svc ? { rateCents: frozenRate({ ...next, rateCents: undefined }) } : {}))
      return ok()
    },

    async removeEntry(entryId, updatedAt) {
      const e = entry(entryId)
      if (!e) return refuse('That entry is not there any more.')
      if (!mayChange(e)) return refuse(NOT_YOURS)
      if (e.state === 'invoiced') return refuse('This entry is on an invoice. Void the invoice to change it.')
      if (e.updatedAt !== updatedAt) return refuse(STALE, true)
      // As edit_time_entry: a logged entry is deleted; a meeting's or a calendar entry is skipped, so it is not made again.
      if (e.source !== 'manual') replace(touch(e, { state: 'skipped' }))
      else entries = entries.filter((x) => x.id !== entryId)
      return ok()
    },

    // ── Owner: setup ──

    async saveSettings(patch, updatedAt) {
      if (!owner) return refuse(OWNER_ONLY)
      const asRead = updatedAt ?? patch.updatedAt
      if (asRead && settings.updatedAt && settings.updatedAt > asRead) return refuse(STALE, true)
      const read = SettingsSchema.safeParse({ ...settings, ...patch })
      if (!read.success) return refuse(SAVE_FAILED)
      settings = { ...read.data, updatedAt: stamp() }
      return ok()
    },

    // The overview carries no updatedAt for a service, so the last save wins, as in the database without one.
    async saveService(service) {
      if (!owner) return refuse(OWNER_ONLY)
      const name = service.name.trim()
      if (!name || name.length > 80) return refuse(SAVE_FAILED)
      if (services.some((s) => s.id !== service.id && !s.archived && s.name.toLowerCase() === name.toLowerCase())) return refuse('There is already a service with that name.')
      if (service.id) {
        const old = services.find((s) => s.id === service.id)
        if (!old) return refuse('That service is not there any more.')
        if (old.key && service.archived) return refuse(`${old.name} is used by entries code makes, so it can’t be archived.`)
        services = services.map((s) => (s.id === service.id ? { ...s, name, billable: service.billable, archived: service.archived ?? s.archived } : s))
      } else {
        services = [...services, { id: newId('svc'), name, billable: service.billable, order: Math.max(-1, ...services.map((s) => s.order)) + 1, archived: service.archived ?? false }]
      }
      return ok()
    },

    async saveRate(target, cents) {
      if (!owner) return refuse(OWNER_ONLY)
      if (cents !== undefined && !(Number.isInteger(cents) && cents >= 0 && cents <= 100_000_000)) return refuse(SAVE_FAILED)
      const [list, key] = 'counselorId' in target ? (['byCounselor', target.counselorId] as const) : (['byService', target.serviceId] as const)
      const next = { ...rates[list] }
      if (cents === undefined) delete next[key]
      else next[key] = cents
      rates = { ...rates, [list]: next }
      return ok()
    },

    async saveTemplate(template) {
      if (!owner) return refuse(OWNER_ONLY)
      const old = template.id ? templates.find((t) => t.id === template.id) : undefined
      if (template.id && !old) return refuse('That plan is not there any more.')
      if (old?.updatedAt && template.updatedAt && old.updatedAt > template.updatedAt) return refuse(STALE, true)
      const read = PlanTemplateSchema.safeParse({ ...without(template, 'updatedAt'), id: old?.id ?? newId('tpl'), archived: template.archived ?? old?.archived ?? false, order: old?.order ?? Math.max(-1, ...templates.map((t) => t.order)) + 1, updatedAt: stamp() })
      if (!read.success) return refuse(SAVE_FAILED)
      templates = old ? templates.map((t) => (t.id === old.id ? read.data : t)) : [...templates, read.data]
      return ok()
    },

    async savePlan(plan) {
      if (!owner) return refuse(OWNER_ONLY)
      const { id, updatedAt, ...input } = plan
      const read = PlanInputSchema.safeParse(input)
      if (!read.success) return refuse(SAVE_FAILED)
      const s = options.students.find((x) => x.id === read.data.studentId)
      if (!s) return refuse(SAVE_FAILED)
      if (read.data.payerParentId && !s.parents.some((p) => p.id === read.data.payerParentId)) return refuse('The payer has to be one of this student’s parents.')
      const old = id ? plans.find((p) => p.id === id) : undefined
      if (id && (!old || old.studentId !== s.id)) return refuse('That plan is not there any more.')
      // As save_student_plan: a change over a newer save is refused.
      if (old?.updatedAt && updatedAt && old.updatedAt > updatedAt) return refuse(STALE, true)
      // As save_student_plan: a plan that replaces another, or whose kind changes, counts hours from today at the earliest.
      const earlier = plans.filter((p) => p.studentId === s.id)
      const kindSince = old ? (old.kind !== read.data.kind ? later(today, old.kindSince ?? today) : old.kindSince) : earlier.length ? earlier.reduce((d, p) => later(d, p.kindSince ?? d), today as string) : undefined
      const next: PlanRow = { ...read.data, ...(kindSince ? { kindSince } : {}), id: old?.id ?? newId('plan'), active: true, updatedAt: stamp() }
      // The student's other active plan stops being the one that counts.
      plans = [...plans.map((p) => (p.studentId === s.id && p.active && p.id !== next.id ? { ...p, active: false, updatedAt: stamp() } : p)).filter((p) => p.id !== next.id), next]
      return ok()
    },

    // ── Owner: invoices ──

    async draftInvoice(planId, key) {
      if (!owner) return refuse(OWNER_ONLY)
      const plan = plans.find((p) => p.id === planId)
      if (!plan) return refuse('That plan is not there any more.')
      if (!plan.active) return refuse('That plan is no longer the student’s plan.')
      if (invoices.some((i) => i.planId === planId && i.stored !== 'void' && i.dueKey === key)) return refuse('That is already on an invoice.')
      const ctx = fullContext()
      const due = dueFor(ctx.plans.find((p) => p.id === planId)!, ctx).find((d) => d.key === key)
      if (!due) return refuse('That is not due yet.')
      if (due.entryIds.some((e) => invoiceOfEntry(e) || entry(e)?.state !== 'confirmed')) return refuse('Some of those hours are already on an invoice.')
      const s = options.students.find((x) => x.id === plan.studentId)
      const payer = s?.parents.find((p) => p.id === plan.payerParentId)
      const at = stamp()
      const made: InvoiceRow = { id: newId('inv'), studentId: plan.studentId, planId, payerParentId: payer?.id, payerName: payer?.name ?? '', about: due.about, dueKey: key, issuedOn: today, dueOn: due.dueOn, stored: 'draft', lines: due.lines.map((l) => ({ ...l, id: newId('line') })), payments: [], createdAt: at, updatedAt: at }
      invoices = [made, ...invoices]
      for (const id of due.entryIds) {
        const e = entries.find((x) => x.id === id)
        if (e) replace(touch(e, { state: 'invoiced' }))
      }
      return ok(made.id)
    },

    async saveDraft(invoiceId, lines, dueOn, updatedAt) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      if (!i) return refuse('That invoice is not there any more.')
      if (shownStatus(i) !== 'draft') return refuse('Only a draft can be changed. Void a sent invoice and draft it again.')
      if (i.payments.length) return refuse('This invoice has payments recorded.')
      if (i.updatedAt !== updatedAt) return refuse(STALE, true)
      const read = lines.map((l) => InvoiceLineSchema.safeParse(l))
      if (read.some((r) => !r.success) || (dueOn !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dueOn))) return refuse(SAVE_FAILED)
      const had = new Set(i.lines.flatMap((l) => (l.entryId ? [l.entryId] : [])))
      const named = lines.flatMap((l) => (l.entryId ? [l.entryId] : []))
      // One line per entry, and only the entries this draft already holds.
      if (new Set(named).size !== named.length || named.some((e) => !had.has(e))) return refuse('Each entry can be on one line of one invoice.')
      if (lines.reduce((n, l) => n + l.cents, 0) <= 0) return refuse(ZERO_TOTAL)
      release([...had].filter((e) => !named.includes(e)))
      setInvoice({ ...i, lines: read.map((r, n) => ({ ...r.data!, id: r.data!.id ?? lines[n].id ?? newId('line') })), dueOn: dueOn ?? i.dueOn, updatedAt: stamp() })
      return ok()
    },

    async deleteDraft(invoiceId) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      if (!i) return refuse('That invoice is not there any more.')
      // As delete_invoice_draft: any draft, also one given a number whose message was undone. Numbers are never reused.
      if (shownStatus(i) !== 'draft') return refuse('Only a draft can be deleted. Void a sent invoice instead.')
      if (i.payments.length) return refuse('This invoice has payments recorded.')
      release(i.lines.flatMap((l) => (l.entryId ? [l.entryId] : [])))
      invoices = invoices.filter((x) => x.id !== invoiceId)
      return ok()
    },

    async approveInvoice(invoiceId, message, updatedAt) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      if (!i) return refuse('That invoice is not there any more.')
      if (shownStatus(i) !== 'draft') return refuse('This invoice was already approved.')
      if (i.updatedAt !== updatedAt) return refuse(STALE, true)
      if (!i.lines.length) return refuse('An invoice needs at least one line.')
      if (invoiceTotal(i) <= 0) return refuse(ZERO_TOTAL)
      const payer = options.students.find((s) => s.id === i.studentId)?.parents.find((p) => p.id === i.payerParentId)
      if (!i.payerParentId || !payer) return refuse('Choose who pays on the student’s plan first.')
      if (!payer.email?.trim()) return refuse('Add an email address for the payer first. An invoice goes by email.')
      // As queue_message: the email carries the link's placeholder, never a link.
      if (![message.body, message.bodyEn ?? INVOICE_LINK_PLACEHOLDER].every((t) => typeof t === 'string' && t.includes(INVOICE_LINK_PLACEHOLDER))) return refuse('The invoice email needs its link.')
      // The number it was given before, if its message was undone; else the next one.
      const number = i.number ?? `INV-${String(++counter).padStart(4, '0')}`
      // As queue_message: the message keeps the id it was given.
      const outboxId = typeof message.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(message.id) ? message.id : crypto.randomUUID()
      const fill = (text: unknown) => (typeof text === 'string' ? text.replaceAll('{number}', number) : text)
      // As approve_invoice: by email, to the payer, whatever the message said.
      const queued = { ...message, id: outboxId, kind: 'invoice', channel: 'email', studentId: i.studentId, parentId: payer.id, toKind: 'parent', toName: typeof message.toName === 'string' && message.toName.trim() ? message.toName : i.payerName, body: fill(message.body), bodyEn: fill(message.bodyEn) }
      messages.push(queued)
      options.queue?.(queued)
      setInvoice({ ...i, number, stored: 'approved', outbox: 'queued', outboxId, approvedAt: Date.now(), issuedOn: today, dueOn: i.dueOn ?? addDays(today, settings.termsDays), link: i.link ? { ...i.link, revoked: true } : undefined, linkOnSend: true, updatedAt: stamp() })
      // The hold ends by itself: the screens read again to see it sent.
      setTimeout(() => options.onChange?.(), UNDO_SECONDS * 1000 + 300)
      return ok({ number, outboxId })
    },

    async voidInvoice(invoiceId) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      if (!i) return refuse('That invoice is not there any more.')
      // As void_invoice: only a sent (or not sent) invoice with no payment on it. Its link is turned off and a waiting message cancelled.
      if (i.payments.length > 0) return refuse('An invoice with a payment on it can’t be voided.')
      if (!['sending', 'failed', 'sent', 'overdue'].includes(shownStatus(i))) return refuse('Only a sent invoice can be voided.')
      const waiting = outboxOf(i) === 'queued'
      release(i.lines.flatMap((l) => (l.entryId ? [l.entryId] : [])))
      // Its lines no longer hold the entries: they can be billed again.
      const link = linkOf(i)
      setInvoice({ ...i, stored: 'void', outbox: waiting ? 'cancelled' : i.outbox, link: link ? { ...link, revoked: true } : undefined, linkOnSend: false, lines: i.lines.map((l) => without(l, 'entryId')), updatedAt: stamp() })
      return ok()
    },

    async recordPayment(invoiceId, payment, id) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      if (!i) return refuse('That invoice is not there any more.')
      // The same save sent again is already recorded.
      if (id && invoices.some((x) => x.payments.some((p) => p.id === id))) return ok()
      if (i.stored !== 'approved' || shownStatus(i) === 'draft') return refuse('A payment is recorded on a sent invoice.')
      if (shownStatus(i) === 'sending') return refuse('Wait until the invoice has gone out.')
      if (!(Number.isInteger(payment.cents) && payment.cents >= 1) || !/^\d{4}-\d{2}-\d{2}$/.test(payment.paidOn)) return refuse(SAVE_FAILED)
      if (payment.cents > invoiceTotal(i) - invoicePaid(i)) return refuse('That is more than is owed on this invoice.')
      const paid: Payment = { id: id ?? newId('pay'), cents: payment.cents, paidOn: payment.paidOn, method: payment.method }
      setInvoice({ ...i, payments: [...i.payments, paid], updatedAt: stamp() })
      return ok()
    },

    async revokeLink(invoiceId) {
      if (!owner) return refuse(OWNER_ONLY)
      const i = invoice(invoiceId)
      const link = i && linkOf(i)
      if (!i || !link) return refuse('This invoice has no link to turn off.')
      setInvoice({ ...i, link: { ...link, revoked: true }, linkOnSend: false, updatedAt: stamp() })
      return ok()
    },

    messageUndone(outboxId, status = 'cancelled') {
      const i = invoices.find((x) => x.outboxId === outboxId)
      if (i && i.stored === 'approved') setInvoice({ ...i, outbox: status, updatedAt: stamp() })
    },

    inspect: () => ({ entries: [...entries], invoices: invoices.map(viewInvoice), plans: [...plans], messages: [...messages] }),
  }

  // The parent's page for the sample's paid 10-hour package invoice, whose link (sent 61 days before today) still works.
  current = {
    invoices: () => invoices,
    // As student_hours_left: only while "Students see hours left" is on, for an active package or retainer; minutes left and nothing else.
    hoursLeft(studentId) {
      const plan = plans.find((p) => p.studentId === studentId && p.active && (p.kind === 'hours_package' || p.kind === 'retainer'))
      if (!settings.studentsSeeHours || !plan) return undefined
      return { leftMinutes: minutesLeft(plan, fullContext().entries, today)!, perMonth: plan.kind === 'retainer' }
    },
    page(number = 'INV-0039') {
      const i = invoices.find((x) => x.number === number)
      const s = options.students.find((x) => x.id === i?.studentId)
      // As invoice_page: the hours of the student's plan as it is now.
      const plan = plans.find((p) => p.studentId === i?.studentId && p.active)
      // As invoice_page: nothing for a revoked or expired link, an invoice that is void or a draft again, or an archived student. One not sent still answers.
      const link = i && linkOf(i)
      if (!i || !s || s.archived || options.archived?.(s.id) || !i.issuedOn || !i.dueOn || (link && linkOff(link)) || i.stored !== 'approved' || ['draft', 'void'].includes(shownStatus(i))) return undefined
      const ctx = fullContext()
      const left = plan && minutesLeft(plan, ctx.entries, today)
      const counted = ctx.entries.filter((e) => e.studentId === s.id && e.billable && (e.state === 'confirmed' || e.state === 'invoiced'))
      return {
        firmName: FIRM_NAME,
        studentFirstName: s.firstName,
        counselorName: PREVIEW_MEMBERS[ME],
        hours: !plan || left === undefined ? undefined : { leftMinutes: left, includedMinutes: plan.includedMinutes ?? 0, usedMinutes: usedOn(plan, ctx.entries, today), since: periodOf(plan, today).from, perMonth: plan.kind === 'retainer', low: isLow(plan, left, settings) },
        recent: settings.parentsSeeHours ? [...counted].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map((e) => ({ date: e.date, service: serviceName(e.serviceId, services), minutes: e.minutes })) : undefined,
        invoice: { number: i.number!, payerName: i.payerName, issuedOn: i.issuedOn, dueOn: i.dueOn, paid: invoiceTotal(i) > 0 && invoicePaid(i) >= invoiceTotal(i), lines: i.lines.map((l) => ({ label: l.label, ...(l.detail ? { detail: l.detail } : {}), cents: l.cents })), totalCents: invoiceTotal(i), paidCents: invoicePaid(i) },
        payText: settings.payText ?? '',
      }
    },
  }

  return backend
}

/** What POST `/api/student` (action `invoice_page`) would answer in the preview: Aarav's paid package invoice (or the sample invoice `number`) for any well-formed secret, until its link is turned off. */
export function previewInvoicePage(secret: string, number?: string): ParentInvoicePage | undefined {
  if (!INVOICE_SECRET.test(secret)) return undefined
  return current?.page(number)
}

/** What GET /api/student's `home.hoursLeft` would be in the preview: nothing unless "Students see hours left" is on. */
export function previewStudentHoursLeft(studentId: string): StudentHoursLeft | undefined {
  return current?.hoursLeft(studentId)
}
