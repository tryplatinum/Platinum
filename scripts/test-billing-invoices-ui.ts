// Offline checks for the Billing place's Invoices tab and the invoice paper:
// the numerals, which invoices each chip lists and in what order, what may be
// done with an invoice at each status, the invoice email in each language, the
// typed lines of a draft, and that the tab keeps the approved design's words
// and widths and sends nothing itself. No network, no database, no model.
//
//   node --import tsx scripts/test-billing-invoices-ui.ts

import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_SETTINGS, INVOICE_STATUSES, type BillingContext, type Invoice, type InvoiceStatus, type StudentPlan, type TimeEntry } from '../shared/billing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const TAB = 'src/screens/counselor/billing/InvoicesTab.tsx'
const PAPER = 'src/screens/counselor/billing/InvoicePaper.tsx'
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const tab = read(TAB)
const paper = read(PAPER)
const css = read('src/index.css')
// Code only: comments may name what they are not.
const codeOf = (source: string) =>
  source
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*\*|\*|\{\/\*)/.test(l))
    .join('\n')
const code = codeOf(tab)
const paperCode = codeOf(paper)

// ── The approved design's words and widths ─────────────────────────────────

for (const words of ['Outstanding', 'Overdue', 'Unbilled hours', 'Paid since Aug', 'Ready to invoice', 'Worked out from confirmed hours and each plan’s dates. A draft goes nowhere until you approve it.', 'Draft invoice', 'Drafts', 'Sending goes through Approve like every message: 10 seconds to undo, then by email to', 'from your Gmail, with a private link to this page.', 'A sent invoice cannot be edited, only voided and reissued.', 'Approve and send', 'Record payment', 'recorded as paid.', 'Edit', 'Void', ' past due.', ' A reminder is drafted in your Inbox, waiting for Approve.'])
  check(`the tab's copy is there: “${words}”`, tab.includes(words))
for (const cls of ['<div className="flex flex-col gap-12">', 'grid grid-cols-2 border-y border-line sm:grid-cols-4', 'text-row nums shrink-0', 'text-caption nums w-[84px] shrink-0 text-muted', 'text-caption w-[120px] shrink-0 text-muted', 'w-[96px] shrink-0', 'text-row nums w-[88px] shrink-0 text-right', 'hover:bg-surface-2', 'text-caption mt-3 text-muted', 'text-caption mt-3 text-bad', 'variant="danger"', '<SendLabel>Approve and send</SendLabel>', 'wide'])
  check(`the tab's class is there: ${cls}`, tab.includes(cls))
for (const cls of ['text-letter font-semibold text-heading', 'text-caption nums shrink-0 whitespace-nowrap text-muted', 'text-letter mt-4', 'text-caption mt-1 text-muted', 'mt-6 w-full', 'border-b border-paper-edge', 'text-letter py-2 pr-4', 'text-caption block text-muted', 'text-letter py-2 text-right align-top', 'text-letter py-3 font-semibold text-heading', 'text-letter py-3 text-right font-semibold text-heading', 'text-caption mt-2 text-muted', 'text-caption mt-4 text-muted'])
  check(`the paper's class is there: ${cls}`, paper.includes(cls))
check('the paper says “For <payer>, for <student>”', paper.includes('For {payerName}, for {studentName}'))
check('Print, with the printer icon', /<Printer \{\.\.\.ICON\} \/>\s+Print\n/.test(tab))
check('a draft reads “Draft” where a number would be, on the paper and in the list', paper.includes("{number ?? 'Draft'}") && tab.includes("{i.number ?? 'Draft'}"))

// ── What it must not do ────────────────────────────────────────────────────

check('money is not formatted by hand', ![code, paperCode].some((c) => /\/\s*100\b/.test(c) || c.includes('toLocaleString') || /`\$\$\{/.test(c)))
check('the sums come from shared/billing.ts', ['dueNow(', 'invoiceTotal(', 'invoiceOwed(', 'amount(', 'money('].every((f) => code.includes(f)))
check('the paper reads no store and no service', !/useStore|useData|useBilling|services\//.test(paperCode))
check('nothing from a ./data prototype module, no ProtoBar, no draftSophia, no literal “u”', ![tab, paper].some((s) => /from ['"]\.\/data['"]/.test(s) || s.includes('ProtoBar') || s.includes('draftSophia') || /['"]u['"]/.test(s)))
check('nothing here calls a transport, the dispatcher or a model', !/transport|runDispatch|\/api\/dispatch|\/api\/ai|anthropic/i.test(code))
check('the email goes only through billing.approveInvoice (no queue_message, no queueMessage)', code.includes('billing.approveInvoice(') && !/queue_message|queueMessage\(/.test(code))
check('the browser makes no secret: the email carries the {{invoice_link}} placeholder, which the dispatcher fills as it sends', code.includes('link: INVOICE_LINK_PLACEHOLDER') && /billing\.approveInvoice\(invoice\.id, message,/.test(code) && !/newInvoiceSecret|getRandomValues|\/invoice#/.test(code))
check('Undo is the product’s countdown (notifyQueued), Undo cancels through the store', code.includes('notifyQueued([') && !code.includes('cancel_message'))
check('the secret is never logged', !/console\.|log\(/.test(code))
check('Print is window.print(), no PDF library', code.includes('window.print()') && !/pdf/i.test(code))
check('the print copy is the paper, in a [data-print-invoice] at the end of the body', code.includes('createPortal(') && code.includes('data-print-invoice') && code.includes('document.body'))
{
  const block = css.slice(css.indexOf('Printing an invoice'))
  check('index.css: one print block, hiding everything but the paper', css.includes('Printing an invoice') && block.includes('@media print') && block.includes('body:has(> [data-print-invoice]) > :not([data-print-invoice])') && /\[data-print-invoice\]\s*\{\s*display: none;/.test(block))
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
const ui = (await vite.ssrLoadModule(`/${TAB}`)) as typeof import('../src/screens/counselor/billing/InvoicesTab')
const { statusLook, STATUS_TONE } = (await vite.ssrLoadModule('/src/screens/counselor/billing/parts.tsx')) as typeof import('../src/screens/counselor/billing/parts')
const { paperDates, partPaid, InvoicePaper } = (await vite.ssrLoadModule(`/${PAPER}`)) as typeof import('../src/screens/counselor/billing/InvoicePaper')
await vite.close()

const at = '2026-12-01T00:00:00Z'
let n = 0
const entry = (extra: Partial<TimeEntry>): TimeEntry => ({ id: `e${++n}`, studentId: 's1', counselorId: 'me', serviceId: 'meeting', date: '2026-11-10', minutes: 60, note: 'kept inside the firm', source: 'meeting', state: 'confirmed', billable: true, flags: [], createdAt: at, updatedAt: at, ...extra })
const invoice = (extra: Partial<Invoice>): Invoice => ({ id: `i${++n}`, studentId: 's1', payerName: 'A parent', about: 'November hours', status: 'sent', lines: [{ label: 'Line', cents: 60000 }], payments: [], createdAt: at, updatedAt: at, ...extra })
const hourly: StudentPlan = { id: 'p1', studentId: 's1', kind: 'hourly', name: 'Hourly', periodStart: '2026-09-01', active: true, rateCents: 18500 }
const fixed: StudentPlan = { id: 'p2', studentId: 's2', kind: 'fixed', name: 'Comprehensive', periodStart: '2026-02-01', active: true, priceCents: 600000 }
function ctx(entries: TimeEntry[], invoices: Invoice[], today = '2026-12-06'): BillingContext {
  return { today, settings: DEFAULT_SETTINGS, services: [], entries, plans: [hourly, fixed], rates: { byCounselor: {}, byService: {} }, invoices }
}

// The numerals.
{
  const invoices = [
    invoice({ status: 'sent', lines: [{ label: 'a', cents: 60000 }] }),
    invoice({ status: 'overdue', lines: [{ label: 'a', cents: 40000 }] }),
    invoice({ status: 'part_paid', lines: [{ label: 'a', cents: 30000 }], payments: [{ id: 'y1', cents: 10000, paidOn: '2026-11-20', method: 'zelle' }] }),
    invoice({ status: 'draft', lines: [{ label: 'a', cents: 99900 }] }),
    invoice({ status: 'sending', lines: [{ label: 'a', cents: 12300 }] }),
    invoice({ status: 'paid', lines: [{ label: 'a', cents: 195000 }], payments: [{ id: 'y2', cents: 195000, paidOn: '2026-10-13', method: 'zelle' }] }),
    invoice({ status: 'paid', lines: [{ label: 'a', cents: 350000 }], payments: [{ id: 'y3', cents: 350000, paidOn: '2026-02-09', method: 'check' }] }),
    invoice({ status: 'void', lines: [{ label: 'a', cents: 50000 }], payments: [{ id: 'y4', cents: 5000, paidOn: '2026-11-01', method: 'cash' }] }),
  ]
  const entries = [entry({ minutes: 60 }), entry({ minutes: 90 }), entry({ minutes: 60, state: 'invoiced' }), entry({ minutes: 60, billable: false }), entry({ minutes: 60, state: 'to_confirm' }), entry({ studentId: 's2', minutes: 600 })]
  const got = ui.invoiceNumerals(ctx(entries, invoices))
  check('outstanding: what is owed on sent, part paid and overdue invoices (not drafts, not sending)', got.outstanding === 60000 + 40000 + 20000, String(got.outstanding))
  check('overdue: what is owed on overdue invoices', got.overdue === 40000, String(got.overdue))
  check('unbilled hours: confirmed, billable entries of hourly plans, at their rate', got.unbilled === 18500 + 27750, String(got.unbilled))
  check('paid since Aug: payments from August 1 of this school year, not on a void invoice', got.paid === 10000 + 195000, String(got.paid))
  check('the school year starts on August 1', ui.schoolYearStart('2026-12-06') === '2026-08-01' && ui.schoolYearStart('2027-03-01') === '2026-08-01' && ui.schoolYearStart('2026-08-01') === '2026-08-01')
}

// The list under each chip, and its order.
{
  const all = INVOICE_STATUSES.map((status, k) => invoice({ id: `x-${status}`, status, number: status === 'draft' ? undefined : `INV-00${30 + k}` }))
  const ids = (filter: Parameters<typeof ui.invoiceList>[1]) => ui.invoiceList(all, filter).map((i) => i.status)
  check('All lists every invoice, void too', ids('all').length === INVOICE_STATUSES.length)
  check('Drafts lists drafts', JSON.stringify(ids('draft')) === '["draft"]')
  check('Sent lists sending, not sent, sent and part paid', JSON.stringify([...ids('sent')].sort()) === JSON.stringify(['failed', 'part_paid', 'sending', 'sent']), ids('sent').join())
  check('Overdue and Paid list their own', JSON.stringify(ids('overdue')) === '["overdue"]' && JSON.stringify(ids('paid')) === '["paid"]')
  const order = ui.invoiceList([invoice({ number: 'INV-0009' }), invoice({ number: 'INV-0041' }), invoice({ status: 'draft', createdAt: '2026-12-02T00:00:00Z' }), invoice({ number: 'INV-0100' }), invoice({ status: 'draft', number: 'INV-0042', createdAt: '2026-12-03T00:00:00Z' })], 'all')
  check('drafts first, then by number, highest first', order.map((i) => i.number ?? 'draft').join() === 'INV-0042,draft,INV-0100,INV-0041,INV-0009', order.map((i) => i.number ?? 'draft').join())
}

// What may be done at each status.
{
  const can = (status: InvoiceStatus, extra: Partial<Invoice> = {}) => ui.invoiceActions(invoice({ status, ...extra }))
  check('a draft: edit, delete, approve; no void, no payment', can('draft').edit && can('draft').remove && can('draft').approve && !can('draft').void && !can('draft').pay)
  check('a draft that holds a payment: neither edited nor deleted', !can('draft', { payments: [{ id: 'y', cents: 1, paidOn: '2026-12-01', method: 'cash' }] }).edit && !can('draft', { payments: [{ id: 'y', cents: 1, paidOn: '2026-12-01', method: 'cash' }] }).remove)
  check('sending: void, but no payment and no edit', can('sending').void && !can('sending').pay && !can('sending').edit)
  check('not sent: void or a payment, never edited', can('failed').void && can('failed').pay && !can('failed').edit && !can('failed').remove && !can('failed').approve)
  for (const s of ['sent', 'overdue'] as const) check(`${s}: void and a payment, no edit`, can(s).void && can(s).pay && !can(s).edit && !can(s).approve)
  const onePayment = { payments: [{ id: 'y', cents: 100, paidOn: '2026-12-01', method: 'cash' as const }] }
  check('part paid: a payment, but no void and no edit', !can('part_paid', onePayment).void && can('part_paid', onePayment).pay && !can('part_paid', onePayment).edit)
  check('no "Void" once any payment is recorded, whatever the status', ['failed', 'sent', 'overdue', 'part_paid', 'paid'].every((s) => !can(s as InvoiceStatus, onePayment).void))
  check('paid and void: nothing but print', ['paid', 'void'].every((s) => Object.values(can(s as InvoiceStatus)).every((v) => !v)))
  check('the link can be turned off while it is on, never on a draft or a void invoice', can('sent', { linkRevoked: false }).revoke && !can('sent', { linkRevoked: true }).revoke && !can('sent').revoke && !can('draft', { linkRevoked: false }).revoke && !can('void', { linkRevoked: false }).revoke)
  check('overdue line with the reminder waiting, word for word', ui.overdueLine(13, true) === '13 days past due. A reminder is drafted in your Inbox, waiting for Approve.')
  check('overdue line once the reminder is approved or skipped, or there is none', ui.overdueLine(13, false) === '13 days past due.' && ui.overdueLine(1, false) === '1 day past due.')
  check('the tab asks the Inbox’s own drafts for this invoice’s note', code.includes('billingNoteDrafts(data)') && code.includes('overdueKey(invoice.id)'))
  check('no cast on the outbox kind', !code.includes('as unknown as'))
  check('days past due', ui.daysPast('2026-11-15', '2026-12-06') === 21 && ui.daysPast('2026-12-15', '2026-12-06') < 0)
}

// The invoice email.
{
  const link = 'https://app.example/invoice#pRv1Wq8sTn3yXc6Lb0Hd2Kf5Gj9Mz4Ae7Uo_Ni-YtSw'
  const facts = { student: { firstName: 'Kevin', localName: '张凯文' }, firmName: 'Alder & Vine College Counseling', totalCents: 380000, dueOn: '2026-12-15', link, signedBy: 'Sarah Lindqvist' }
  const en = ui.invoiceEmail('en', { ...facts, payer: { name: 'Elena Martinez', relationship: 'Mother' } })
  check('en: greets by first name, names the number placeholder, the amount, the due date and the link, signed', en.startsWith('Hello Elena,') && en.includes('invoice {number} from Alder & Vine College Counseling for Kevin’s counseling: $3,800, due Dec 15.') && en.includes(link) && en.endsWith('Sarah Lindqvist'), en)
  const hans = ui.invoiceEmail('zh-Hans', { ...facts, payer: { name: 'Zhang Wei', localName: '张伟', relationship: 'Father' } })
  check('zh-Hans: 张先生您好, the child’s Chinese name, the amount, 12月15日, the link', hans.startsWith('张先生您好，') && hans.includes('Alder & Vine College Counseling 为凯文开出的账单 {number} 已经准备好了，金额 $3,800，请在12月15日前付款。') && hans.includes(`账单和付款方式请见：${link}`), hans)
  const hant = ui.invoiceEmail('zh-Hant', { ...facts, student: { firstName: 'Emily', localName: '陳以琳' }, payer: { name: 'Chen Chih-hao', localName: '陳志豪', relationship: 'Father' } })
  check('zh-Hant: 陳先生您好, traditional characters throughout', hant.startsWith('陳先生您好，') && hant.includes('Alder & Vine College Counseling 為以琳開立的帳單 {number} 已經準備好了，金額 $3,800，請於12月15日前付款。') && hant.includes(`帳單與付款方式請見：${link}`) && !/[为账单开请见]/.test(hant), hant)
  const plain = ui.invoiceEmail('zh-Hans', { ...facts, student: { firstName: 'Kevin' }, payer: { name: 'Pat Lee', relationship: 'Guardian' } })
  check('zh-Hans with no Chinese name: 您好 alone, the English first name', plain.startsWith('您好，') && plain.includes('为 Kevin 开出的账单'), plain)
  check('every language carries the placeholder once and no entry note', [en, hans, hant].every((t) => t.split('{number}').length === 2 && !t.includes('kept inside the firm')))
}

// A draft's typed lines.
{
  const rows = [ui.rowOf({ id: 'l1', label: 'Meeting, Nov 10', detail: '1.0 h at $185', cents: 18500, entryId: 'e1' }, 0), { key: 'n1', label: '  Travel  ', detail: '', amount: '42.50' }]
  const lines = ui.readLines(rows)
  check('typed lines are read back as whole cents, keeping each line’s entry', JSON.stringify(lines) === JSON.stringify([{ id: 'l1', label: 'Meeting, Nov 10', detail: '1.0 h at $185', cents: 18500, entryId: 'e1' }, { label: 'Travel', cents: 4250 }]), JSON.stringify(lines))
  check('a line with no words, or an amount that is not dollars, cannot be saved', ui.readLines([{ ...rows[1], label: ' ' }]) === undefined && ui.readLines([{ ...rows[1], amount: '4.555' }]) === undefined && ui.readLines([{ ...rows[1], amount: 'abc' }]) === undefined)
  check('no lines at all cannot be saved', ui.readLines([]) === undefined)
}

// The paper.
{
  const props = ui.paperOf(invoice({ number: 'INV-0041', issuedOn: '2026-12-01', dueOn: '2026-12-15', status: 'part_paid', lines: [{ label: 'a', detail: 'b', cents: 100, entryId: 'e9' }, { label: 'c', cents: 250 }] }), { firmName: 'F', studentName: 'Kevin Zhang', payText: 'Pay by check.' })
  check('the paper is plain data: no entry ids, the total from the lines, “Due” until paid', props.totalCents === 350 && !JSON.stringify(props).includes('e9') && props.paid === false && props.number === 'INV-0041' && props.payText === 'Pay by check.')
  check('a paid invoice’s paper reads “Paid”', ui.paperOf(invoice({ status: 'paid' }), { firmName: 'F', studentName: 'S', payText: '' }).paid)
  check('the paper’s dates', paperDates('2026-12-01', '2026-12-15') === 'Issued Dec 1 · due Dec 15' && paperDates(undefined, '2026-12-15') === 'Due Dec 15' && paperDates(undefined, undefined) === '')
  check('a draft’s line when it is made', ui.draftMadeLine({ entryIds: ['a', 'b', 'c'] }) === 'Draft made. Those 3 entries are locked to it.' && ui.draftMadeLine({ entryIds: [] }) === 'Draft made.')
}

// A part-paid invoice's paper: the total, what was paid, and what is still due. Unpaid or paid in full, as before.
{
  const pay = (cents: number) => ({ id: `p${cents}`, cents, paidOn: '2026-12-02', method: 'zelle' as const })
  const lines = [{ label: 'Monthly retainer, December', detail: '4 hours included', cents: 60000 }]
  const part = ui.paperOf(invoice({ number: 'INV-0040', status: 'part_paid', lines, payments: [pay(20000)] }), { firmName: 'F', studentName: 'S', payText: '' })
  check('paperOf passes what was paid', part.paidCents === 20000 && part.totalCents === 60000 && !part.paid)
  check('part paid: the paper adds its rows; unpaid, paid in full, or nothing paid: it does not', partPaid(part) && !partPaid({ ...part, paidCents: 0 }) && !partPaid({ ...part, paidCents: undefined }) && !partPaid({ ...part, paid: true, paidCents: 60000 }) && !partPaid({ ...part, paidCents: 60000 }))
  const rows = (props: Parameters<typeof InvoicePaper>[0]) =>
    [...renderToStaticMarkup(createElement(InvoicePaper, props)).matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
  const partRows = rows(part)
  check('part paid: the last rows read Total $600, Paid $200, Due $400', JSON.stringify(partRows.slice(-3)) === JSON.stringify(['Total $600', 'Paid $200', 'Due $400']), JSON.stringify(partRows))
  check('part paid: Total and Paid in the lines’ row classes, Due in the last row’s', /<tr class="border-b border-paper-edge"><td class="text-letter py-2 pr-4">Total<\/td><td class="text-letter py-2 text-right align-top">\$600<\/td><\/tr><tr class="border-b border-paper-edge"><td class="text-letter py-2 pr-4">Paid<\/td>/.test(renderToStaticMarkup(createElement(InvoicePaper, part))) && /<tr><td class="text-letter py-3 font-semibold text-heading">Due<\/td><td class="text-letter py-3 text-right font-semibold text-heading">\$400<\/td><\/tr>/.test(renderToStaticMarkup(createElement(InvoicePaper, part))))
  const unpaid = rows(ui.paperOf(invoice({ status: 'sent', lines }), { firmName: 'F', studentName: 'S', payText: '' }))
  check('unpaid: exactly as before, the lines then Due $600', JSON.stringify(unpaid) === JSON.stringify(['Monthly retainer, December 4 hours included $600', 'Due $600']), JSON.stringify(unpaid))
  const full = rows(ui.paperOf(invoice({ status: 'paid', lines, payments: [pay(20000), pay(40000)] }), { firmName: 'F', studentName: 'S', payText: '' }))
  check('paid in full: exactly as before, the lines then Paid $600', JSON.stringify(full) === JSON.stringify(['Monthly retainer, December 4 hours included $600', 'Paid $600']), JSON.stringify(full))
  const voidPaper = ui.paperOf(invoice({ status: 'void', lines }), { firmName: 'F', studentName: 'S', payText: '' })
  const voidMarkup = renderToStaticMarkup(createElement(InvoicePaper, voidPaper))
  check('a void invoice’s paper ends “Void $600”, never “Due”, in the last row’s classes', JSON.stringify(rows(voidPaper).slice(-1)) === JSON.stringify(['Void $600']) && voidMarkup.includes('<tr><td class="text-letter py-3 font-semibold text-heading">Void</td><td class="text-letter py-3 text-right font-semibold text-heading">$600</td></tr>'), JSON.stringify(rows(voidPaper)))
}

// Under 640px a "Ready to invoice" row wraps so the student's name is whole; at 1440px it is the design's ROW.
check('Ready to invoice wraps under 640px only', code.includes("className={cx(ROW, 'max-sm:flex-wrap')}") && code.includes('<div className="min-w-0 flex-1 max-sm:basis-[220px]">\n                  <Who studentId={item.studentId} sub={item.sub} />'))
check('the due date in edit mode has its name, “Due”', /<Field label="Due"[^>]*>\s*<input type="date"[^\n]*aria-label="Due" \/>/.test(code))

// One source for a status's tone and label: the Invoices list and a student's Billing tab both read parts.tsx.
{
  const studentTab = codeOf(read('src/screens/counselor/student/BillingTab.tsx'))
  check('the Invoices list colours and names a status with the shared statusLook', code.includes('<StateDot tone={statusLook(i.status).tone}>{statusLook(i.status).label}</StateDot>') && !/STATUS_TONE\s*[:=]/.test(code))
  check('a student’s Billing tab keeps no tone of its own', studentTab.includes('statusLook(') && !/invoiceTone|STATUS_TONE/.test(studentTab))
  check('the shared tones: Part paid warn, Not sent bad, Overdue bad, Draft accent, Paid good', statusLook('part_paid').tone === 'warn' && statusLook('part_paid').label === 'Part paid' && statusLook('failed').tone === 'bad' && statusLook('failed').label === 'Not sent' && STATUS_TONE.overdue === 'bad' && STATUS_TONE.draft === 'accent' && STATUS_TONE.paid === 'good')
}

console.log(failed === 0 ? `\nAll ${count} billing invoices checks passed.` : `\n${failed} of ${count} billing invoices checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
