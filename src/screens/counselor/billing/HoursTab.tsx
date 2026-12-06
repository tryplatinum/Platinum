// Hours: the entries waiting to be confirmed, and this week's confirmed time.
// A counselor sees their own; an owner may also see everyone's.

import { CalendarDays, Check, Minus, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { amount, clock, dayLabel, effect, flagText, flagsFor, hours, money, planOf, serviceName, stepMinutes, weekOf, type BillingContext, type TimeEntry } from '../../../../shared/billing'
import { Button, FilterChips, Section, StateDot, cx, useToast } from '../../../components/ui'
import { billing, useBillingContext } from '../../../services/billing'
import { useData } from '../../../store/store'
import { FROM_CALENDAR, ICON, Numeral, ROW, Who, memberName, tone, useMe } from './parts'

/** Newest first: date, then start time, then when it was made. */
const newestFirst = (a: TimeEntry, b: TimeEntry) => b.date.localeCompare(a.date) || (b.startTime ?? '').localeCompare(a.startTime ?? '') || b.createdAt.localeCompare(a.createdAt)
const sum = (list: TimeEntry[]) => list.reduce((n, e) => n + e.minutes, 0)

/**
 * What the Hours tab lists and counts. `scope` is this week's entries of the
 * chosen people; `waiting` every entry of theirs still to confirm, whatever its
 * date; `done` this week's entries that are not. Calendar entries are left out
 * while the firm's "from calendar" switch is off. A waiting entry counts at the
 * length the stepper shows (`stepped`), though nothing is saved until Confirm.
 */
export function hoursView(ctx: BillingContext, whose: { me: string | undefined; everyone: boolean }, stepped: Readonly<Record<string, number>> = {}) {
  const week = weekOf(ctx.today)
  const theirs = ctx.entries.map((e) => (e.state === 'to_confirm' && stepped[e.id] !== undefined ? { ...e, minutes: stepped[e.id] } : e)).filter((e) => e.state !== 'skipped' && (whose.everyone || e.counselorId === whose.me) && (ctx.settings.fromCalendar || e.source !== 'calendar'))
  const scope = theirs.filter((e) => e.date >= week.from && e.date <= week.to)
  const waiting = theirs.filter((e) => e.state === 'to_confirm').sort(newestFirst)
  const done = scope.filter((e) => e.state !== 'to_confirm').sort(newestFirst)
  const billable = done.filter((e) => e.billable)
  return {
    scope,
    waiting,
    done,
    numerals: {
      thisWeek: sum(scope),
      billable: sum(billable),
      toConfirm: waiting.length,
      unbilledCents: billable.filter((e) => planOf(e.studentId, ctx.plans)?.kind === 'hourly').reduce((n, e) => n + amount(e, ctx), 0),
      notBilled: sum(done) - sum(billable),
    },
  }
}

function Source({ e }: { e: TimeEntry }) {
  if (e.source === 'manual') return <>{e.note}</>
  return (
    <>
      <CalendarDays size={14} strokeWidth={1.75} aria-hidden className="mr-1 inline-block align-[-2px] text-faint" />
      {/* A calendar entry keeps no title, so it says where it came from. */}
      {e.note || (e.source === 'calendar' ? FROM_CALENDAR : '')}
    </>
  )
}

function Stepper({ minutes, onStep }: { minutes: number; onStep: (direction: 1 | -1) => void }) {
  return (
    <div className="flex shrink-0 items-center rounded-control bg-surface-2">
      <button type="button" aria-label="Less time" className="flex h-10 w-8 items-center justify-center text-muted hover:text-heading" onClick={() => onStep(-1)}>
        <Minus size={14} strokeWidth={1.75} aria-hidden />
      </button>
      <span className="nums text-label w-[72px] text-center text-heading">{clock(minutes)}</span>
      <button type="button" aria-label="More time" className="flex h-10 w-8 items-center justify-center text-muted hover:text-heading" onClick={() => onStep(1)}>
        <Plus size={14} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  )
}

function EntryRow({ e, ctx, amounts, showWho, canAct, busy, onStep, onConfirm, onSkip }: { e: TimeEntry; ctx: BillingContext; amounts: boolean; showWho?: boolean; canAct: boolean; busy: boolean; onStep: (direction: 1 | -1) => void; onConfirm: () => void; onSkip: () => void }) {
  const first = memberName(useData().firm.members, e.counselorId).split(' ')[0]
  const what = effect(e, ctx, amounts)
  const flags = flagsFor(e, ctx).map(flagText)
  const waiting = e.state === 'to_confirm'
  return (
    <li className={cx(ROW, 'flex-wrap')}>
      <span className="text-caption nums w-[84px] shrink-0 text-muted">{dayLabel(e.date)}</span>
      <div className="min-w-0 flex-1 basis-[220px]">
        <Who
          studentId={e.studentId}
          sub={
            <>
              {serviceName(e.serviceId, ctx.services)}
              {showWho && first && ` · ${first}`} · <Source e={e} />
            </>
          }
        />
        {flags.map((flag) => (
          <p key={flag} className="text-caption ml-10 mt-1 text-warn">
            {flag}
          </p>
        ))}
      </div>
      <span className={cx('text-caption nums w-[168px] shrink-0 text-right', tone(what))}>{what.text}</span>
      {waiting && canAct ? (
        <>
          <Stepper minutes={e.minutes} onStep={onStep} />
          <Button busy={busy} onClick={onConfirm}>
            Confirm
          </Button>
          <Button variant="text" busy={busy} onClick={onSkip}>
            Skip
          </Button>
        </>
      ) : waiting ? (
        <span className="nums text-label w-[72px] shrink-0 text-right text-heading">{clock(e.minutes)}</span>
      ) : (
        <>
          <span className="nums text-label w-[72px] shrink-0 text-right text-heading">{clock(e.minutes)}</span>
          <span className="flex w-[104px] shrink-0 justify-end">
            {e.state === 'invoiced' ? (
              <StateDot tone="neutral">{e.invoiceNumber ? `On ${e.invoiceNumber}` : amounts ? 'On a draft' : 'Invoiced'}</StateDot>
            ) : (
              <StateDot tone="good">Confirmed</StateDot>
            )}
          </span>
        </>
      )}
    </li>
  )
}

export function HoursTab({ amounts, owner }: { amounts: boolean; owner: boolean }) {
  const ctx = useBillingContext()
  const me = useMe()
  const toast = useToast()
  const [whose, setWhose] = useState<'me' | 'all'>('me')
  // The length each waiting entry will be confirmed at; nothing is saved until Confirm.
  const [stepped, setStepped] = useState<Record<string, number>>({})
  // The writes under way, by entry id ('all' for Confirm all), so a double press never sends twice.
  const running = useRef(new Set<string>())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  if (!ctx) return null

  const everyone = owner && whose === 'all'
  const view = hoursView(ctx, { me, everyone }, stepped)
  const { waiting, numerals } = view

  async function run(keys: string[], work: () => Promise<{ ok: true } | { ok: false; message: string }>, done?: () => void) {
    if (keys.some((k) => running.current.has(k))) return
    for (const k of keys) running.current.add(k)
    setBusy(new Set(running.current))
    const result = await work()
    for (const k of keys) running.current.delete(k)
    setBusy(new Set(running.current))
    if (result.ok) done?.()
    else toast(result.message)
  }

  const step = (e: TimeEntry, direction: 1 | -1) => setStepped((s) => ({ ...s, [e.id]: stepMinutes(e.minutes, ctx.settings.roundStep, direction) }))
  const canAct = (e: TimeEntry) => owner || e.counselorId === me
  const confirmAll = () => {
    const list = waiting.filter(canAct)
    void run(['all', ...list.map((e) => e.id)], () => billing.confirm(list.map((e) => ({ id: e.id, minutes: e.minutes }))), () => toast(`${list.length} confirmed · ${hours(sum(list))}`))
  }

  return (
    <div className="flex flex-col gap-12">
      {/* Under 640px a label that does not fit beside its numeral goes under it, and the two columns keep a gap (as on Invoices). */}
      <div className="grid grid-cols-2 border-y border-line sm:grid-cols-4 max-sm:gap-x-4 max-sm:[&>div]:flex-wrap max-sm:[&>div]:gap-y-0">
        <Numeral value={hours(numerals.thisWeek)} label="This week" />
        <Numeral value={hours(numerals.billable)} label="Confirmed, billable" />
        <Numeral value={String(numerals.toConfirm)} label="To confirm" tone={numerals.toConfirm ? undefined : 'muted'} />
        {amounts ? <Numeral value={money(numerals.unbilledCents)} label="Unbilled" /> : <Numeral value={hours(numerals.notBilled)} label="Not billed" />}
      </div>

      <Section
        title="To confirm"
        count={waiting.length || undefined}
        sub={waiting.length ? 'Made when each meeting ended. Nothing counts against a family until you confirm it.' : undefined}
        action={
          <div className="flex items-center gap-4">
            {owner && <FilterChips label="Whose hours" value={whose} onChange={setWhose} options={[{ value: 'me', label: 'Mine' }, { value: 'all', label: 'Everyone' }]} />}
            {waiting.length > 0 && (
              <Button variant="primary" busy={busy.has('all')} onClick={confirmAll}>
                <Check {...ICON} />
                Confirm all {waiting.length}
              </Button>
            )}
          </div>
        }
      >
        {waiting.length ? (
          <ul>
            {waiting.map((e) => (
              <EntryRow
                key={e.id}
                e={e}
                ctx={ctx}
                amounts={amounts}
                showWho={everyone}
                canAct={canAct(e)}
                busy={busy.has(e.id)}
                onStep={(direction) => step(e, direction)}
                onConfirm={() => void run([e.id], () => billing.confirm([{ id: e.id, minutes: e.minutes }]))}
                onSkip={() => void run([e.id], () => billing.skip(e.id), () => toast('Not counted. The meeting is unchanged.'))}
              />
            ))}
          </ul>
        ) : (
          <p className="text-lede text-muted">All confirmed. The week is up to date.</p>
        )}
      </Section>

      <Section title="This week" count={view.done.length}>
        {view.done.length ? (
          <ul>
            {view.done.map((e) => (
              <EntryRow key={e.id} e={e} ctx={ctx} amounts={amounts} showWho={everyone} canAct={false} busy={false} onStep={() => {}} onConfirm={() => {}} onSkip={() => {}} />
            ))}
          </ul>
        ) : (
          <p className="text-body text-muted">Nothing confirmed yet this week.</p>
        )}
      </Section>
    </div>
  )
}
