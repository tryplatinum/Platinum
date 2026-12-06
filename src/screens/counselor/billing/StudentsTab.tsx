// The Students tab: every active plan with its hours left (and, for a person
// who may read money, what the family owes), then the students who have no plan
// yet. Every number comes from shared/billing.ts.

import { useState } from 'react'
import { hours, invoiceOwed, isLow, minutesLeft, money, planOf, shortDay, usedOn, type BillingContext, type StudentPlan } from '../../../../shared/billing'
import { Button, ProgressBar, Section, SkeletonRows, cx } from '../../../components/ui'
import { fullName } from '../../../lib/derive'
import { useBillingContext } from '../../../services/billing'
import { useData } from '../../../store/store'
import { ChoosePlan } from './PlanModals'
import { ROW, Who, useOwner } from './parts'

export interface PlanRow {
  /** The line under the student's name: the plan's name, and an hourly plan's rate for a person who may read money. */
  sub: string
  /** Minutes used in the plan's period. */
  used: number
  /** A package's or a retainer's minutes; undefined for an hourly or a fixed plan. */
  cap?: number
  left?: number
  low: boolean
  /** The words over the bar, or the plan's tracked minutes when it has no minutes. */
  caption: string
  tone: 'bad' | 'warn' | 'muted'
  owing: number
  late: boolean
  /** A fixed plan's first payment not yet paid. */
  next?: string
  /** The right-hand words, only for a person who may read money. */
  right?: string
}

const OWING = new Set(['sent', 'part_paid', 'overdue'])

/** One row of "Plans", worked out from the context. `amounts` is whether this person may read money. */
export function planRow(plan: StudentPlan, ctx: BillingContext, amounts: boolean): PlanRow {
  const used = usedOn(plan, ctx.entries, ctx.today)
  const left = minutesLeft(plan, ctx.entries, ctx.today)
  const cap = left === undefined ? undefined : (plan.includedMinutes ?? 0)
  const low = left !== undefined && isLow(plan, left, ctx.settings)
  const sub = `${plan.name}${amounts && plan.kind === 'hourly' && plan.rateCents !== undefined ? ` · ${money(plan.rateCents)}/h` : ''}`

  let caption: string
  if (cap !== undefined && left !== undefined) {
    caption = `${left < 0 ? `${hours(-left)} over` : `${hours(left)} left`} of ${hours(cap)}${plan.kind === 'retainer' ? ' this month' : ''}`
  } else if (plan.kind === 'fixed') {
    const tracked = ctx.entries.filter((e) => e.studentId === plan.studentId && (e.state === 'confirmed' || e.state === 'invoiced') && e.date >= plan.periodStart).reduce((n, e) => n + e.minutes, 0)
    caption = `${hours(tracked)} tracked, not billed`
  } else {
    const open = ctx.entries.filter((e) => e.studentId === plan.studentId && e.state === 'confirmed' && e.billable).reduce((n, e) => n + e.minutes, 0)
    caption = `${hours(open)} to invoice`
  }
  const tone = left !== undefined && left < 0 ? 'bad' : low ? 'warn' : 'muted'

  const invoices = ctx.invoices ?? []
  const open = invoices.filter((i) => i.studentId === plan.studentId && OWING.has(i.status))
  const owing = open.reduce((n, i) => n + invoiceOwed(i), 0)
  const late = open.some((i) => i.status === 'overdue')
  const paid = (n: number) => invoices.some((i) => i.planId === plan.id && i.status === 'paid' && i.dueKey === `payment:${n}`)
  const payments = plan.kind === 'fixed' ? (plan.payments ?? []) : []
  const nextIndex = payments.findIndex((_, i) => !paid(i + 1))
  const next = nextIndex < 0 ? undefined : `${money(payments[nextIndex].cents)} due ${shortDay(payments[nextIndex].due)}`

  let right: string | undefined
  if (amounts) {
    const firstDue = open[0]?.dueOn
    right = owing ? (late ? `${money(owing)} overdue` : `${money(owing)} due${firstDue ? ` ${shortDay(firstDue)}` : ''}`) : (next ?? 'Nothing owing')
  }
  return { sub, used, cap, left, low, caption, tone, owing, late, next: amounts ? next : undefined, right }
}

export function StudentsTab({ amounts }: { amounts: boolean }) {
  const ctx = useBillingContext()
  const data = useData()
  const owner = useOwner()
  const [choosing, setChoosing] = useState<string>()
  if (!ctx) return <SkeletonRows />

  // Ordered by the student's name, as the Students list orders them by name.
  const byName = (a: { id: string }, b: { id: string }) => {
    const name = (id: string) => {
      const s = data.students.find((x) => x.id === id)
      return s ? fullName(s).toLowerCase() : ''
    }
    return name(a.id).localeCompare(name(b.id))
  }
  const shown = data.students.filter((s) => !s.archived)
  const plans = shown
    .map((s) => planOf(s.id, ctx.plans))
    .filter((p): p is StudentPlan => p !== undefined)
    .sort((a, b) => byName({ id: a.studentId }, { id: b.studentId }))
  const without = shown.filter((s) => !planOf(s.id, ctx.plans)).sort(byName)

  if (plans.length === 0 && without.length === 0) return <p className="text-lede text-muted">No students yet.</p>
  return (
    <div className="flex flex-col gap-12">
      <Section title="Plans" count={plans.length} sub={amounts ? undefined : 'Hours only. Your firm’s owner sees prices and invoices.'}>
        {plans.length === 0 && <p className="text-body text-muted">No plans yet.</p>}
        <ul>
          {plans.map((p) => {
            const row = planRow(p, ctx, amounts)
            return (
              <li key={p.id} className={cx(ROW, 'flex-wrap')}>
                <div className="min-w-0 flex-1 basis-[240px]">
                  <Who studentId={p.studentId} sub={row.sub} />
                </div>
                <div className="w-[220px] shrink-0">
                  {row.cap !== undefined ? (
                    <>
                      <p className={cx('text-caption nums mb-1', row.tone === 'bad' ? 'text-bad' : row.tone === 'warn' ? 'text-warn' : 'text-muted')}>{row.caption}</p>
                      <ProgressBar label="Hours used" done={Math.min(row.used, row.cap)} total={row.cap} />
                    </>
                  ) : (
                    <p className="text-caption nums text-muted">{row.caption}</p>
                  )}
                </div>
                {amounts && <span className={cx('text-caption nums w-[170px] shrink-0 text-right', row.late ? 'text-bad' : 'text-muted')}>{row.right}</span>}
              </li>
            )
          })}
        </ul>
      </Section>
      {without.length > 0 && (
        <Section title="No plan yet" count={without.length} sub="Their hours are tracked and bill to nobody until a plan is chosen.">
          <ul>
            {without.map((s) => (
              <li key={s.id} className={ROW}>
                <div className="min-w-0 flex-1">
                  <Who studentId={s.id} />
                </div>
                {owner && <Button onClick={() => setChoosing(s.id)}>Choose a plan</Button>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {choosing && <ChoosePlan studentId={choosing} onClose={() => setChoosing(undefined)} />}
    </div>
  )
}
