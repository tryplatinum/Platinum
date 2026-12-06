// Offline checks for the parent's invoice page, `/invoice#<secret>`, and its
// client: a malformed secret is refused with no request, the secret goes only in
// the body of one POST, the answer is cut to the contract, refusals become "not
// found" or "failed", and the page never writes the secret anywhere or reads a
// field the contract does not have. No network, no database, no model.
//
//   node --import tsx scripts/test-billing-parentpage.ts

import { readFileSync } from 'node:fs'
import { INVOICE_SECRET, ParentInvoicePage } from '../shared/billing.js'
import { INVOICE_ENDPOINT, httpInvoiceLinkBackend, invoiceSecretOf, readInvoicePage, setInvoiceLinkBackend } from '../src/services/invoiceLink.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const SECRET = 'Q7d0vPz3mKc8XnR2tWb5yLs9aHf4jUe6gNo1iBk_-Zw'
check('the sample secret has the contract’s shape', INVOICE_SECRET.test(SECRET))

const PAGE: ParentInvoicePage = {
  firmName: 'Alder & Vine College Counseling',
  studentFirstName: 'Kevin',
  counselorName: 'Sarah Lindqvist',
  hours: { leftMinutes: 195, includedMinutes: 1200, usedMinutes: 1005, since: '2026-08-18', perMonth: false, low: true },
  recent: [{ date: '2026-12-01', service: 'Essay review', minutes: 60 }],
  invoice: { number: 'INV-0037', payerName: 'Grace Park', issuedOn: '2026-08-18', dueOn: '2026-09-01', paid: true, lines: [{ label: '20-hour package', cents: 390000 }], totalCents: 390000 },
  payText: 'Pay by Zelle or by check.',
}

// ── The secret in the fragment ─────────────────────────────────────────────

check('a fragment with a secret gives the secret', invoiceSecretOf(`#${SECRET}`) === SECRET && invoiceSecretOf(SECRET) === SECRET)
for (const bad of ['', '#', '#short', `#${SECRET}x`, `#${SECRET.slice(1)}!`, `#${SECRET.slice(0, 42)}=`, '#../../etc'])
  check(`a malformed fragment gives nothing: ${JSON.stringify(bad)}`, invoiceSecretOf(bad) === undefined)

// ── The default client, against a stand-in fetch ───────────────────────────

type Call = { url: string; init: RequestInit }
const calls: Call[] = []
let answer: () => Response | Promise<Response> = () => json(200, { ok: true, data: PAGE })
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  calls.push({ url: String(input), init: init ?? {} })
  return answer()
}) as typeof fetch
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

for (const bad of ['', 'short', `${SECRET}x`, `${SECRET.slice(0, 42)}/`, `${SECRET.slice(0, 42)}?`]) {
  calls.length = 0
  const direct = await httpInvoiceLinkBackend.read(bad)
  const through = await readInvoicePage(bad)
  check(`a malformed secret is refused with no request: ${JSON.stringify(bad)}`, calls.length === 0 && !direct.ok && direct.reason === 'not_found' && !through.ok && through.reason === 'not_found')
}

calls.length = 0
answer = () => json(200, { ok: true, data: PAGE })
const good = await readInvoicePage(SECRET)
const call = calls[0]
check('one request for a good secret', calls.length === 1)
check('it is a POST to /api/student, the student link’s function (a deployment holds only twelve)', INVOICE_ENDPOINT === '/api/student' && call?.url === INVOICE_ENDPOINT && call.init.method === 'POST')
check('the secret is not in the address', !!call && !call.url.includes(SECRET) && !call.url.includes('?') && !call.url.includes('#'))
check('the secret is only in the body, as the contract’s request', typeof call?.init.body === 'string' && JSON.stringify(JSON.parse(call.init.body)) === JSON.stringify({ action: 'invoice_page', secret: SECRET }))
check('the secret is in no header', !JSON.stringify(call?.init.headers ?? {}).includes(SECRET))
check('no student token and no sign-in is sent', !!call && Object.keys(call.init.headers ?? {}).every((k) => !['x-student-token', 'authorization'].includes(k.toLowerCase())))
check('no cookie, no referrer, no cache', call?.init.credentials === 'omit' && call.init.referrerPolicy === 'no-referrer' && call.init.cache === 'no-store')
check('a good answer is the page', good.ok && JSON.stringify(good.page) === JSON.stringify(PAGE))

// Anything past the contract is dropped: a note, a rate, another family.
answer = () =>
  json(200, {
    ok: true,
    data: {
      ...PAGE,
      rates: { byCounselor: { u: 20000 } },
      otherFamilies: [{ firstName: 'Mina' }],
      recent: [{ date: '2026-12-01', service: 'Essay review', minutes: 60, note: 'Talked about the essay', rateCents: 20000 }],
      invoice: { ...PAGE.invoice, notes: 'private', lines: [{ label: '20-hour package', cents: 390000, rateCents: 19500, timeEntryId: 'e1' }] },
    },
  })
const cut = await readInvoicePage(SECRET)
const cutText = cut.ok ? JSON.stringify(cut.page) : ''
check('the answer is cut to the contract', cut.ok && !/rates|otherFamilies|note|rateCents|timeEntryId|Mina|private/.test(cutText), cutText.slice(0, 120))
check('the page’s contract has the student’s first name only: no full name on the invoice', !('studentName' in ParentInvoicePage.shape.invoice.shape) && 'studentFirstName' in ParentInvoicePage.shape)
answer = () => json(200, { ok: true, data: { ...PAGE, studentLastName: 'Zhang', invoice: { ...PAGE.invoice, studentName: 'Kevin Zhang' } } })
const named = await readInvoicePage(SECRET)
check('…and a last name the server might add is dropped', named.ok && !JSON.stringify(named.page).includes('Zhang'))
check('what is cut keeps the contract’s fields', cut.ok && cut.page.invoice.lines[0].cents === 390000 && cut.page.recent?.[0].minutes === 60)

// Refusals.
const refusals: [string, () => Response | Promise<Response>, 'not_found' | 'failed'][] = [
  ['404 not found', () => json(404, { ok: false, code: 'not_found', message: 'This link does not open anything.' }), 'not_found'],
  ['410 revoked', () => json(410, { ok: false, code: 'revoked', message: 'Gone.' }), 'not_found'],
  ['400 invalid secret', () => json(400, { ok: false, code: 'invalid', message: 'Bad request.' }), 'not_found'],
  ['429 rate limited', () => json(429, { ok: false, code: 'rate_limited', message: 'Too many.' }), 'failed'],
  ['500 server', () => json(500, { ok: false, code: 'server', message: 'Something broke.' }), 'failed'],
  ['503 not configured', () => json(503, { ok: false, code: 'not_configured', message: 'Not set up.' }), 'failed'],
  ['an answer that is not JSON', () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }), 'failed'],
  ['ok with a page that is not the contract', () => json(200, { ok: true, data: { firmName: 'A' } }), 'failed'],
  ['ok with no envelope', () => json(200, PAGE), 'failed'],
  ['no connection', () => Promise.reject(new TypeError('Failed to fetch')), 'failed'],
]
for (const [name, reply, reason] of refusals) {
  answer = reply
  const got = await readInvoicePage(SECRET)
  check(`${name} is “${reason}”`, !got.ok && got.reason === reason, JSON.stringify(got))
}

// ── A backend set from elsewhere ───────────────────────────────────────────

let asked = ''
setInvoiceLinkBackend({ read: async (s) => ((asked = s), { ok: true, page: { ...PAGE, rate: 1 } as ParentInvoicePage }) })
const swapped = await readInvoicePage(SECRET)
check('a set backend is used, and held to the contract', asked === SECRET && swapped.ok && !('rate' in swapped.page))
setInvoiceLinkBackend({ read: async () => ({ ok: true, page: { firmName: 'A' } as ParentInvoicePage }) })
const wrong = await readInvoicePage(SECRET)
check('a set backend’s page off the contract is “failed”', !wrong.ok && wrong.reason === 'failed')
setInvoiceLinkBackend({
  read: async () => {
    throw new Error('boom')
  },
})
const threw = await readInvoicePage(SECRET)
check('a backend that throws is “failed”', !threw.ok && threw.reason === 'failed')
asked = ''
setInvoiceLinkBackend({ read: async (s) => ((asked = s), { ok: false, reason: 'not_found' }) })
await readInvoicePage('nope')
check('a set backend is not asked for a malformed secret', asked === '')
setInvoiceLinkBackend(httpInvoiceLinkBackend)

// ── The sources ────────────────────────────────────────────────────────────

const codeOf = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l))
    .join('\n')
const page = codeOf('src/screens/InvoicePage.tsx')
const client = codeOf('src/services/invoiceLink.ts')

for (const [name, code] of [
  ['the page', page],
  ['the client', client],
] as const) {
  check(`${name} writes nothing to the console`, !/\bconsole\./.test(code))
  check(`${name} writes nothing to storage or a cookie`, !/localStorage|sessionStorage|indexedDB|document\.cookie|caches\./.test(code))
  check(`${name} sends no error report`, !/reportError|captureException|sendBeacon|navigator\.sendBeacon/.test(code))
  check(`${name} puts no secret in a path or a query`, !/[`'"/]\$\{secret\}|\?secret=|secret=\$\{|\/invoice\/\$\{|\+\s*secret\b|URLSearchParams/.test(code))
  check(`${name} reads no note and no rate`, !/\.note\b|\bnote:|\.notes?\b|\brate\w*\b|\.rates?\b/i.test(code))
}
check('the paper names the student by first name only', page.includes('studentName={studentFirstName}') && !/invoice\.studentName|lastName/.test(page))
check('the page reads the secret from the fragment', /invoiceSecretOf\(/.test(page) && /\.hash\b/.test(page))
check('the page takes the fragment out of the address and its history entry', /navigate\(\s*'\/invoice'\s*,\s*\{\s*replace:\s*true\s*\}\s*\)/.test(page))
check('the page tells what it loads nothing about where the visitor came from', page.includes("meta.content = 'no-referrer'"))
check('the page reads through the client', /readInvoicePage\(/.test(page) && !/\bfetch\(/.test(page))
check('the page starts nothing that needs a sign-in', !/useStore|useData|useBilling|supabase|startSession|openStudentLink/.test(page))
check('the page keeps the approved design’s words', ['Recent time', 'Invoice', 'Questions about this page go to', '’s hours', 'left of ', ' used since ', 'Print'].every((w) => page.includes(w)))
check('the page keeps the approved design’s classes', ['min-h-dvh bg-canvas px-4 py-10', 'mx-auto flex max-w-[560px] flex-col gap-6', 'page p-6 sm:p-8', 'text-numeral', 'mt-3 h-1 overflow-hidden rounded-full bg-track', 'h-1 bg-accent', 'text-section mt-10 border-b border-line pb-3', 'flex min-h-12 items-center gap-4 border-b border-line', 'text-caption nums w-[64px] text-muted', 'text-caption mt-6 text-muted', 'flex justify-center opacity-60', '<Logo width={96} />'].every((c) => page.includes(c)))
check('the page works out no money or hours itself', !/\/\s*100\b|toLocaleString|toFixed/.test(page) && ['money(', 'hours(', 'shortDay(', 'clock('].some((f) => page.includes(f)))
check('the hours’ colour comes from the answer: bad when over, warn when low', /left < 0 \? 'text-bad' : plan\?\.low \? 'text-warn' : undefined/.test(page) && !/<=\s*180/.test(page))
check('a retainer’s hours read “this month”, from the answer’s perMonth', /\{plan\.perMonth && ' this month'\}/.test(page))
check('the paper is given what was paid, so a part-paid invoice shows the total, what was paid and what is due', page.includes('paidCents={invoice.paidCents}'))
check('the contract’s paidCents is optional whole cents, nothing else new', ParentInvoicePage.safeParse({ ...PAGE, invoice: { ...PAGE.invoice, paid: false, paidCents: 20000 } }).success && ParentInvoicePage.safeParse(PAGE).success && !ParentInvoicePage.safeParse({ ...PAGE, invoice: { ...PAGE.invoice, paidCents: 200.5 } }).success && !ParentInvoicePage.safeParse({ ...PAGE, invoice: { ...PAGE.invoice, paidCents: -1 } }).success)
check('no prototype data ships', !/INV-0037|Kevin|Lindqvist|3\.25 h|83\.75%|billing@alderandvine/.test(page))

console.log(`\n${count - failed}/${count} passed`)
if (failed) process.exit(1)
