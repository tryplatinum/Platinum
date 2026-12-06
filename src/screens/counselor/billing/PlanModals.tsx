// The owner's plan dialogs: a plan the firm sells (TemplateModal), a service
// (ServiceModal), and a student's own plan (ChoosePlan). Each holds the fields
// of that one thing and nothing else. Money is typed in dollars and read into
// whole cents by string arithmetic, never by multiplying a float.

import { Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { KIND_LABEL, PLAN_KINDS, money, planOf, type BillingService, type PlanKind, type PlanPayment, type PlanTemplate, type TemplatePayment } from '../../../../shared/billing'
import { Button, CheckRow, Field, Modal, ModalFooter, SkeletonRows, cx, inputBase, inputClass, useToast } from '../../../components/ui'
import { billing, useBilling } from '../../../services/billing'
import { useData } from '../../../store/store'
import type { Parent } from '../../../types'
import { ICON } from './parts'

// ── Dollars and cents ───────────────────────────────────────────────────────

/** The most a price, rate or payment may be: the contract's cap. */
const MAX_CENTS = 100_000_000

/**
 * Typed dollars as whole cents: "185" → 18500, "185.5" → 18550, "1,950" →
 * 195000. Undefined for anything that is not a number of dollars ≥ 0 with at
 * most two decimals (and for nothing typed).
 */
export function dollarsToCents(text: string): number | undefined {
  const typed = text.trim().replace(/^\$/, '')
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(typed)
  if (!match) return undefined
  const whole = match[1].replaceAll(',', '')
  const fraction = (match[2] ?? '').padEnd(2, '0')
  const cents = Number(`${whole}${fraction}`)
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : undefined
}

/** Whole cents as the dollars a person types: 18500 → "185", 18550 → "185.50". */
export function centsToDollars(cents: number): string {
  const digits = String(Math.max(0, Math.trunc(cents))).padStart(3, '0')
  const whole = digits.slice(0, -2)
  const fraction = digits.slice(-2)
  return fraction === '00' ? whole : `${whole}.${fraction}`
}

/** Typed hours as whole minutes: "10" → 600, "1.5" → 90. Undefined unless more than zero. */
export function hoursToMinutes(text: string): number | undefined {
  const hundredths = dollarsToCents(text)
  if (hundredths === undefined || hundredths <= 0) return undefined
  return Math.round((hundredths * 3) / 5)
}
const minutesToHours = (minutes: number) => (minutes / 60).toFixed(2).replace(/\.?0+$/, '')

/** A dollar amount with the `$` inside the box at the left. */
export function MoneyInput({ value, onChange, label, width = 'w-full', block, placeholder, onBlur, onKeyDown }: { value: string; onChange: (text: string) => void; label: string; width?: string; block?: boolean; placeholder?: string; onBlur?: () => void; onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void }) {
  return (
    <span className={block ? 'relative block' : 'relative'}>
      <span className="text-caption pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
      <input className={cx(inputBase, `nums ${width} pl-6 text-right`)} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} onKeyDown={onKeyDown} placeholder={placeholder} aria-label={label} />
    </span>
  )
}

// ── Terms: what a kind of plan holds ────────────────────────────────────────

/** A payment row as typed. `on` is 'start' or 'MM-DD' in a template, a day ('YYYY-MM-DD') in a student's plan. */
export interface PaymentRow {
  on: string
  amount: string
}
/** The fields a plan's kind has, as typed. */
export interface TermsForm {
  price: string
  rate: string
  hours: string
  expires: string
  payments: PaymentRow[]
}
export interface Terms {
  priceCents?: number
  rateCents?: number
  includedMinutes?: number
  expiresOn?: string
  payments?: { on: string; cents: number }[]
}

const EMPTY_FORM: TermsForm = { price: '', rate: '', hours: '', expires: '', payments: [] }
const DAY = /^\d{4}-\d{2}-\d{2}$/
const dollarsOr = (cents: number | undefined) => (cents === undefined ? '' : centsToDollars(cents))
/** An optional amount: nothing typed is "none", a bad one is undefined. */
const optional = (text: string): { cents?: number } | undefined => {
  if (!text.trim()) return {}
  const cents = dollarsToCents(text)
  return cents === undefined ? undefined : { cents }
}

/** "Payments add up to $X of $Y." while a fixed plan's payments do not make its price; otherwise undefined. */
export function paymentsCaption(priceCents: number | undefined, amounts: (number | undefined)[]): string | undefined {
  if (priceCents === undefined) return undefined
  const sum = amounts.reduce<number>((total, cents) => total + (cents ?? 0), 0)
  return sum === priceCents && amounts.every((c) => c !== undefined) ? undefined : `Payments add up to ${money(sum)} of ${money(priceCents)}.`
}

/**
 * What the typed fields of a kind say, or no `terms` while one of them cannot
 * be saved (and, for a fixed plan whose payments do not make the price, the
 * caption saying so). Only the fields that kind has are read.
 */
export function readTerms(kind: PlanKind, form: TermsForm, withExpiry = false): { terms?: Terms; caption?: string } {
  if (kind === 'hourly') {
    const rate = optional(form.rate)
    return rate ? { terms: { rateCents: rate.cents } } : {}
  }
  if (kind === 'hours_package') {
    const includedMinutes = hoursToMinutes(form.hours)
    const priceCents = dollarsToCents(form.price)
    const rate = optional(form.rate)
    const expires = form.expires.trim()
    if (!includedMinutes || priceCents === undefined || !rate || (withExpiry && expires && !DAY.test(expires))) return {}
    return { terms: { includedMinutes, priceCents, rateCents: rate.cents, ...(withExpiry && expires ? { expiresOn: expires } : {}) } }
  }
  if (kind === 'retainer') {
    const includedMinutes = hoursToMinutes(form.hours)
    const priceCents = dollarsToCents(form.price)
    return includedMinutes && priceCents !== undefined ? { terms: { includedMinutes, priceCents } } : {}
  }
  const priceCents = dollarsToCents(form.price)
  const amounts = form.payments.map((p) => dollarsToCents(p.amount))
  const caption = paymentsCaption(priceCents, amounts)
  if (priceCents === undefined || !form.payments.length || caption || form.payments.some((p) => !p.on)) return { caption }
  return { terms: { priceCents, payments: form.payments.map((p, i) => ({ on: p.on, cents: amounts[i]! })) } }
}

/** Whether a 'YYYY-MM-DD' names a real day. */
const realDay = (date: string) => DAY.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date

/**
 * A template's payments as real dates for a plan starting on `start`: "At
 * signing" is the start; a month and day is the next such date on or after
 * the payment before it (the first one after the start), so "At signing,
 * Dec 15, Mar 1" from Feb 2 runs into the next year.
 */
export function paymentDates(payments: TemplatePayment[], start: string): PlanPayment[] {
  let after = start
  return payments.map((p) => {
    let due = start
    if (p.on !== 'start') {
      const year = Number(after.slice(0, 4))
      for (let i = 0; i <= 8; i++) {
        const day = `${year + i}-${p.on}`
        if (realDay(day) && day >= after) {
          due = day
          break
        }
      }
    }
    after = due > after ? due : after
    return { due, cents: p.cents }
  })
}

const formFromTemplate = (t: PlanTemplate, start?: string): TermsForm => ({
  price: dollarsOr(t.priceCents),
  rate: dollarsOr(t.rateCents),
  hours: t.includedMinutes ? minutesToHours(t.includedMinutes) : '',
  expires: '',
  payments: start ? paymentDates(t.payments ?? [], start).map((p) => ({ on: p.due, amount: centsToDollars(p.cents) })) : (t.payments ?? []).map((p) => ({ on: p.on, amount: centsToDollars(p.cents) })),
})

// ── The fields of one kind ──────────────────────────────────────────────────

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const two = (n: number) => String(n).padStart(2, '0')

/** When a template's payment falls: "At signing" or a month, then a day of that month. Never a day that is not there. */
function WhenSelects({ on, onChange, label }: { on: string; onChange: (on: string) => void; label: string }) {
  const month = on === 'start' ? 0 : Number(on.slice(0, 2))
  const day = on === 'start' ? 1 : Number(on.slice(3, 5))
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <select className={cx(inputBase, 'min-w-0 flex-1')} aria-label={`${label}, when`} value={month} onChange={(e) => {
        const m = Number(e.target.value)
        onChange(m === 0 ? 'start' : `${two(m)}-${two(Math.min(day, DAYS_IN[m - 1]))}`)
      }}>
        <option value={0}>At signing</option>
        {MONTHS.map((name, i) => (
          <option key={name} value={i + 1}>
            {name}
          </option>
        ))}
      </select>
      {month > 0 && (
        <select className={cx(inputBase, 'nums w-[72px]')} aria-label={`${label}, day`} value={day} onChange={(e) => onChange(`${two(month)}-${two(Number(e.target.value))}`)}>
          {Array.from({ length: DAYS_IN[month - 1] }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

/** The fields a kind has. `dates`: a student's plan, whose payments are real days and whose package may expire. */
function TermsFields({ kind, form, setForm, dates, start }: { kind: PlanKind; form: TermsForm; setForm: (form: TermsForm) => void; dates?: boolean; start?: string }) {
  const set = (patch: Partial<TermsForm>) => setForm({ ...form, ...patch })
  if (kind === 'hourly')
    return (
      <Field label="Hourly rate">
        <MoneyInput block value={form.rate} onChange={(rate) => set({ rate })} label="Hourly rate" placeholder="—" />
      </Field>
    )
  if (kind === 'retainer')
    return (
      <div className="grid grid-cols-2 gap-4">
        <Field label="Price a month">
          <MoneyInput block value={form.price} onChange={(price) => set({ price })} label="Price a month" />
        </Field>
        <Field label="Hours a month">
          <input className={cx(inputClass, 'nums')} inputMode="decimal" value={form.hours} onChange={(e) => set({ hours: e.target.value })} />
        </Field>
      </div>
    )
  if (kind === 'hours_package')
    return (
      <div className="grid grid-cols-2 gap-4">
        <Field label="Hours">
          <input className={cx(inputClass, 'nums')} inputMode="decimal" value={form.hours} onChange={(e) => set({ hours: e.target.value })} />
        </Field>
        <Field label="Price">
          <MoneyInput block value={form.price} onChange={(price) => set({ price })} label="Price" />
        </Field>
        <Field label="Rate for extra hours">
          <MoneyInput block value={form.rate} onChange={(rate) => set({ rate })} label="Rate for extra hours" placeholder="—" />
        </Field>
        {dates && (
          <Field label="Expires">
            <input type="date" className={inputClass} value={form.expires} min={start} onChange={(e) => set({ expires: e.target.value })} />
          </Field>
        )}
      </div>
    )
  // A fixed package: its price, and the payments that make it.
  const amounts = form.payments.map((p) => dollarsToCents(p.amount))
  const left = (dollarsToCents(form.price) ?? 0) - amounts.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const setRow = (i: number, patch: Partial<PaymentRow>) => set({ payments: form.payments.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const add = () => {
    const on = dates ? (form.payments.at(-1)?.on ?? start ?? '') : form.payments.length ? '01-01' : 'start'
    set({ payments: [...form.payments, { on, amount: left > 0 ? centsToDollars(left) : '' }] })
  }
  return (
    <>
      <Field label="Price">
        <MoneyInput block value={form.price} onChange={(price) => set({ price })} label="Price" />
      </Field>
      <div>
        <p className="text-label mb-1 text-heading">Payments</p>
        <ul className="flex flex-col gap-2">
          {form.payments.map((p, i) => {
            const label = `Payment ${i + 1}`
            return (
              <li key={i} className="flex items-center gap-2">
                {dates ? <input type="date" className={cx(inputBase, 'min-w-0 flex-1')} aria-label={`${label}, when`} value={p.on} onChange={(e) => setRow(i, { on: e.target.value })} /> : <WhenSelects on={p.on} onChange={(on) => setRow(i, { on })} label={label} />}
                <MoneyInput width="w-[120px]" value={p.amount} onChange={(amount) => setRow(i, { amount })} label={`${label}, amount`} />
                <Button variant="text" aria-label={`Remove ${label.toLowerCase()}`} onClick={() => set({ payments: form.payments.filter((_, j) => j !== i) })}>
                  <X {...ICON} />
                </Button>
              </li>
            )
          })}
        </ul>
        <Button variant="text" className="mt-1" onClick={add}>
          <Plus {...ICON} />
          Add a payment
        </Button>
      </div>
    </>
  )
}

/** Runs one write at a time: busy while it runs, a refusal said in a toast. */
function useWrite() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = async (work: () => Promise<{ ok: boolean; message?: string }>, done: () => void) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    const result = await work()
    running.current = false
    setBusy(false)
    if (!result.ok) return toast(result.message ?? 'Couldn’t save. Try again.')
    done()
  }
  return { busy, run }
}

// ── A plan the firm sells ───────────────────────────────────────────────────

export function TemplateModal({ template, onClose }: { template?: PlanTemplate; onClose: () => void }) {
  const [name, setName] = useState(template?.name ?? '')
  const [kind, setKind] = useState<PlanKind>(template?.kind ?? 'hourly')
  const [form, setForm] = useState<TermsForm>(template ? formFromTemplate(template) : EMPTY_FORM)
  const { busy, run } = useWrite()
  const { terms, caption } = readTerms(kind, form)
  const ready = Boolean(name.trim() && terms)

  const save = (patch: { archived?: boolean } = {}) =>
    run(
      () =>
        billing.saveTemplate({
          ...(template ? { id: template.id } : {}),
          name: name.trim(),
          kind,
          priceCents: terms?.priceCents,
          rateCents: terms?.rateCents,
          includedMinutes: terms?.includedMinutes,
          payments: kind === 'fixed' ? terms?.payments?.map((p) => ({ on: p.on as TemplatePayment['on'], cents: p.cents })) : undefined,
          ...patch,
        }),
      onClose,
    )
  const archive = () => template && run(() => billing.saveTemplate({ ...template, archived: true }), onClose)

  return (
    <Modal title={template ? 'Edit plan' : 'Add a plan'} typed={Boolean(name.trim()) && !template} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name">
            <input className={inputClass} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-autofocus />
          </Field>
          <Field label="Kind">
            <select className={inputClass} value={kind} disabled={Boolean(template)} onChange={(e) => setKind(e.target.value as PlanKind)}>
              {PLAN_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <TermsFields kind={kind} form={form} setForm={setForm} />
      </div>
      <ModalFooter note={kind === 'fixed' ? caption : undefined}>
        {template && (
          <Button variant="text" className="mr-auto" disabled={busy} onClick={() => void archive()}>
            Archive
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!ready} onClick={() => void save()}>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  )
}

// ── A service ───────────────────────────────────────────────────────────────

export function ServiceModal({ service, onClose }: { service?: BillingService; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? '')
  const [billable, setBillable] = useState(service?.billable ?? true)
  const { busy, run } = useWrite()
  const save = () => run(() => billing.saveService({ ...(service ? { id: service.id } : {}), name: name.trim(), billable }), onClose)
  return (
    <Modal title={service ? 'Edit service' : 'Add a service'} typed={Boolean(name.trim()) && !service} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <input className={inputClass} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-autofocus />
        </Field>
        <CheckRow checked={billable} onChange={setBillable} hint="Off: time is tracked and never billed.">
          Billable
        </CheckRow>
      </div>
      <ModalFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!name.trim()} onClick={() => void save()}>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  )
}

/** How a payer's relationship reads after their name: "Zhang Wei (Dad)". */
const RELATIONSHIP: Record<Parent['relationship'], string> = { Mother: 'Mom', Father: 'Dad', Guardian: 'Guardian' }

// ── A student's plan ────────────────────────────────────────────────────────

/** Chooses or changes a student's plan (owner). `renew`: start a fresh plan from the same template today. */
export function ChoosePlan({ studentId, onClose, renew }: { studentId: string; onClose: () => void; renew?: boolean }) {
  const status = useBilling((s) => s.status)
  const overview = useBilling((s) => s.overview)
  useEffect(() => {
    if (!useBilling.getState().overview) void useBilling.getState().load()
  }, [])
  const current = overview ? planOf(studentId, overview.plans) : undefined
  const title = renew ? 'Renew package' : current ? 'Change plan' : 'Choose a plan'

  const only = (body: ReactNode) => (
    <Modal title={title} onClose={onClose}>
      {body}
      <ModalFooter>
        <Button onClick={onClose}>Cancel</Button>
      </ModalFooter>
    </Modal>
  )
  if (status === 'off') return only(<p className="text-body text-muted">Billing is not set up yet.</p>)
  if (!overview) return only(status === 'ready' ? <p className="text-body text-muted">Couldn’t read billing. Try again.</p> : <SkeletonRows rows={3} portrait={false} />)
  const templates = (overview.templates ?? []).filter((t) => !t.archived).sort((a, b) => a.order - b.order)
  if (!templates.length) return only(<p className="text-body text-muted">Add a plan under Setup first.</p>)
  return <ChoosePlanForm studentId={studentId} onClose={onClose} renew={renew} title={title} templates={templates} today={overview.today} />
}

function ChoosePlanForm({ studentId, onClose, renew, title, templates, today }: { studentId: string; onClose: () => void; renew?: boolean; title: string; templates: PlanTemplate[]; today: string }) {
  const parents = useData().students.find((s) => s.id === studentId)?.parents ?? []
  const current = useBilling((s) => (s.overview ? planOf(studentId, s.overview.plans) : undefined))
  // A change starts from the plan as it is; a first choice or a renewal from the template.
  const [initial] = useState(() => {
    const match = current ? templates.find((t) => t.name === current.name && t.kind === current.kind) : undefined
    const template = match ?? templates[0]
    const start = current && !renew ? current.periodStart : today
    const form: TermsForm =
      current && !renew
        ? { price: dollarsOr(current.priceCents), rate: dollarsOr(current.rateCents), hours: current.includedMinutes ? minutesToHours(current.includedMinutes) : '', expires: current.expiresOn ?? '', payments: (current.payments ?? []).map((p) => ({ on: p.due, amount: centsToDollars(p.cents) })) }
        : formFromTemplate(template, start)
    const payer = (current && parents.find((p) => p.id === current.payerParentId)) ?? parents.find((p) => p.isPrimary) ?? parents[0]
    return { templateId: template.id, start, form, payer: payer?.id ?? '' }
  })
  const [templateId, setTemplateId] = useState(initial.templateId)
  const [payer, setPayer] = useState(initial.payer)
  const [start, setStart] = useState(initial.start)
  const [form, setForm] = useState(initial.form)
  // Payments filled from a template follow the start date until one is touched.
  const [following, setFollowing] = useState(!(current && !renew))
  const { busy, run } = useWrite()
  const template = templates.find((t) => t.id === templateId) ?? templates[0]
  const kind = template.kind
  const { terms, caption } = readTerms(kind, form, true)
  const ready = Boolean(terms && payer && realDay(start) && (!terms.expiresOn || terms.expiresOn >= start))

  const choose = (id: string) => {
    const next = templates.find((t) => t.id === id)
    if (!next) return
    setTemplateId(id)
    setForm(formFromTemplate(next, start))
    setFollowing(true)
  }
  const moveStart = (date: string) => {
    setStart(date)
    if (following && realDay(date) && template.kind === 'fixed') setForm({ ...form, payments: paymentDates(template.payments ?? [], date).map((p) => ({ on: p.due, amount: centsToDollars(p.cents) })) })
  }
  const edit = (next: TermsForm) => {
    if (next.payments !== form.payments) setFollowing(false)
    setForm(next)
  }

  const save = () =>
    terms &&
    run(
      () =>
        billing.savePlan({
          ...(current && !renew ? { id: current.id } : {}),
          studentId,
          kind,
          name: template.name,
          includedMinutes: terms.includedMinutes,
          periodStart: start,
          expiresOn: terms.expiresOn,
          payerParentId: payer,
          priceCents: terms.priceCents,
          rateCents: terms.rateCents,
          payments: kind === 'fixed' ? terms.payments?.map((p) => ({ due: p.on, cents: p.cents })) : undefined,
          templateId: template.id,
        }),
      onClose,
    )

  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Field label="Plan">
          <select className={inputClass} value={templateId} onChange={(e) => choose(e.target.value)} data-autofocus>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Bills to">
            <select className={inputClass} value={payer} disabled={!parents.length} onChange={(e) => setPayer(e.target.value)}>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({RELATIONSHIP[p.relationship]})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Starts">
            <input type="date" className={inputClass} value={start} onChange={(e) => moveStart(e.target.value)} />
          </Field>
        </div>
        <TermsFields kind={kind} form={form} setForm={edit} dates start={start} />
      </div>
      <ModalFooter note={!parents.length ? 'Add a parent to bill first.' : kind === 'fixed' ? caption : undefined}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!ready} onClick={() => void save()}>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  )
}
