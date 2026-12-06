// Offline checks for the Billing place's Students tab: what each plan's row
// says about hours left and money owing, that a counselor without prices reads
// no money, and that the tab keeps the approved design's words and widths.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-students-ui.ts

import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS, type BillingContext, type Invoice, type LowLevel, type StudentPlan, type TimeEntry, usedOn } from '../shared/billing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const FILE = 'src/screens/counselor/billing/StudentsTab.tsx'
const source = readFileSync(new URL(`../${FILE}`, import.meta.url), 'utf8')
// Code only: comments may name what they are not.
const code = source
  .split('\n')
  .filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l))
  .join('\n')

// ── The approved design's words and widths ─────────────────────────────────

for (const words of ['Hours only. Your firm’s owner sees prices and invoices.', 'Their hours are tracked and bill to nobody until a plan is chosen.', 'No plan yet', 'Nothing owing', 'tracked, not billed', 'to invoice', 'Choose a plan', ' this month', ' overdue'])
  check(`the copy is there: “${words}”`, source.includes(words))
for (const cls of ['basis-[240px]', 'w-[220px]', 'w-[170px]', 'label="Hours used"', 'text-caption nums mb-1', 'text-caption nums w-[170px] shrink-0 text-right', '<div className="flex flex-col gap-12">'])
  check(`the class is there: ${cls}`, source.includes(cls))
check('money is not formatted by hand', !/\/\s*100\b/.test(code) && !code.includes('toLocaleString') && !/`\$\$\{/.test(code) && !/['"]\$['"]/.test(code))
check('the sums come from shared/billing.ts', /from '\.\.\/\.\.\/\.\.\/\.\.\/shared\/billing'/.test(source) && ['usedOn', 'minutesLeft', 'isLow', 'invoiceOwed', 'money', 'hours', 'shortDay'].every((f) => code.includes(`${f}(`)))
check('Choose a plan is for an owner only', /\{owner && <Button onClick=\{\(\) => setChoosing\(s\.id\)\}>Choose a plan<\/Button>\}/.test(source))
check('nothing from a ./data prototype module, no ProtoBar', !/from ['"]\.\/data['"]/.test(source) && !source.includes('ProtoBar'))

// ── What each row says ─────────────────────────────────────────────────────

// The tab's module reads the browser's store, so it is loaded the way the app is built.
class MemoryStorage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.map.get(k) ?? null
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v))
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
  clear() {
    this.map.clear()
  }
}
Object.assign(globalThis, { localStorage: new MemoryStorage(), sessionStorage: new MemoryStorage() })
globalThis.fetch = (async () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, esbuild: { jsx: 'automatic' } })
const { planRow } = (await vite.ssrLoadModule(`/${FILE}`)) as typeof import('../src/screens/counselor/billing/StudentsTab')
await vite.close()

const at = '2026-12-01T00:00:00Z'
let n = 0
const entry = (extra: Partial<TimeEntry>): TimeEntry => ({ id: `e${++n}`, studentId: 's1', counselorId: 'me', serviceId: 'meeting', date: '2026-12-02', minutes: 60, note: '', source: 'meeting', state: 'confirmed', billable: true, flags: [], createdAt: at, updatedAt: at, ...extra })
const invoice = (extra: Partial<Invoice>): Invoice => ({ id: `i${++n}`, studentId: 's1', payerName: 'A parent', about: '', status: 'sent', lines: [{ label: 'Line', cents: 60000 }], payments: [], createdAt: at, updatedAt: at, ...extra })
const plan = (extra: Partial<StudentPlan> & Pick<StudentPlan, 'kind'>): StudentPlan => ({ id: 'p1', studentId: 's1', name: 'A plan', periodStart: '2026-09-01', active: true, ...extra })
function ctx(entries: TimeEntry[], invoices?: Invoice[], lowLevel: LowLevel = '3h'): BillingContext {
  return { today: '2026-12-06', settings: { ...DEFAULT_SETTINGS, lowLevel }, services: [], entries, plans: [], invoices }
}

// Hourly: confirmed, billable, not yet invoiced minutes to invoice; the rate after the name.
{
  const p = plan({ kind: 'hourly', name: 'Hourly', rateCents: 18500 })
  const c = ctx([entry({ minutes: 60 }), entry({ minutes: 30, date: '2026-11-20' }), entry({ minutes: 45, state: 'invoiced' }), entry({ minutes: 30, billable: false }), entry({ minutes: 60, state: 'to_confirm' })], [])
  const row = planRow(p, c, true)
  check('hourly: the confirmed, billable, uninvoiced minutes are to invoice', row.caption === '1.5 h to invoice' && row.cap === undefined, row.caption)
  check('hourly: the rate after the name for a money reader', row.sub === 'Hourly · $185/h', row.sub)
  check('hourly: nothing owing', row.right === 'Nothing owing' && row.owing === 0 && !row.late)
}

// A package with plenty left.
{
  const p = plan({ kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, priceCents: 380000, rateCents: 20000 })
  const row = planRow(p, ctx([entry({ minutes: 600 }), entry({ minutes: 60, state: 'to_confirm' }), entry({ minutes: 60, date: '2026-08-01' })], []), true)
  check('package: hours left of its hours', row.caption === '10.0 h left of 20.0 h' && row.used === 600 && row.cap === 1200 && row.left === 600, row.caption)
  check('package: neither low nor over', !row.low && row.tone === 'muted')
  check('package: no rate after the name', row.sub === '20-hour senior package', row.sub)
}

// A package at the firm's low-hours level.
{
  const p = plan({ kind: 'hours_package', name: '10-hour package', includedMinutes: 600 })
  const row = planRow(p, ctx([entry({ minutes: 450 })], []), true)
  check('package at 2.5 h left with the 3 h level: low, warn', row.low && row.tone === 'warn' && row.caption === '2.5 h left of 10.0 h', row.caption)
  const row2 = planRow(p, ctx([entry({ minutes: 450 })], [], '2h'), true)
  check('the same package with the 2 h level: not low', !row2.low && row2.tone === 'muted')
}

// A package that is over.
{
  const p = plan({ kind: 'hours_package', name: '10-hour package', includedMinutes: 600 })
  const row = planRow(p, ctx([entry({ minutes: 600 }), entry({ minutes: 30 })], []), true)
  check('package over: “0.5 h over of 10.0 h”, bad, not low', row.caption === '0.5 h over of 10.0 h' && row.tone === 'bad' && !row.low && row.left === -30, row.caption)
}

// A retainer: this month's minutes.
{
  const p = plan({ kind: 'retainer', name: 'Monthly retainer', includedMinutes: 240, periodStart: '2026-06-01' })
  const row = planRow(p, ctx([entry({ minutes: 90 }), entry({ minutes: 120, date: '2026-11-15' })], []), true)
  check('retainer: hours left this month', row.caption === '2.5 h left of 4.0 h this month' && row.used === 90, row.caption)
  check('retainer: never low', !row.low && row.tone === 'muted')
}

// A fixed plan: tracked since it started, and the next payment.
{
  const p = plan({ kind: 'fixed', name: 'Junior and senior comprehensive', periodStart: '2026-02-02', priceCents: 950000, payments: [{ due: '2026-02-02', cents: 350000 }, { due: '2026-12-15', cents: 300000 }, { due: '2027-03-01', cents: 300000 }] })
  const entries = [entry({ minutes: 60 }), entry({ minutes: 30, billable: false }), entry({ minutes: 90, state: 'invoiced' }), entry({ minutes: 60, state: 'to_confirm' }), entry({ minutes: 60, date: '2026-01-10' })]
  const paidFirst = invoice({ planId: 'p1', dueKey: 'payment:1', status: 'paid', lines: [{ label: 'x', cents: 350000 }], payments: [{ id: 'y1', cents: 350000, paidOn: '2026-02-02', method: 'check' }] })
  const row = planRow(p, ctx(entries, [paidFirst, invoice({ planId: 'p1', dueKey: 'payment:2', status: 'draft' })]), true)
  check('fixed: confirmed or invoiced, billable minutes since it started are tracked, not billed (not the non-billable ones)', row.caption === '2.5 h tracked, not billed' && row.cap === undefined, row.caption)
  check('fixed: the same sum as the student’s own Billing tab (usedOn)', row.used === usedOn(p, entries, '2026-12-06') && row.used === 150, String(row.used))
  check('fixed: the next payment is the first not yet paid', row.next === '$3,000 due Dec 15' && row.right === '$3,000 due Dec 15', row.right)
  const allPaid = planRow(p, ctx(entries, [1, 2, 3].map((k) => invoice({ planId: 'p1', dueKey: `payment:${k}`, status: 'paid' }))), true)
  check('fixed, every payment paid: nothing owing', allPaid.next === undefined && allPaid.right === 'Nothing owing', allPaid.right)
  const otherPlan = planRow(p, ctx(entries, [invoice({ planId: 'old', dueKey: 'payment:1', status: 'paid' })]), true)
  check('fixed: a paid invoice of another plan does not count', otherPlan.next === '$3,500 due Feb 2', otherPlan.next)
}

// Money owing.
{
  const p = plan({ kind: 'retainer', name: 'Monthly retainer', includedMinutes: 240 })
  const sent = planRow(p, ctx([], [invoice({ dueOn: '2026-12-15' }), invoice({ status: 'draft' }), invoice({ status: 'paid' }), invoice({ studentId: 's2', status: 'overdue' })]), true)
  check('a sent invoice: “$600 due Dec 15”', sent.owing === 60000 && !sent.late && sent.right === '$600 due Dec 15', sent.right)
  const over = planRow(p, ctx([], [invoice({ dueOn: '2026-12-15' }), invoice({ status: 'overdue', dueOn: '2026-11-15', lines: [{ label: 'a', cents: 16000 }, { label: 'b', cents: 24000 }] })]), true)
  check('an overdue invoice: the whole amount owing is overdue, late', over.late && over.owing === 100000 && over.right === '$1,000 overdue', over.right)
  const part = planRow(p, ctx([], [invoice({ status: 'part_paid', dueOn: '2026-12-20', payments: [{ id: 'y2', cents: 20000, paidOn: '2026-12-02', method: 'zelle' }] })]), true)
  check('a part-paid invoice: what is still owed', part.owing === 40000 && !part.late && part.right === '$400 due Dec 20', part.right)
}

// A counselor without prices: no invoices, no prices, no money anywhere.
{
  const plans = [plan({ kind: 'hourly', name: 'Hourly' }), plan({ kind: 'hours_package', name: '10-hour package', includedMinutes: 600 }), plan({ kind: 'fixed', name: 'Junior and senior comprehensive' }), plan({ kind: 'retainer', name: 'Monthly retainer', includedMinutes: 240 })]
  const c = ctx([entry({ minutes: 60 })])
  for (const p of plans) {
    const row = planRow(p, c, false)
    const text = JSON.stringify(row)
    check(`counselor, ${p.kind}: no right-hand words, no next payment, no dollar sign`, row.right === undefined && row.next === undefined && row.owing === 0 && !text.includes('$'), text)
  }
  const hourly = planRow(plan({ kind: 'hourly', name: 'Hourly', rateCents: 18500 }), c, false)
  check('a plan rate is not shown to a person who may not read money', hourly.sub === 'Hourly' && !JSON.stringify(hourly).includes('$'))
}

console.log(failed === 0 ? `\nAll ${count} billing students checks passed.` : `\n${failed} of ${count} billing students checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
