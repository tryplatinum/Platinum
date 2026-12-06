// Offline checks for Log time: the entry the form would make, the line that
// says what saving does, the warning for a second entry of the same day, the
// typed length and the note's fallback. Plus a scan of the dialog's source.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-logtime.ts

import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { DEFAULT_SETTINGS, type BillingContext, type BillingService, type StudentPlan, type TimeEntry } from '../shared/billing.js'
import type { LogForm } from '../src/screens/counselor/billing/LogTime.js'

// The dialog's file also holds the component, whose UI kit, billing store and
// firm store need a browser. Only its pure helpers are checked here, so those
// three imports are answered with empty stand-ins while the file loads.
const STAND_IN = `data:text/javascript,${encodeURIComponent(['Button', 'Field', 'Modal', 'ModalFooter', 'Note', 'SkeletonRows', 'cx', 'inputBase', 'inputClass', 'useToast', 'billing', 'useAmounts', 'useBilling', 'useBillingContext', 'useData', 'useStore'].map((n) => `export const ${n} = undefined`).join('\n'))}`
const HOOKS = `
export async function resolve(specifier, context, next) {
  if (context.parentURL && context.parentURL.includes('/billing/LogTime.tsx') && /\\/(components\\/ui|services\\/billing|store\\/store)(\\.tsx?|\\.js)?$/.test(specifier)) return { url: ${JSON.stringify(STAND_IN)}, shortCircuit: true }
  return next(specifier, context)
}`
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`)
const { logAttempt, logDraft, logMinutes, logNote, logPlanLine, logServices, logStartService, logTwinLine } = await import('../src/screens/counselor/billing/LogTime.js')

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── A hand-built firm ───────────────────────────────────────────────────────

const TODAY = '2026-12-06'
const svc = (id: string, name: string, order: number, extra: Partial<BillingService> = {}): BillingService => ({ id, name, billable: true, order, archived: false, ...extra })
const SERVICES: BillingService[] = [
  svc('s-admin', 'Admin', 6, { billable: false }),
  svc('s-meeting', 'Meeting', 1, { key: 'meeting' }),
  svc('s-essay', 'Essay review', 2),
  svc('s-old', 'Old service', 3, { archived: true }),
  svc('s-family', 'Family call or email', 5, { key: 'family' }),
]
const plan = (id: string, studentId: string, extra: Partial<StudentPlan>): StudentPlan => ({ id, studentId, kind: 'hourly', name: 'Hourly', periodStart: '2026-08-18', active: true, ...extra })
const PLANS: StudentPlan[] = [
  plan('p-kevin', 'st-kevin', { kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, priceCents: 380000, rateCents: 20000 }),
  plan('p-sophia', 'st-sophia', { kind: 'hourly', name: 'Hourly', rateCents: 18500 }),
]
const entry = (id: string, studentId: string, serviceId: string, date: string, minutes: number, extra: Partial<TimeEntry> = {}): TimeEntry => ({
  id,
  studentId,
  counselorId: 'u1',
  serviceId,
  date,
  minutes,
  note: '',
  source: 'manual',
  state: 'confirmed',
  billable: true,
  flags: [],
  createdAt: `${date}T10:00:00.000Z`,
  updatedAt: `${date}T10:00:00.000Z`,
  ...extra,
})
const ENTRIES: TimeEntry[] = [
  // Kevin has used 16 h 45 min of 20: 3.25 h left before anything new.
  entry('e1', 'st-kevin', 's-meeting', '2026-11-20', 945),
  entry('e2', 'st-kevin', 's-essay', TODAY, 60),
  entry('e3', 'st-kevin', 's-meeting', '2026-12-02', 30, { state: 'skipped' }),
  entry('e4', 'st-sophia', 's-essay', '2026-12-01', 45),
]
const ctx: BillingContext = { today: TODAY, settings: DEFAULT_SETTINGS, services: SERVICES, entries: ENTRIES, plans: PLANS, rates: { byCounselor: { u1: 22000 }, byService: {} } }
function form(extra: Partial<LogForm>): LogForm {
  return { studentId: 'st-kevin', serviceId: 's-essay', date: TODAY, minutes: 45, note: '', ...extra }
}

// ── The services and where the form starts ──────────────────────────────────
{
  const list = logServices(SERVICES)
  check('the services offered are the ones not archived, in their order', list.map((s) => s.id).join(',') === 's-meeting,s-essay,s-family,s-admin', list.map((s) => s.id).join(','))
  check('the form starts on "Essay review" when the firm has it', logStartService(SERVICES) === 's-essay')
  check('else on the first service', logStartService(SERVICES.filter((s) => s.id !== 's-essay')) === 's-meeting')
  check('with no services there is nothing to start on', logStartService([]) === undefined)
}

// ── The draft entry and the plan line ───────────────────────────────────────
{
  const draft = logDraft(form({}), 'u1', ctx)
  check('the draft is a manual entry still to confirm, for the signed-in person', draft.state === 'to_confirm' && draft.source === 'manual' && draft.counselorId === 'u1' && draft.minutes === 45 && draft.date === TODAY)
  check('the draft is billable as its service is', draft.billable && !logDraft(form({ serviceId: 's-admin' }), 'u1', ctx).billable)

  const pkg = logPlanLine(draft, ctx, false)
  // 1200 - (945 + 60) - 45 = 150 minutes: 2.5 h, under the 3 h level.
  check('a package student: the plan name and the hours left after saving, warn when low', pkg.text === '20-hour senior package · 2.5 h left after', pkg.text)
  check('the low package line has the warn tone', pkg.tone === 'warn', String(pkg.tone))
  const twoHours = { ...ctx, settings: { ...ctx.settings, lowLevel: '2h' as const } }
  const roomy = logPlanLine(logDraft(form({ minutes: 15 }), 'u1', twoHours), twoHours, false)
  check('a package above the firm’s low level: no tone', roomy.text === '20-hour senior package · 3.0 h left after' && roomy.tone === undefined, `${roomy.text} ${String(roomy.tone)}`)
  const over = logPlanLine(logDraft(form({ minutes: 240 }), 'u1', ctx), ctx, false)
  check('past the package: how far over, bad', over.text === '20-hour senior package · 0.75 h over the package' && over.tone === 'bad', over.text)
  const notBilled = logPlanLine(logDraft(form({ serviceId: 's-admin' }), 'u1', ctx), ctx, false)
  check('a service that is not billed', notBilled.text === '20-hour senior package · Not billed', notBilled.text)

  const hourlyOwner = logPlanLine(logDraft(form({ studentId: 'st-sophia', minutes: 45 }), 'u1', ctx), ctx, true)
  check('an hourly student, for someone who may read money: the amount at the rate', hourlyOwner.text === 'Hourly · $138.75 at $185/h', hourlyOwner.text)
  const bare: BillingContext = { ...ctx, rates: undefined }
  const hourlyCounselor = logPlanLine(logDraft(form({ studentId: 'st-sophia' }), 'u1', bare), bare, false)
  check('an hourly student, for a counselor without prices: no money', hourlyCounselor.text === 'Hourly · Billed hourly', hourlyCounselor.text)
  const none = logPlanLine(logDraft(form({ studentId: 'st-ethan' }), 'u1', ctx), ctx, true)
  check('a student with no plan', none.text === 'No plan · No plan yet' && none.tone === 'warn', none.text)
}

// ── The warning for a second sitting ────────────────────────────────────────
{
  check(
    'the same student, service and day today',
    logTwinLine(form({}), 'Kevin', ctx) === 'You already logged 1 h of essay review for Kevin today. Save this one only if it is a second sitting.',
    logTwinLine(form({}), 'Kevin', ctx),
  )
  check(
    'the same on another day says "that day"',
    logTwinLine(form({ studentId: 'st-sophia', date: '2026-12-01' }), 'Sophia', ctx) === 'You already logged 45 min of essay review for Sophia that day. Save this one only if it is a second sitting.',
    logTwinLine(form({ studentId: 'st-sophia', date: '2026-12-01' }), 'Sophia', ctx),
  )
  check('another service that day: no warning', logTwinLine(form({ serviceId: 's-meeting' }), 'Kevin', ctx) === undefined)
  check('a skipped entry is not a twin', logTwinLine(form({ serviceId: 's-meeting', date: '2026-12-02' }), 'Kevin', ctx) === undefined)
}

// ── The typed length and the note ───────────────────────────────────────────
{
  check('a typed 50 is accepted', logMinutes('50') === 50)
  check('5 and 1440 are the ends', logMinutes('5') === 5 && logMinutes('1440') === 1440)
  check('3 is too short and 2000 too long', logMinutes('3') === undefined && logMinutes('2000') === undefined)
  check('nothing, a fraction, a sign or a word is not a length', [' ', '', '12.5', '-30', '1e2', 'abc'].every((t) => logMinutes(t) === undefined))
  check('an empty note falls back to the service’s name', logNote('   ', 's-essay', SERVICES) === 'Essay review')
  check('a typed note is kept, trimmed', logNote('  Third draft  ', 's-essay', SERVICES) === 'Third draft')
}

// ── Saving twice after a lost reply ─────────────────────────────────────────
{
  let n = 0
  const next = () => `id-${++n}`
  const input = { studentId: 'st-kevin', serviceId: 's-essay', date: TODAY, minutes: 45, note: 'Essay review' }
  const first = logAttempt(undefined, input, next)
  const again = logAttempt(first, { ...input }, next)
  check('pressing Save again with the same fields sends the same id', again.id === first.id && first.id === 'id-1')
  const changed = logAttempt(again, { ...input, minutes: 50 }, next)
  check('a changed length is a different entry with a new id', changed.id === 'id-2')
  check('a changed note, date, service or student is too', [{ note: 'Other' }, { date: '2026-12-05' }, { serviceId: 's-meeting' }, { studentId: 'st-sophia' }].every((p) => logAttempt(changed, { ...input, minutes: 50, ...p }, next).id !== changed.id))
}

// ── The dialog's source ─────────────────────────────────────────────────────
{
  const src = readFileSync(new URL('../src/screens/counselor/billing/LogTime.tsx', import.meta.url), 'utf8')
  for (const words of ['Kept inside the firm. A family sees the date,', 'Save this one only if it is a second sitting.', 'Third draft of the personal statement', 'What for', 'How long']) check(`the dialog says "${words}"`, src.includes(words))
  check('it saves through billing.logTime, with the attempt’s id', src.includes('billing.logTime(input, attempt.current.id)'))
  check('it does not import the billing page’s shared parts', !src.includes("from './parts'"))
  check('nothing in it formats money by hand', !/toLocaleString|toFixed|Intl\.NumberFormat|\/\s*100\b|\$\$\{|['"`]\$\d/.test(src))
  check('no model is called from it', !/anthropic|\/api\/ai/i.test(src))
}

console.log(`\n${count - failed}/${count} passed`)
if (failed) process.exit(1)
