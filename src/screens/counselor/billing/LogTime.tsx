// Log time: a confirmed entry for time that was not a meeting. Student, what
// for, the day, how long and a note kept inside the firm. The line under the
// note says what saving does to the student's plan, worked out by the sums in
// shared/billing.ts; the warning under it, when the same student, service and
// day already has an entry, never stops the save.

import { useEffect, useRef, useState } from 'react'
import { ENTRY_MIN_MINUTES, LOG_MINUTES, clock, effect, planOf, serviceName, twinOf, type BillingContext, type BillingService, type LogTimeInput, type TimeEntry } from '../../../../shared/billing'
import { Button, Field, Modal, ModalFooter, Note, SkeletonRows, cx, inputBase, inputClass, useToast } from '../../../components/ui'
import { billing, useAmounts, useBilling, useBillingContext } from '../../../services/billing'
import { useData, useStore } from '../../../store/store'

/** What the form holds. `minutes` is undefined while a typed length is not a whole number from 5 to 1440. */
export interface LogForm {
  studentId: string
  serviceId: string
  date: string
  minutes: number | undefined
  note: string
}

/** The longest length that may be typed: a whole day. */
const MAX_MINUTES = 24 * 60

/** A typed length: a whole number of minutes from 5 to 1440, or undefined. */
export function logMinutes(typed: string): number | undefined {
  const text = typed.trim()
  if (!/^\d+$/.test(text)) return undefined
  const n = Number(text)
  return n >= ENTRY_MIN_MINUTES && n <= MAX_MINUTES ? n : undefined
}

/** The service the form starts on: "Essay review" when the firm has it, else the first. Only services that are not archived, in their order. */
export function logServices(services: BillingService[]): BillingService[] {
  return services.filter((s) => !s.archived).sort((a, b) => a.order - b.order)
}
export function logStartService(services: BillingService[]): string | undefined {
  const list = logServices(services)
  return (list.find((s) => s.name === 'Essay review') ?? list[0])?.id
}

/** The entry saving would make, as one still to confirm, so `effect` says what saving does. */
export function logDraft(form: LogForm, me: string, ctx: Pick<BillingContext, 'services' | 'today'>): TimeEntry {
  const stamp = `${ctx.today}T00:00:00.000Z`
  return {
    id: 'draft',
    studentId: form.studentId,
    counselorId: me,
    serviceId: form.serviceId,
    date: form.date,
    minutes: form.minutes ?? 0,
    note: form.note,
    source: 'manual',
    state: 'to_confirm',
    billable: ctx.services.find((s) => s.id === form.serviceId)?.billable ?? true,
    flags: [],
    createdAt: stamp,
    updatedAt: stamp,
  }
}

/**
 * The line under the note: the plan's name and what saving does, with its tone.
 * While there is no valid length (the draft's 0 minutes) it says what is left
 * now, without "after", and never a price for no time ("Billed hourly").
 */
export function logPlanLine(draft: TimeEntry, ctx: BillingContext, amounts: boolean): { text: string; tone?: 'warn' | 'bad' } {
  const what = draft.minutes > 0 ? effect(draft, ctx, amounts) : effect({ ...draft, state: 'confirmed' }, ctx, false)
  return { text: `${planOf(draft.studentId, ctx.plans)?.name ?? 'No plan'} · ${what.text}`, tone: what.tone }
}

/** The warning when the same student, service and day already has an entry, or undefined. */
export function logTwinLine(form: Pick<LogForm, 'studentId' | 'serviceId' | 'date'>, firstName: string, ctx: Pick<BillingContext, 'entries' | 'services' | 'today'>): string | undefined {
  const twin = twinOf(form, ctx.entries)
  if (!twin) return undefined
  return `You already logged ${clock(twin.minutes)} of ${serviceName(form.serviceId, ctx.services).toLowerCase()} for ${firstName} ${form.date === ctx.today ? 'today' : 'that day'}. Save this one only if it is a second sitting.`
}

/**
 * The id a save goes out with. The same input keeps the same id, so pressing
 * Save again after a lost reply saves nothing new; a changed input is a
 * different entry and gets a new one.
 */
export function logAttempt(prev: { key: string; id: string } | undefined, input: LogTimeInput, newId: () => string): { key: string; id: string } {
  const key = JSON.stringify([input.studentId, input.serviceId, input.date, input.minutes, input.note])
  return prev?.key === key ? prev : { key, id: newId() }
}

/** The note saved: what was typed, or the service's name. */
export function logNote(note: string, serviceId: string, services: BillingService[]): string {
  return note.trim() || serviceName(serviceId, services)
}

export function LogTime({ onClose, studentId }: { onClose: () => void; studentId?: string }) {
  const data = useData()
  const status = useBilling((s) => s.status)
  const overview = useBilling((s) => s.overview)
  const ctx = useBillingContext()
  const students = data.students.filter((s) => !s.archived)
  useEffect(() => {
    if (!useBilling.getState().overview) void useBilling.getState().load()
  }, [])

  const only = (text: string) => (
    <Modal title="Log time" onClose={onClose}>
      <p className="text-body text-muted">{text}</p>
      <ModalFooter>
        <Button onClick={onClose}>Cancel</Button>
      </ModalFooter>
    </Modal>
  )
  if (!students.length) return only('Add a student first.')
  if (status === 'off') return only('Billing is not set up yet.')
  if (!overview || !ctx) {
    if (status === 'ready') return only('Couldn’t read billing. Try again.')
    return (
      <Modal title="Log time" onClose={onClose}>
        <SkeletonRows rows={3} portrait={false} />
        <ModalFooter>
          <Button onClick={onClose}>Cancel</Button>
        </ModalFooter>
      </Modal>
    )
  }
  return <LogTimeForm onClose={onClose} studentId={students.some((s) => s.id === studentId) ? studentId : undefined} ctx={ctx} />
}

function LogTimeForm({ onClose, studentId, ctx }: { onClose: () => void; studentId?: string; ctx: BillingContext }) {
  const data = useData()
  const account = useStore((s) => s.account)
  const me = account.status === 'ready' ? account.userId : ''
  const amounts = useAmounts()
  const toast = useToast()
  const students = data.students.filter((s) => !s.archived)
  const services = logServices(ctx.services)
  const [who, setWho] = useState(studentId ?? students[0]?.id ?? '')
  const [service, setService] = useState(logStartService(ctx.services) ?? '')
  const [date, setDate] = useState(ctx.today)
  const [chosen, setChosen] = useState<number | undefined>(45)
  const [typed, setTyped] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const attempt = useRef<{ key: string; id: string }>(undefined)
  const minutes = typed ? logMinutes(typed) : chosen
  const form: LogForm = { studentId: who, serviceId: service, date, minutes, note }
  const first = students.find((s) => s.id === who)?.firstName ?? ''
  const what = logPlanLine(logDraft(form, me, ctx), ctx, amounts)
  // The same student, service and day already logged: say so before it is saved twice.
  const twin = logTwinLine(form, first, ctx)
  const ready = Boolean(who && service && date && date <= ctx.today && minutes)

  const save = async () => {
    if (!ready || minutes === undefined || saving.current) return
    saving.current = true
    setBusy(true)
    const input: LogTimeInput = { studentId: who, serviceId: service, date, minutes, note: logNote(note, service, ctx.services) }
    attempt.current = logAttempt(attempt.current, input, () => crypto.randomUUID())
    const result = await billing.logTime(input, attempt.current.id)
    saving.current = false
    setBusy(false)
    if (!result.ok) return toast(result.message)
    toast(`Logged ${clock(minutes)} for ${first}.`)
    onClose()
  }

  return (
    <Modal title="Log time" typed={Boolean(note)} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Student">
            <select className={inputClass} value={who} onChange={(e) => setWho(e.target.value)}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.firstName} {s.lastName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="What for">
            <select className={inputClass} value={service} onChange={(e) => setService(e.target.value)}>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {/* On a phone the five lengths and the typed one need the whole width. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Date">
            <input type="date" className={inputClass} value={date} max={ctx.today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="How long">
            <div className="flex items-center gap-2">
              {LOG_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={!typed && chosen === m}
                  onClick={() => {
                    setChosen(m)
                    setTyped('')
                  }}
                  className={cx('text-label control nums flex-1 rounded-control', !typed && chosen === m ? 'bg-primary font-semibold text-on-primary' : 'bg-surface-2 text-heading')}
                >
                  {m < 60 ? m : m / 60}
                  {m < 60 ? '' : ' h'}
                </button>
              ))}
            </div>
            <input
              type="number"
              inputMode="numeric"
              className={cx(inputBase, 'nums mt-2 block w-[72px]')}
              aria-label="Minutes"
              placeholder="min"
              min={ENTRY_MIN_MINUTES}
              max={MAX_MINUTES}
              step={1}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                setChosen(undefined)
              }}
            />
          </Field>
        </div>
        <Field label="Note" hint={`Kept inside the firm. A family sees the date, “${serviceName(service, ctx.services)}” and the time.`}>
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Third draft of the personal statement" />
        </Field>
        <p className={cx('text-caption', what.tone === 'bad' ? 'text-bad' : what.tone === 'warn' ? 'text-warn' : 'text-muted')}>{what.text}</p>
        {twin && <Note tone="warn">{twin}</Note>}
      </div>
      <ModalFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!ready} onClick={() => void save()}>
          {minutes ? `Log ${clock(minutes)}` : 'Log'}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
