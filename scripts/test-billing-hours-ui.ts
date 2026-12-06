// Offline checks for the Billing place and its Hours tab: what the tab lists
// and counts, and that the screens keep the approved design's words and
// widths, read real data, and leave money to shared/billing.ts.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-hours-ui.ts

import { readFileSync, readdirSync } from 'node:fs'
import { DEFAULT_SETTINGS, type BillingContext, type TimeEntry } from '../shared/billing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const SCREEN = 'src/screens/counselor/Billing.tsx'
const DIR = 'src/screens/counselor/billing'
const mine = [SCREEN, `${DIR}/parts.tsx`, `${DIR}/HoursTab.tsx`]
const source = mine.map(read).join('\n')
const billingFiles = [SCREEN, ...readdirSync(new URL(`../${DIR}`, import.meta.url)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${DIR}/${f}`)]
// Code only: comments may name what they are not.
const code = (src: string) => src.split('\n').filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l)).join('\n')

// ── The approved design's words and widths ─────────────────────────────────

for (const words of ['Made when each meeting ended. Nothing counts against a family until you confirm it.', 'All confirmed. The week is up to date.', 'Not counted. The meeting is unchanged.', 'Confirm all', 'Nothing confirmed yet this week.', 'Log time', 'My hours', 'Whose hours', 'Confirmed, billable', 'Unbilled', 'Not billed'])
  check(`the copy is there: “${words}”`, source.includes(words))
for (const cls of ['w-[84px]', 'w-[168px]', 'w-[72px]', 'w-[104px]', 'basis-[220px]', 'grid grid-cols-2 border-y border-line sm:grid-cols-4', 'flex min-h-16 items-center gap-4 border-b border-line py-3', '<div className="mt-6 pb-16">'])
  check(`the class is there: ${cls}`, source.includes(cls))

// ── Real data, not the prototype's ─────────────────────────────────────────

for (const file of billingFiles) {
  const src = read(file)
  check(`${file}: nothing from a ./data prototype module`, !/from ['"]\.{1,2}\/(\.\.\/)*data['"]/.test(src) && !/from ['"]\.\/data['"]/.test(src))
  check(`${file}: no 'u' counselor, no ProtoBar, no proto:idle`, !/['"]u['"]/.test(code(src)) && !src.includes('ProtoBar') && !src.includes('proto:idle'))
  check(`${file}: money is not formatted by hand`, !/\/\s*100\b/.test(code(src)) && !src.includes('toLocaleString'))
}

// ── What the Hours tab lists and counts ────────────────────────────────────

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
const { hoursView } = (await vite.ssrLoadModule('/src/screens/counselor/billing/HoursTab.tsx')) as typeof import('../src/screens/counselor/billing/HoursTab')
const { logDraft, logPlanLine } = (await vite.ssrLoadModule('/src/screens/counselor/billing/LogTime.tsx')) as typeof import('../src/screens/counselor/billing/LogTime')
const { FROM_CALENDAR } = (await vite.ssrLoadModule(`/${DIR}/parts.tsx`)) as typeof import('../src/screens/counselor/billing/parts')
await vite.close()

const at = '2026-12-01T00:00:00Z'
let n = 0
const entry = (extra: Partial<TimeEntry>): TimeEntry => ({ id: `e${++n}`, studentId: 's1', counselorId: 'me', serviceId: 'meeting', date: '2026-12-05', minutes: 60, note: '', source: 'meeting', state: 'confirmed', billable: true, flags: [], createdAt: at, updatedAt: at, ...extra })

// Sunday Dec 6: the week is Mon Nov 30 to Sun Dec 6.
const ENTRIES: TimeEntry[] = [
  entry({ id: 'w1', state: 'to_confirm', date: '2026-12-05', minutes: 45 }),
  entry({ id: 'w2', state: 'to_confirm', date: '2026-11-20', minutes: 30 }),
  entry({ id: 'w3', state: 'to_confirm', date: '2026-12-02', minutes: 30, source: 'calendar' }),
  entry({ id: 'd1', state: 'confirmed', date: '2026-12-01', minutes: 60, startTime: '10:00' }),
  entry({ id: 'd2', state: 'confirmed', date: '2026-12-01', minutes: 30, startTime: '15:00', billable: false }),
  entry({ id: 'd3', state: 'invoiced', date: '2026-11-30', minutes: 90, studentId: 's2', invoiceNumber: 'INV-0042' }),
  entry({ id: 'old', state: 'confirmed', date: '2026-11-24', minutes: 60 }),
  entry({ id: 'other', state: 'to_confirm', date: '2026-12-03', minutes: 60, counselorId: 'them' }),
  entry({ id: 'theirs', state: 'confirmed', date: '2026-12-03', minutes: 120, counselorId: 'them', studentId: 's2' }),
]
const ctx = (fromCalendar = true): BillingContext => ({
  today: '2026-12-06',
  settings: { ...DEFAULT_SETTINGS, fromCalendar },
  services: [{ id: 'meeting', name: 'Meeting', billable: true, order: 0, archived: false, key: 'meeting' }],
  entries: ENTRIES,
  plans: [
    { id: 'p1', studentId: 's1', kind: 'hourly', name: 'Hourly', periodStart: '2026-09-01', active: true, rateCents: 18000 },
    { id: 'p2', studentId: 's2', kind: 'hours_package', name: '10-hour package', includedMinutes: 600, periodStart: '2026-09-01', active: true },
  ],
  rates: { byCounselor: { me: 20000 }, byService: {} },
})
const ids = (list: TimeEntry[]) => list.map((e) => e.id).join(',')

const mineView = hoursView(ctx(), { me: 'me', everyone: false })
check('waiting: every entry of mine to confirm, whatever its date, newest first', ids(mineView.waiting) === 'w1,w3,w2', ids(mineView.waiting))
check('done: this week’s entries of mine that are not waiting, newest first (start time within a day)', ids(mineView.done) === 'd2,d1,d3', ids(mineView.done))
check('This week counts this week’s waiting and done minutes', mineView.numerals.thisWeek === 45 + 30 + 60 + 30 + 90, String(mineView.numerals.thisWeek))
check('Confirmed, billable: done and billable', mineView.numerals.billable === 150, String(mineView.numerals.billable))
check('To confirm counts every waiting entry', mineView.numerals.toConfirm === 3)
check('Unbilled: done, billable entries on an hourly plan, at their rate', mineView.numerals.unbilledCents === 18000, String(mineView.numerals.unbilledCents))
check('Not billed: done minutes that are not billable', mineView.numerals.notBilled === 30)

const noCalendar = hoursView(ctx(false), { me: 'me', everyone: false })
check('with the calendar switch off, calendar entries are left out', ids(noCalendar.waiting) === 'w1,w2' && noCalendar.numerals.thisWeek === 45 + 60 + 30 + 90)

const all = hoursView(ctx(), { me: 'me', everyone: true })
check('Everyone: other counselors’ entries are in', ids(all.waiting) === 'w1,other,w3,w2' && all.done.some((e) => e.id === 'theirs'), ids(all.waiting))

const stepping = hoursView(ctx(), { me: 'me', everyone: false }, { w1: 60, d1: 15 })
check('a stepped length counts at once in This week and the waiting list; a confirmed entry is never stepped', stepping.numerals.thisWeek === mineView.numerals.thisWeek + 15 && stepping.waiting[0].minutes === 60 && stepping.numerals.billable === mineView.numerals.billable, String(stepping.numerals.thisWeek))
check('stepping does not change the stored entries', ENTRIES.find((e) => e.id === 'w1')?.minutes === 45)
check('Everyone with an unknown name prints no empty separator', /showWho && first && ` · \$\{first\}`/.test(read(`${DIR}/HoursTab.tsx`)))

// Under 640px the numerals' grid keeps a gap and lets a label go under its value, as on Invoices; a value never breaks inside itself.
check('the Hours numerals get the Invoices grid’s phone classes', read(`${DIR}/HoursTab.tsx`).includes('grid grid-cols-2 border-y border-line sm:grid-cols-4 max-sm:gap-x-4 max-sm:[&>div]:flex-wrap max-sm:[&>div]:gap-y-0') && read(`${DIR}/InvoicesTab.tsx`).includes('grid grid-cols-2 border-y border-line sm:grid-cols-4 max-sm:gap-x-4 max-sm:[&>div]:flex-wrap max-sm:[&>div]:gap-y-0'))
check('a numeral’s value never breaks inside itself (“2.5 h”)', read(`${DIR}/parts.tsx`).includes("cx('text-numeral whitespace-nowrap'"))

// A calendar entry with no note says where it came from, in the words a student's Billing tab shares.
check('a calendar entry with no note: “From your Google Calendar”, from the one shared constant', FROM_CALENDAR === 'From your Google Calendar' && read(`${DIR}/HoursTab.tsx`).includes("e.note || (e.source === 'calendar' ? FROM_CALENDAR : '')") && !code(read(`${DIR}/HoursTab.tsx`)).includes("'From your Google Calendar'"))

// Log time: with no valid length the plan line is the plan and what is left now, never "after" (the Log button is disabled then).
{
  const logForm = (studentId: string, minutes: number | undefined) => ({ studentId, serviceId: 'meeting', date: '2026-12-06', minutes, note: '' })
  const noLength = logPlanLine(logDraft(logForm('s2', undefined), 'me', ctx()), ctx(), true)
  check('Log time, no valid length, a package: what is left now, no “after”', noLength.text === '10-hour package · 6.5 h left', noLength.text)
  const withLength = logPlanLine(logDraft(logForm('s2', 45), 'me', ctx()), ctx(), true)
  check('Log time, a valid length, a package: exactly as before, “… left after”', withLength.text === '10-hour package · 5.75 h left after', withLength.text)
  const hourlyNoLength = logPlanLine(logDraft(logForm('s1', undefined), 'me', ctx()), ctx(), true)
  check('Log time, no valid length, hourly: no price for no time', hourlyNoLength.text === 'Hourly · Billed hourly', hourlyNoLength.text)
  const hourlyLength = logPlanLine(logDraft(logForm('s1', 30), 'me', ctx()), ctx(), true)
  check('Log time, a valid length, hourly: the amount at the rate as before', hourlyLength.text === 'Hourly · $90 at $180/h', hourlyLength.text)
}

const none = hoursView(ctx(), { me: undefined, everyone: false })
check('nobody signed in: nothing listed', none.scope.length === 0 && none.waiting.length === 0)

console.log(failed === 0 ? `\nAll ${count} billing hours checks passed.` : `\n${failed} of ${count} billing hours checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
