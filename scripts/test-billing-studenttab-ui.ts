// Offline checks for the Billing tab on a student's page: what it works out for
// each kind of plan, which rows may be confirmed by whom, what a counselor's
// context leaves out, and that the tab keeps the approved design's words and
// widths and leaves money to shared/billing.ts.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-studenttab-ui.ts

import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS, INVOICE_STATUSES, type BillingContext, type Invoice, type StudentPlan, type TimeEntry } from '../shared/billing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const FILE = 'src/screens/counselor/student/BillingTab.tsx'
const source = readFileSync(new URL(`../${FILE}`, import.meta.url), 'utf8')
// Code only: comments may name what they are not.
const code = source
  .split('\n')
  .filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l))
  .join('\n')

// ── The approved design's words and widths ─────────────────────────────────

for (const words of [
  'has no plan yet. Hours are tracked and bill to nobody.',
  'Choose a plan',
  'Running low.',
  'is drafted in your Inbox.',
  'Earlier time is counted in the total above.',
  'Prices and invoices are kept by your firm’s owner.',
  'works out to',
  'Renew package',
  'Log time',
  'tracked, not billed',
  'this term',
  'Bills to',
  'Extra hours',
  'None yet.',
  'Not billed',
  'On a draft',
  'From a meeting',
  'From your calendar',
])
  check(`the copy is there: “${words}”`, source.includes(words))
for (const cls of ['sideWidth={340}', 'w-[84px]', 'w-[72px]', 'w-[112px]', 'min-h-14', 'flex min-h-14 items-center gap-4 border-b border-line py-2', 'flex min-h-12 items-center gap-3 border-b border-line hover:bg-surface-2', 'flex flex-wrap items-end justify-between gap-4'])
  check(`the class is there: ${cls}`, source.includes(cls))
// No numeral breaks at any width: the hours left and the hours tracked stay on one line.
check('the hours numerals never break (whitespace-nowrap on both)', code.includes("<span className={cx('text-numeral whitespace-nowrap', left < 0") && code.includes('<span className="text-numeral whitespace-nowrap">{hours(tracked)}</span>') && !/className="text-numeral"/.test(code))
// An hourly plan with no rate of its own reads "By rate", as Setup's plan row does, never "$0 an hour".
check('a plan with no price and no rate reads “By rate” under Price', code.includes(": plan.rateCents ? `${money(plan.rateCents)} an hour` : 'By rate'") && !code.includes('money(plan.rateCents ?? 0)} an hour`, hide: !amounts }'))
check('money is not formatted by hand', !/\/\s*100\b/.test(code) && !code.includes('toLocaleString') && !/`\$\$\{/.test(code))
check('no prototype data, no literal counselor', !/from ['"][./]*data['"]/.test(source) && !/['"]u['"]/.test(code))
check('the invoice link opens the invoice by id', source.includes('/app/billing?tab=invoices&invoice=${encodeURIComponent(i.id)}'))
// Only an owner has the Invoices tab: anyone else's row is the same row, not a link, and with no hover.
check('an invoice row is a link only for an owner', /\{owner \? \(\s*<Link to=\{`\/app\/billing\?tab=invoices&invoice=/.test(code) && code.includes('<div className="flex min-h-12 items-center gap-3 border-b border-line">{row}</div>'))
// Under 640px a Time row wraps, as the Hours tab's entry row does, so the service is whole; at 1440px its classes are the design's.
check('a Time row wraps under 640px only', code.includes('className="flex min-h-14 items-center gap-4 border-b border-line py-2 max-sm:flex-wrap"') && code.includes('className="min-w-0 flex-1 max-sm:basis-[220px]"'))
// "Running low." says the renewal note is in the Inbox only while it waits there (as Invoices' overdue line).
check('the renewal note is named only while it waits in the Inbox', /billingNoteDrafts\(data\)\.some\(\(d\) => d\.key === lowKey\(plan\.id, periodOf\(plan, ctx\.today\)\.from\)\)/.test(code) && /const renewalWaiting = owner && low &&/.test(code) && code.includes('lowLine(renewalWaiting ?'))
check('a counselor is not told the owner was told (a counselor cannot know)', !source.includes('owner has been told'))
check('a calendar entry with no note reads “{counselor} · From your Google Calendar”, the Hours row’s words', code.includes("[memberName(members, e.counselorId), e.note || (e.source === 'calendar' ? FROM_CALENDAR : '')].filter(Boolean).join(' · ')"))
check('no tone of its own for an invoice status: the shared statusLook', !/invoiceTone|STATUS_TONE/.test(code) && code.includes('statusLook(invoice.status)') && code.includes('statusLook(i.status)'))
check('the plan line is planCaption, not the name and kind side by side', code.includes('{planCaption(plan)}') && !code.includes('{plan.name} · {KIND_LABEL[plan.kind]}'))

// ── What the tab works out ─────────────────────────────────────────────────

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
const { studentBilling, lowLine, planCaption } = (await vite.ssrLoadModule(`/${FILE}`)) as typeof import('../src/screens/counselor/student/BillingTab')
const { statusLook, FROM_CALENDAR } = (await vite.ssrLoadModule('/src/screens/counselor/billing/parts.tsx')) as typeof import('../src/screens/counselor/billing/parts')
await vite.close()

// The words under a package running low, and the plan's line.
check('low, with the note waiting: both sentences', lowLine('Grace Park') === 'Running low. A renewal note to Grace Park is drafted in your Inbox.')
check('low, with no note waiting (approved, skipped, or never drafted), or for a counselor: “Running low.” alone', lowLine() === 'Running low.' && lowLine('') === 'Running low.')
check('the plan line drops the kind when it is the name: “Hourly”, “Monthly retainer”', planCaption({ name: 'Hourly', kind: 'hourly' }) === 'Hourly' && planCaption({ name: 'Monthly retainer', kind: 'retainer' }) === 'Monthly retainer')
check('…and keeps it when it is not', planCaption({ name: '20-hour senior package', kind: 'hours_package' }).startsWith('20-hour senior package · ') && planCaption({ name: 'Hourly, family rate', kind: 'hourly' }) === 'Hourly, family rate · Hourly')

const at = '2026-12-01T00:00:00Z'
let n = 0
const entry = (extra: Partial<TimeEntry>): TimeEntry => ({ id: `e${++n}`, studentId: 'kev', counselorId: 'me', serviceId: 'meeting', date: '2026-12-02', minutes: 60, note: '', source: 'meeting', state: 'confirmed', billable: true, flags: [], createdAt: at, updatedAt: at, ...extra })
const plan = (extra: Partial<StudentPlan> & Pick<StudentPlan, 'id' | 'studentId' | 'kind'>): StudentPlan => ({ name: 'Plan', periodStart: '2026-08-18', active: true, ...extra })
const invoice = (extra: Partial<Invoice> & Pick<Invoice, 'id' | 'studentId' | 'status'>): Invoice => ({ payerName: 'A parent', about: 'About', lines: [{ label: 'Line', cents: 300000 }], payments: [], createdAt: at, updatedAt: at, ...extra })

const ENTRIES: TimeEntry[] = [
  // Kevin, a 20-hour package: 1080 minutes counted, 120 left.
  entry({ id: 'k-old', date: '2026-09-10', minutes: 900 }),
  entry({ id: 'k1', date: '2026-12-01', minutes: 60, state: 'invoiced', invoiceNumber: 'INV-0038' }),
  entry({ id: 'k2', date: '2026-11-20', minutes: 120 }),
  entry({ id: 'k3', date: '2026-12-05', minutes: 45, state: 'to_confirm', startTime: '10:00' }),
  entry({ id: 'k4', date: '2026-12-05', minutes: 30, state: 'to_confirm', counselorId: 'them', startTime: '16:00' }),
  entry({ id: 'k5', date: '2026-12-03', minutes: 30, billable: false, serviceId: 'admin', source: 'manual' }),
  entry({ id: 'k6', date: '2026-12-04', minutes: 60, state: 'skipped' }),
  entry({ id: 'k7', date: '2026-10-31', minutes: 30, state: 'to_confirm' }),
  // Chloe, a 10-hour package, 30 minutes over.
  entry({ id: 'c1', studentId: 'chl', date: '2026-10-01', minutes: 630 }),
  // Jason, a retainer: this month counts, last month does not.
  entry({ id: 'j1', studentId: 'jas', date: '2026-11-20', minutes: 120 }),
  entry({ id: 'j2', studentId: 'jas', date: '2026-12-02', minutes: 90 }),
  // Sophia, hourly since Sep 9.
  entry({ id: 's1', studentId: 'sop', date: '2026-09-01', minutes: 60 }),
  entry({ id: 's2', studentId: 'sop', date: '2026-11-10', minutes: 60 }),
  entry({ id: 's3', studentId: 'sop', date: '2026-11-24', minutes: 90, state: 'invoiced' }),
  entry({ id: 's4', studentId: 'sop', date: '2026-12-03', minutes: 45, state: 'to_confirm' }),
  // Emily, fixed: 1890 minutes tracked.
  entry({ id: 'm1', studentId: 'emi', date: '2026-03-01', minutes: 1890 }),
  // Mia, no plan.
  entry({ id: 'n1', studentId: 'mia', date: '2026-12-01', minutes: 30, state: 'to_confirm' }),
]
const PLANS: StudentPlan[] = [
  plan({ id: 'p-kev', studentId: 'kev', kind: 'hours_package', name: '20-hour senior package', includedMinutes: 1200, priceCents: 380000, rateCents: 20000, payerParentId: 'dad' }),
  plan({ id: 'p-chl', studentId: 'chl', kind: 'hours_package', includedMinutes: 600, periodStart: '2026-07-14' }),
  plan({ id: 'p-jas', studentId: 'jas', kind: 'retainer', includedMinutes: 240, priceCents: 60000, periodStart: '2026-06-01' }),
  plan({ id: 'p-sop', studentId: 'sop', kind: 'hourly', periodStart: '2026-09-09', rateCents: 18500 }),
  plan({
    id: 'p-emi',
    studentId: 'emi',
    kind: 'fixed',
    periodStart: '2026-02-02',
    priceCents: 950000,
    payments: [
      { due: '2026-02-02', cents: 350000 },
      { due: '2026-12-15', cents: 300000 },
      { due: '2027-03-01', cents: 300000 },
      { due: '2027-04-01', cents: 100 },
      { due: '2027-05-01', cents: 100 },
    ],
  }),
]
const INVOICES: Invoice[] = [
  invoice({ id: 'i1', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:1', status: 'paid', number: 'INV-0033', issuedOn: '2026-02-02' }),
  invoice({ id: 'i2', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:2', status: 'draft', createdAt: '2026-12-02T00:00:00Z' }),
  invoice({ id: 'i3v', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:3', status: 'void', number: 'INV-0035', issuedOn: '2026-03-01' }),
  invoice({ id: 'i4', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:4', status: 'overdue', number: 'INV-0036', issuedOn: '2026-04-01' }),
  invoice({ id: 'i9', studentId: 'kev', planId: 'p-kev', dueKey: 'package', status: 'paid', number: 'INV-0037', issuedOn: '2026-08-18' }),
]
const owner: BillingContext = { today: '2026-12-06', settings: DEFAULT_SETTINGS, services: [], entries: ENTRIES, plans: PLANS, rates: { byCounselor: {}, byService: {} }, invoices: INVOICES }
const ids = (list: { id: string }[]) => list.map((e) => e.id).join(',')

// A package, running low.
const kev = studentBilling('kev', owner, { me: 'me', owner: false })
check('package: used counts confirmed and invoiced, billable, in the period', kev.used === 900 + 60 + 120, String(kev.used))
check('package: left is the minutes less the used', kev.left === 120 && kev.cap === 1200, String(kev.left))
check('package: low at the firm’s 3 hours', kev.low)
check('package: low follows the setting (20%: 240 of 1200)', studentBilling('kev', { ...owner, settings: { ...DEFAULT_SETTINGS, lowLevel: '20pct' } }, { me: 'me', owner: true }).low)
check('package: with 2 hours left at the 2-hour level it is low (at or under)', studentBilling('kev', { ...owner, settings: { ...DEFAULT_SETTINGS, lowLevel: '2h' } }, { me: 'me', owner: true }).low)
check('the "since" day is the first of last month', kev.since === '2026-11-01', kev.since)
check('Time: since last month, never skipped, newest first (start time within a day)', ids(kev.rows) === 'k4,k3,k5,k1,k2', ids(kev.rows))
check('Time: no payments for a package', kev.payments === undefined)
check('Invoices: this student’s only', ids(kev.invoices ?? []) === 'i9')
const jan = studentBilling('kev', { ...owner, today: '2027-01-10' }, { me: 'me', owner: true })
check('the "since" day crosses a year', jan.since === '2026-12-01', jan.since)

// Who may confirm.
check('a counselor confirms only their own', [...kev.confirmable].join(',') === 'k3')
const asOwner = studentBilling('kev', owner, { me: 'boss', owner: true })
check('an owner confirms anyone’s', [...asOwner.confirmable].sort().join(',') === 'k3,k4')
check('someone else confirms none', studentBilling('kev', owner, { me: 'them2', owner: false }).confirmable.size === 0)
check('nobody signed in confirms none', studentBilling('kev', owner, { me: undefined, owner: true }).confirmable.size === 0)

// A package over.
const chl = studentBilling('chl', owner, { me: 'me', owner: true })
check('package over: left below zero, and low (Renew package, a quiet Log time)', chl.left === -30 && chl.low, String(chl.left))

// A retainer.
const jas = studentBilling('jas', owner, { me: 'me', owner: true })
check('retainer: this month only', jas.used === 90 && jas.left === 150 && jas.cap === 240, `${jas.used} ${jas.left}`)
check('retainer: never low', !jas.low)
check('retainer over: still never low', !studentBilling('jas', { ...owner, entries: [...ENTRIES, entry({ id: 'j3', studentId: 'jas', date: '2026-12-04', minutes: 300 })] }, { me: 'me', owner: true }).low)

// Hourly.
const sop = studentBilling('sop', owner, { me: 'me', owner: true })
check('hourly: no minutes, tracked since the plan started', sop.left === undefined && sop.cap === undefined && sop.tracked === 60 + 90, String(sop.tracked))
check('hourly: no "works out to"', sop.perHourCents === undefined)

// Fixed, with payments in every state.
const emi = studentBilling('emi', owner, { me: 'me', owner: true })
check('fixed: tracked', emi.tracked === 1890 && emi.left === undefined)
check('fixed: works out to the price over the hours', emi.perHourCents === Math.round(950000 / (1890 / 60)), String(emi.perHourCents))
check('fixed: payments read their invoices', (emi.payments ?? []).map((p) => `${p.label}/${p.tone}`).join(',') === 'Paid/good,Draft/accent,Later/neutral,Overdue/bad,Later/neutral', (emi.payments ?? []).map((p) => `${p.label}/${p.tone}`).join(','))
check('Invoices: newest first, a draft labelled Draft, a void one kept', (emi.invoices ?? []).map((i) => `${i.label}:${i.status}:${i.tone}`).join(',') === 'Draft:Draft:accent,INV-0036:Overdue:bad,INV-0035:Void:neutral,INV-0033:Paid:good', (emi.invoices ?? []).map((i) => `${i.label}:${i.status}`).join(','))
check('Invoices: the total comes from the lines', emi.invoices?.[0].cents === 300000)
const emiNone = studentBilling('emi', { ...owner, entries: [] }, { me: 'me', owner: true })
check('fixed with nothing tracked: no "works out to"', emiNone.tracked === 0 && emiNone.perHourCents === undefined)
const sent = studentBilling('emi', { ...owner, invoices: [invoice({ id: 'x', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:1', status: 'sent', number: 'INV-1' }), invoice({ id: 'y', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:2', status: 'part_paid', number: 'INV-2' }), invoice({ id: 'z', studentId: 'emi', planId: 'p-emi', dueKey: 'payment:3', status: 'sending', number: 'INV-3' })] }, { me: 'me', owner: true })
check('payments: sent, part paid and sending read as the invoice does, in the Invoices tab’s tones', (sent.payments ?? []).slice(0, 3).map((p) => `${p.label}/${p.tone}`).join(',') === 'Sent/neutral,Part paid/warn,Sending/neutral', (sent.payments ?? []).slice(0, 3).map((p) => `${p.label}/${p.tone}`).join(','))
{
  const all = INVOICE_STATUSES.map((status, k) => invoice({ id: `s-${status}`, studentId: 'emi', status, number: `INV-${k}`, createdAt: `2026-11-${10 + k}T00:00:00Z` }))
  const listed = studentBilling('emi', { ...owner, invoices: all }, { me: 'me', owner: true }).invoices ?? []
  const differ = INVOICE_STATUSES.filter((status) => {
    const row = listed.find((i) => i.id === `s-${status}`)
    return !row || row.status !== statusLook(status).label || row.tone !== statusLook(status).tone
  })
  check('every invoice status reads and is coloured as on the Invoices tab (one source)', differ.length === 0 && statusLook('part_paid').tone === 'warn' && statusLook('failed').label === 'Not sent' && statusLook('failed').tone === 'bad', differ.join(','))
}

// No plan.
const mia = studentBilling('mia', owner, { me: 'me', owner: true })
check('no plan: no plan, no minutes, the time still listed', mia.plan === undefined && mia.left === undefined && !mia.low && ids(mia.rows) === 'n1')
check('no plan: the owner may confirm', mia.confirmable.has('n1'))

// A counselor's context: no prices, no payments, no invoices.
check('the calendar words are the shared constant', FROM_CALENDAR === 'From your Google Calendar')
const counselorCtx: BillingContext = { ...owner, rates: undefined, invoices: undefined, plans: PLANS.map(({ priceCents: _p, rateCents: _r, payments: _m, ...rest }) => rest) }
const cEmi = studentBilling('emi', counselorCtx, { me: 'me', owner: false })
check('counselor: no invoices', cEmi.invoices === undefined)
check('counselor: no payments', cEmi.payments === undefined)
check('counselor: no "works out to"', cEmi.perHourCents === undefined && cEmi.tracked === 1890)
const cKev = studentBilling('kev', counselorCtx, { me: 'me', owner: false })
check('counselor: hours left still there', cKev.left === 120 && cKev.low)

console.log(failed === 0 ? `\nAll ${count} billing student tab checks passed.` : `\n${failed} of ${count} billing student tab checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
