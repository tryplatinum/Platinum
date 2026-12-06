// Invoices (owner): what code found due, the firm's invoices with their status,
// and one invoice's window: the paper, and what can be done with it at its
// status. Approve and send queues the email like every other message (the 10
// second undo, the outbox, the dispatcher); nothing here sends anything itself.
// Every sum comes from shared/billing.ts.

import { Pencil, Plus, Printer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { addDays, amount, dueNow, INVOICE_STATUS_LABEL, invoiceOwed, invoicePaid, invoiceTotal, money, PAYMENT_METHOD_LABEL, PAYMENT_METHODS, planOf, shortDay, type BillingContext, type DueItem, type Invoice, type InvoiceLine, type InvoiceStatus, type PaymentMethod } from '../../../../shared/billing'
import { UNDO_SECONDS } from '../../../../shared/outbox'
import { Portrait } from '../../../components/Portrait'
import { Button, Field, FilterChips, Modal, ModalFooter, Section, SendLabel, StateDot, cx, inputClass, useConfirm, useToast, type Tone } from '../../../components/ui'
import { billingNoteDrafts, overdueKey } from '../../../lib/billingNotes'
import { zhGiven, zhGreeting } from '../../../lib/language'
import { notifyQueued } from '../../../lib/notify'
import { parentHello } from '../../../lib/reminders'
import { INVOICE_LINK_PLACEHOLDER } from '../../../../shared/dispatch'
import { billing, useBilling, useBillingContext } from '../../../services/billing'
import { useData, useStore } from '../../../store/store'
import type { Language, OutboxMessage, Parent, Student } from '../../../types'
import { InvoicePaper, type InvoicePaperProps } from './InvoicePaper'
import { ICON, Numeral, ROW, Who, useMe } from './parts'
import { MoneyInput, centsToDollars, dollarsToCents } from './PlanModals'

// ── What the tab works out ──────────────────────────────────────────────────

export type InvoiceFilter = 'all' | 'draft' | 'sent' | 'overdue' | 'paid'

/** The statuses under each chip. "Sent" is everything on its way to the family or with them and not overdue or paid. A void invoice is only under All. */
const UNDER: Record<Exclude<InvoiceFilter, 'all'>, readonly InvoiceStatus[]> = { draft: ['draft'], sent: ['sending', 'failed', 'sent', 'part_paid'], overdue: ['overdue'], paid: ['paid'] }

export const STATUS_TONE: Record<InvoiceStatus, Tone> = { draft: 'accent', sending: 'neutral', failed: 'bad', sent: 'neutral', overdue: 'bad', part_paid: 'warn', paid: 'good', void: 'neutral' }

/** Money the family owes on these: sent, part paid or overdue. */
const OWING: readonly InvoiceStatus[] = ['sent', 'part_paid', 'overdue']

/** August 1 of the school year that holds `today`: "Paid since Aug". */
export function schoolYearStart(today: string): string {
  const year = Number(today.slice(0, 4))
  return `${Number(today.slice(5, 7)) >= 8 ? year : year - 1}-08-01`
}

/** The four numerals over the tab, in cents. */
export function invoiceNumerals(ctx: BillingContext): { outstanding: number; overdue: number; unbilled: number; paid: number } {
  const invoices = ctx.invoices ?? []
  const since = schoolYearStart(ctx.today)
  return {
    outstanding: invoices.filter((i) => OWING.includes(i.status)).reduce((n, i) => n + invoiceOwed(i), 0),
    overdue: invoices.filter((i) => i.status === 'overdue').reduce((n, i) => n + invoiceOwed(i), 0),
    unbilled: ctx.entries.filter((e) => e.state === 'confirmed' && e.billable && planOf(e.studentId, ctx.plans)?.kind === 'hourly').reduce((n, e) => n + amount(e, ctx), 0),
    paid: invoices
      .filter((i) => i.status !== 'void')
      .flatMap((i) => i.payments)
      .filter((p) => p.paidOn >= since)
      .reduce((n, p) => n + p.cents, 0),
  }
}

/** The invoices under a chip: drafts first, newest made first; then by number, highest first. */
export function invoiceList(invoices: readonly Invoice[], filter: InvoiceFilter): Invoice[] {
  const shown = filter === 'all' ? [...invoices] : invoices.filter((i) => UNDER[filter].includes(i.status))
  const rank = (i: Invoice) => (i.status === 'draft' ? 0 : 1)
  return shown.sort((a, b) => rank(a) - rank(b) || (b.number ?? '').localeCompare(a.number ?? '', 'en', { numeric: true }) || b.createdAt.localeCompare(a.createdAt))
}

/** What may be done with an invoice at its status. */
export function invoiceActions(i: Invoice): { edit: boolean; remove: boolean; approve: boolean; void: boolean; pay: boolean; revoke: boolean } {
  const draft = i.status === 'draft'
  const plain = draft && i.payments.length === 0
  return {
    edit: plain,
    remove: plain,
    approve: draft,
    void: ['sending', 'failed', 'sent', 'overdue', 'part_paid'].includes(i.status),
    pay: ['failed', 'sent', 'overdue', 'part_paid'].includes(i.status),
    revoke: i.linkRevoked === false && !draft && i.status !== 'void',
  }
}

/** Whole days from `dueOn` to `today`; 0 or less when it is not yet past. */
export function daysPast(dueOn: string, today: string): number {
  const ms = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
  return Math.round((ms(today) - ms(dueOn)) / 86_400_000)
}

/** The line under an overdue invoice: how late it is, and whether its reminder waits in the Inbox. */
export function overdueLine(days: number, reminderWaiting: boolean): string {
  return `${days} ${days === 1 ? 'day' : 'days'} past due.${reminderWaiting ? ' A reminder is drafted in your Inbox, waiting for Approve.' : ''}`
}

/** What a draft made from a due item says. */
export function draftMadeLine(item: Pick<DueItem, 'entryIds'>): string {
  const n = item.entryIds.length
  if (n === 0) return 'Draft made.'
  return n === 1 ? 'Draft made. That entry is locked to it.' : `Draft made. Those ${n} entries are locked to it.`
}

/** The paper for an invoice of the firm, as the window and the print copy show it. */
export function paperOf(i: Invoice, names: { firmName: string; studentName: string; payText: string }): InvoicePaperProps {
  return {
    firmName: names.firmName,
    number: i.number,
    payerName: i.payerName,
    studentName: names.studentName,
    issuedOn: i.issuedOn,
    dueOn: i.dueOn,
    paid: i.status === 'paid',
    lines: i.lines.map((l) => ({ label: l.label, ...(l.detail ? { detail: l.detail } : {}), cents: l.cents })),
    totalCents: invoiceTotal(i),
    paidCents: invoicePaid(i),
    payText: names.payText,
  }
}

/** The placeholder the database replaces with the invoice's number when it approves it. */
export const NUMBER_PLACEHOLDER = '{number}'

export interface InvoiceEmailFacts {
  payer: Pick<Parent, 'name' | 'localName' | 'relationship'>
  student: Pick<Student, 'firstName' | 'localName'>
  firmName: string
  totalCents: number
  /** 'YYYY-MM-DD'. */
  dueOn: string
  /** Where the family's private link goes: INVOICE_LINK_PLACEHOLDER, which the dispatcher replaces with `<origin>/invoice#<secret>` as it sends. */
  link: string
  /** Who approved it, signed at the foot. */
  signedBy: string
}

const zhDay = (d: string) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`

/**
 * The invoice email, in the payer's language: a fixed template filled by code.
 * `{number}` stands where the number goes; the database fills it on approve.
 * It carries the amount, the due date and the family's link, never a note.
 */
export function invoiceEmail(language: Language, f: InvoiceEmailFacts): string {
  const total = money(f.totalCents)
  const sign = f.signedBy.trim() ? `\n\n${f.signedBy.trim()}` : ''
  const parent = f.payer as Parent
  // In Chinese, a name in Latin letters is set off by a space on each side.
  const latin = (text: string) => (/[A-Za-z]/.test(text) ? ` ${text} ` : text)
  const child = latin(zhGiven(f.student as Student))
  const firm = f.firmName.trimEnd() + (/[A-Za-z0-9]$/.test(f.firmName.trimEnd()) ? ' ' : '')
  if (language === 'zh-Hans') {
    const hi = f.payer.localName ? `${zhGreeting(parent)}您好，` : '您好，'
    return `${hi}\n\n${firm}为${child}开出的账单 ${NUMBER_PLACEHOLDER} 已经准备好了，金额 ${total}，请在${zhDay(f.dueOn)}前付款。\n\n账单和付款方式请见：${f.link}${sign}`
  }
  if (language === 'zh-Hant') {
    const hi = f.payer.localName ? `${zhGreeting(parent)}您好，` : '您好，'
    return `${hi}\n\n${firm}為${child}開立的帳單 ${NUMBER_PLACEHOLDER} 已經準備好了，金額 ${total}，請於${zhDay(f.dueOn)}前付款。\n\n帳單與付款方式請見：${f.link}${sign}`
  }
  return `${parentHello(parent)}\n\nHere is invoice ${NUMBER_PLACEHOLDER} from ${f.firmName} for ${f.student.firstName}’s counseling: ${total}, due ${shortDay(f.dueOn)}.\n\nYou can see it, and how to pay, here: ${f.link}${sign}`
}

/** A draft's line as typed in the editor. */
export interface LineRow {
  key: string
  id?: string
  entryId?: string
  label: string
  detail: string
  amount: string
}

export const rowOf = (l: InvoiceLine, n: number): LineRow => ({ key: l.id ?? `line-${n}`, id: l.id, entryId: l.entryId, label: l.label, detail: l.detail ?? '', amount: centsToDollars(l.cents) })

/** The typed lines as invoice lines, or undefined while one cannot be saved (no words, an amount that is not dollars, no lines at all). */
export function readLines(rows: readonly LineRow[]): InvoiceLine[] | undefined {
  if (!rows.length) return undefined
  const lines: InvoiceLine[] = []
  for (const r of rows) {
    const label = r.label.trim()
    const cents = dollarsToCents(r.amount)
    if (!label || label.length > 160 || r.detail.trim().length > 160 || cents === undefined) return undefined
    lines.push({ ...(r.id ? { id: r.id } : {}), label, ...(r.detail.trim() ? { detail: r.detail.trim() } : {}), cents, ...(r.entryId ? { entryId: r.entryId } : {}) })
  }
  return lines
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

// ── The tab ─────────────────────────────────────────────────────────────────

/** Runs one write at a time: a second press while it runs does nothing. A refusal is said in a toast. */
function useWrite() {
  const toast = useToast()
  const running = useRef(false)
  const [busy, setBusy] = useState<string>()
  const run = async <T,>(key: string, work: () => Promise<{ ok: true; value: T } | { ok: false; message: string }>, done?: (value: T) => void) => {
    if (running.current) return
    running.current = true
    setBusy(key)
    const result = await work()
    running.current = false
    setBusy(undefined)
    if (!result.ok) return toast(result.message)
    done?.(result.value)
  }
  return { busy, run }
}

export function InvoicesTab() {
  const ctx = useBillingContext()
  const [filter, setFilter] = useState<InvoiceFilter>('all')
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  const { busy, run } = useWrite()

  // An approved invoice's email, while it waits: read billing again once the outbox says it went, failed or was undone.
  const waiting = (ctx?.invoices ?? []).filter((i) => i.status === 'sending' && i.outboxId).map((i) => i.outboxId!)
  const outbox = useStore((s) => waiting.map((id) => s.data.outbox.find((m) => m.id === id)?.status ?? '').join())
  useEffect(() => {
    if (outbox.split(',').some((s) => s && s !== 'queued')) void useBilling.getState().load(true)
  }, [outbox])

  if (!ctx) return null
  const invoices = ctx.invoices ?? []
  const open = invoices.find((i) => i.id === params.get('invoice'))
  const show = (id?: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('invoice', id)
    else next.delete('invoice')
    setParams(next, { replace: true })
  }
  const numerals = invoiceNumerals(ctx)
  const due = dueNow(ctx)
  const list = invoiceList(invoices, filter)
  return (
    <div className="flex flex-col gap-12">
      {/* Under 640px a label that does not fit beside its numeral goes under it, and the two columns keep a gap. */}
      <div className="grid grid-cols-2 border-y border-line sm:grid-cols-4 max-sm:gap-x-4 max-sm:[&>div]:flex-wrap max-sm:[&>div]:gap-y-0">
        <Numeral value={money(numerals.outstanding)} label="Outstanding" />
        <Numeral value={money(numerals.overdue)} label="Overdue" tone={numerals.overdue ? 'bad' : 'muted'} />
        <Numeral value={money(numerals.unbilled)} label="Unbilled hours" />
        <Numeral value={money(numerals.paid)} label="Paid since Aug" />
      </div>

      {due.length > 0 && (
        <Section title="Ready to invoice" count={due.length} sub="Worked out from confirmed hours and each plan’s dates. A draft goes nowhere until you approve it.">
          <ul>
            {due.map((item) => (
              // Under 640px the row wraps, so the student's name is whole.
              <li key={`${item.planId}:${item.key}`} className={cx(ROW, 'max-sm:flex-wrap')}>
                <div className="min-w-0 flex-1 max-sm:basis-[220px]">
                  <Who studentId={item.studentId} sub={item.sub} />
                </div>
                <span className="text-row nums shrink-0">{money(item.totalCents)}</span>
                <Button
                  busy={busy === `${item.planId}:${item.key}`}
                  onClick={() =>
                    void run(
                      `${item.planId}:${item.key}`,
                      () => billing.draftInvoice(item.planId, item.key),
                      (id) => {
                        show(id)
                        toast(draftMadeLine(item))
                      },
                    )
                  }
                >
                  Draft invoice
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Invoices" count={list.length} action={<FilterChips label="Status" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'draft', label: 'Drafts' }, { value: 'sent', label: 'Sent' }, { value: 'overdue', label: 'Overdue' }, { value: 'paid', label: 'Paid' }]} />}>
        {list.length === 0 && <p className="text-body text-muted">{invoices.length ? 'None with this status.' : 'No invoices yet.'}</p>}
        <ul>
          {list.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => show(i.id)} className={cx(ROW, 'w-full flex-wrap text-left hover:bg-surface-2')}>
                <span className="text-caption nums w-[84px] shrink-0 text-muted">{i.number ?? 'Draft'}</span>
                <div className="min-w-0 flex-1 basis-[220px]">
                  <InvoiceWho i={i} />
                </div>
                <span className="text-caption w-[120px] shrink-0 text-muted">{i.status === 'paid' ? 'Paid' : i.status === 'void' || !i.dueOn ? '' : `Due ${shortDay(i.dueOn)}`}</span>
                <span className="w-[96px] shrink-0">
                  <StateDot tone={STATUS_TONE[i.status]}>{INVOICE_STATUS_LABEL[i.status]}</StateDot>
                </span>
                <span className="text-row nums w-[88px] shrink-0 text-right">{money(invoiceTotal(i))}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      {open && <InvoiceWindow key={open.id} invoice={open} ctx={ctx} onClose={() => show()} />}
    </div>
  )
}

function InvoiceWho({ i }: { i: Invoice }) {
  const s = useData().students.find((x) => x.id === i.studentId)
  const name = s ? `${s.firstName} ${s.lastName}` : ''
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Portrait name={name} id={i.studentId} size={28} />
      <div className="min-w-0">
        <p className="text-row truncate">{name}</p>
        <p className="text-caption truncate text-muted">
          {i.about} · to {i.payerName}
        </p>
      </div>
    </div>
  )
}

// ── One invoice ─────────────────────────────────────────────────────────────

function InvoiceWindow({ invoice, ctx, onClose }: { invoice: Invoice; ctx: BillingContext; onClose: () => void }) {
  const data = useData()
  const me = useMe()
  const toast = useToast()
  const confirm = useConfirm()
  const { busy, run } = useWrite()
  const [mode, setMode] = useState<'view' | 'edit' | 'pay'>('view')
  const student = data.students.find((s) => s.id === invoice.studentId)
  const paper = paperOf(invoice, { firmName: data.firm.name, studentName: student ? `${student.firstName} ${student.lastName}` : '', payText: ctx.settings.payText ?? '' })
  const can = invoiceActions(invoice)
  const status = INVOICE_STATUS_LABEL[invoice.status]
  const late = invoice.status === 'overdue' && invoice.dueOn ? daysPast(invoice.dueOn, ctx.today) : 0
  // The overdue note Billing drafted for this invoice, while it waits in the Inbox (not yet approved or skipped).
  const reminder = invoice.status === 'overdue' && billingNoteDrafts(data).some((d) => d.key === overdueKey(invoice.id))

  const approve = () =>
    void run('approve', async () => {
      const payer = student?.parents.find((p) => p.id === invoice.payerParentId)
      if (!invoice.payerParentId || !payer || !student) return { ok: false as const, message: 'Choose who pays on the student’s plan first.' }
      if (!payer.email?.trim()) return { ok: false as const, message: 'Add an email address for the payer first. An invoice goes by email.' }
      const language: Language = payer.language === 'zh-Hans' || payer.language === 'zh-Hant' ? payer.language : 'en'
      const facts: InvoiceEmailFacts = { payer, student, firmName: data.firm.name, totalCents: invoiceTotal(invoice), dueOn: invoice.dueOn ?? addDays(ctx.today, ctx.settings.termsDays), link: INVOICE_LINK_PLACEHOLDER, signedBy: data.firm.counselorName }
      const body = invoiceEmail(language, facts)
      const bodyEn = language === 'en' ? undefined : invoiceEmail('en', facts)
      const message = { id: crypto.randomUUID(), studentId: student.id, toKind: 'parent', toName: payer.name, parentId: payer.id, channel: 'email', language, kind: 'invoice', body, ...(bodyEn ? { bodyEn } : {}), trigger: 'approved', ...(data.firm.counselorName ? { approvedBy: data.firm.counselorName } : {}) }
      const result = await billing.approveInvoice(invoice.id, message, invoice.updatedAt)
      if (!result.ok) return result
      // The message is in the outbox now: the page holds it too, so its countdown, its Undo and Messages show it like any other.
      const now = new Date()
      const at = now.toISOString()
      const sendAfter = new Date(now.getTime() + UNDO_SECONDS * 1000).toISOString()
      const fill = (text: string) => text.replaceAll(NUMBER_PLACEHOLDER, result.value.number)
      const row: OutboxMessage = {
        id: result.value.outboxId,
        sentAt: at,
        studentId: student.id,
        toKind: 'parent',
        toName: payer.name,
        parentId: payer.id,
        channel: 'email',
        language,
        kind: 'invoice',
        body: fill(body),
        ...(bodyEn ? { bodyEn: fill(bodyEn) } : {}),
        trigger: 'approved',
        approval: { by: data.firm.counselorName || 'Counselor', ...(me ? { byId: me } : {}), at },
        status: 'queued',
        sendAfter,
        ...(me ? { approvedBy: me } : {}),
        approvedAt: at,
      }
      useStore.getState().absorb((d) => (d.outbox.some((m) => m.id === row.id) ? d : { ...d, outbox: [row, ...d.outbox] }))
      notifyQueued([{ id: row.id, sendAfter }])
      return { ok: true as const, value: undefined }
    }, onClose)

  const voidIt = async () => {
    if (!(await confirm({ title: 'Void this invoice?', body: 'Its hours can be invoiced again, and the family’s link stops working.', action: 'Void' }))) return
    void run('void', () => billing.voidInvoice(invoice.id), () => {
      // A message still waiting was cancelled with it: its countdown ends here too.
      const sent = invoice.outboxId
      if (sent) useStore.getState().absorb((d) => (d.outbox.some((m) => m.id === sent && m.status === 'queued') ? { ...d, outbox: d.outbox.map((m) => (m.id === sent ? { ...m, status: 'cancelled' as const } : m)) } : d))
      toast('Voided. Its hours can be invoiced again.')
    })
  }
  const revoke = async () => {
    if (!(await confirm({ title: 'Turn off the family’s link?', body: 'The page in the email will no longer open.', action: 'Turn off link' }))) return
    void run('revoke', () => billing.revokeLink(invoice.id), () => toast('Link turned off.'))
  }

  return (
    <Modal title={invoice.number ? `${invoice.number} · ${status}` : status} onClose={onClose} wide typed={mode !== 'view'}>
      {mode === 'edit' ? (
        <DraftEditor invoice={invoice} onDone={() => setMode('view')} onDeleted={onClose} />
      ) : mode === 'pay' ? (
        <PaymentForm invoice={invoice} today={ctx.today} onDone={onClose} onCancel={() => setMode('view')} />
      ) : (
        <>
          <InvoicePaper {...paper} />
          {invoice.status === 'draft' && <p className="text-caption mt-3 text-muted">Sending goes through Approve like every message: 10 seconds to undo, then by email to {invoice.payerName} from your Gmail, with a private link to this page.</p>}
          {invoice.status === 'overdue' && late > 0 && <p className="text-caption mt-3 text-bad">{overdueLine(late, reminder)}</p>}
          <ModalFooter note={invoice.status === 'draft' ? 'A sent invoice cannot be edited, only voided and reissued.' : invoice.linkRevoked ? 'The family’s link is off.' : undefined}>
            {can.revoke && (
              <Button variant="text" busy={busy === 'revoke'} onClick={() => void revoke()}>
                Turn off link
              </Button>
            )}
            <Button onClick={() => window.print()}>
              <Printer {...ICON} />
              Print
            </Button>
            {invoice.status === 'draft' && (
              <>
                {can.edit && (
                  <Button onClick={() => setMode('edit')}>
                    <Pencil {...ICON} />
                    Edit
                  </Button>
                )}
                <Button variant="primary" busy={busy === 'approve'} onClick={approve}>
                  <SendLabel>Approve and send</SendLabel>
                </Button>
              </>
            )}
            {(can.void || can.pay) && (
              <>
                {can.void && (
                  <Button variant="danger" busy={busy === 'void'} onClick={() => void voidIt()}>
                    Void
                  </Button>
                )}
                {can.pay && (
                  <Button variant="primary" onClick={() => setMode('pay')}>
                    Record payment
                  </Button>
                )}
              </>
            )}
          </ModalFooter>
        </>
      )}
      {/* The copy that is printed: only the paper (index.css, "Printing an invoice"). */}
      {createPortal(
        <div data-print-invoice>
          <InvoicePaper {...paper} />
        </div>,
        document.body,
      )}
    </Modal>
  )
}

/** A draft's lines and due date. Delete draft lives here, beside what it throws away. */
function DraftEditor({ invoice, onDone, onDeleted }: { invoice: Invoice; onDone: () => void; onDeleted: () => void }) {
  const toast = useToast()
  const confirm = useConfirm()
  const { busy, run } = useWrite()
  const [rows, setRows] = useState<LineRow[]>(() => invoice.lines.map(rowOf))
  const [dueOn, setDueOn] = useState(invoice.dueOn ?? '')
  const made = useRef(0)
  const lines = readLines(rows)
  const ready = Boolean(lines && (!dueOn || DAY.test(dueOn)))
  const set = (key: string, patch: Partial<LineRow>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const remove = async () => {
    if (!(await confirm({ title: 'Delete this draft?', body: 'Its hours can be invoiced again.', action: 'Delete draft' }))) return
    void run('delete', () => billing.deleteDraft(invoice.id), () => {
      toast('Draft deleted.')
      onDeleted()
    })
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-2">
              <input className={cx(inputClass, 'min-w-0 flex-1 basis-[200px]')} value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} aria-label="Line" placeholder="What for" />
              <input className={cx(inputClass, 'min-w-0 flex-1 basis-[160px]')} value={r.detail} onChange={(e) => set(r.key, { detail: e.target.value })} aria-label="Detail" placeholder="Detail" />
              <MoneyInput value={r.amount} onChange={(amount) => set(r.key, { amount })} label="Amount" width="w-[120px]" />
              <Button variant="text" aria-label="Remove line" title="Remove line" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                <X {...ICON} />
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button variant="text" onClick={() => setRows((all) => [...all, { key: `new-${++made.current}`, label: '', detail: '', amount: '' }])}>
            <Plus {...ICON} />
            Add a line
          </Button>
        </div>
        <Field label="Due" className="max-w-[200px]">
          <input type="date" className={inputClass} value={dueOn} onChange={(e) => setDueOn(e.target.value)} aria-label="Due" />
        </Field>
      </div>
      <ModalFooter note={lines ? `Total ${money(lines.reduce((n, l) => n + l.cents, 0))}` : undefined}>
        <Button variant="text" busy={busy === 'delete'} onClick={() => void remove()}>
          Delete draft
        </Button>
        <Button onClick={onDone}>Cancel</Button>
        <Button variant="primary" busy={busy === 'save'} disabled={!ready} onClick={() => lines && void run('save', () => billing.saveDraft(invoice.id, lines, dueOn || undefined, invoice.updatedAt), () => {
              toast('Draft saved.')
              onDone()
            })
          }>
          Save
        </Button>
      </ModalFooter>
    </>
  )
}

/** Record payment: an amount, a date, and how it was paid. */
function PaymentForm({ invoice, today, onDone, onCancel }: { invoice: Invoice; today: string; onDone: () => void; onCancel: () => void }) {
  const toast = useToast()
  const { busy, run } = useWrite()
  const owed = invoiceOwed(invoice)
  const [cents, setCents] = useState(centsToDollars(owed))
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>('zelle')
  // One id for this payment, so a second press of the same save is not recorded twice.
  const [id] = useState(() => crypto.randomUUID())
  const typed = dollarsToCents(cents)
  const ready = typed !== undefined && typed >= 1 && typed <= owed && DAY.test(paidOn)
  return (
    <>
      <div className="flex flex-col gap-4">
        <p className="text-caption text-muted">
          {money(owed)} owed of {money(invoiceTotal(invoice))}
          {invoicePaid(invoice) > 0 ? ` · ${money(invoicePaid(invoice))} paid` : ''}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Amount">
            <MoneyInput value={cents} onChange={setCents} label="Amount" block />
          </Field>
          <Field label="Paid on">
            <input type="date" className={inputClass} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="How">
            <select className={inputClass} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>
      <ModalFooter>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" busy={busy === 'pay'} disabled={!ready} onClick={() => typed !== undefined && void run('pay', () => billing.recordPayment(invoice.id, { cents: typed, paidOn, method }, id), () => {
              toast(`${money(typed)} recorded as paid.`)
              onDone()
            })
          }>
          Record payment
        </Button>
      </ModalFooter>
    </>
  )
}
