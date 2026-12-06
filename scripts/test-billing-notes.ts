// The two notes Billing drafts for an owner, offline: no keys, no network.
//
//   * each template in English, Simplified and Traditional Chinese;
//   * when each note is due (a package at or under the low level, or used up;
//     an invoice overdue and owing), once per plan period and once per
//     invoice, never for a counselor;
//   * as Inbox drafts: kind billing_note, to the payer, by email when they have
//     an address, never sent by the reminders switch, gone once queued or
//     skipped, back when undone;
//   * the outbox knows the two kinds (contract, subjects, labels), and the
//     assistant's tools leave both out;
//   * the preview's sample firm shows both notes.
//
//   node --import tsx scripts/test-billing-notes.ts      (part of npm run test:notes)

import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS, type BillingOverview, type Invoice, type StudentPlan, type TimeEntry } from '../shared/billing'
import { emailSubject } from '../shared/emailSubject'
import { BILLING_KINDS, QUEUE_KINDS, QUEUE_LANGUAGES, validateQueuePayload } from '../shared/outbox'
import { ROW_CONTRACTS } from '../shared/rowContracts'
import { previewBillingBackend } from '../preview.billing'
import { buildSeed } from '../src/data/seed'
import { kindPhrase } from '../src/lib/activityLine'
import { billingNoteDrafts, billingNotesDue, lowHoursNote, lowKey, overdueKey, overdueNote, type BillingNoteDue } from '../src/lib/billingNotes'
import { KIND_LABEL } from '../src/lib/conversations'
import { todayISO } from '../src/lib/dates'
import { reminderApprovals } from '../src/lib/derive'
import { automaticReminders, reminderQueue, skippedReminders } from '../src/lib/reminders'
import type { AppData, OutboxMessage, Parent, Student } from '../src/types'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail?: unknown): void {
  count++
  if (!pass) failed++
  if (!pass || process.env.VERBOSE) console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}
const HAN = /[一-鿿]/

// ── The templates ───────────────────────────────────────────────────────────

const mom: Parent = { id: 'p1', name: 'Huang Mei', localName: '黄美', relationship: 'Mother', language: 'zh-Hans', channel: 'wechat', email: 'huang.mei@family.example', isPrimary: true }
const dad: Parent = { id: 'p2', name: 'Lin Chih-wei', localName: '林志偉', relationship: 'Father', language: 'zh-Hant', channel: 'line', isPrimary: false }
const ann: Parent = { id: 'p3', name: 'Ann Brook', relationship: 'Mother', language: 'en', channel: 'text', phone: '+15550100', isPrimary: false }
const student = { id: 's1', firstName: 'Kai', lastName: 'Lin', localName: '林凯' } as Student

{
  const en = lowHoursNote('en', ann, student, { leftMinutes: 150, includedMinutes: 600 })
  check('low hours, English: hours left of the package, and how to renew', en === 'Hello Ann, a quick note: Kai has 2.5 hours left of the 10 hours in the package. If you’d like to renew, just reply and I’ll set it up.', en)
  const used = lowHoursNote('en', ann, student, { leftMinutes: -30, includedMinutes: 600 })
  check('…used up, English', used === 'Hello Ann, a quick note: Kai has used all 10 hours in the package. If you’d like to renew, just reply and I’ll set it up.', used)
  check('…under an hour, in minutes', lowHoursNote('en', ann, student, { leftMinutes: 45, includedMinutes: 600 }).includes('Kai has 45 minutes left'))
  const hans = lowHoursNote('zh-Hans', mom, student, { leftMinutes: 195, includedMinutes: 1200 })
  check('low hours, Simplified: greeted by family name, the child’s Chinese name, hours left', hans === '黄女士您好，跟您说一下：凯的咨询课时（共20小时）还剩3.25小时。如需续购，直接回复我就好，我来安排。', hans)
  const hant = lowHoursNote('zh-Hant', dad, student, { leftMinutes: 0, includedMinutes: 600 })
  check('…used up, Traditional', hant === '林先生您好，跟您說一聲：凯的諮詢時數（共10小時）已經用完了。如需續購，直接回覆我就好，我來安排。', hant)
  check('…Traditional and Simplified are each their own script', !/[还续复说经]/.test(hant) && !/[還續覆說經]/.test(hans))
  check('…no money in a low-hours note, in any language', [en, used, hans, hant].every((t) => !/\$|¥|元|cents/.test(t)))

  const facts = { invoiceNumber: 'INV-0038', owedCents: 40000, dueOn: '2026-11-15' }
  const oe = overdueNote('en', ann, facts)
  check('overdue, English: the number, the amount owed and the due day', oe.startsWith('Hello Ann, a reminder that invoice INV-0038 ($400) was due Nov 15') && oe.endsWith('If you have a question, just reply.'), oe)
  const os = overdueNote('zh-Hans', mom, facts)
  check('overdue, Simplified: 账单, never 发票', os === '黄女士您好，提醒您：账单INV-0038（$400）已于11月15日到期。如果您已经付款，谢谢，请忽略这条消息；如有疑问，直接回复我就好。', os)
  const ot = overdueNote('zh-Hant', dad, { ...facts, owedCents: 16050 })
  check('overdue, Traditional: 帳單, cents shown', ot === '林先生您好，提醒您：帳單INV-0038（$160.50）已於11月15日到期。如果您已經付款，謝謝，請忽略這則訊息；如有疑問，直接回覆我就好。', ot)
  const noLocal = overdueNote('zh-Hans', { ...mom, localName: undefined }, facts)
  check('a parent with no Chinese name is greeted with 您好 alone', noLocal.startsWith('您好，提醒您'))
  check('the Chinese notes are in Chinese', [hans, hant, os, ot].every((t) => HAN.test(t) && !/package|invoice|hours/i.test(t)))
}

// ── When a note is due ──────────────────────────────────────────────────────

const TODAY = '2026-12-06'
const at = '2026-11-01T00:00:00.000Z'
const entry = (id: string, studentId: string, minutes: number, state: TimeEntry['state'] = 'confirmed', date = '2026-11-20'): TimeEntry => ({ id, studentId, counselorId: 'u', serviceId: 'svc', date, minutes, note: '', source: 'manual', state, billable: true, flags: [], createdAt: at, updatedAt: at })
const plan = (id: string, studentId: string, over: Partial<StudentPlan> = {}): StudentPlan => ({ id, studentId, kind: 'hours_package', name: '10-hour package', includedMinutes: 600, periodStart: '2026-09-01', payerParentId: 'p3', active: true, ...over })
const invoice = (id: string, over: Partial<Invoice> = {}): Invoice => ({ id, number: 'INV-0038', studentId: 's1', planId: 'h', payerParentId: 'p3', payerName: 'Ann Brook', about: 'October hours', issuedOn: '2026-11-01', dueOn: '2026-11-15', status: 'overdue', lines: [{ label: 'Meeting, Oct 22', cents: 16000 }, { label: 'Essay review, Oct 26', cents: 24000 }], payments: [{ id: 'pay', cents: 10000, paidOn: '2026-11-20', method: 'zelle' }], createdAt: at, updatedAt: at, ...over })
const overview = (over: Partial<BillingOverview> = {}): BillingOverview => ({
  role: 'owner',
  amounts: true,
  today: TODAY,
  settings: { ...DEFAULT_SETTINGS },
  services: [],
  entries: [entry('a', 's1', 450), entry('b', 's2', 300), entry('c', 's3', 630), entry('d', 's4', 450, 'to_confirm'), entry('e', 's5', 500)],
  plans: [
    plan('low', 's1'),
    plan('fine', 's2'),
    plan('over', 's3'),
    plan('pending', 's4'),
    plan('nopayer', 's5', { payerParentId: undefined }),
    plan('old', 's1', { active: false }),
    plan('ret', 's6', { kind: 'retainer', includedMinutes: 60 }),
  ],
  invoices: [invoice('i1'), invoice('i2', { status: 'sent', dueOn: '2026-12-20' }), invoice('i3', { status: 'paid', payments: [{ id: 'x', cents: 40000, paidOn: '2026-11-20', method: 'check' }] }), invoice('i4', { payerParentId: undefined })],
  ...over,
})

{
  const due = billingNotesDue(overview())
  const keys = due.map((d) => d.key)
  check('a package at or under the low level (150 minutes left, level 3 hours) is due', keys.includes(lowKey('low', '2026-09-01')))
  check('…one above it (300 left) is not', !keys.some((k) => k.includes(':fine:')))
  check('…one used up (30 minutes over) is due', keys.includes(lowKey('over', '2026-09-01')) && due.find((d) => d.key.includes(':over:'))?.kind === 'low_hours')
  check('…minutes still to confirm do not count', !keys.some((k) => k.includes(':pending:')))
  check('…nor a plan with no payer, an inactive plan or a retainer', !keys.some((k) => /:nopayer:|:old:|:ret:/.test(k)))
  check('the low level is the firm’s: at "2 hours" the 150-minute package is not due', !billingNotesDue(overview({ settings: { ...DEFAULT_SETTINGS, lowLevel: '2h' } })).some((d) => d.key === lowKey('low', '2026-09-01')))
  check('an overdue invoice that still owes is due, with what is still owed', same(due.filter((d) => d.kind === 'overdue'), [{ kind: 'overdue', key: overdueKey('i1'), studentId: 's1', payerParentId: 'p3', invoiceNumber: 'INV-0038', owedCents: 30000, dueOn: '2026-11-15' }]))
  check('…not one that is only sent, paid, or has no payer', !keys.includes(overdueKey('i2')) && !keys.includes(overdueKey('i3')) && !keys.includes(overdueKey('i4')))
  check('once per period: the key names the plan and the period’s first day', lowKey('low', '2026-09-01') === 'billing:low:low:2026-09-01' && !billingNotesDue(overview({ plans: [plan('low', 's1', { periodStart: '2026-11-01' })] })).some((d) => d.key === lowKey('low', '2026-09-01')))
  check('once per invoice: the key names the invoice', overdueKey('i1') === 'billing:overdue:i1')
  check('never for a counselor, even one who sees prices', billingNotesDue(overview({ role: 'counselor' })).length === 0 && billingNotesDue(overview({ role: 'counselor', amounts: true })).length === 0)
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// ── As drafts in the Inbox ──────────────────────────────────────────────────

const seed = buildSeed()
const today = todayISO()
const kid = seed.students.find((s) => s.parents.length > 0 && !s.archived)!
const payer = kid.parents[0]
const notes: BillingNoteDue[] = [
  { kind: 'low_hours', key: lowKey('plan-x', '2026-09-01'), studentId: kid.id, payerParentId: payer.id, leftMinutes: 120, includedMinutes: 1200 },
  { kind: 'overdue', key: overdueKey('inv-x'), studentId: kid.id, payerParentId: payer.id, invoiceNumber: 'INV-0041', owedCents: 60000, dueOn: '2026-11-15' },
]
const withNotes = (data: AppData, over: Partial<AppData> = {}): AppData => ({ ...data, billingNotes: notes, ...over })
const sent = (key: string, status: OutboxMessage['status']): OutboxMessage => ({ id: `m-${key}-${status}`, studentId: kid.id, toKind: 'parent', toName: payer.name, parentId: payer.id, channel: 'email', language: 'en', kind: 'billing_note', body: 'x', trigger: 'approved', status, sentAt: `${today}T10:00:00.000Z`, sendAfter: `${today}T10:00:10.000Z`, dedupeKey: key })

{
  const drafts = billingNoteDrafts(withNotes(seed), today)
  check('each due note is one draft', drafts.length === 2 && drafts.every((d) => d.ruleId === 'billing' && d.mode === 'needs_approval'))
  const [low, late] = drafts
  check('…kind billing_note, to the payer, keyed by its note', low.message.kind === 'billing_note' && low.message.toKind === 'parent' && low.message.parentId === payer.id && low.message.dedupeKey === notes[0].key && low.key === notes[0].key)
  check('…in the payer’s language, with English kept beside it for another language', low.message.language === payer.language && (payer.language === 'en' ? low.message.bodyEn === undefined : typeof low.message.bodyEn === 'string'))
  check('…by email when the payer has an address, else on their own channel', low.message.channel === (payer.email ? 'email' : payer.channel))
  const noEmail = billingNoteDrafts(withNotes({ ...seed, students: seed.students.map((s) => (s.id === kid.id ? { ...s, parents: s.parents.map((p) => (p.id === payer.id ? { ...p, email: undefined, channel: 'wechat' as const } : p)) } : s)) }), today)
  check('…a payer with no email address gets it on their channel', noEmail[0]?.message.channel === 'wechat')
  check('…the overdue note names the invoice and the amount', late.message.body.includes('INV-0041') && late.message.body.includes('$600') && late.taskTitle === 'INV-0041 past due')
  check('…a draft passes the outbox’s own check', drafts.every((d) => validateQueuePayload({ ...d.message, id: '00000000-0000-4000-8000-000000000001', studentId: '00000000-0000-4000-8000-000000000002', parentId: '00000000-0000-4000-8000-000000000003', trigger: 'approved' }).ok))

  const queue = reminderQueue(withNotes(seed))
  check('the reminder queue carries them', notes.every((n) => queue.some((r) => r.key === n.key)))
  check('…and the reminders switch never sends one', automaticReminders(withNotes({ ...seed, reminderRules: seed.reminderRules.map((r) => ({ ...r, mode: 'automatic' as const })) })).every((r) => r.ruleId !== 'billing'))
  const rows = reminderApprovals(seed, queue.filter((r) => r.ruleId === 'billing'))
  check('…in the Inbox under "Billing", for Approve', rows.length === 2 && rows.every((r) => r.kind === 'reminder' && r.sourceLabel === 'Billing' && r.isSend && r.sourceLine.startsWith('From Billing: ')))
  check('without billing notes on the data (a counselor), there are none', !reminderQueue(seed).some((r) => r.ruleId === 'billing'))

  check('a note queued is not drafted again', !billingNoteDrafts(withNotes(seed, { outbox: [...seed.outbox, sent(notes[0].key, 'queued')] }), today).some((d) => d.key === notes[0].key))
  check('…nor one sent, even long ago', !billingNoteDrafts(withNotes(seed, { outbox: [...seed.outbox, { ...sent(notes[1].key, 'sent'), sentAt: '2025-01-01T00:00:00.000Z' }] }), today).some((d) => d.key === notes[1].key))
  check('…but one undone in its 10 seconds comes back as a draft', billingNoteDrafts(withNotes(seed, { outbox: [...seed.outbox, sent(notes[0].key, 'cancelled')] }), today).some((d) => d.key === notes[0].key))
  check('a message of another kind under a billing note’s key does not hold the note back', billingNoteDrafts(withNotes(seed, { outbox: [...seed.outbox, { ...sent(notes[0].key, 'queued'), kind: 'parent_report' }] }), today).some((d) => d.key === notes[0].key))
  const skip = { id: 'k1', dedupeKey: notes[1].key, skippedAt: `${today}T09:00:00.000Z` }
  const skippedData = withNotes(seed, { reminderSkips: [skip] })
  check('a note skipped is not drafted again', !billingNoteDrafts(skippedData, today).some((d) => d.key === notes[1].key))
  check('…and is not listed among skipped reminders, which name a task and a rule', !skippedReminders(skippedData, today).some((s) => s.skip.id === 'k1'))
  check('a note whose payer is no longer on the student is not drafted', billingNoteDrafts(withNotes(seed, { billingNotes: [{ ...notes[0], payerParentId: 'gone' }] }), today).length === 0)
}

// ── The outbox knows the two kinds ──────────────────────────────────────────

{
  check('the queue contract has both kinds', BILLING_KINDS.every((k) => (QUEUE_KINDS as readonly string[]).includes(k)))
  check('a row of either kind is read, not dropped', BILLING_KINDS.every((k) => ROW_CONTRACTS.outbox.shape.kind.safeParse(k).success))
  const toStudent = validateQueuePayload({ id: '00000000-0000-4000-8000-000000000001', studentId: '00000000-0000-4000-8000-000000000002', toKind: 'student', toName: 'Kai', channel: 'email', language: 'en', kind: 'billing_note', body: 'x' })
  check('a billing message to a student is refused, as queue_message refuses it', !toStudent.ok && toStudent.message === 'A billing message goes to a parent.')
  check('each kind has a plain subject in each language', BILLING_KINDS.every((k) => QUEUE_LANGUAGES.every((l) => emailSubject(k, l) !== emailSubject('no_such_kind', l) && emailSubject(k, l).length <= 40)))
  check('…an invoice is a bill in Chinese, never 发票 or 發票', emailSubject('invoice', 'zh-Hans') === '您的账单' && emailSubject('invoice', 'zh-Hant') === '您的帳單')
  check('the screens call them Invoice and Billing note', KIND_LABEL.invoice === 'Invoice' && KIND_LABEL.billing_note === 'Billing note')
  check('…"an invoice" and "a billing note" in a sentence', kindPhrase({ kind: 'invoice' }) === 'an invoice' && kindPhrase({ kind: 'billing_note' }) === 'a billing note' && kindPhrase({ kind: 'parent_report' }) === 'a parent update')
  const sql = readFileSync(new URL('../supabase/migrations/20261215000022_billing.sql', import.meta.url), 'utf8')
  check('queue_message and the outbox take the same kinds as the contract', QUEUE_KINDS.every((k) => sql.includes(`'${k}'`)) && /outbox_kind_check[\s\S]{0,40}check \(kind in \([^)]*'invoice', 'billing_note'\)\)/.test(sql))
}

// ── The assistant never sees them ───────────────────────────────────────────

{
  process.env.VITE_SUPABASE_URL = 'http://supabase.test'
  process.env.VITE_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
  process.env.ANTHROPIC_API_KEY = 'test-key-never-used'
  for (const name of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VERCEL', 'NODE_ENV']) delete process.env[name]
  const { FAKE_SUPABASE_URL, fakeSupabase } = await import('./fakeSupabase.js')
  const fake = fakeSupabase()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await fake.fetch(input, init)
    if (answer) return answer
    throw new Error('An offline test tried to leave the machine')
  }) as typeof fetch
  for (const method of ['info', 'warn', 'error'] as const) console[method] = () => undefined
  const F = { firm: 'dddddddd-0000-4000-8000-000000000001', owner: 'dddddddd-0000-4000-8000-0000000000a1', student: 'dddddddd-0000-4000-8000-0000000000a2' }
  const row = (id: string, kind: string, body: string) => ({ id, firm_id: F.firm, student_id: F.student, to_kind: 'parent', to_name: 'Ann Brook', parent_id: null, channel: 'email', language: 'en', kind, body, body_en: null, trigger: 'approved', task_id: null, note: null, dedupe_key: null, status: 'sent', sent_at: '2026-12-01T10:00:00.000Z', send_after: '2026-12-01T10:00:10.000Z', approved_by: F.owner, approved_at: '2026-12-01T10:00:00.000Z', approval: {}, provider_message_id: null, error: null, delivery_detail: null, meeting_id: null, seq: 1, created_at: at, updated_at: at })
  fake.table('students').push({ id: F.student, firm_id: F.firm, first_name: 'Kai', last_name: 'Lin', grad_year: 2027, archived: false, seq: 1, created_at: at, updated_at: at })
  fake.table('outbox').push(row('dddddddd-0000-4000-8000-0000000000b1', 'invoice', 'Invoice INV-0041 for $600.'), row('dddddddd-0000-4000-8000-0000000000b2', 'billing_note', 'INV-0041 ($600) was due Nov 15.'), row('dddddddd-0000-4000-8000-0000000000b3', 'parent_report', 'A good week.'))
  const { createClient } = await import('@supabase/supabase-js')
  const { runTool } = await import('../server/agent/tools.js')
  const user = createClient(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false } })
  const ctx = { firmId: F.firm, counselorId: F.owner, counselorName: 'Rowan Hale', counselorFirstName: 'Rowan', firmName: 'Juniper Hollow Counseling', studentId: F.student, threadId: 't', user, service: user, createdProposals: [], today: TODAY } as never
  const listed = await runTool(ctx, 'list_recent_messages', { studentId: F.student, limit: 20 })
  const text = JSON.stringify(listed)
  check('list_recent_messages answers the other messages', listed.ok && text.includes('A good week.'), listed)
  check('…and leaves out an invoice and a billing note, kind and body', !text.includes('INV-0041') && !text.includes('$600') && !text.includes('"invoice"') && !text.includes('billing_note'))
  const tools = readFileSync(new URL('../server/agent/tools.ts', import.meta.url), 'utf8')
  check('the assistant’s copy of the caseload has no billing message either', /outbox: data\.outbox\.filter\(\(m\) => !isBilling\(m\.kind\)\)/.test(tools))
}

// ── The preview's sample firm ───────────────────────────────────────────────

{
  const owner = previewBillingBackend({ role: 'owner', empty: false, students: seed.students, today })
  const o = (await owner.overview())!
  const due = billingNotesDue(o)
  const first = (id: string) => seed.students.find((s) => s.id === id)?.firstName
  check('the sample firm has a package note due (Chloe’s package is used up)', due.some((d) => d.kind === 'low_hours' && first(d.studentId) === 'Chloe'), due.map((d) => [d.kind, first(d.studentId)]))
  check('…and an overdue note (INV-0038, Daniel’s October hours)', due.some((d) => d.kind === 'overdue' && d.invoiceNumber === 'INV-0038' && first(d.studentId) === 'Daniel'))
  const drafts = reminderQueue({ ...seed, billingNotes: due }).filter((r) => r.ruleId === 'billing')
  check('…and both are drafts in the Inbox, with the payer found', drafts.length === due.length && drafts.length >= 2, drafts.map((d) => d.taskTitle))
  const counselor = previewBillingBackend({ role: 'counselor', empty: false, students: seed.students, today })
  check('a counselor of the sample firm has none', billingNotesDue((await counselor.overview())!).length === 0)
}

console.log(failed === 0 ? `\nAll ${count} billing note checks passed.` : `\n${failed} of ${count} billing note checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
