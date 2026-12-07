// Billing, as the browser, the preview backend, the tests and the database all
// read it: hours, plans, rates, invoices and the firm's billing settings.
//
// Money is whole cents and time is whole minutes. Nothing here is asked of a
// model, and no rate, price or amount goes into a prompt, a log line or the
// assistant's tools.
//
// Who reads what is decided by the database, never by the browser:
//   * settings (without the invoice counter and the pay text), services, time
//     entries and a student's plan (kind, name, minutes, payer) are read by
//     every member of the firm;
//   * rates, the rate an entry was confirmed at, prices, payment dates,
//     plan templates, invoices, their lines and payments are read by owners
//     only, and by a counselor only through `billing_overview` while the firm's
//     "Counselors see prices" is on.
// So every money field below is optional, and a counselor's overview simply
// does not carry it.
//
// Part 1 of this file is the contract (shapes). Part 2 is the sums (pure
// functions), used by the browser, the preview backend and the tests; the
// database functions give the same answers.

import { z } from 'zod'

// ── Part 1. The contract ────────────────────────────────────────────────────

const id = z.string().min(1).max(64)
/** A calendar day, "2026-12-06". */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const stamp = z.string().min(1).max(40)
const cents = z.number().int().min(0).max(100_000_000)
const minutes = z.number().int().min(1).max(24 * 60)

export const PLAN_KINDS = ['hourly', 'hours_package', 'fixed', 'retainer'] as const
export type PlanKind = (typeof PLAN_KINDS)[number]
export const KIND_LABEL: Record<PlanKind, string> = { hourly: 'Hourly', hours_package: 'Prepaid hours', fixed: 'Fixed package', retainer: 'Monthly retainer' }

/** `skipped` is kept, never shown again and never billed. `invoiced` is locked to an invoice line. */
export const ENTRY_STATES = ['to_confirm', 'confirmed', 'skipped', 'invoiced'] as const
export type EntryState = (typeof ENTRY_STATES)[number]
export const ENTRY_SOURCES = ['meeting', 'calendar', 'manual'] as const
export type EntrySource = (typeof ENTRY_SOURCES)[number]

/** The length choices in Log time; any whole number of minutes may also be typed. */
export const LOG_MINUTES = [15, 30, 45, 60, 90] as const
/** An entry is never shorter than this. */
export const ENTRY_MIN_MINUTES = 5
export const NOTE_MAX = 300

// Settings ───────────────────────────────────────────────────────────────────

export const ROUND_STEPS = [1, 5, 15] as const
/** "Warn when a package has": 2 hours left, 3 hours left, 20% left. */
export const LOW_LEVELS = ['2h', '3h', '20pct'] as const
export type LowLevel = (typeof LOW_LEVELS)[number]
/** "When a package runs out": bill extra hours at the hourly rate, or track them and bill nothing until renewed. */
export const WHEN_OUT = ['bill', 'hold'] as const
/** "Payment is due": on receipt, 14 or 30 days after the invoice. */
export const TERMS_DAYS = [0, 14, 30] as const
export const IDLE_MINUTES = [15, 30, 60, 150, 240] as const
export const SESSION_HOURS = [12, 24, 168] as const
/** A student's own sign-in: seven days with no activity. */
export const STUDENT_IDLE_MINUTES = 7 * 24 * 60
export const PAY_TEXT_MAX = 400

const oneOf = <T extends readonly number[]>(list: T) => z.number().refine((n): n is T[number] => (list as readonly number[]).includes(n))

export const BillingSettings = z.object({
  roundStep: oneOf(ROUND_STEPS),
  lowLevel: z.enum(LOW_LEVELS),
  whenOut: z.enum(WHEN_OUT),
  termsDays: oneOf(TERMS_DAYS),
  /** "How to pay", printed at the foot of every invoice. Owners (and the parent's page) only. */
  payText: z.string().max(PAY_TEXT_MAX).optional(),
  counselorsSeeAmounts: z.boolean(),
  parentsSeeHours: z.boolean(),
  studentsSeeHours: z.boolean(),
  fromMeetings: z.boolean(),
  fromCalendar: z.boolean(),
  idleMinutes: oneOf(IDLE_MINUTES),
  sessionHours: oneOf(SESSION_HOURS),
  warnBeforeSignOut: z.boolean(),
  updatedAt: stamp.optional(),
})
export type BillingSettings = z.infer<typeof BillingSettings>

/** A firm that has never opened Setup. The database's column defaults are the same values. */
export const DEFAULT_SETTINGS: BillingSettings = {
  roundStep: 15,
  lowLevel: '3h',
  whenOut: 'bill',
  termsDays: 14,
  counselorsSeeAmounts: false,
  parentsSeeHours: true,
  studentsSeeHours: false,
  fromMeetings: true,
  fromCalendar: true,
  idleMinutes: 150,
  sessionHours: 12,
  warnBeforeSignOut: true,
}

// Services ───────────────────────────────────────────────────────────────────

export const BillingService = z.object({
  id,
  name: z.string().trim().min(1).max(80),
  billable: z.boolean(),
  order: z.number().int(),
  archived: z.boolean(),
  /** What the database knows this service as, for the two the code names: a meeting's entry and a family call found on the calendar. */
  key: z.enum(['meeting', 'family']).optional(),
})
export type BillingService = z.infer<typeof BillingService>

/** A new firm's services, in order. `key` marks the two the code itself uses. */
export const DEFAULT_SERVICES: { name: string; billable: boolean; key?: 'meeting' | 'family' }[] = [
  { name: 'Meeting', billable: true, key: 'meeting' },
  { name: 'Essay review', billable: true },
  { name: 'College list research', billable: true },
  { name: 'Application review', billable: true },
  { name: 'Family call or email', billable: true, key: 'family' },
  { name: 'Admin', billable: false },
]

// Time entries ───────────────────────────────────────────────────────────────

/**
 * What code noticed about an entry. `late_notes` and `meeting_changed` are
 * written by the database when it makes or checks a meeting's entry; `overlap`
 * and `over_package` are worked out from the entries on hand (flagsFor).
 */
export const EntryFlag = z.discriminatedUnion('kind', [
  /** Notes were logged more than 10 minutes after the booked end. */
  z.object({ kind: z.literal('late_notes'), bookedMin: z.number().int(), afterStartMin: z.number().int() }),
  /** The meeting was moved or cancelled after its entry was confirmed. */
  z.object({ kind: z.literal('meeting_changed'), what: z.enum(['moved', 'cancelled']) }),
  /** Overlaps another entry of the same counselor. */
  z.object({ kind: z.literal('overlap'), withStudentId: id.optional() }),
  /** Takes a package below zero. */
  z.object({ kind: z.literal('over_package'), overMin: z.number().int(), includedMin: z.number().int() }),
])
export type EntryFlag = z.infer<typeof EntryFlag>

export const TimeEntry = z.object({
  id,
  studentId: id,
  counselorId: id,
  serviceId: id,
  date: day,
  /** "16:00", for an entry made from a meeting or a calendar event; absent for logged time. Used only to find overlaps and to order a day. */
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  minutes,
  /** Kept inside the firm. Never on the parent's page, in an email, or on an invoice. */
  note: z.string().max(NOTE_MAX),
  source: z.enum(ENTRY_SOURCES),
  meetingId: id.optional(),
  calendarEventId: z.string().max(1024).optional(),
  state: z.enum(ENTRY_STATES),
  /** Copied from the service when the entry is made. */
  billable: z.boolean(),
  /** The flags the database wrote. */
  flags: z.array(EntryFlag).catch([]),
  /** The invoice this entry is locked to, once invoiced: its number, or undefined while that invoice is still a draft. Only for someone who may read money, as the rate; anyone else reads only the state. */
  invoiceNumber: z.string().optional(),
  /** Owners (and counselors with prices on): the rate frozen when it was confirmed, in cents an hour. */
  rateCents: cents.optional(),
  createdAt: stamp,
  updatedAt: stamp,
})
export type TimeEntry = z.infer<typeof TimeEntry>

// Plans ──────────────────────────────────────────────────────────────────────

/** One payment of a fixed package. */
export const PlanPayment = z.object({ due: day, cents })
export type PlanPayment = z.infer<typeof PlanPayment>

/** A student's plan. The part every member reads, and (optional, for those who may read money) its terms. */
export const StudentPlan = z.object({
  id,
  studentId: id,
  kind: z.enum(PLAN_KINDS),
  name: z.string().trim().min(1).max(120),
  /** A package's minutes, or a retainer's minutes a month. */
  includedMinutes: z.number().int().min(0).optional(),
  /** The day the plan started. A package's balance counts from here (never before kindSince). */
  periodStart: day,
  /**
   * The day this plan became the student's plan with its kind, when it
   * replaced another plan or its kind was changed: the database sets it,
   * never a person. The plan counts and bills hours only from the later of
   * this and periodStart, so hours worked under one plan are never billed by
   * another. Absent for a student's first plan.
   */
  kindSince: day.optional(),
  /** A package's last day, when it has one. */
  expiresOn: day.optional(),
  /** The parent the invoices go to. */
  payerParentId: id.optional(),
  active: z.boolean(),
  updatedAt: stamp.optional(),
  // Owner-only terms (student_plan_terms).
  priceCents: cents.optional(),
  /** The plan's own hourly rate: an hourly plan's rate, or a package's or retainer's rate for extra hours. */
  rateCents: cents.optional(),
  payments: z.array(PlanPayment).optional(),
})
export type StudentPlan = z.infer<typeof StudentPlan>

/** A payment of a template: at signing, or on a month and day ("12-15"). */
export const TemplatePayment = z.object({ on: z.union([z.literal('start'), z.string().regex(/^\d{2}-\d{2}$/)]), cents })
export type TemplatePayment = z.infer<typeof TemplatePayment>

/** A plan the firm sells. Owner only. */
export const PlanTemplate = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  kind: z.enum(PLAN_KINDS),
  priceCents: cents.optional(),
  includedMinutes: z.number().int().min(0).optional(),
  rateCents: cents.optional(),
  payments: z.array(TemplatePayment).optional(),
  archived: z.boolean(),
  order: z.number().int(),
  updatedAt: stamp.optional(),
})
export type PlanTemplate = z.infer<typeof PlanTemplate>

/** Hourly rates, in cents an hour. Owner only. A missing key is "no rate". */
export const BillingRates = z.object({ byCounselor: z.record(z.string(), cents), byService: z.record(z.string(), cents) })
export type BillingRates = z.infer<typeof BillingRates>

// Invoices ───────────────────────────────────────────────────────────────────

/**
 * What an invoice is shown as. The database stores `draft`, `approved` and
 * `void`; the rest is worked out: `sending` while its message waits in the
 * outbox, `sent` once the outbox sent it, `overdue` past the due date with
 * money still owing, `part_paid` and `paid` from the payments. An approved
 * invoice whose message was undone is a `draft` again, with the number it
 * was given. One whose message failed is `failed` ("Not sent") while nothing
 * is paid on it: it may have reached the family, so it is never a draft
 * again, and it may not have, so it is never `overdue`; it is voided and
 * drafted anew. Payments win over a failed send: `paid` or `part_paid`.
 */
export const INVOICE_STATUSES = ['draft', 'sending', 'failed', 'sent', 'overdue', 'part_paid', 'paid', 'void'] as const
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { draft: 'Draft', sending: 'Sending', failed: 'Not sent', sent: 'Sent', overdue: 'Overdue', part_paid: 'Part paid', paid: 'Paid', void: 'Void' }

export const InvoiceLine = z.object({
  id: id.optional(),
  label: z.string().trim().min(1).max(160),
  detail: z.string().max(160).optional(),
  cents,
  /** The time entry this line bills. One line per entry, ever. */
  entryId: id.optional(),
})
export type InvoiceLine = z.infer<typeof InvoiceLine>

export const PAYMENT_METHODS = ['zelle', 'check', 'card', 'cash', 'other'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = { zelle: 'Zelle', check: 'Check', card: 'Card', cash: 'Cash', other: 'Other' }

export const Payment = z.object({ id, cents: cents.min(1), paidOn: day, method: z.enum(PAYMENT_METHODS) })
export type Payment = z.infer<typeof Payment>

export const Invoice = z.object({
  id,
  /** "INV-0041". Given by the database when the invoice is first approved; a draft that was never approved has none. */
  number: z.string().optional(),
  studentId: id,
  planId: id.optional(),
  payerParentId: id.optional(),
  /** The payer's name as printed, without the relationship. */
  payerName: z.string().max(200),
  /** What a counselor reads under the number: "November hours", "Payment 2 of 3". */
  about: z.string().max(120),
  /** What this invoice bills, so the same thing is never drafted twice: see dueFor. */
  dueKey: z.string().max(120).optional(),
  issuedOn: day.optional(),
  dueOn: day.optional(),
  status: z.enum(INVOICE_STATUSES),
  lines: z.array(InvoiceLine),
  payments: z.array(Payment),
  /** The outbox message that carries it, once approved. */
  outboxId: id.optional(),
  /** True once the parent's private link has been revoked or has expired (90 days after the send). */
  linkRevoked: z.boolean().optional(),
  createdAt: stamp,
  updatedAt: stamp,
})
export type Invoice = z.infer<typeof Invoice>

// The overview ───────────────────────────────────────────────────────────────

/** What `billing_overview` answers for the person asking. */
export const BillingOverview = z.object({
  role: z.enum(['owner', 'counselor']),
  /** Whether this person may read money: an owner, or a counselor while "Counselors see prices" is on. Decided by the database. */
  amounts: z.boolean(),
  /** The firm's own day, in its time zone. */
  today: day,
  settings: BillingSettings,
  services: z.array(BillingService),
  /** Every entry of the firm that is not skipped. */
  entries: z.array(TimeEntry),
  /** Every active plan, and past ones of the students who have one. */
  plans: z.array(StudentPlan),
  // Present only when `amounts`.
  rates: BillingRates.optional(),
  invoices: z.array(Invoice).optional(),
  /** Owners only. */
  templates: z.array(PlanTemplate).optional(),
})
export type BillingOverview = z.infer<typeof BillingOverview>

// What a person sends ────────────────────────────────────────────────────────

export const LogTimeInput = z.object({ studentId: id, serviceId: id, date: day, minutes, note: z.string().max(NOTE_MAX) })
export type LogTimeInput = z.infer<typeof LogTimeInput>

export const EntryPatch = z.object({ serviceId: id.optional(), date: day.optional(), minutes: minutes.optional(), note: z.string().max(NOTE_MAX).optional() })
export type EntryPatch = z.infer<typeof EntryPatch>

/** Recording a payment: an amount, a date and how it was paid. */
export const PaymentInput = z.object({ cents: cents.min(1), paidOn: day, method: z.enum(PAYMENT_METHODS) })
export type PaymentInput = z.infer<typeof PaymentInput>

/** Choosing or changing a student's plan (owner). */
export const PlanInput = StudentPlan.omit({ id: true, updatedAt: true, active: true, kindSince: true }).extend({ templateId: id.optional() })
export type PlanInput = z.infer<typeof PlanInput>

/** One answer shape for every write: done, or one plain sentence. `stale` is a save over a newer row. */
export type BillingResult<T = undefined> = { ok: true; value: T } | { ok: false; message: string; stale?: boolean }

// The parent's page ──────────────────────────────────────────────────────────

/**
 * Everything `POST /api/student` (action `invoice_page`) answers for a valid, unrevoked secret, and
 * nothing else. Never a note, a rate table, or anything of another family.
 */
export const ParentInvoicePage = z.object({
  firmName: z.string(),
  studentFirstName: z.string(),
  counselorName: z.string(),
  /** A package's or a retainer's hours; absent for an hourly or a fixed plan. */
  hours: z.object({ leftMinutes: z.number().int(), includedMinutes: z.number().int(), usedMinutes: z.number().int(), since: day, perMonth: z.boolean(), /** A package at or under the firm's low level (isLow). */ low: z.boolean().optional() }).optional(),
  /** Only while "Parents see the hours behind an invoice" is on: newest first, at most 20. */
  recent: z.array(z.object({ date: day, service: z.string(), minutes: z.number().int() })).optional(),
  invoice: z.object({
    number: z.string(),
    payerName: z.string(),
    issuedOn: day,
    dueOn: day,
    paid: z.boolean(),
    lines: z.array(z.object({ label: z.string(), detail: z.string().optional(), cents })),
    totalCents: cents,
    /** What was paid so far, in whole cents. */
    paidCents: cents.optional(),
  }),
  payText: z.string(),
})
export type ParentInvoicePage = z.infer<typeof ParentInvoicePage>

/** The secret in `/invoice#<secret>`: 32 random bytes, base64url. Stored only as its SHA-256. */
export const INVOICE_SECRET = /^[A-Za-z0-9_-]{43}$/
/** The action of POST /api/student that reads a parent's invoice page. */
export const INVOICE_ACTION = 'invoice_page'
export const InvoiceRequest = z.object({ action: z.literal(INVOICE_ACTION), secret: z.string().regex(INVOICE_SECRET) })

// Billing notes ──────────────────────────────────────────────────────────────

/** The two notes code drafts for Approve: a package running low, an invoice past due. */
export const BILLING_NOTE_KINDS = ['low_hours', 'overdue'] as const
export type BillingNoteKind = (typeof BILLING_NOTE_KINDS)[number]

// ── Part 2. The sums ────────────────────────────────────────────────────────
//
// The signatures below are fixed. Every function is pure: no clock, no
// network, no store. `today` always comes in through the context.

/** Everything the sums read. A counselor's context has no `rates` and no `invoices`, and its plans carry no prices. */
export interface BillingContext {
  today: string
  settings: BillingSettings
  services: BillingService[]
  entries: TimeEntry[]
  plans: StudentPlan[]
  rates?: BillingRates
  invoices?: Invoice[]
}

/** Something code found due: one row of "Ready to invoice", and the draft it would make. */
export interface DueItem {
  /**
   * What is billed, unique within a plan: `hours:2026-11` (an hourly plan's
   * confirmed entries through the end of that month), `package` (a package's
   * price, when the plan starts), `payment:2` (a fixed plan's second payment),
   * `retainer:2026-12` (that month's fee), `extra:2026-11` (hours past a
   * package or a retainer through the end of that month).
   */
  key: string
  planId: string
  studentId: string
  /** "November hours", "Payment 2 of 3", "December retainer", "20-hour senior package", "Extra hours, November". */
  about: string
  /** The line under the student's name in "Ready to invoice": "Hourly · 3 confirmed entries in November · 3.5 h". */
  sub: string
  entryIds: string[]
  lines: InvoiceLine[]
  totalCents: number
  /** The due date a draft made today would carry. */
  dueOn: string
}

// Days are 'YYYY-MM-DD' strings read and written in UTC, so no time zone can shift one.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_MS = 24 * 60 * 60 * 1000

const parts = (date: string) => ({ y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) })
const toMs = (date: string) => {
  const { y, m, d } = parts(date)
  return Date.UTC(y, m - 1, d)
}
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const monthStart = (date: string) => `${date.slice(0, 7)}-01`
const monthEnd = (date: string) => {
  const { y, m } = parts(date)
  return fromMs(Date.UTC(y, m, 0))
}
/** The last day of the calendar month before the one that holds `today`. */
const lastMonthEnd = (today: string) => addDays(monthStart(today), -1)
const later = (a: string, b: string) => (a > b ? a : b)
const within = (date: string, period: { from: string; to?: string }) => date >= period.from && (period.to === undefined || date <= period.to)

/** The first day whose hours are the plan's: its start, or the day it took its kind when that is later. */
const startOf = (plan: StudentPlan) => later(plan.periodStart, plan.kindSince ?? plan.periodStart)

/** Whether an entry counts against its student's plan: confirmed or invoiced, and billable. */
const counted = (e: TimeEntry, studentId: string) => e.studentId === studentId && e.billable && (e.state === 'confirmed' || e.state === 'invoiced')
const hasMinutes = (plan: StudentPlan) => plan.kind === 'hours_package' || plan.kind === 'retainer'

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** The order a period's entries are counted in: date, start time (none last), createdAt, id. */
const byOrder = (a: TimeEntry, b: TimeEntry) =>
  cmp(a.date, b.date) ||
  (a.startTime === b.startTime ? 0 : a.startTime === undefined ? 1 : b.startTime === undefined ? -1 : cmp(a.startTime, b.startTime)) ||
  cmp(a.createdAt, b.createdAt) ||
  cmp(a.id, b.id)

/** The days that count for an entry's extra minutes: the package's period, or the retainer month that holds the entry. */
const extraPeriod = (entry: TimeEntry, plan: StudentPlan, today: string) =>
  plan.kind === 'retainer' ? { from: later(monthStart(entry.date), startOf(plan)), to: monthEnd(entry.date) } : periodOf(plan, today)

/** The minutes counted in the entry's period up to and including it, in order; undefined when it does not count there. */
function usedThrough(entry: TimeEntry, plan: StudentPlan, entries: TimeEntry[], today: string): number | undefined {
  if (!hasMinutes(plan) || !counted(entry, plan.studentId)) return undefined
  const period = extraPeriod(entry, plan, today)
  if (!within(entry.date, period)) return undefined
  const list = entries.filter((e) => e.id !== entry.id && counted(e, plan.studentId) && within(e.date, period))
  list.push(entry)
  list.sort(byOrder)
  let run = 0
  for (const e of list) {
    run += e.minutes
    if (e.id === entry.id) break
  }
  return run
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "$1,950", "$160.50". */
export function money(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}
/** "1.0 h", "0.75 h": one decimal on the half hour, two otherwise. */
export function hours(minutes: number): string {
  return `${Number.isInteger(minutes / 30) ? (minutes / 60).toFixed(1) : (minutes / 60).toFixed(2)} h`
}
/** "45 min", "1 h", "1 h 30 min". */
export function clock(minutes: number): string {
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
}
/** "Sat, Dec 5". */
export function dayLabel(date: string): string {
  return `${WEEKDAYS[new Date(toMs(date)).getUTCDay()]}, ${shortDay(date)}`
}
/** "Dec 5". */
export function shortDay(date: string): string {
  const { m, d } = parts(date)
  return `${MONTHS[m - 1].slice(0, 3)} ${d}`
}
/** "November". */
export function monthName(date: string): string {
  return MONTHS[parts(date).m - 1]
}
/** `date` moved by whole days. */
export function addDays(date: string, days: number): string {
  return fromMs(toMs(date) + days * DAY_MS)
}
/** The Monday-to-Sunday week that holds `today`. */
export function weekOf(today: string): { from: string; to: string } {
  const from = addDays(today, -((new Date(toMs(today)).getUTCDay() + 6) % 7))
  return { from, to: addDays(from, 6) }
}

/** The student's active plan. */
export function planOf(studentId: string, plans: StudentPlan[]): StudentPlan | undefined {
  return plans.find((p) => p.studentId === studentId && p.active)
}
export function serviceName(serviceId: string, services: BillingService[]): string {
  return services.find((s) => s.id === serviceId)?.name ?? serviceId
}

/** A length moved to the firm's rounding step: to the nearest step, never below ENTRY_MIN_MINUTES. */
export function roundTo(minutes: number, step: number): number {
  return Math.max(ENTRY_MIN_MINUTES, Math.round(minutes / step) * step)
}
/** One press of the stepper: up or down by the step, never below ENTRY_MIN_MINUTES. */
export function stepMinutes(minutes: number, step: number, direction: 1 | -1): number {
  return Math.max(ENTRY_MIN_MINUTES, minutes + direction * step)
}

/**
 * Which rate applies, in cents an hour. The rate frozen on the entry when it
 * has one; otherwise the first found of the service's rate, the student
 * plan's rate, the counselor's rate; 0 when there is none (or no `rates`).
 */
export function rateFor(entry: TimeEntry, ctx: BillingContext): number {
  return entry.rateCents || ctx.rates?.byService[entry.serviceId] || planOf(entry.studentId, ctx.plans)?.rateCents || ctx.rates?.byCounselor[entry.counselorId] || 0
}
/** Math.round(rate × minutes / 60): whole cents, rounded once. `minutes` defaults to the entry's. */
export function amount(entry: TimeEntry, ctx: BillingContext, minutes?: number): number {
  return Math.round((rateFor(entry, ctx) * (minutes ?? entry.minutes)) / 60)
}

/**
 * The days a plan's balance counts: a package from its start to its expiry
 * (open-ended without one); a retainer the calendar month that holds `today`
 * (never before the plan's start); an hourly or fixed plan from its start.
 * "Its start" is never before `kindSince`.
 */
export function periodOf(plan: StudentPlan, today: string): { from: string; to?: string } {
  const from = startOf(plan)
  if (plan.kind === 'hours_package') return plan.expiresOn ? { from, to: plan.expiresOn } : { from }
  if (plan.kind === 'retainer') return { from: later(monthStart(today), from), to: monthEnd(today) }
  return { from }
}
/** Minutes used: every `confirmed` or `invoiced`, billable entry of the plan's student dated inside the plan's period. */
export function usedOn(plan: StudentPlan, entries: TimeEntry[], today: string): number {
  const period = periodOf(plan, today)
  return entries.filter((e) => counted(e, plan.studentId) && within(e.date, period)).reduce((sum, e) => sum + e.minutes, 0)
}
/** The plan's minutes minus the minutes used. Undefined for a plan with no minutes (hourly, fixed). Below zero when over. Never stored. */
export function minutesLeft(plan: StudentPlan, entries: TimeEntry[], today: string): number | undefined {
  if (!hasMinutes(plan)) return undefined
  return (plan.includedMinutes ?? 0) - usedOn(plan, entries, today)
}
/** Whether a package is at or under the firm's low-hours level ("2h": 120 minutes, "3h": 180, "20pct": a fifth of its minutes) and not yet over. Only an `hours_package`. */
export function isLow(plan: StudentPlan, left: number, settings: BillingSettings): boolean {
  if (plan.kind !== 'hours_package' || left < 0) return false
  if (settings.lowLevel === '20pct') return left * 5 <= (plan.includedMinutes ?? 0)
  return left <= (settings.lowLevel === '2h' ? 120 : 180)
}
/**
 * The part of a confirmed or invoiced entry that falls past the plan's
 * minutes, counting the period's entries in order of date, then start time,
 * then createdAt, then id. 0 for an hourly or fixed plan.
 */
export function extraMinutes(entry: TimeEntry, plan: StudentPlan, entries: TimeEntry[], today: string): number {
  const run = usedThrough(entry, plan, entries, today)
  if (run === undefined) return 0
  return Math.min(entry.minutes, Math.max(0, run - (plan.includedMinutes ?? 0)))
}

/**
 * What confirming this entry does, in a few words. `amounts` is false for a
 * person who may not read money. Word for word from the approved design:
 * "Not billed", "No plan yet" (warn), "Tracked, not billed",
 * "$138.75 at $185/h" or "Billed hourly", "0.5 h over the package" or
 * "… over the month" (bad), "2.5 h left after", "2.5 h left this month".
 * `warn` when a package is at or under the low-hours level.
 */
export function effect(entry: TimeEntry, ctx: BillingContext, amounts: boolean): { text: string; tone?: 'warn' | 'bad' } {
  if (!entry.billable) return { text: 'Not billed' }
  const plan = planOf(entry.studentId, ctx.plans)
  if (!plan) return { text: 'No plan yet', tone: 'warn' }
  if (plan.kind === 'fixed') return { text: 'Tracked, not billed' }
  if (plan.kind === 'hourly') return { text: amounts ? `${money(amount(entry, ctx))} at ${money(rateFor(entry, ctx))}/h` : 'Billed hourly' }
  const used = usedOn(plan, ctx.entries, ctx.today) + (entry.state === 'to_confirm' ? entry.minutes : 0)
  const left = (plan.includedMinutes ?? 0) - used
  if (left < 0) return { text: `${hours(-left)} over the ${plan.kind === 'retainer' ? 'month' : 'package'}`, tone: 'bad' }
  const text = `${hours(left)} left${plan.kind === 'retainer' ? ' this month' : ''}${entry.state === 'to_confirm' ? ' after' : ''}`
  return isLow(plan, left, ctx.settings) ? { text, tone: 'warn' } : { text }
}

const startMinute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** The entry's stored flags, with `overlap` and `over_package` worked out from the context. At most one of each kind. */
export function flagsFor(entry: TimeEntry, ctx: BillingContext): EntryFlag[] {
  const flags: EntryFlag[] = []
  const add = (flag: EntryFlag) => {
    if (!flags.some((f) => f.kind === flag.kind)) flags.push(flag)
  }
  for (const flag of entry.flags) add(flag)

  if (entry.startTime !== undefined) {
    const start = startMinute(entry.startTime)
    const end = start + entry.minutes
    const other = ctx.entries.find((o) => {
      if (o.id === entry.id || o.state === 'skipped' || o.counselorId !== entry.counselorId || o.date !== entry.date || o.startTime === undefined) return false
      const oStart = startMinute(o.startTime)
      return oStart < end && start < oStart + o.minutes
    })
    if (other) add(other.studentId !== entry.studentId ? { kind: 'overlap', withStudentId: other.studentId } : { kind: 'overlap' })
  }

  const plan = planOf(entry.studentId, ctx.plans)
  if (plan?.kind === 'hours_package' && entry.billable && (entry.state === 'to_confirm' || entry.state === 'confirmed')) {
    const included = plan.includedMinutes ?? 0
    const after = entry.state === 'to_confirm' ? usedOn(plan, ctx.entries, ctx.today) + entry.minutes : usedThrough(entry, plan, ctx.entries, ctx.today)
    if (after !== undefined && after > included) add({ kind: 'over_package', overMin: after - included, includedMin: included })
  }
  return flags
}
/** One sentence for a flag: "Booked for 30 min. Notes were logged 45 min after the start.", "Past the 10 hours in the package by 30 min.", "Overlaps another entry of yours that day.", "The meeting was moved after this was confirmed.", "The meeting was cancelled after this was confirmed." */
export function flagText(flag: EntryFlag): string {
  switch (flag.kind) {
    case 'late_notes':
      return `Booked for ${clock(flag.bookedMin)}. Notes were logged ${clock(flag.afterStartMin)} after the start.`
    case 'over_package':
      return `Past the ${flag.includedMin / 60} hours in the package by ${clock(flag.overMin)}.`
    case 'overlap':
      return 'Overlaps another entry of yours that day.'
    case 'meeting_changed':
      return `The meeting was ${flag.what} after this was confirmed.`
  }
}

/** An entry of the same student, service and day, if one is already there (skipped ones do not count). */
export function twinOf(input: { studentId: string; serviceId: string; date: string }, entries: TimeEntry[]): TimeEntry | undefined {
  return entries.find((e) => e.state !== 'skipped' && e.studentId === input.studentId && e.serviceId === input.serviceId && e.date === input.date)
}

export function invoiceTotal(invoice: Pick<Invoice, 'lines'>): number {
  return invoice.lines.reduce((sum, l) => sum + l.cents, 0)
}
export function invoicePaid(invoice: Pick<Invoice, 'payments'>): number {
  return invoice.payments.reduce((sum, p) => sum + p.cents, 0)
}
/** Total minus payments, never below zero. */
export function invoiceOwed(invoice: Pick<Invoice, 'lines' | 'payments'>): number {
  return Math.max(0, invoiceTotal(invoice) - invoicePaid(invoice))
}
/**
 * The status to show, from what is stored. `stored` is the database's own
 * (`draft`, `approved`, `void`); `outbox` is the status of the message that
 * carries it, when there is one.
 */
export function invoiceStatus(input: { stored: 'draft' | 'approved' | 'void'; outbox?: 'queued' | 'cancelled' | 'sending' | 'sent' | 'failed'; dueOn?: string; totalCents: number; paidCents: number }, today: string): InvoiceStatus {
  const { stored, outbox, dueOn, totalCents, paidCents } = input
  if (stored === 'void') return 'void'
  if (stored === 'draft') return 'draft'
  if (outbox === 'cancelled') return 'draft'
  if (totalCents > 0 && paidCents >= totalCents) return 'paid'
  if (outbox === 'failed') return paidCents > 0 ? 'part_paid' : 'failed'
  if (outbox === undefined || outbox === 'queued' || outbox === 'sending') return 'sending'
  if (dueOn !== undefined && dueOn < today && totalCents - paidCents > 0) return 'overdue'
  if (paidCents > 0) return 'part_paid'
  return 'sent'
}

/** One invoice line for an entry: "<service>, <Mon D>", its hours (or extra hours) at its rate, the amount rounded once. */
function entryLine(entry: TimeEntry, ctx: BillingContext, extra?: number): InvoiceLine {
  const rate = money(rateFor(entry, ctx))
  return {
    label: `${serviceName(entry.serviceId, ctx.services)}, ${shortDay(entry.date)}`,
    detail: extra === undefined ? `${hours(entry.minutes)} at ${rate}` : `${hours(extra)} extra at ${rate}`,
    cents: amount(entry, ctx, extra),
    entryId: entry.id,
  }
}

/**
 * What is due for one plan today, oldest first. An item is left out when a
 * non-void invoice of the plan already has its key.
 * Only entries dated from the plan's start, never before its kindSince, are the plan's.
 *   hourly         confirmed, billable entries dated through the end of last month → `hours:<last month>`
 *   hours_package  the price, once → `package`; with whenOut `bill`, extra minutes through the end of last month → `extra:<last month>`
 *   fixed          each payment due within 14 days of today (or earlier) → `payment:<n>`
 *   retainer       this month's fee → `retainer:<this month>`; with whenOut `bill`, extra minutes of months before this one → `extra:<last month>`
 * Lines: an entry's is "<service>, <Mon D>" with detail "<hours> at <rate>"
 * (extra hours: "<hours> extra at <rate>") and the amount rounded once; a
 * package's is the plan's name; a payment's is the plan's name with detail
 * "Payment 2 of 3"; a retainer's is "<plan name>, <Month>" with detail
 * "<n> hours included". An item with no lines, or a total of zero, is not due.
 * `dueOn` is today plus the firm's terms; a fixed payment's is its own date when that is later.
 */
export function dueFor(plan: StudentPlan, ctx: BillingContext): DueItem[] {
  if (!ctx.rates && plan.priceCents === undefined && plan.rateCents === undefined && plan.payments === undefined) return []
  const { today } = ctx
  const termsDue = addDays(today, ctx.settings.termsDays)
  const through = lastMonthEnd(today)
  const lastMonth = monthName(through)
  const thisMonth = monthName(today)
  const taken = new Set((ctx.invoices ?? []).filter((i) => i.planId === plan.id && i.status !== 'void' && i.dueKey).map((i) => i.dueKey))
  // Entries a due item may bill: confirmed (not yet invoiced), billable, of the plan's student, from the plan's start (never before
  // kindSince: hours worked under an earlier plan or kind are never this plan's) through the end of last month.
  const open = ctx.entries.filter((e) => e.state === 'confirmed' && e.billable && e.studentId === plan.studentId && e.date >= startOf(plan) && e.date <= through).sort(byOrder)

  const items: DueItem[] = []
  const push = (key: string, about: string, sub: string, lines: InvoiceLine[], dueOn = termsDue) => {
    const totalCents = lines.reduce((sum, l) => sum + l.cents, 0)
    if (taken.has(key) || !lines.length || totalCents <= 0) return
    items.push({ key, planId: plan.id, studentId: plan.studentId, about, sub, entryIds: lines.flatMap((l) => (l.entryId ? [l.entryId] : [])), lines, totalCents, dueOn })
  }
  const pushExtra = (past: 'package' | 'month') => {
    if (ctx.settings.whenOut !== 'bill') return
    const lines: InvoiceLine[] = []
    let total = 0
    for (const e of open) {
      const extra = extraMinutes(e, plan, ctx.entries, today)
      if (extra <= 0) continue
      total += extra
      lines.push(entryLine(e, ctx, extra))
    }
    push(`extra:${through.slice(0, 7)}`, `Extra hours, ${lastMonth}`, `${plan.name} · ${hours(total)} past the ${past}`, lines)
  }

  if (plan.kind === 'hourly') {
    const months = new Set(open.map((e) => e.date.slice(0, 7)))
    const one = months.size === 1 ? monthName(open[0].date) : undefined
    const total = open.reduce((sum, e) => sum + e.minutes, 0)
    push(
      `hours:${through.slice(0, 7)}`,
      one ? `${one} hours` : `Hours through ${lastMonth}`,
      `${KIND_LABEL.hourly} · ${plural(open.length, 'confirmed entry', 'confirmed entries')} ${one ? `in ${one}` : `through ${lastMonth}`} · ${hours(total)}`,
      open.map((e) => entryLine(e, ctx)),
    )
  } else if (plan.kind === 'hours_package') {
    if (plan.priceCents !== undefined) push('package', plan.name, `${KIND_LABEL[plan.kind]} · paid up front`, [{ label: plan.name, cents: plan.priceCents }])
    pushExtra('package')
  } else if (plan.kind === 'fixed') {
    const payments = plan.payments ?? []
    const soon = addDays(today, 14)
    payments.forEach((p, i) => {
      if (p.due > soon) return
      const which = `Payment ${i + 1} of ${payments.length}`
      push(`payment:${i + 1}`, which, `${plan.name} · due ${shortDay(p.due)}`, [{ label: plan.name, detail: which, cents: p.cents }], later(termsDue, p.due))
    })
  } else {
    pushExtra('month')
    if (plan.priceCents !== undefined && startOf(plan) <= monthEnd(today)) {
      const included = plan.includedMinutes
      push(`retainer:${today.slice(0, 7)}`, `${thisMonth} retainer`, `${plan.name} · ${thisMonth}`, [
        included === undefined ? { label: `${plan.name}, ${thisMonth}`, cents: plan.priceCents } : { label: `${plan.name}, ${thisMonth}`, detail: `${plural(included / 60, 'hour', 'hours')} included`, cents: plan.priceCents },
      ])
    }
  }
  return items
}
/** dueFor for every active plan, in the order of `plans`. */
export function dueNow(ctx: BillingContext): DueItem[] {
  return ctx.plans.filter((p) => p.active).flatMap((p) => dueFor(p, ctx))
}
