// Setup (owner): the plans the firm sells, hourly rates by counselor and by
// service, how hours are captured, invoice terms, and who sees what. Every
// control saves on its own; a refusal is said in a toast and the control goes
// back to what was saved.

import { useEffect, useState } from 'react'
import { KIND_LABEL, PAY_TEXT_MAX, money, shortDay, type BillingResult, type BillingService, type BillingSettings, type LowLevel, type PlanTemplate, type StudentPlan } from '../../../../shared/billing'
import { Portrait } from '../../../components/Portrait'
import { Button, CheckRow, Columns, Field, Section, SkeletonRows, cx, inputBase, inputClass, useToast } from '../../../components/ui'
import { billing, useBilling } from '../../../services/billing'
import { useData } from '../../../store/store'
import { MoneyInput, ServiceModal, TemplateModal, centsToDollars, dollarsToCents } from './PlanModals'
import { ROW, useMe } from './parts'

const select = `${inputBase} w-full`

/** The line under a plan the firm sells, worked out from its terms and the firm's settings. */
export function templateNote(t: Pick<PlanTemplate, 'kind' | 'includedMinutes' | 'payments'>, settings: Pick<BillingSettings, 'whenOut'>): string {
  if (t.kind === 'hourly') return 'Confirmed hours, invoiced on the 1st'
  if (t.kind === 'hours_package') return settings.whenOut === 'hold' ? 'Paid up front · extra hours tracked, not billed' : 'Paid up front · extra hours at the hourly rate'
  if (t.kind === 'fixed') {
    const when = (t.payments ?? []).map((p) => (p.on === 'start' ? 'At signing' : shortDay(`2000-${p.on}`)))
    return when.length ? `${when.join(', ')} · hours tracked, not billed` : 'Hours tracked, not billed'
  }
  if (!t.includedMinutes) return 'Billed on the 1st · unused hours do not carry over'
  const n = Number((t.includedMinutes / 60).toFixed(2))
  return `Billed on the 1st · ${n} ${n === 1 ? 'hour' : 'hours'} a month, unused hours do not carry over`
}

/** How many students are on a plan the firm sells: active plans of the same name and kind. */
export function templateStudents(t: Pick<PlanTemplate, 'name' | 'kind'>, plans: StudentPlan[]): number {
  return plans.filter((p) => p.active && p.name === t.name && p.kind === t.kind).length
}

/** A rate box: dollars as typed, saved on blur or Enter when changed. Empty clears the rate; a bad amount goes back. */
function RateInput({ cents, label, placeholder, save }: { cents: number | undefined; label: string; placeholder?: string; save: (cents: number | undefined) => Promise<BillingResult> }) {
  const toast = useToast()
  const saved = cents === undefined ? '' : centsToDollars(cents)
  const [text, setText] = useState(saved)
  const [busy, setBusy] = useState(false)
  useEffect(() => setText(saved), [saved])
  const commit = async () => {
    if (busy) return
    const typed = text.trim()
    const next = typed ? dollarsToCents(typed) : undefined
    if ((typed && next === undefined) || next === cents) return setText(saved)
    setBusy(true)
    const result = await save(next)
    setBusy(false)
    if (!result.ok) {
      toast(result.message)
      setText(saved)
    }
  }
  return (
    <MoneyInput
      width="w-[92px]"
      value={text}
      onChange={setText}
      label={label}
      placeholder={placeholder}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void commit()
      }}
    />
  )
}

export function SetupTab() {
  const overview = useBilling((s) => s.overview)
  const data = useData()
  const me = useMe()
  const toast = useToast()
  const [editing, setEditing] = useState<PlanTemplate | 'new'>()
  const [addingService, setAddingService] = useState(false)
  const savedPay = overview?.settings.payText ?? ''
  const [payText, setPayText] = useState(savedPay)
  useEffect(() => setPayText(savedPay), [savedPay])
  if (!overview) return <SkeletonRows />

  const { settings, plans } = overview
  const set = async (patch: Partial<BillingSettings>) => {
    const result = await billing.saveSettings(patch)
    if (!result.ok) toast(result.message)
  }
  const savePay = async () => {
    if (payText === savedPay) return
    const result = await billing.saveSettings({ payText })
    if (!result.ok) {
      toast(result.message)
      setPayText(savedPay)
    }
  }
  const templates = (overview.templates ?? []).filter((t) => !t.archived).sort((a, b) => a.order - b.order)
  const services: BillingService[] = overview.services.filter((s) => !s.archived).sort((a, b) => a.order - b.order)
  const rates = overview.rates ?? { byCounselor: {}, byService: {} }
  // The firm's members; when their names could not be read, the signed-in person alone.
  const members = data.firm.members ? Object.entries(data.firm.members).map(([id, name]) => ({ id, name })) : me ? [{ id: me, name: data.firm.counselorName }] : []

  return (
    <>
      <Columns
        sideWidth={380}
        main={
          <div className="flex flex-col gap-12">
            <Section
              title="Plans you sell"
              count={templates.length}
              action={
                <Button variant="text" onClick={() => setEditing('new')}>
                  Add a plan
                </Button>
              }
              sub="Each student gets one. Adjust it for one family on the student’s page."
            >
              {templates.length ? (
                <ul>
                  {templates.map((t) => {
                    const students = templateStudents(t, plans)
                    return (
                      <li key={t.id} className={ROW}>
                        <div className="min-w-0 flex-1">
                          <p className="text-row">
                            {t.name}
                            {KIND_LABEL[t.kind] !== t.name && <span className="text-caption ml-2 text-muted">{KIND_LABEL[t.kind]}</span>}
                          </p>
                          <p className="text-caption text-muted">{templateNote(t, settings)}</p>
                        </div>
                        <span className="text-caption w-[88px] shrink-0 text-muted">
                          {students} {students === 1 ? 'student' : 'students'}
                        </span>
                        <span className="text-row nums w-[96px] shrink-0 text-right">
                          {t.priceCents ? money(t.priceCents) : 'By rate'}
                          {t.kind === 'retainer' && <span className="text-caption text-muted">/mo</span>}
                        </span>
                        <Button variant="text" onClick={() => setEditing(t)}>
                          Edit
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-body text-muted">No plans yet.</p>
              )}
            </Section>

            <Section title="Hourly rates" sub="Which rate applies: the service’s if it has one, then the student’s plan, then the counselor’s. Each entry keeps the rate it was confirmed at.">
              <div className="grid gap-x-8 gap-y-8 @[620px]:grid-cols-2">
                <div>
                  <p className="text-caption mb-1 text-muted">By counselor</p>
                  <ul>
                    {members.map((m) => (
                      <li key={m.id} className="flex min-h-12 items-center gap-3 border-b border-line py-1">
                        <Portrait name={m.name} id={m.id} size={24} />
                        <span className="text-body min-w-0 flex-1 truncate">{m.name}</span>
                        <RateInput cents={rates.byCounselor[m.id]} label={`${m.name}, hourly rate`} save={(cents) => billing.saveRate({ counselorId: m.id }, cents)} />
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-caption mb-1 text-muted">By service</p>
                  <ul>
                    {services.map((s) => (
                      <li key={s.id} className="flex min-h-12 items-center gap-3 border-b border-line py-1">
                        <span className="text-body min-w-0 flex-1 truncate">{s.name}</span>
                        {s.billable ? <RateInput cents={rates.byService[s.id]} placeholder="—" label={`${s.name}, hourly rate`} save={(cents) => billing.saveRate({ serviceId: s.id }, cents)} /> : <span className="text-caption text-muted">Never billed</span>}
                      </li>
                    ))}
                  </ul>
                  <Button variant="text" className="mt-1" onClick={() => setAddingService(true)}>
                    Add a service
                  </Button>
                </div>
              </div>
            </Section>
          </div>
        }
        side={
          <div className="flex flex-col gap-12">
            <Section title="Capturing hours">
              <CheckRow checked={settings.fromMeetings} onChange={(v) => void set({ fromMeetings: v })} hint="When a meeting in Platinum ends, its time waits for the counselor to confirm.">
                Meetings become hours
              </CheckRow>
              <CheckRow checked={settings.fromCalendar} onChange={(v) => void set({ fromCalendar: v })} hint="Events on a counselor’s Google Calendar that name a student or parent are suggested, never added.">
                Suggest from Google Calendar
              </CheckRow>
              <Field label="Round time to" className="mt-4">
                <select className={select} value={settings.roundStep} onChange={(e) => void set({ roundStep: Number(e.target.value) as BillingSettings['roundStep'] })}>
                  <option value="1">The minute</option>
                  <option value="5">5 minutes</option>
                  <option value="15">15 minutes</option>
                </select>
              </Field>
              <Field label="Warn when a package has" className="mt-4">
                <select className={select} value={settings.lowLevel} onChange={(e) => void set({ lowLevel: e.target.value as LowLevel })}>
                  <option value="2h">2 hours left</option>
                  <option value="3h">3 hours left</option>
                  <option value="20pct">20% left</option>
                </select>
              </Field>
              <Field label="When a package runs out" className="mt-4">
                <select className={select} value={settings.whenOut} onChange={(e) => void set({ whenOut: e.target.value as BillingSettings['whenOut'] })}>
                  <option value="bill">Bill extra hours at the hourly rate</option>
                  <option value="hold">Track them and bill nothing until renewed</option>
                </select>
              </Field>
            </Section>

            <Section title="Invoices">
              <Field label="Payment is due">
                <select className={select} value={settings.termsDays} onChange={(e) => void set({ termsDays: Number(e.target.value) as BillingSettings['termsDays'] })}>
                  <option value="0">On receipt</option>
                  <option value="14">14 days after the invoice</option>
                  <option value="30">30 days after the invoice</option>
                </select>
              </Field>
              <Field label="How to pay" hint="Printed at the foot of every invoice." className="mt-4">
                <textarea className={cx(inputClass, 'py-2 leading-6')} rows={2} maxLength={PAY_TEXT_MAX} value={payText} onChange={(e) => setPayText(e.target.value)} onBlur={() => void savePay()} />
              </Field>
            </Section>

            <Section title="Who sees what" sub="Owners see everything. Notes on an entry never leave the firm.">
              <CheckRow checked={settings.counselorsSeeAmounts} onChange={(v) => void set({ counselorsSeeAmounts: v })} hint="Off: counselors see hours and hours left, never rates, prices or invoices.">
                Counselors see prices
              </CheckRow>
              <CheckRow checked={settings.parentsSeeHours} onChange={(v) => void set({ parentsSeeHours: v })} hint="Each invoice lists the date, the service and the time of every entry.">
                Parents see the hours behind an invoice
              </CheckRow>
              <CheckRow checked={settings.studentsSeeHours} onChange={(v) => void set({ studentsSeeHours: v })} hint="Off: a student’s page says nothing about hours or money.">
                Students see hours left
              </CheckRow>
            </Section>
          </div>
        }
      />
      {editing && <TemplateModal template={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} />}
      {addingService && <ServiceModal onClose={() => setAddingService(false)} />}
    </>
  )
}
