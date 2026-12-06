// The two notes Billing drafts by itself, for an owner to approve: a package
// running low (or used up), and an invoice past its due date. One per plan
// period and one per invoice. Fixed templates filled by code, in the payer's
// language. No model.
//
// How they reach the Inbox: services/billing.ts works out what is due from the
// owner's billing overview (billingNotesDue) and puts it on the firm's data as
// `billingNotes`; reminderQueue() turns each into a draft here
// (billingNoteDrafts), so the Inbox shows it, and Approve, Edit and Skip work
// on it, exactly as on a rule's reminder. Approve queues kind `billing_note`
// through queue_message, which only an owner may do. The draft's key is its
// dedupe key: once a message with that key is queued and not undone, or the
// key is skipped, it is not drafted again.
//
// A counselor's overview never makes one, and the assistant never sees one
// (server/agent/tools.ts leaves both billing kinds out).

import { invoiceOwed, isLow, minutesLeft, money, periodOf, type BillingOverview } from '../../shared/billing.js'
import type { AppData, Language, Parent, Student } from '../types'
import { formatDate, formatDateZh, todayISO, type ISODate } from './dates.js'
import { activeStudents } from './derive.js'
import { zhGiven, zhGreeting } from './language.js'
import { activeSkipKeys, parentHello, type ReminderDraft } from './reminders.js'

/** Every billing note's key starts with this. reminder_skips holds an owner's Skip of one under that key, and only an owner can read or write it. */
export const BILLING_NOTE_KEY = 'billing:'

/** A note that is due: the facts its template needs. No name or address: those come from the firm's data when it is drafted. */
export type BillingNoteDue =
  | { kind: 'low_hours'; key: string; studentId: string; payerParentId: string; leftMinutes: number; includedMinutes: number }
  | { kind: 'overdue'; key: string; studentId: string; payerParentId: string; invoiceNumber: string; owedCents: number; dueOn: string }

export const lowKey = (planId: string, periodStart: string) => `${BILLING_NOTE_KEY}low:${planId}:${periodStart}`
export const overdueKey = (invoiceId: string) => `${BILLING_NOTE_KEY}overdue:${invoiceId}`

/**
 * What is due now, from the overview. Only for an owner. A package is due
 * once its minutes left are at or under the firm's low level, or below zero
 * (used up); once per period, keyed by the plan and the period's first day.
 * An invoice is due once it is overdue and still owes money. Both need a payer.
 */
export function billingNotesDue(overview: BillingOverview): BillingNoteDue[] {
  if (overview.role !== 'owner') return []
  const { today, settings, entries } = overview
  const due: BillingNoteDue[] = []
  for (const plan of overview.plans) {
    if (!plan.active || plan.kind !== 'hours_package' || !plan.payerParentId || !plan.includedMinutes) continue
    const left = minutesLeft(plan, entries, today)
    if (left === undefined || !(left < 0 || isLow(plan, left, settings))) continue
    due.push({ kind: 'low_hours', key: lowKey(plan.id, periodOf(plan, today).from), studentId: plan.studentId, payerParentId: plan.payerParentId, leftMinutes: left, includedMinutes: plan.includedMinutes })
  }
  for (const invoice of overview.invoices ?? []) {
    if (invoice.status !== 'overdue' || !invoice.payerParentId || !invoice.number || !invoice.dueOn) continue
    const owed = invoiceOwed(invoice)
    if (owed <= 0) continue
    due.push({ kind: 'overdue', key: overdueKey(invoice.id), studentId: invoice.studentId, payerParentId: invoice.payerParentId, invoiceNumber: invoice.number, owedCents: owed, dueOn: invoice.dueOn })
  }
  return due
}

// ── The words ───────────────────────────────────────────────────────────────

/** "3 hours", "1 hour", "2.5 hours", "45 minutes". */
function hoursEn(minutes: number): string {
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  const h = Number((minutes / 60).toFixed(2))
  return `${h} ${h === 1 ? 'hour' : 'hours'}`
}
/** "3小时", "2.5小時", "45分钟". */
function hoursZh(minutes: number, lang: 'zh-Hans' | 'zh-Hant'): string {
  if (minutes < 60) return `${minutes}${lang === 'zh-Hans' ? '分钟' : '分鐘'}`
  return `${Number((minutes / 60).toFixed(2))}${lang === 'zh-Hans' ? '小时' : '小時'}`
}
const zhHello = (p: Parent) => (p.localName ? `${zhGreeting(p)}您好，` : '您好，')

/** The note when a package runs low, or is used up. Says how many hours are left; never money. */
export function lowHoursNote(lang: Language, p: Parent, s: Student, facts: { leftMinutes: number; includedMinutes: number }): string {
  const { leftMinutes: left, includedMinutes: included } = facts
  if (lang === 'zh-Hans') {
    const head = `${zhHello(p)}跟您说一下：${zhGiven(s)}的咨询课时（共${hoursZh(included, lang)}）`
    return `${head}${left > 0 ? `还剩${hoursZh(left, lang)}` : '已经用完了'}。如需续购，直接回复我就好，我来安排。`
  }
  if (lang === 'zh-Hant') {
    const head = `${zhHello(p)}跟您說一聲：${zhGiven(s)}的諮詢時數（共${hoursZh(included, lang)}）`
    return `${head}${left > 0 ? `還剩${hoursZh(left, lang)}` : '已經用完了'}。如需續購，直接回覆我就好，我來安排。`
  }
  const what = left > 0 ? `${s.firstName} has ${hoursEn(left)} left of the ${hoursEn(included)} in the package.` : `${s.firstName} has used all ${hoursEn(included)} in the package.`
  return `${parentHello(p)} a quick note: ${what} If you’d like to renew, just reply and I’ll set it up.`
}

/** The note when an invoice is past due: its number, what is still owed, and the day it was due. */
export function overdueNote(lang: Language, p: Parent, facts: { invoiceNumber: string; owedCents: number; dueOn: ISODate }): string {
  const { invoiceNumber: number, owedCents, dueOn } = facts
  const amount = money(owedCents)
  if (lang === 'zh-Hans') return `${zhHello(p)}提醒您：账单${number}（${amount}）已于${formatDateZh(dueOn)}到期。如果您已经付款，谢谢，请忽略这条消息；如有疑问，直接回复我就好。`
  if (lang === 'zh-Hant') return `${zhHello(p)}提醒您：帳單${number}（${amount}）已於${formatDateZh(dueOn)}到期。如果您已經付款，謝謝，請忽略這則訊息；如有疑問，直接回覆我就好。`
  return `${parentHello(p)} a reminder that invoice ${number} (${amount}) was due ${formatDate(dueOn)}. If you’ve already paid, thank you, and please ignore this. If you have a question, just reply.`
}

/** What the note is called in the Inbox and on the student's page. */
export function billingNoteTitle(due: BillingNoteDue): string {
  if (due.kind === 'overdue') return `${due.invoiceNumber} past due`
  return due.leftMinutes > 0 ? 'Hours running low' : 'Package used up'
}

// ── As drafts ───────────────────────────────────────────────────────────────

/**
 * The notes in `data.billingNotes` as drafts for the Inbox, to the payer: by
 * email when they have an address (a note about money goes where the invoice
 * went), otherwise on their own channel. Left out: a student no longer active,
 * a payer no longer on the student, a key that is skipped, and a key a message
 * was already queued under and not undone.
 */
export function billingNoteDrafts(data: AppData, today: ISODate = todayISO()): ReminderDraft[] {
  const notes = data.billingNotes ?? []
  if (notes.length === 0) return []
  const skipped = activeSkipKeys(data.reminderSkips ?? [], today)
  // Only a billing note holds its key (queue_message refuses a "billing:" key on any other kind).
  const queued = new Set(data.outbox.filter((o) => o.kind === 'billing_note' && o.status !== 'cancelled' && o.dedupeKey?.startsWith(BILLING_NOTE_KEY)).map((o) => o.dedupeKey))
  const students = new Map(activeStudents(data).map((s) => [s.id, s]))
  const drafts: ReminderDraft[] = []
  for (const due of notes) {
    if (skipped.has(due.key) || queued.has(due.key)) continue
    const s = students.get(due.studentId)
    const p = s?.parents.find((x) => x.id === due.payerParentId)
    if (!s || !p) continue
    const write = (lang: Language) => (due.kind === 'overdue' ? overdueNote(lang, p, due) : lowHoursNote(lang, p, s, due))
    drafts.push({
      key: due.key,
      ruleId: 'billing',
      mode: 'needs_approval',
      studentId: s.id,
      taskTitle: billingNoteTitle(due),
      message: {
        studentId: s.id,
        toKind: 'parent',
        toName: p.name,
        parentId: p.id,
        channel: p.email?.trim() ? 'email' : p.channel,
        language: p.language,
        kind: 'billing_note',
        body: write(p.language),
        bodyEn: p.language === 'en' ? undefined : write('en'),
        dedupeKey: due.key,
      },
    })
  }
  return drafts
}
