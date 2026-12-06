// Billing as the screens use it: the overview the database answered for the
// signed-in person, and one call per write. Kept in a small store of its own,
// outside the firm's data: loading the firm does not read the billing tables
// and its shape does not change.
//
// Everything here is quiet. With the tables missing (the migration not pushed)
// the status is 'off' and every write answers one plain sentence. Nothing here
// formats money or works out a balance: that is shared/billing.ts.

import { useMemo } from 'react'
import { create } from 'zustand'
import type { BillingContext, BillingOverview, BillingResult, BillingSettings, EntryPatch, InvoiceLine, LogTimeInput, PaymentInput, PlanInput, PlanTemplate } from '../../shared/billing'
import { billingNotesDue, type BillingNoteDue } from '../lib/billingNotes'
import { onDeviceCleared } from '../lib/deviceData'
import { useStore } from '../store/store'
import type { ID } from '../types'
import { billingBackend } from './billingBackend'

interface BillingState {
  /** 'off': there is nowhere to keep billing (no tables). 'ready' with no overview: it could not be read; load(true) asks again. */
  status: 'idle' | 'loading' | 'ready' | 'off'
  /** Whose overview this is, so a second sign-in on the same tab never sees the first one's. */
  owner?: ID
  overview?: BillingOverview
  /** Reads the overview. Keeps the old one on a failed re-read. Without `force`, an overview already read is kept. */
  load(force?: boolean): Promise<void>
  /** Makes the entries of meetings that have ended, then the calendar's suggestions, reading the overview again after each that made any. */
  sync(): Promise<void>
}

/** The signed-in member of a firm, or undefined. */
function me(): ID | undefined {
  const { account, mode } = useStore.getState()
  return account.status === 'ready' && mode === 'firm' ? account.userId : undefined
}

let loading: Promise<void> | undefined

export const useBilling = create<BillingState>((set, get) => ({
  status: 'idle',
  load(force = false) {
    const who = me()
    if (!who) return Promise.resolve()
    const state = get()
    if (state.owner !== who) set({ status: 'idle', owner: who, overview: undefined })
    // A read already under way may have started before a write: a forced read waits for it, then reads again.
    else if (loading) return force ? loading.then(() => get().load(true)) : loading
    else if (!force && ((get().overview && get().status === 'ready') || get().status === 'off')) return Promise.resolve()
    if (!get().overview) set({ status: 'loading' })
    const run = (async () => {
      const backend = billingBackend()
      const overview = await backend.overview().catch(() => undefined)
      if (get().owner !== who) return
      if (overview) return set({ status: 'ready', overview })
      const kept = backend.available ? await backend.available().catch(() => true) : true
      if (get().owner !== who) return
      if (!kept) return set({ status: 'off', overview: undefined })
      set({ status: 'ready' })
    })()
    const settled: Promise<void> = run.catch(() => undefined).finally(() => {
      if (loading === settled) loading = undefined
    })
    loading = settled
    return settled
  },
  async sync() {
    if (!me() || get().status === 'off') return
    const backend = billingBackend()
    const made = await backend.syncMeetings().catch(() => 0)
    if (made > 0) await get().load(true)
    // The firm's switch as last read; the database checks it again.
    if (!backend.suggestFromCalendar || get().overview?.settings.fromCalendar === false) return
    const suggested = await backend.suggestFromCalendar().catch(() => 0)
    if (suggested > 0) await get().load(true)
  },
}))

/** The sums' context from the loaded overview, or undefined before it is read. */
export function useBillingContext(): BillingContext | undefined {
  const overview = useBilling((s) => s.overview)
  return useMemo(() => (overview ? { today: overview.today, settings: overview.settings, services: overview.services, entries: overview.entries, plans: overview.plans, rates: overview.rates, invoices: overview.invoices } : undefined), [overview])
}

/** Whether this person may read money (the database decided: overview.amounts). */
export const useAmounts = (): boolean => useBilling((s) => s.overview?.amounts ?? false)

// ── Writes ──────────────────────────────────────────────────────────────────

const reread = () => useBilling.getState().load(true)

/** Runs one write, then reads the overview again when it landed. Never throws. */
async function save<T>(work: () => Promise<BillingResult<T>>): Promise<BillingResult<T>> {
  let result: BillingResult<T>
  try {
    result = await work()
  } catch {
    result = { ok: false, message: 'Couldn’t save. Try again.' }
  }
  if (result.ok) await reread()
  return result
}

/**
 * Shows the change at once, then saves. On a refusal the overview goes back to
 * what it was (unless something else has replaced it meanwhile) and the
 * refusal is answered for the screen to say.
 */
async function optimistic(change: (overview: BillingOverview) => BillingOverview, work: () => Promise<BillingResult>): Promise<BillingResult> {
  const before = useBilling.getState().overview
  const shown = before ? change(before) : undefined
  if (shown) useBilling.setState({ overview: shown })
  const result = await save(work)
  if (!result.ok && shown && useBilling.getState().overview === shown) useBilling.setState({ overview: before })
  return result
}

function confirm(entries: { id: string; minutes: number }[]): Promise<BillingResult> {
  const minutes = new Map(entries.map((e) => [e.id, e.minutes]))
  return optimistic(
    (o) => ({ ...o, entries: o.entries.map((e) => (minutes.has(e.id) && e.state === 'to_confirm' ? { ...e, state: 'confirmed' as const, minutes: minutes.get(e.id)!, flags: e.flags.filter((f) => f.kind !== 'late_notes') } : e)) }),
    () => billingBackend().confirm(entries),
  )
}

function skip(entryId: string): Promise<BillingResult> {
  // A skipped entry is never shown again.
  return optimistic((o) => ({ ...o, entries: o.entries.filter((e) => e.id !== entryId) }), () => billingBackend().skip(entryId))
}

function saveSettings(patch: Partial<BillingSettings>): Promise<BillingResult> {
  // The settings as read, so a save over someone else's newer one is refused.
  const updatedAt = useBilling.getState().overview?.settings.updatedAt
  return optimistic((o) => ({ ...o, settings: { ...o.settings, ...patch } }), () => billingBackend().saveSettings(patch, updatedAt))
}

export const billing = {
  confirm,
  confirmMeeting: (meetingId: string, minutes: number) => save(() => billingBackend().confirmMeeting(meetingId, minutes)),
  skip,
  logTime: (input: LogTimeInput, id?: string) => save(() => billingBackend().logTime(input, id)),
  editEntry: (entryId: string, patch: EntryPatch, updatedAt: string) => save(() => billingBackend().editEntry(entryId, patch, updatedAt)),
  removeEntry: (entryId: string, updatedAt: string) => save(() => billingBackend().removeEntry(entryId, updatedAt)),
  saveSettings,
  saveService: (service: { id?: string; name: string; billable: boolean; archived?: boolean; updatedAt?: string }) => save(() => billingBackend().saveService(service)),
  saveRate: (target: { counselorId: string } | { serviceId: string }, cents: number | undefined) => save(() => billingBackend().saveRate(target, cents)),
  saveTemplate: (template: Omit<PlanTemplate, 'id' | 'updatedAt' | 'order' | 'archived'> & { id?: string; archived?: boolean; updatedAt?: string }) => save(() => billingBackend().saveTemplate(template)),
  savePlan: (plan: PlanInput & { id?: string; updatedAt?: string }) => save(() => billingBackend().savePlan(plan)),
  draftInvoice: (planId: string, key: string) => save(() => billingBackend().draftInvoice(planId, key)),
  saveDraft: (invoiceId: string, lines: InvoiceLine[], dueOn: string | undefined, updatedAt: string) => save(() => billingBackend().saveDraft(invoiceId, lines, dueOn, updatedAt)),
  deleteDraft: (invoiceId: string) => save(() => billingBackend().deleteDraft(invoiceId)),
  approveInvoice: (invoiceId: string, message: Record<string, unknown>, updatedAt: string) => save(() => billingBackend().approveInvoice(invoiceId, message, updatedAt)),
  voidInvoice: (invoiceId: string) => save(() => billingBackend().voidInvoice(invoiceId)),
  recordPayment: (invoiceId: string, payment: PaymentInput, id?: string) => save(() => billingBackend().recordPayment(invoiceId, payment, id)),
  revokeLink: (invoiceId: string) => save(() => billingBackend().revokeLink(invoiceId)),
}

/** For sign-out and for checks: back to nothing. */
export function resetBilling(): void {
  loading = undefined
  useBilling.setState({ status: 'idle', owner: undefined, overview: undefined })
}

// Signing out, or someone else signing in: one person's billing is not kept for the next.
onDeviceCleared(resetBilling)

// ── Billing's notes in the Inbox ────────────────────────────────────────────
// What the owner's overview says is due (a package running low, an invoice
// past due) is put on the firm's data as `billingNotes`, where reminderQueue
// finds it and the Inbox shows it as a draft (lib/billingNotes.ts). Worked out
// again only when the overview changes; put back when the firm's data is
// replaced by a reload. A counselor's overview, or none, puts nothing there.

const NONE: BillingNoteDue[] = []
let readFrom: BillingOverview | undefined
let due = NONE

function publishNotes(): void {
  const overview = useBilling.getState().overview
  if (overview !== readFrom) {
    readFrom = overview
    const found = overview ? billingNotesDue(overview) : NONE
    due = found.length ? found : NONE
  }
  const { data, mode } = useStore.getState()
  const want = mode === 'firm' ? due : NONE
  if ((data.billingNotes ?? NONE) === want) return
  useStore.setState({ data: { ...data, billingNotes: want } })
}
// Started as soon as the store exists. In a load order that reaches this file while the store module is
// still loading, `useStore` is not there yet (undefined, or not yet initialised): try again on the next turn.
let notesStarted = false
function startNotes(): void {
  if (notesStarted) return
  try {
    useStore.subscribe(publishNotes)
  } catch {
    setTimeout(startNotes, 0)
    return
  }
  notesStarted = true
  useBilling.subscribe(publishNotes)
}
startNotes()
