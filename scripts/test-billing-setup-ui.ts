// Offline checks for Billing's Setup tab and the plan dialogs: the approved
// design's words and widths are kept, dollars are read into cents by string
// arithmetic, a plan's note is worked out from its terms, a fixed plan's
// payments must make its price, and a template's payments become real dates.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-setup-ui.ts

import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS, type PlanTemplate } from '../shared/billing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const SETUP = read('src/screens/counselor/billing/SetupTab.tsx')
const MODALS = read('src/screens/counselor/billing/PlanModals.tsx')
// Code only: comments may name what they are not.
const code = (src: string) => src.split('\n').filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l)).join('\n')

// ── The approved design's words and widths ─────────────────────────────────

const WORDS = [
  'Plans you sell',
  'Add a plan',
  'Each student gets one. Adjust it for one family on the student’s page.',
  'By rate',
  '/mo',
  'Edit',
  'Hourly rates',
  'Which rate applies: the service’s if it has one, then the student’s plan, then the counselor’s. Each entry keeps the rate it was confirmed at.',
  'By counselor',
  'By service',
  'Never billed',
  'Add a service',
  'Capturing hours',
  'Meetings become hours',
  'When a meeting in Platinum ends, its time waits for the counselor to confirm.',
  'Suggest from Google Calendar',
  'Events on a counselor’s Google Calendar that name a student or parent are suggested, never added.',
  'Round time to',
  'The minute',
  '5 minutes',
  '15 minutes',
  'Warn when a package has',
  '2 hours left',
  '3 hours left',
  '20% left',
  'When a package runs out',
  'Bill extra hours at the hourly rate',
  'Track them and bill nothing until renewed',
  'Invoices',
  'Payment is due',
  'On receipt',
  '14 days after the invoice',
  '30 days after the invoice',
  'How to pay',
  'Printed at the foot of every invoice.',
  'Who sees what',
  'Owners see everything. Notes on an entry never leave the firm.',
  'Counselors see prices',
  'Off: counselors see hours and hours left, never rates, prices or invoices.',
  'Parents see the hours behind an invoice',
  'Each invoice lists the date, the service and the time of every entry.',
  'Students see hours left',
  'Off: a student’s page says nothing about hours or money.',
]
for (const words of WORDS) check(`Setup has the copy: “${words}”`, SETUP.includes(words))
for (const cls of ['w-[88px]', 'w-[96px]', 'w-[92px]', '@[620px]:grid-cols-2', 'sideWidth={380}', 'flex min-h-12 items-center gap-3 border-b border-line py-1', 'text-caption w-[88px] shrink-0 text-muted', 'text-row nums w-[96px] shrink-0 text-right', 'grid gap-x-8 gap-y-8 @[620px]:grid-cols-2', 'const select = `${inputBase} w-full`'])
  check(`Setup has the class: ${cls}`, SETUP.includes(cls))
check('the $ prefix is the design’s', MODALS.includes('text-caption pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted') && MODALS.includes('pl-6 text-right'))
for (const words of ['Add a plan', 'Edit plan', 'Archive', 'Add a service', 'Off: time is tracked and never billed.', 'Choose a plan', 'Change plan', 'Renew package', 'Add a parent to bill first.', 'Add a plan under Setup first.', 'Bills to', 'Starts', 'Rate for extra hours', 'Price a month', 'Hours a month', 'Add a payment'])
  check(`the dialogs have the copy: “${words}”`, MODALS.includes(words))
for (const [file, src] of [['SetupTab.tsx', SETUP], ['PlanModals.tsx', MODALS]] as const) {
  check(`${file}: no prototype data, no 'u' counselor`, !/from ['"]\.\/data['"]/.test(src) && !/['"]u['"]/.test(code(src)))
  check(`${file}: no float multiply into cents, no money formatted by hand`, !/\*\s*100\b/.test(code(src)) && !/\/\s*100\b/.test(code(src)) && !src.includes('toLocaleString'))
}

// ── The pure parts ─────────────────────────────────────────────────────────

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
const modals = (await vite.ssrLoadModule('/src/screens/counselor/billing/PlanModals.tsx')) as typeof import('../src/screens/counselor/billing/PlanModals')
const setup = (await vite.ssrLoadModule('/src/screens/counselor/billing/SetupTab.tsx')) as typeof import('../src/screens/counselor/billing/SetupTab')
await vite.close()
const { dollarsToCents, centsToDollars, readTerms, paymentsCaption, paymentDates, hoursToMinutes } = modals
const { templateNote, templateStudents } = setup

const CENTS: [string, number | undefined][] = [
  ['185', 18500],
  ['185.5', 18550],
  ['185.50', 18550],
  ['0', 0],
  ['', undefined],
  ['abc', undefined],
  ['1.234', undefined],
  ['-5', undefined],
  ['1,950', 195000],
  ['0.07', 7],
  ['1,95', undefined],
  ['$220', 22000],
  ['1000001', undefined],
]
for (const [text, want] of CENTS) check(`dollarsToCents(“${text}”) is ${want}`, dollarsToCents(text) === want, String(dollarsToCents(text)))
for (const [cents, want] of [[18500, '185'], [18550, '185.50'], [7, '0.07'], [0, '0'], [195000, '1950']] as const) check(`centsToDollars(${cents}) is “${want}”`, centsToDollars(cents) === want, centsToDollars(cents))
check('hours read into whole minutes', hoursToMinutes('10') === 600 && hoursToMinutes('1.5') === 90 && hoursToMinutes('0') === undefined && hoursToMinutes('x') === undefined)

const bill = { whenOut: 'bill' as const }
const hold = { whenOut: 'hold' as const }
check('note: hourly', templateNote({ kind: 'hourly' }, bill) === 'Confirmed hours, invoiced on the 1st')
check('note: prepaid hours, billing extra hours', templateNote({ kind: 'hours_package', includedMinutes: 600 }, bill) === 'Paid up front · extra hours at the hourly rate')
check('note: prepaid hours, holding extra hours', templateNote({ kind: 'hours_package', includedMinutes: 600 }, hold) === 'Paid up front · extra hours tracked, not billed')
const fixedNote = templateNote({ kind: 'fixed', payments: [{ on: 'start', cents: 350000 }, { on: '12-15', cents: 300000 }, { on: '03-01', cents: 300000 }] }, bill)
check('note: fixed package', fixedNote === 'At signing, Dec 15, Mar 1 · hours tracked, not billed', fixedNote)
check('note: monthly retainer', templateNote({ kind: 'retainer', includedMinutes: 240 }, { ...DEFAULT_SETTINGS }) === 'Billed on the 1st · 4 hours a month, unused hours do not carry over')

const tpl = (extra: Partial<PlanTemplate>): PlanTemplate => ({ id: 't', name: 'Hourly', kind: 'hourly', archived: false, order: 0, ...extra })
const plan = (name: string, kind: PlanTemplate['kind'], active = true) => ({ id: `p-${name}-${kind}-${active}`, studentId: 's', kind, name, periodStart: '2026-09-01', active })
check('a plan’s students: active plans of the same name and kind', templateStudents(tpl({}), [plan('Hourly', 'hourly'), plan('Hourly', 'hourly'), plan('Hourly', 'hourly', false), plan('Hourly', 'retainer'), plan('Other', 'hourly')]) === 2)

const form = (price: string, amounts: string[]) => ({ price, rate: '', hours: '', expires: '', payments: amounts.map((amount, i) => ({ on: i ? '12-15' : 'start', amount })) })
const short = readTerms('fixed', form('9500', ['3500', '3000']))
check('fixed: payments short of the price cannot be saved', short.terms === undefined && short.caption === 'Payments add up to $6,500 of $9,500.', short.caption)
const whole = readTerms('fixed', form('9500', ['3500', '3000', '3000']))
check('fixed: payments that make the price can be saved', whole.terms?.priceCents === 950000 && whole.terms.payments?.length === 3 && whole.caption === undefined)
check('fixed: no payments cannot be saved', readTerms('fixed', form('9500', [])).terms === undefined)
check('fixed: a bad amount cannot be saved', readTerms('fixed', form('9500', ['3500', '3000', 'x'])).terms === undefined)
check('paymentsCaption: none when they add up', paymentsCaption(1000, [400, 600]) === undefined && paymentsCaption(1000, [400, 500]) === 'Payments add up to $9 of $10.')
check('package: hours and price needed, extra rate optional', readTerms('hours_package', { price: '1950', rate: '', hours: '10', expires: '', payments: [] }).terms?.includedMinutes === 600 && readTerms('hours_package', { price: '', rate: '', hours: '10', expires: '', payments: [] }).terms === undefined)
check('hourly: an empty rate is no rate, a bad one cannot be saved', readTerms('hourly', { price: '', rate: '', hours: '', expires: '', payments: [] }).terms?.rateCents === undefined && readTerms('hourly', { price: '', rate: '1.234', hours: '', expires: '', payments: [] }).terms === undefined)

const dates = paymentDates([{ on: 'start', cents: 350000 }, { on: '12-15', cents: 300000 }, { on: '03-01', cents: 300000 }], '2026-02-02')
check('payments: At signing is the start, then each month and day after the one before', dates.map((d) => d.due).join(',') === '2026-02-02,2026-12-15,2027-03-01', dates.map((d) => d.due).join(','))
const late = paymentDates([{ on: 'start', cents: 1 }, { on: '12-15', cents: 1 }], '2026-12-20')
check('payments: a month and day already past this year falls next year', late.map((d) => d.due).join(',') === '2026-12-20,2027-12-15')
check('payments: on the start day itself', paymentDates([{ on: '12-06', cents: 1 }], '2026-12-06')[0].due === '2026-12-06')
check('payments: Feb 29 waits for a leap year', paymentDates([{ on: '02-29', cents: 1 }], '2026-01-10')[0].due === '2028-02-29')
check('payments keep their amounts', dates.map((d) => d.cents).join(',') === '350000,300000,300000')

console.log(failed === 0 ? `\nAll ${count} billing setup checks passed.` : `\n${failed} of ${count} billing setup checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
