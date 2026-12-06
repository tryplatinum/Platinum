// Where billing is kept: the billing tables and functions of the billing
// migration, read and written as the signed-in person, so the database decides
// what each person may see and do (row level security, and each function
// checks the caller's firm and role itself).
//
// Every call here is quiet. The tables are not there until the migration is
// pushed, and nothing else in the app may depend on them: a read that fails is
// "nothing", a write that fails is one plain sentence, and none of them throws.
//
// The preview has no database: it sets its own backend with setBillingBackend.

import { BillingOverview, type BillingResult, type BillingSettings, type EntryPatch, type InvoiceLine, type LogTimeInput, type PaymentInput, type PlanInput, type PlanTemplate } from '../../shared/billing'
import { supabase, supabaseConfigured } from '../lib/supabase'
import { useStore } from '../store/store'
import { calendarReady, callGoogle, googleStatusNow, loadGoogleStatus } from './google'

export interface BillingBackend {
  /** False when the billing tables are not there (the migration is not pushed) or the build has no database. */
  available?(): Promise<boolean>
  /** What this person may see. Undefined when it could not be read. */
  overview(): Promise<BillingOverview | undefined>
  /** Makes the entries of meetings that have ended. Quiet: 0 when it could not. */
  syncMeetings(): Promise<number>
  /** Makes this person's suggestions from their own Google Calendar. Quiet: 0 when it could not, or when there is no calendar. Absent: nothing to do. */
  suggestFromCalendar?(): Promise<number>
  confirm(entries: { id: string; minutes: number }[]): Promise<BillingResult>
  /** "Log a meeting": confirms that meeting's entry with this length. Quiet. */
  confirmMeeting(meetingId: string, minutes: number): Promise<BillingResult>
  skip(entryId: string): Promise<BillingResult>
  /** `id` names the new entry, so a repeat of the same save is not saved twice. */
  logTime(input: LogTimeInput, id?: string): Promise<BillingResult>
  editEntry(entryId: string, patch: EntryPatch, updatedAt: string): Promise<BillingResult>
  removeEntry(entryId: string, updatedAt: string): Promise<BillingResult>
  // Owner: setup.
  /** `updatedAt` is the settings' as read: a save over a newer row is refused as stale. */
  saveSettings(patch: Partial<BillingSettings>, updatedAt?: string): Promise<BillingResult>
  saveService(service: { id?: string; name: string; billable: boolean; archived?: boolean; updatedAt?: string }): Promise<BillingResult>
  /** `cents` undefined clears the rate. */
  saveRate(target: { counselorId: string } | { serviceId: string }, cents: number | undefined): Promise<BillingResult>
  saveTemplate(template: Omit<PlanTemplate, 'id' | 'updatedAt' | 'order' | 'archived'> & { id?: string; archived?: boolean; updatedAt?: string }): Promise<BillingResult>
  /** Chooses or changes a student's plan in one step: the old active plan, if any, is made inactive. `updatedAt` is the plan's as read, when changing one. */
  savePlan(plan: PlanInput & { id?: string; updatedAt?: string }): Promise<BillingResult>
  // Owner: invoices.
  /** The new draft's id. */
  draftInvoice(planId: string, key: string): Promise<BillingResult<string>>
  saveDraft(invoiceId: string, lines: InvoiceLine[], dueOn: string | undefined, updatedAt: string): Promise<BillingResult>
  deleteDraft(invoiceId: string): Promise<BillingResult>
  /** Approve and send: gives the number, makes the parent's link, queues the email. `message` is the queue payload without the kind; `{number}` in its body is filled by the database. */
  approveInvoice(invoiceId: string, message: Record<string, unknown>, updatedAt: string): Promise<BillingResult<{ number: string; outboxId: string }>>
  voidInvoice(invoiceId: string): Promise<BillingResult>
  /** `id` names the payment, so a repeat of the same save is not recorded twice. */
  recordPayment(invoiceId: string, payment: PaymentInput, id?: string): Promise<BillingResult>
  revokeLink(invoiceId: string): Promise<BillingResult>
}

// ── Talking to tables and functions the generated types do not have yet ────

type DbError = { code?: string; message?: string } | null
type Answer<T = unknown> = PromiseLike<{ data: T | null; error: DbError; status?: number }>
interface Filter<T = unknown> extends Answer<T> {
  eq(column: string, value: unknown): Filter<T>
  neq(column: string, value: unknown): Filter<T>
  lte(column: string, value: unknown): Filter<T>
  order(column: string, options?: { ascending?: boolean }): Filter<T>
  limit(n: number): Filter<T>
  select(columns?: string): Filter<T>
}
interface Table {
  select(columns: string): Filter
  insert(row: Record<string, unknown>): Filter
  update(row: Record<string, unknown>): Filter
  upsert(row: Record<string, unknown>, options?: { onConflict?: string }): Filter
  delete(): Filter
}
/** The billing tables and functions, before `npm run db:types` knows them. */
interface Untyped {
  rpc(fn: string, args?: Record<string, unknown>): Answer
  from(table: string): Table
}
const db = (): Untyped => supabase as unknown as Untyped

const SAVE_FAILED = 'Couldn’t save. Try again.'
const STALE = 'Someone else changed this just before you.'

/** The database's own sentence when it wrote one for people ("That invoice is already paid."), never a technical one. */
function refusal<T>(error: DbError): BillingResult<T> {
  if (error?.code === 'PT409') return { ok: false, stale: true, message: STALE }
  const said = error?.message?.trim() ?? ''
  return { ok: false, message: /^[A-Z][^_\n]{0,200}[.?!’]$/.test(said) && !/schema cache|does not exist|violates|JWT/i.test(said) ? said : SAVE_FAILED }
}

/** Runs one write. Anything that goes wrong is a refusal, never a throw. */
async function write<T = undefined>(work: () => PromiseLike<{ data: unknown; error: DbError }>, read?: (data: unknown) => T | undefined): Promise<BillingResult<T>> {
  try {
    const { data, error } = await work()
    if (error) return refusal(error)
    if (!read) return { ok: true, value: undefined as T }
    const value = read(data)
    return value === undefined ? { ok: false, message: SAVE_FAILED } : { ok: true, value }
  } catch {
    return { ok: false, message: SAVE_FAILED }
  }
}

/** PostgREST and Postgres for "there is no such function or table". */
const missing = (error: DbError, status?: number): boolean => error?.code === 'PGRST202' || error?.code === 'PGRST205' || error?.code === '42883' || error?.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(error?.message ?? '')

const firmId = (): string | undefined => {
  const { account } = useStore.getState()
  return account.status === 'ready' ? account.firmId : undefined
}

/** Leaves out what was not given, so an update writes only the fields named. */
const defined = (row: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined))

const SETTINGS_COLUMNS: Record<string, string> = {
  roundStep: 'round_step',
  lowLevel: 'low_level',
  whenOut: 'when_out',
  termsDays: 'terms_days',
  payText: 'pay_text',
  counselorsSeeAmounts: 'counselors_see_amounts',
  parentsSeeHours: 'parents_see_hours',
  studentsSeeHours: 'students_see_hours',
  fromMeetings: 'from_meetings',
  fromCalendar: 'from_calendar',
  idleMinutes: 'idle_minutes',
  sessionHours: 'session_hours',
  warnBeforeSignOut: 'warn_before_sign_out',
}

/** The next `sort` of a list the owner keeps in order: one past the highest. */
async function nextSort(table: string, firm: string): Promise<number> {
  try {
    const { data } = await db().from(table).select('sort').eq('firm_id', firm).order('sort', { ascending: false }).limit(1)
    const top = Array.isArray(data) ? (data[0] as { sort?: unknown } | undefined)?.sort : undefined
    return typeof top === 'number' ? top + 1 : 0
  } catch {
    return 0
  }
}

/** Updates the row that matches, or inserts it when there is none. */
async function updateOrInsert(table: string, match: Record<string, unknown>, row: Record<string, unknown>): Promise<BillingResult> {
  try {
    let query = db().from(table).update(row)
    for (const [column, value] of Object.entries(match)) query = query.eq(column, value)
    const { data, error } = await query.select('id')
    if (error) return refusal(error)
    if (Array.isArray(data) && data.length > 0) return { ok: true, value: undefined }
    return await write(() => db().from(table).insert({ ...match, ...row }))
  } catch {
    return { ok: false, message: SAVE_FAILED }
  }
}

const noFirm = (): BillingResult => ({ ok: false, message: 'Sign in again, then try.' })

/**
 * Updates the one row that matches, only when it is not newer than `updatedAt`.
 * Reads back only `column`, which the person may read. Nothing changed while
 * the row is there means someone saved after it was read: stale.
 */
async function updateUnlessNewer(table: string, match: Record<string, unknown>, row: Record<string, unknown>, updatedAt: string, column: string): Promise<BillingResult> {
  try {
    let query = db().from(table).update(row)
    for (const [key, value] of Object.entries(match)) query = query.eq(key, value)
    const { data, error } = await query.lte('updated_at', updatedAt).select(column)
    if (error) return refusal(error)
    if (Array.isArray(data) && data.length > 0) return { ok: true, value: undefined }
    let still = db().from(table).select(column)
    for (const [key, value] of Object.entries(match)) still = still.eq(key, value)
    const found = await still
    if (found.error) return refusal(found.error)
    return Array.isArray(found.data) && found.data.length > 0 ? { ok: false, stale: true, message: STALE } : { ok: false, message: 'That is not there any more.' }
  } catch {
    return { ok: false, message: SAVE_FAILED }
  }
}

const database: BillingBackend = {
  async available() {
    try {
      const { error, status } = await db().rpc('billing_overview')
      return !(error && missing(error, status))
    } catch {
      return true
    }
  },
  async overview() {
    try {
      const { data, error } = await db().rpc('billing_overview')
      if (error || data === null) return undefined
      const read = BillingOverview.safeParse(data)
      return read.success ? read.data : undefined
    } catch {
      return undefined
    }
  },
  async syncMeetings() {
    try {
      const { data, error } = await db().rpc('sync_meeting_entries')
      return !error && typeof data === 'number' ? data : 0
    } catch {
      return 0
    }
  },
  // Only with the calendar connected; the server answers only how many it made.
  async suggestFromCalendar() {
    try {
      if (!googleStatusNow()) await loadGoogleStatus()
      if (!calendarReady(googleStatusNow())) return 0
      const { made } = await callGoogle<{ made?: unknown }>('billing_suggestions')
      return typeof made === 'number' ? made : 0
    } catch {
      return 0
    }
  },
  confirm(entries) {
    return write(() => db().rpc('confirm_time_entries', { p_entries: entries.map((e) => ({ id: e.id, minutes: e.minutes })) }))
  },
  confirmMeeting(meetingId, minutes) {
    return write(() => db().rpc('confirm_meeting_entry', { p_meeting: meetingId, p_minutes: minutes }))
  },
  skip(entryId) {
    return write(() => db().rpc('skip_time_entry', { p_entry: entryId }))
  },
  logTime(input, id) {
    return write(() => db().rpc('log_time', { p: { id: id ?? crypto.randomUUID(), studentId: input.studentId, serviceId: input.serviceId, date: input.date, minutes: input.minutes, note: input.note } }))
  },
  editEntry(entryId, patch, updatedAt) {
    return write(() => db().rpc('edit_time_entry', { p_entry: entryId, p_patch: defined({ ...patch }), p_updated_at: updatedAt }))
  },
  // A logged entry is deleted; a meeting's or a calendar entry is marked skipped. The answer is not read.
  removeEntry(entryId, updatedAt) {
    return write(() => db().rpc('edit_time_entry', { p_entry: entryId, p_patch: { delete: true }, p_updated_at: updatedAt }))
  },

  // ── Owner: setup, straight to the tables an owner may write ──
  async saveSettings(patch, updatedAt) {
    const firm = firmId()
    if (!firm) return noFirm()
    const row = Object.fromEntries(Object.entries(patch).flatMap(([key, value]) => (SETTINGS_COLUMNS[key] && value !== undefined ? [[SETTINGS_COLUMNS[key], value]] : [])))
    if (!Object.keys(row).length) return { ok: true, value: undefined }
    // The row is made by billing_overview; an owner may only update the columns named, and reads back only firm_id.
    if (updatedAt) return updateUnlessNewer('billing_settings', { firm_id: firm }, row, updatedAt, 'firm_id')
    return write(() => db().from('billing_settings').update(row).eq('firm_id', firm))
  },
  async saveService(service) {
    const firm = firmId()
    if (!firm) return noFirm()
    const row = defined({ name: service.name.trim(), billable: service.billable, archived: service.archived })
    // The overview carries no updatedAt for a service, so without one the last save wins.
    if (service.id && service.updatedAt) return updateUnlessNewer('billing_services', { firm_id: firm, id: service.id }, row, service.updatedAt, 'id')
    if (service.id) return write(() => db().from('billing_services').update(row).eq('id', service.id).eq('firm_id', firm))
    const sort = await nextSort('billing_services', firm)
    return write(() => db().from('billing_services').insert({ firm_id: firm, ...row, archived: service.archived ?? false, sort }))
  },
  async saveRate(target, cents) {
    const firm = firmId()
    if (!firm) return noFirm()
    const match = 'counselorId' in target ? { firm_id: firm, counselor_id: target.counselorId } : { firm_id: firm, service_id: target.serviceId }
    if (cents === undefined) {
      return write(() => {
        let query = db().from('billing_rates').delete()
        for (const [column, value] of Object.entries(match)) query = query.eq(column, value)
        return query
      })
    }
    return updateOrInsert('billing_rates', match, { rate_cents: cents })
  },
  async saveTemplate(template) {
    const firm = firmId()
    if (!firm) return noFirm()
    const row = {
      name: template.name.trim(),
      kind: template.kind,
      price_cents: template.priceCents ?? null,
      included_minutes: template.includedMinutes ?? null,
      rate_cents: template.rateCents ?? null,
      payments: template.payments ?? [],
      ...(template.archived !== undefined ? { archived: template.archived } : {}),
    }
    if (template.id && template.updatedAt) return updateUnlessNewer('plan_templates', { firm_id: firm, id: template.id }, row, template.updatedAt, 'id')
    if (template.id) return write(() => db().from('plan_templates').update(row).eq('id', template.id).eq('firm_id', firm))
    const sort = await nextSort('plan_templates', firm)
    return write(() => db().from('plan_templates').insert({ firm_id: firm, ...row, archived: template.archived ?? false, sort }))
  },
  // One function, one transaction: the plan, its terms, and the student's old active plan made inactive.
  savePlan(plan) {
    const { updatedAt, ...fields } = plan
    return write(() => db().rpc('save_student_plan', { p: defined({ ...fields, name: fields.name.trim() }), p_updated_at: plan.id && updatedAt ? updatedAt : null }))
  },

  // ── Owner: invoices, through the database's functions ──
  draftInvoice(planId, key) {
    return write(
      () => db().rpc('draft_invoice', { p_plan: planId, p_key: key }),
      (data) => (typeof data === 'string' ? data : undefined),
    )
  },
  saveDraft(invoiceId, lines, dueOn, updatedAt) {
    return write(() => db().rpc('save_invoice_draft', { p_invoice: invoiceId, p_lines: lines, p_due_on: dueOn ?? null, p_updated_at: updatedAt }))
  },
  deleteDraft(invoiceId) {
    return write(() => db().rpc('delete_invoice_draft', { p_invoice: invoiceId }))
  },
  approveInvoice(invoiceId, message, updatedAt) {
    return write(
      () => db().rpc('approve_invoice', { p_invoice: invoiceId, p_message: message, p_updated_at: updatedAt }),
      (data) => {
        const row = (data ?? {}) as { number?: unknown; outboxId?: unknown; outbox_id?: unknown }
        const outboxId = row.outboxId ?? row.outbox_id
        return typeof row.number === 'string' && typeof outboxId === 'string' ? { number: row.number, outboxId } : undefined
      },
    )
  },
  voidInvoice(invoiceId) {
    return write(() => db().rpc('void_invoice', { p_invoice: invoiceId }))
  },
  recordPayment(invoiceId, payment, id) {
    return write(() => db().rpc('record_payment', { p_invoice: invoiceId, p: { id: id ?? crypto.randomUUID(), cents: payment.cents, paidOn: payment.paidOn, method: payment.method } }))
  },
  revokeLink(invoiceId) {
    return write(() => db().rpc('revoke_invoice_link', { p_invoice: invoiceId }))
  },
}

const nowhere = async (): Promise<BillingResult<never>> => ({ ok: false, message: SAVE_FAILED })

/** No database at all (a build with no Supabase settings): nothing is read and every write is refused. */
export const noBillingBackend: BillingBackend = {
  available: async () => false,
  overview: async () => undefined,
  syncMeetings: async () => 0,
  confirm: nowhere,
  confirmMeeting: nowhere,
  skip: nowhere,
  logTime: nowhere,
  editEntry: nowhere,
  removeEntry: nowhere,
  saveSettings: nowhere,
  saveService: nowhere,
  saveRate: nowhere,
  saveTemplate: nowhere,
  savePlan: nowhere,
  draftInvoice: nowhere,
  saveDraft: nowhere,
  deleteDraft: nowhere,
  approveInvoice: nowhere,
  voidInvoice: nowhere,
  recordPayment: nowhere,
  revokeLink: nowhere,
}

let backend: BillingBackend = supabaseConfigured ? database : noBillingBackend

export const billingBackend = (): BillingBackend => backend
/** The preview and the offline checks put their own in place. */
export function setBillingBackend(next: BillingBackend): void {
  backend = next
}
/** The database-backed one, whatever the build's settings. For the offline checks. */
export const databaseBillingBackend = database
