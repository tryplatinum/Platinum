// The Billing tab on a student's page: the plan and what is left of it, the
// student's time since the start of last month, and (for those who may read
// money) the plan's payments and the student's invoices. Every number comes
// from the sums in shared/billing.ts.

import { CalendarDays } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { INVOICE_STATUS_LABEL, KIND_LABEL, addDays, clock, dayLabel, hours, invoiceTotal, isLow, minutesLeft, money, periodOf, planOf, serviceName, shortDay, usedOn, type BillingContext, type Invoice, type InvoiceStatus, type StudentPlan, type TimeEntry } from '../../../../shared/billing'
import { Button, Columns, Empty, Facts, ProgressBar, Section, SkeletonRows, StateDot, cx, useToast } from '../../../components/ui'
import { billingNoteDrafts, lowKey } from '../../../lib/billingNotes'
import { billing, useAmounts, useBilling, useBillingContext } from '../../../services/billing'
import { useData } from '../../../store/store'
import type { Parent, Student } from '../../../types'
import { LogTime } from '../billing/LogTime'
import { memberName, useMe, useOwner } from '../billing/parts'
import { ChoosePlan } from '../billing/PlanModals'

type Tone = 'good' | 'accent' | 'bad' | 'neutral'

/** The tone an invoice's status is shown in, as in the Invoices list. */
const invoiceTone = (status: InvoiceStatus): Tone => (status === 'paid' ? 'good' : status === 'overdue' ? 'bad' : status === 'draft' ? 'accent' : 'neutral')

/** How a payer's relationship reads after their name: "Zhang Wei (Dad)". */
const RELATIONSHIP: Record<Parent['relationship'], string> = { Mother: 'Mom', Father: 'Dad', Guardian: 'Guardian' }

/** The newest first: date, then start time, then when it was made. */
const newestFirst = (a: TimeEntry, b: TimeEntry) => b.date.localeCompare(a.date) || (b.startTime ?? '').localeCompare(a.startTime ?? '') || b.createdAt.localeCompare(a.createdAt)

/** The line over the hours: the plan's name, then its kind unless that is the name ("Hourly", "Monthly retainer"). */
export const planCaption = (plan: Pick<StudentPlan, 'name' | 'kind'>): string => (KIND_LABEL[plan.kind] === plan.name ? plan.name : `${plan.name} · ${KIND_LABEL[plan.kind]}`)

/**
 * The line under a package running low. It names the renewal note only while
 * that note waits in the owner's Inbox (drafted, not approved or skipped).
 * Nothing more for anyone else: a counselor cannot know whether a note was
 * drafted (only an owner's overview drafts one, and only with a payer).
 */
export const lowLine = (waitingFor?: string): string => `Running low.${waitingFor ? ` A renewal note to ${waitingFor} is drafted in your Inbox.` : ''}`

export interface StudentBillingView {
  plan?: StudentPlan
  /** Minutes counted against the plan in its period. */
  used: number
  /** The plan's minutes, for a package or a retainer. */
  cap?: number
  left?: number
  /** At or under the firm's low level, or over: a package only. */
  low: boolean
  /** A plan with no minutes: what was counted since it started. */
  tracked: number
  /** A fixed plan's price over the hours tracked, in cents an hour; only with a price and tracked time. */
  perHourCents?: number
  /** The first day of last month: the Time list starts here. */
  since: string
  /** The student's entries since then, never skipped ones, newest first. */
  rows: TimeEntry[]
  /** The rows the signed-in person may confirm: their own, or any for an owner. */
  confirmable: Set<string>
  /** A fixed plan's payments, for a money reader. */
  payments?: { due: string; cents: number; label: string; tone: Tone }[]
  /** The student's invoices, newest first, for a money reader. */
  invoices?: { id: string; label: string; about: string; cents: number; status: string; tone: Tone }[]
}

/** What the tab shows for one student, worked out from the overview. */
export function studentBilling(studentId: string, ctx: BillingContext, who: { me?: string; owner: boolean }): StudentBillingView {
  const plan = planOf(studentId, ctx.plans)
  const since = `${addDays(`${ctx.today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`
  const rows = ctx.entries.filter((e) => e.studentId === studentId && e.state !== 'skipped' && e.date >= since).sort(newestFirst)
  const confirmable = new Set(rows.filter((e) => e.state === 'to_confirm' && who.me !== undefined && (who.owner || e.counselorId === who.me)).map((e) => e.id))
  const invoices = ctx.invoices
    ?.filter((i) => i.studentId === studentId)
    .sort((a, b) => (b.issuedOn ?? b.createdAt).localeCompare(a.issuedOn ?? a.createdAt) || b.createdAt.localeCompare(a.createdAt))
    .map((i) => ({ id: i.id, label: i.number ?? 'Draft', about: i.about, cents: invoiceTotal(i), status: INVOICE_STATUS_LABEL[i.status], tone: invoiceTone(i.status) }))
  if (!plan) return { used: 0, low: false, tracked: 0, since, rows, confirmable, invoices }

  const used = usedOn(plan, ctx.entries, ctx.today)
  const left = minutesLeft(plan, ctx.entries, ctx.today)
  const cap = left === undefined ? undefined : (plan.includedMinutes ?? 0)
  // A package over its minutes counts as low here too (Renew package, a quiet Log time); the line under the bar is only for one not yet over.
  const low = left !== undefined && plan.kind === 'hours_package' && (left < 0 || isLow(plan, left, ctx.settings))
  const tracked = left === undefined ? used : 0
  const perHourCents = plan.kind === 'fixed' && plan.priceCents && tracked > 0 ? Math.round(plan.priceCents / (tracked / 60)) : undefined

  // A payment's state is its invoice's: paid, drafted, sent and so on; "Later" while none was made.
  const ofPlan = (ctx.invoices ?? []).filter((i) => i.planId === plan.id && i.status !== 'void')
  const paymentState = (n: number): { label: string; tone: Tone } => {
    const invoice: Invoice | undefined = ofPlan.find((i) => i.dueKey === `payment:${n}`)
    if (!invoice) return { label: 'Later', tone: 'neutral' }
    return { label: INVOICE_STATUS_LABEL[invoice.status], tone: invoiceTone(invoice.status) }
  }
  const payments = plan.payments?.length ? plan.payments.map((p, i) => ({ due: p.due, cents: p.cents, ...paymentState(i + 1) })) : undefined

  return { plan, used, cap, left, low, tracked, perHourCents, since, rows, confirmable, payments, invoices }
}

export default function BillingTab({ student }: { student: Student }) {
  const first = student.firstName
  const owner = useOwner()
  const amounts = useAmounts()
  const me = useMe()
  const status = useBilling((s) => s.status)
  const ctx = useBillingContext()
  const data = useData()
  const members = data.firm.members
  const toast = useToast()
  const [logging, setLogging] = useState(false)
  const [choosing, setChoosing] = useState<'choose' | 'renew'>()
  // The entries being confirmed, so a double press never sends twice.
  const running = useRef(new Set<string>())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())

  // Read the overview, then make the entries of meetings that have ended.
  useEffect(() => {
    const { load, sync } = useBilling.getState()
    void load().then(() => sync())
  }, [me])

  if (status === 'off') return <Empty title="Billing is not set up yet" />
  if (!ctx)
    return status === 'ready' ? (
      <Empty title="Couldn’t read billing.">
        <Button onClick={() => void useBilling.getState().load(true)}>Try again</Button>
      </Empty>
    ) : (
      <SkeletonRows />
    )

  const view = studentBilling(student.id, ctx, { me, owner })
  const { plan, rows } = view

  async function confirm(e: TimeEntry) {
    if (running.current.has(e.id)) return
    running.current.add(e.id)
    setBusy(new Set(running.current))
    const result = await billing.confirm([{ id: e.id, minutes: e.minutes }])
    running.current.delete(e.id)
    setBusy(new Set(running.current))
    if (!result.ok) toast(result.message)
  }

  const time = (
    <Section title="Time" count={rows.length}>
      <ul>
        {rows.map((e) => (
          // Under 640px the row wraps as the Hours tab's entry row does, so the service is whole.
          <li key={e.id} className="flex min-h-14 items-center gap-4 border-b border-line py-2 max-sm:flex-wrap">
            <span className="text-caption nums w-[84px] shrink-0 text-muted">{dayLabel(e.date)}</span>
            <div className="min-w-0 flex-1 max-sm:basis-[220px]">
              <p className="text-row flex items-center gap-2 truncate">
                {serviceName(e.serviceId, ctx.services)}
                {e.source !== 'manual' && <CalendarDays size={14} strokeWidth={1.75} className="shrink-0 text-faint" aria-label={e.source === 'meeting' ? 'From a meeting' : 'From your calendar'} />}
              </p>
              <p className="text-caption truncate text-muted">{[memberName(members, e.counselorId), e.note].filter(Boolean).join(' · ')}</p>
            </div>
            <span className="nums text-label w-[72px] shrink-0 text-right text-heading">{clock(e.minutes)}</span>
            <span className="flex w-[112px] shrink-0 justify-end">
              {e.state === 'to_confirm' ? (
                view.confirmable.has(e.id) ? (
                  <Button busy={busy.has(e.id)} onClick={() => void confirm(e)}>
                    Confirm
                  </Button>
                ) : (
                  <StateDot tone="accent">To confirm</StateDot>
                )
              ) : e.state === 'invoiced' ? (
                <StateDot tone="neutral">{e.invoiceNumber ? `On ${e.invoiceNumber}` : amounts ? 'On a draft' : 'Invoiced'}</StateDot>
              ) : !e.billable ? (
                <StateDot tone="neutral">Not billed</StateDot>
              ) : (
                <StateDot tone="good">Confirmed</StateDot>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-caption mt-3 text-muted">Showing since {shortDay(view.since)}. Earlier time is counted in the total above.</p>
    </Section>
  )

  const modals = (
    <>
      {logging && <LogTime onClose={() => setLogging(false)} studentId={student.id} />}
      {choosing && <ChoosePlan studentId={student.id} onClose={() => setChoosing(undefined)} renew={choosing === 'renew'} />}
    </>
  )

  if (!plan)
    return (
      <div className="flex flex-col gap-12">
        <Section title="Billing">
          <p className="text-lede text-muted">{first} has no plan yet. Hours are tracked and bill to nobody.</p>
          {owner && (
            <Button variant="primary" className="mt-4" onClick={() => setChoosing('choose')}>
              Choose a plan
            </Button>
          )}
        </Section>
        {rows.length > 0 && time}
        {modals}
      </div>
    )

  const { used, cap, left, low, tracked } = view
  const payer = student.parents.find((p) => p.id === plan.payerParentId)
  // The renewal note Billing drafted for this period, while it waits in the Inbox (as the overdue line on Invoices).
  const renewalWaiting = owner && low && billingNoteDrafts(data).some((d) => d.key === lowKey(plan.id, periodOf(plan, ctx.today).from))

  return (
    <>
      <Columns
        sideWidth={340}
        main={
          <div className="flex flex-col gap-12">
            <section>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  {/* The kind is left out when it is the plan's name ("Hourly"), as on Setup's plan rows. */}
                  <p className="text-caption text-muted">{planCaption(plan)}</p>
                  {left !== undefined && cap !== undefined ? (
                    <p className="mt-1 flex items-baseline gap-2">
                      <span className={cx('text-numeral', left < 0 ? 'text-bad' : low && 'text-warn')}>{left < 0 ? hours(-left) : hours(left)}</span>
                      <span className="text-label text-muted">
                        {left < 0 ? 'over' : 'left'} of {hours(cap)}
                        {plan.kind === 'retainer' && ' this month'}
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 flex items-baseline gap-2">
                      <span className="text-numeral">{hours(tracked)}</span>
                      <span className="text-label text-muted">{plan.kind === 'fixed' ? 'tracked, not billed' : 'this term'}</span>
                      {amounts && plan.kind === 'fixed' && view.perHourCents !== undefined && <span className="text-caption text-muted">· works out to {money(view.perHourCents)}/h</span>}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {owner && low && <Button onClick={() => setChoosing('renew')}>Renew package</Button>}
                  <Button variant={owner && low ? 'quiet' : 'primary'} onClick={() => setLogging(true)}>
                    Log time
                  </Button>
                </div>
              </div>
              {cap !== undefined && <ProgressBar label="Hours used" done={Math.min(used, cap)} total={cap} className="mt-4" />}
              {low && left !== undefined && left >= 0 && <p className="text-caption mt-2 text-warn">{lowLine(renewalWaiting ? payer?.name ?? 'the family' : undefined)}</p>}
            </section>

            {time}
          </div>
        }
        side={
          <div className="flex flex-col gap-12">
            <Section title="Plan" action={owner ? <Button variant="text" onClick={() => setChoosing('choose')}>Change</Button> : undefined}>
              <Facts
                facts={[
                  { label: 'Plan', value: plan.name },
                  { label: 'Bills to', value: payer ? `${payer.name} (${RELATIONSHIP[payer.relationship]})` : '—' },
                  { label: 'Since', value: shortDay(plan.periodStart) },
                  { label: 'Price', value: plan.priceCents ? `${money(plan.priceCents)}${plan.kind === 'retainer' ? ' a month' : ''}` : `${money(plan.rateCents ?? 0)} an hour`, hide: !amounts },
                  { label: 'Extra hours', value: `${money(plan.rateCents ?? 0)} an hour`, hide: !amounts || plan.kind !== 'hours_package' },
                ]}
              />
            </Section>
            {amounts && view.payments && (
              <Section title="Payments">
                <ul>
                  {view.payments.map((p, n) => (
                    <li key={n} className="flex min-h-12 items-center gap-3 border-b border-line">
                      <span className="text-body flex-1">
                        {n + 1} of {view.payments!.length} · {shortDay(p.due)}
                      </span>
                      <span className="text-body nums">{money(p.cents)}</span>
                      <span className="w-[72px]">
                        <StateDot tone={p.tone}>{p.label}</StateDot>
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {amounts ? (
              <Section title="Invoices" count={view.invoices?.length || undefined}>
                {view.invoices?.length ? (
                  <ul>
                    {view.invoices.map((i) => {
                      const row = (
                        <>
                          <span className="text-body nums flex-1">
                            {i.label} <span className="text-caption text-muted">· {i.about}</span>
                          </span>
                          <span className="text-body nums">{money(i.cents)}</span>
                          <StateDot tone={i.tone}>{i.status}</StateDot>
                        </>
                      )
                      // Only an owner has the Invoices tab, so only an owner's row opens the invoice.
                      return (
                        <li key={i.id}>
                          {owner ? (
                            <Link to={`/app/billing?tab=invoices&invoice=${encodeURIComponent(i.id)}`} className="flex min-h-12 items-center gap-3 border-b border-line hover:bg-surface-2">
                              {row}
                            </Link>
                          ) : (
                            <div className="flex min-h-12 items-center gap-3 border-b border-line">{row}</div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-body text-muted">None yet.</p>
                )}
              </Section>
            ) : (
              <p className="text-caption text-muted">Prices and invoices are kept by your firm’s owner.</p>
            )}
          </div>
        }
      />
      {modals}
    </>
  )
}
