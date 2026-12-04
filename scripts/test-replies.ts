// Offline checks for "Show replies": reading replies to emails Platinum sent.
// No keys, no network. Gmail is a small invented mailbox in this file, Google's
// token endpoint is the invented Google in server/google/fakeDrive.ts, and
// Supabase is the in-memory stand-in in scripts/fakeSupabase.ts. A request to
// any real address fails the run. Run with:
//
//   node --import tsx scripts/test-replies.ts        (also part of npm run test:notes)
//
// What is NOT checked here: a real Gmail answer (the shapes below follow
// Google's reference pages, never a live call), Google's consent screen, and
// row level security on inbound_messages, which scripts/test-accounts-db.ts
// would be the place for and the real project decides.

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { loadCaseload } from '../shared/caseload.js'
import { DRIVE_SCOPE, GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE, REPLIES_EVERY_MS, gmailSent } from '../shared/google.js'
import { dispatchFirm } from '../server/dispatch.js'
import { google } from '../server/google/config.js'
import { GoogleError, connectionStatus, finishConnect, forgetAccessTokens, repliesOff, startConnect } from '../server/google/connection.js'
import { fakeGoogle } from '../server/google/fakeDrive.js'
import { MAX_BACKFILL, MAX_THREADS, checkReplies, forgetGoneMessages, repliesClock, saveThreadId } from '../server/google/replies.js'
import { attachmentCount, decodeWords, htmlToText, parseFrom, replyText, withoutQuoted } from '../server/google/replyText.js'
import { encryptToken } from '../server/google/secrets.js'
import type { Caller } from '../server/supabase.js'
import type { Database } from '../src/lib/database.types.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
function check(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── Setup ───────────────────────────────────────────────────────────────────

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.GOOGLE_CLIENT_ID = 'test-client-id'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.GOOGLE_TOKEN_KEY = 'a test key for the replies checks, long enough'
delete process.env.GOOGLE_FAKE
delete process.env.TRANSPORT
delete process.env.TRANSPORT_EMAIL
delete process.env.GMAIL_REPLIES
const stateFile = join(mkdtempSync(join(tmpdir(), 'platinum-replies-')), 'google.json')
const setGoogle = (state: object) => writeFileSync(stateFile, JSON.stringify(state))
setGoogle({})
process.env.GOOGLE_FAKE_STATE = stateFile

const db = fakeSupabase()
/** Every table the "database" was asked for, in order. */
const tablesAsked: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.origin === FAKE_SUPABASE_URL && url.pathname.startsWith('/rest/v1/')) tablesAsked.push(url.pathname.slice('/rest/v1/'.length))
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${url.origin}`)
}) as typeof fetch

// ── The invented mailbox ────────────────────────────────────────────────────

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url')
interface Part {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string; attachmentId?: string }
  parts?: Part[]
}
interface Mail {
  id: string
  labelIds?: string[]
  snippet?: string
  internalDate: string
  payload: Part
}
const plain = (text: string, charset = 'UTF-8'): Part => ({ mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: `text/plain; charset="${charset}"` }], body: { data: b64(text) } })
const html = (text: string): Part => ({ mimeType: 'text/html', headers: [{ name: 'Content-Type', value: 'text/html; charset=UTF-8' }], body: { data: b64(text) } })
const mail = (id: string, from: string, at: string, payload: Part, labelIds: string[] = ['INBOX', 'UNREAD']): Mail => ({ id, labelIds, internalDate: String(Date.parse(at)), payload: { ...payload, headers: [...(payload.headers ?? []), { name: 'From', value: from }, { name: 'Subject', value: 'Re: a subject that must never be kept' }] } })

/** Conversations by id: the messages in one, or the status Gmail answers with. */
const threads = new Map<string, Mail[] | number>()
/** Messages by id, for the lookup of an email sent before its conversation was kept: the conversation it is in, or a status. */
const messages = new Map<string, string | number>()
/** Every request made to "Gmail". */
const gmailCalls: { method: string; path: string; search: string; token: string | null }[] = []
/** Any request to Gmail that is not one of the two reads, or the send. A check fails if this is ever not empty. */
const otherGmail: string[] = []
/** How many of the next Gmail reads are refused with 401, whatever the token. */
let refuseNext = 0

google.fetch = async (input, init) => {
  const url = new URL(input)
  if (url.hostname !== 'gmail.googleapis.com') return fakeGoogle(input, init)
  const method = (init?.method ?? 'GET').toUpperCase()
  if (method === 'POST' && url.pathname === '/gmail/v1/users/me/messages/send') return fakeGoogle(input, init)
  gmailCalls.push({ method, path: url.pathname, search: url.search, token: new Headers(init?.headers).get('authorization') })
  const read = method === 'GET' ? url.pathname.match(/^\/gmail\/v1\/users\/me\/(threads|messages)\/([0-9a-f]{1,32})$/) : null
  const rightFormat = read && url.search === (read[1] === 'threads' ? '?format=full' : '?format=minimal')
  if (!read || !rightFormat) {
    otherGmail.push(`${method} ${url.pathname}${url.search}`)
    return new Response('{}', { status: 400 })
  }
  if (refuseNext > 0) {
    refuseNext--
    return new Response(JSON.stringify({ error: { code: 401 } }), { status: 401 })
  }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const [, what, id] = read
  if (what === 'messages') {
    const found = messages.get(id)
    if (found === undefined) return json({ error: { code: 404 } }, 404)
    return typeof found === 'number' ? json({ error: { code: found } }, found) : json({ id, threadId: found, labelIds: ['SENT'] })
  }
  const found = threads.get(id)
  if (found === undefined) return json({ error: { code: 404 } }, 404)
  return typeof found === 'number' ? json({ error: { code: found } }, found) : json({ id, messages: found.map((m) => ({ ...m, threadId: id })) })
}
const threadReads = () => gmailCalls.filter((c) => c.path.includes('/threads/')).map((c) => c.path.split('/').at(-1)!)
const messageReads = () => gmailCalls.filter((c) => c.path.includes('/messages/')).map((c) => c.path.split('/').at(-1)!)

// ── The firm ────────────────────────────────────────────────────────────────

const FIRM = '11111111-1111-4111-8111-111111111111'
const SARAH = '22222222-2222-4222-8222-222222222221'
const PRIYA = '22222222-2222-4222-8222-222222222222'
const NO_READ = '22222222-2222-4222-8222-222222222223'
const KEVIN = '44444444-4444-4444-8444-444444444441'
const EMILY = '44444444-4444-4444-8444-444444444442'
const PARENT = '55555555-5555-4555-8555-555555555551'
const KEY = process.env.GOOGLE_TOKEN_KEY
const SARAH_ADDRESS = 'sample.counselor@example.com'

db.table('firms').push({ id: FIRM, name: 'Alder & Vine', weekly_text_day: 1, sort_files_automatically: false })
db.table('firm_members').push({ firm_id: FIRM, user_id: SARAH, role: 'owner', display_name: 'Sarah Lindqvist' }, { firm_id: FIRM, user_id: PRIYA, role: 'counselor', display_name: 'Priya Raman' }, { firm_id: FIRM, user_id: NO_READ, role: 'counselor', display_name: 'Sam Okafor' })
// Whole rows, as the database answers a select of every column: the caseload leaves out a row
// that does not hold what the app reads (shared/rowContracts.ts).
const studentColumns = { phone: null, archived: false, city: '', school: '', counselor_notes: '', grad_year: 2027, onboarded_on: '2026-09-01', parent_copy: 'when_slipping', weekly_text: true }
db.table('students').push({ id: KEVIN, firm_id: FIRM, first_name: 'Kevin', last_name: 'Zhang', email: 'kevin.zhang@example.com', ...studentColumns }, { id: EMILY, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', email: 'emily.chen@example.com', ...studentColumns })
db.table('parents').push({ id: PARENT, firm_id: FIRM, student_id: EMILY, name: 'Chen Chih-hao', email: 'allowed@example.com', phone: null, relationship: 'Father', language: 'zh-Hant', channel: 'email', is_primary: true })
const ALL = [DRIVE_SCOPE, GMAIL_SEND_SCOPE, GMAIL_READ_SCOPE]
const connection = (user: string, address: string, scopes: string[]) => ({ user_id: user, firm_id: FIRM, google_address: address, scopes, refresh_token_encrypted: encryptToken('fake-refresh-token-gmail', user, KEY), last_error: null, replies_checked_at: null, connected_at: '2026-11-01T00:00:00.000Z' })
db.table('google_connections').push(connection(SARAH, SARAH_ADDRESS, ALL), connection(PRIYA, 'priya@example.com', ALL), connection(NO_READ, 'sam@example.com', [DRIVE_SCOPE, GMAIL_SEND_SCOPE]))
const connectionOf = (user: string) => db.table('google_connections').find((c) => c.user_id === user)!

type SignedIn = Extract<Caller, { ok: true }>
const callerFor = (userId: string, role: 'owner' | 'counselor'): SignedIn => ({ ok: true, userId, firmId: FIRM, role, client: createClient<Database>(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false, autoRefreshToken: false } }) })
const sarah = callerFor(SARAH, 'owner')
const priya = callerFor(PRIYA, 'counselor')
const sam = callerFor(NO_READ, 'counselor')

/** The time the checks run at. Moved on by hand, so the once-a-minute rule needs no waiting. */
let now = Date.parse('2026-12-01T18:00:00.000Z')
repliesClock.now = () => now
const later = (ms = REPLIES_EVERY_MS + 1000) => {
  now += ms
}
const daysAgo = (days: number, minutes = 0) => new Date(now - days * 86_400_000 + minutes * 60_000).toISOString()

let rowNumber = 0
/** One email in the outbox, as the dispatcher leaves it once sent. */
const sentEmail = (patch: Record<string, unknown>): string => {
  const id = `77777777-7777-4777-8777-${String(++rowNumber).padStart(12, '0')}`
  db.table('outbox').push({ id, firm_id: FIRM, student_id: KEVIN, to_kind: 'student', to_name: 'Kevin Zhang', parent_id: null, channel: 'email', language: 'en', kind: 'meeting_recap', body: 'Hi Kevin.', body_en: null, status: 'sent', sent_at: daysAgo(2), send_after: daysAgo(2), approved_by: SARAH, approved_at: daysAgo(2), provider_message_id: null, gmail_thread_id: null, note: null, trigger: 'approved', error: null, delivery_detail: null, ...patch })
  return id
}
const outboxRow = (id: string) => db.table('outbox').find((r) => r.id === id)!
const replies = () => db.table('inbound_messages')
const replyTo = (gmailId: string) => replies().find((r) => r.gmail_message_id === gmailId)

/** Everything printed while `work` runs, so a check can say nothing private was. */
const printed: string[] = []
async function quietly<T>(work: () => Promise<T>): Promise<T> {
  const { log, error, warn, info } = console
  const keep = (...args: unknown[]) => void printed.push(args.map((a) => (a instanceof Error ? `${a.message} ${String(a.cause ?? '')}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
  console.log = console.error = console.warn = console.info = keep
  try {
    return await work()
  } finally {
    Object.assign(console, { log, error, warn, info })
  }
}
const run = (caller: SignedIn) => quietly(() => checkReplies(caller))

// ── 1. The text of a reply (pure) ───────────────────────────────────────────

{
  check('From: a quoted name and an address', JSON.stringify(parseFrom('"Chen, Chih-hao" <Chihhao.Chen@Example.com>')) === JSON.stringify({ name: 'Chen, Chih-hao', address: 'chihhao.chen@example.com' }))
  check('From: a bare address has no name', JSON.stringify(parseFrom('kevin.zhang@example.com')) === JSON.stringify({ address: 'kevin.zhang@example.com' }))
  const chinese = `=?UTF-8?B?${Buffer.from('陳志豪', 'utf8').toString('base64')}?= <chihhao.chen@example.com>`
  check('From: a Chinese name in base64 is decoded', parseFrom(chinese)?.name === '陳志豪')
  check('From: a name in quoted-printable, in two pieces, is joined', decodeWords('=?UTF-8?Q?=E5=BC=A0?= =?UTF-8?Q?=E4=BC=9F?=') === '张伟')
  check('From: a name in GBK is decoded', parseFrom(`=?GBK?B?${Buffer.from([0xd5, 0xc5, 0xce, 0xb0]).toString('base64')}?= <zhang.wei@example.com>`)?.name === '张伟')
  check('From: something that is not an address is not a sender', parseFrom('Mailer Daemon') === undefined && parseFrom('<not an address>') === undefined && parseFrom('a@b.example\r\nBcc: c@d.example')?.address === 'a@b.example')
  check('From: a line break in a name cannot start a header or a line', !/[\r\n]/.test(parseFrom('"Kevin\r\nZhang" <k@example.com>')?.name ?? '\n'))

  const quoted = 'Thanks, I will send it Thursday.\n\nKevin\n\nOn Tue, Dec 1, 2026 at 9:00 AM Sarah Lindqvist <sample.counselor@example.com> wrote:\n> Hi Kevin, my notes are on your page.\n> Sarah\n'
  check('the quoted earlier message is taken off', withoutQuoted(quoted) === 'Thanks, I will send it Thursday.\n\nKevin')
  check('…when the mail program wrapped the line above it', withoutQuoted('Got it.\n\nOn Tue, Dec 1, 2026 at 9:00 AM Sarah Lindqvist\n<sample.counselor@example.com> wrote:\n> Hi Kevin.') === 'Got it.')
  check('…and when that line is in Chinese', withoutQuoted('老師您好，收到了，謝謝。\n\nSarah Lindqvist <sample.counselor@example.com> 於 2026年12月1日 週二 上午9:00寫道：\n> 陳先生您好') === '老師您好，收到了，謝謝。')
  check('lines starting with ">" go, wherever they are', withoutQuoted('> an old line\nYes to both.\n> another') === 'Yes to both.')
  check('a reply written under the quote is kept', withoutQuoted('On Tue, Dec 1, 2026 at 9:00 AM Sarah <s@example.com> wrote:\n> Can you send it by Friday?\n\nYes, Friday works.') === 'Yes, Friday works.')
  check('a reply with nothing quoted is left as it is', withoutQuoted('  Sounds good.\r\nSee you then.  ') === 'Sounds good.\nSee you then.')

  const page = htmlToText('<html><head><style>p{color:red}</style></head><body><p>Hello &amp; thanks.</p><div>Line two<br>Line three</div><script>alert(1)</script><a href="https://example.com/x">a link</a> &lt;b&gt;not bold&lt;/b&gt;</body></html>').trim()
  check('HTML becomes plain text: no tag, style or script survives', page === 'Hello & thanks.\nLine two\nLine three\na link <b>not bold</b>', JSON.stringify(page))

  const nested: Part = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/alternative', parts: [plain('From the plain part.'), html('<p>From the HTML part.</p>')] }, { mimeType: 'application/pdf', filename: 'transcript.pdf', body: { attachmentId: 'ANGjdJ8' } }, { mimeType: 'image/png', filename: 'photo.png', body: { attachmentId: 'ANGjdJ9' } }] }
  const message = (payload: Part, snippet?: string) => ({ id: 'abc', labelIds: [], internalDate: '1', snippet, payload })
  check('the first text/plain part is used, however deep', replyText(message(nested)) === 'From the plain part.')
  check('…and the files with it are counted, not read', attachmentCount(message(nested)) === 2)
  check('with no plain part, the HTML part, as text', replyText(message({ mimeType: 'multipart/alternative', parts: [html('<div>Only <b>HTML</b> here.</div><blockquote>On Tue someone wrote: old</blockquote>')] })) === 'Only HTML here.\nOn Tue someone wrote: old')
  check('with neither, Gmail’s own summary', replyText(message({ mimeType: 'multipart/mixed', parts: [] }, 'A summary &amp; nothing else')) === 'A summary & nothing else')
  check('a text file attached is not taken for the message', replyText(message({ mimeType: 'multipart/mixed', parts: [{ ...plain('The file’s contents.'), filename: 'notes.txt' }, plain('The message.')] })) === 'The message.')
  check('a body in another charset is read in it', replyText(message({ mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset=GBK' }], body: { data: Buffer.from([0xc4, 0xe3, 0xba, 0xc3]).toString('base64url') } })) === '你好')
  const long = replyText(message(plain(`${'长'.repeat(25_000)}`)))
  check('a very long reply is cut to what the database takes', long.length === 20_000)
  check('a NUL never reaches the database', !replyText(message(plain('a\u0000b'))).includes('\u0000'))
  check('Gmail’s answer to a send is read with or without a conversation id', gmailSent.parse({ id: 'abc' }).threadId === undefined && gmailSent.parse({ id: 'abc', threadId: 'def' }).threadId === 'def' && gmailSent.parse({ id: 'abc', threadId: 7 }).threadId === undefined)
}

// ── 2. Off unless turned on, twice ──────────────────────────────────────────

const T1 = '18c1a0000000a001'
const T2 = '18c1a0000000a002'
const first = sentEmail({ gmail_thread_id: T1, provider_message_id: T1, sent_at: daysAgo(2) })
threads.set(T1, [
  mail(T1, `Sarah Lindqvist <${SARAH_ADDRESS}>`, daysAgo(2), plain('Hi Kevin.'), ['SENT']),
  mail('18c1a0000000b001', '"Kevin Zhang" <kevin.zhang@example.com>', daysAgo(2, 30), plain('Thanks, I will send it Thursday.\n\nOn Sun, Nov 29, 2026 at 6:00 PM Sarah Lindqvist <sample.counselor@example.com> wrote:\n> Hi Kevin.\n')),
])
{
  check('with GMAIL_REPLIES unset a check does nothing', (await run(sarah)).added === 0 && gmailCalls.length === 0 && replies().length === 0 && connectionOf(SARAH).replies_checked_at === null)
  await saveThreadId(first, 'ffff')
  check('…and no conversation id is saved', outboxRow(first).gmail_thread_id === T1)
  process.env.GMAIL_REPLIES = 'true'
  check('…nor with any value but exactly "on"', (await run(sarah)).added === 0 && gmailCalls.length === 0)
  const status = await connectionStatus(sarah)
  check('…and the screens are told there is no such feature', status.repliesAvailable === false && status.replies === false && status.repliesCheckedAt === undefined)
  let refused = ''
  try {
    startConnect(sarah, new Request('http://localhost:5173/api/google'), { replies: true, keep: ALL })
  } catch (error) {
    refused = error instanceof GoogleError ? error.code : 'other'
  }
  check('…and the permission cannot be asked for', refused === 'not_available')

  process.env.GMAIL_REPLIES = 'on'
  check('a counselor who has not pressed "Show replies" is not read', (await run(sam)).added === 0 && gmailCalls.length === 0 && connectionOf(NO_READ).replies_checked_at === null)
  check('…and is told replies are off, though the server allows them', (await connectionStatus(sam)).repliesAvailable === true && (await connectionStatus(sam)).replies === false)
}

// ── 3. The permission, like the calendar's ──────────────────────────────────

{
  const request = (path: string, cookie?: string) => new Request(`http://localhost:5173${path}`, { headers: cookie ? { cookie } : {} })
  const cookieOf = (setCookie: string) => setCookie.split(';')[0]
  let refused = ''
  try {
    startConnect(sam, request('/api/google'), { replies: true, keep: [DRIVE_SCOPE] })
  } catch (error) {
    refused = error instanceof GoogleError ? error.code : 'other'
  }
  check('replies cannot be turned on before sending from Gmail is', refused === 'refused')
  const plainConnect = new URL(startConnect(sam, request('/api/google'), { keep: [DRIVE_SCOPE, GMAIL_SEND_SCOPE] }).url).searchParams
  check('an ordinary reconnect does not ask to read mail', !plainConnect.get('scope')?.includes('gmail.readonly') && plainConnect.get('scope')?.includes('gmail.send') === true)
  const asked = startConnect(sam, request('/api/google'), { replies: true, keep: [DRIVE_SCOPE, GMAIL_SEND_SCOPE] })
  const scope = new URL(asked.url).searchParams.get('scope') ?? ''
  check('"Show replies" asks for gmail.readonly beside what is already on', scope.split(' ').sort().join() === ALL.slice().sort().join())
  check('a reconnect afterwards keeps it', new URL(startConnect(sarah, request('/api/google'), { keep: ALL }).url).searchParams.get('scope')?.includes('gmail.readonly') === true)

  // The invented Google hands back what its code names. Google can also hand back a permission given long ago:
  const finish = async (caller: SignedIn, options: { replies?: boolean }, code: string) => {
    const started = startConnect(caller, request('/api/google'), { ...options, keep: connectionOf(caller.userId).scopes as string[] })
    return (await finishConnect(request(`/api/google?code=${code}&state=${new URL(started.url).searchParams.get('state')}`, cookieOf(started.setCookie)))).outcome
  }
  const real = google.fetch
  // …so here the token answer names gmail.readonly whether or not it was asked for.
  google.fetch = async (input, init) => {
    const answer = await real(input, init)
    if (new URL(input).pathname !== '/token' || !(init?.body instanceof URLSearchParams) || init.body.get('grant_type') !== 'authorization_code') return answer
    const body = (await answer.json()) as { scope: string }
    return new Response(JSON.stringify({ ...body, scope: `${body.scope} ${GMAIL_READ_SCOPE}` }), { status: answer.status, headers: { 'content-type': 'application/json' } })
  }
  db.table('google_connections').splice(db.table('google_connections').indexOf(connectionOf(NO_READ)), 1, { ...connection(NO_READ, 'sample.counselor@example.com', [DRIVE_SCOPE, GMAIL_SEND_SCOPE]) })
  check('a permission Google hands back unasked is not recorded', (await finish(sam, {}, 'fake-code-gmail')) === 'connected' && !(connectionOf(NO_READ).scopes as string[]).includes(GMAIL_READ_SCOPE))
  check('asked for and granted, it is recorded, and the person is told', (await finish(sam, { replies: true }, 'fake-code-gmail-replies')) === 'replies_on' && (connectionOf(NO_READ).scopes as string[]).includes(GMAIL_READ_SCOPE) && (await connectionStatus(sam)).replies === true)
  check('…and kept across a reconnect', (await finish(sam, {}, 'fake-code-gmail-replies')) === 'connected' && (connectionOf(NO_READ).scopes as string[]).includes(GMAIL_READ_SCOPE))
  const off = await repliesOff(sam)
  check('"Stop showing replies" drops it and nothing else', off.replies === false && off.gmail === true && !(connectionOf(NO_READ).scopes as string[]).includes(GMAIL_READ_SCOPE) && (connectionOf(NO_READ).scopes as string[]).includes(GMAIL_SEND_SCOPE))
  google.fetch = real
  forgetAccessTokens()
}

// ── 4. A check: own mailbox, own emails, stored once ────────────────────────

const priyaThread = '18c1a0000000c001'
sentEmail({ gmail_thread_id: priyaThread, approved_by: PRIYA, student_id: EMILY })
threads.set(priyaThread, [mail('18c1a0000000c002', 'Emily Chen <emily.chen@example.com>', daysAgo(1), plain('A reply in Priya’s mailbox.'))])
// A conversation holding two of Platinum's emails, and three answers.
const earlier = sentEmail({ gmail_thread_id: T2, sent_at: daysAgo(6), student_id: EMILY, to_kind: 'parent', to_name: 'Chen Chih-hao', parent_id: PARENT })
const laterRow = sentEmail({ gmail_thread_id: T2, sent_at: daysAgo(3), student_id: EMILY, to_kind: 'parent', to_name: 'Chen Chih-hao', parent_id: PARENT })
const chineseFrom = `=?UTF-8?B?${Buffer.from('陳志豪', 'utf8').toString('base64')}?= <chihhao.chen@example.com>`
threads.set(T2, [
  mail('18c1a0000000d001', chineseFrom, daysAgo(5), plain('第一封回信。')),
  mail('18c1a0000000d002', chineseFrom, daysAgo(1), { mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/alternative', parts: [html('<div>老師您好，報告收到了，謝謝您。</div><div class="gmail_quote">On Sat, Nov 28, 2026 at 10:00 AM Sarah Lindqvist &lt;sample.counselor@example.com&gt; wrote:<br><blockquote>陳先生您好</blockquote></div>')] }, { mimeType: 'application/pdf', filename: 'form.pdf', body: { attachmentId: 'ANGjdJ8' } }] }),
  // The counselor's own answer from Gmail itself, and a draft: neither is a reply.
  mail('18c1a0000000d003', `Sarah Lindqvist <${SARAH_ADDRESS}>`, daysAgo(1, 5), plain('My own answer, written in Gmail.'), ['SENT']),
  mail('18c1a0000000d004', `Sarah Lindqvist <${SARAH_ADDRESS}>`, daysAgo(1, 6), plain('A draft.'), ['DRAFT']),
  // The counselor's own address without either label (sent from another device): still not a reply.
  mail('18c1a0000000d005', `"Sarah" <${SARAH_ADDRESS.toUpperCase()}>`, daysAgo(1, 7), plain('Mine too.'), ['INBOX']),
  mail('18c1a0000000d006', 'no address here', daysAgo(1, 8), plain('From nobody.')),
])
// An email sent longer ago than the window, another counselor's, one that is not email, and one with an id that is not one.
const OLD = '18c1a0000000e001'
sentEmail({ gmail_thread_id: OLD, sent_at: daysAgo(31) })
threads.set(OLD, [mail('18c1a0000000e002', 'Kevin Zhang <kevin.zhang@example.com>', daysAgo(30), plain('Too old to be looked for.'))])
sentEmail({ gmail_thread_id: '18c1a0000000e003', channel: 'text' })
sentEmail({ gmail_thread_id: '../../messages', sent_at: daysAgo(1) })
sentEmail({ gmail_thread_id: '18c1a0000000e004', status: 'failed' })
{
  const before = tablesAsked.length
  const done = await run(sarah)
  check('a check stores what was written back', done.added === 3, `${done.added}: ${replies().map((r) => r.gmail_message_id).join()}`)
  check('…and answers with the number alone', JSON.stringify(done) === '{"added":3}')
  check('only the caller’s own conversations are read: not a colleague’s, not an old one, not a text, not a failed send', threadReads().slice().sort().join() === [T1, T2].sort().join(), threadReads().join())
  check('an id that is not a Gmail id never goes in an address', gmailCalls.every((c) => /^\/gmail\/v1\/users\/me\/threads\/[0-9a-f]{1,32}$/.test(c.path)))
  check('the newest conversation is read first', threadReads()[0] === T1)
  check('every read carries the caller’s own token', gmailCalls.every((c) => c.token === 'Bearer fake-access-token'))
  check('only the caller’s own connection row was read', tablesAsked.slice(before).filter((t) => t === 'google_connections').length > 0 && connectionOf(PRIYA).replies_checked_at === null)

  const kevins = replyTo('18c1a0000000b001')!
  check('a reply is kept as plain text, without the quoted message', kevins.body === 'Thanks, I will send it Thursday.' && kevins.from_name === 'Kevin Zhang' && kevins.from_address === 'kevin.zhang@example.com')
  check('…for the student, the email it answers, and the counselor whose mailbox it was in', kevins.student_id === KEVIN && kevins.outbox_id === first && kevins.owner_user === SARAH && kevins.firm_id === FIRM && kevins.channel === 'email' && kevins.seen_at === null)
  check('…with the time Gmail received it', kevins.received_at === daysAgo(2, 30))
  const one = replyTo('18c1a0000000d001')!
  const two = replyTo('18c1a0000000d002')!
  check('a Chinese sender’s name is decoded', one.from_name === '陳志豪' && one.body === '第一封回信。')
  check('an HTML-only reply in a nested message is read as text, its quote removed, its file counted', two.body === '老師您好，報告收到了，謝謝您。' && two.attachments === 1, JSON.stringify(two.body))
  check('with two emails in one conversation, a reply belongs to the latest one sent before it', one.outbox_id === earlier && two.outbox_id === laterRow)
  check('the counselor’s own messages and drafts are not stored', !replyTo('18c1a0000000d003') && !replyTo('18c1a0000000d004') && !replyTo('18c1a0000000d005') && !replyTo('18c1a0000000d006'))
  check('the subject is not kept anywhere', !JSON.stringify(replies()).includes('must never be kept'))

  const calls = gmailCalls.length
  check('a second check inside a minute reads nothing', (await run(sarah)).added === 0 && gmailCalls.length === calls)
  later()
  check('a minute later the conversations are read again, and nothing is stored twice', (await run(sarah)).added === 0 && gmailCalls.length === calls + 2 && replies().length === 3)
  threads.set(T1, [...(threads.get(T1) as Mail[]), mail('18c1a0000000b002', 'Kevin Zhang <kevin.zhang@example.com>', daysAgo(0, -5), plain('One more thing.'))])
  later()
  check('a new message in a conversation already read is the only one added', (await run(sarah)).added === 1 && replies().length === 4 && replyTo('18c1a0000000b002')?.body === 'One more thing.')

  later()
  const priyaBefore = gmailCalls.length
  check('a colleague’s check reads her conversation and nobody else’s', (await run(priya)).added === 1 && gmailCalls.slice(priyaBefore).map((c) => c.path.split('/').at(-1)).join() === priyaThread && replyTo('18c1a0000000c002')?.owner_user === PRIYA)
}

// ── 5. When Gmail says no ───────────────────────────────────────────────────

{
  const GONE = '18c1a0000000f001'
  sentEmail({ gmail_thread_id: GONE, sent_at: daysAgo(0, -1) })
  threads.set(T1, [...(threads.get(T1) as Mail[]), mail('18c1a0000000b003', 'Kevin Zhang <kevin.zhang@example.com>', daysAgo(0, -2), plain('After the deleted one.'))])
  later()
  let from = gmailCalls.length
  check('a conversation deleted in Gmail (404) is passed over, and the rest are still read', (await run(sarah)).added === 1 && threadReads().slice(-3)[0] === GONE && gmailCalls.length === from + 3)

  later()
  from = gmailCalls.length
  refuseNext = 1
  threads.set(T1, [...(threads.get(T1) as Mail[]), mail('18c1a0000000b004', 'Kevin Zhang <kevin.zhang@example.com>', daysAgo(0, -1), plain('After a refused token.'))])
  check('a refused token (401) is asked for again once, and the check goes on', (await run(sarah)).added === 1 && gmailCalls.length === from + 4)
  later()
  from = gmailCalls.length
  refuseNext = 5
  check('refused again, the check stops quietly', (await run(sarah)).added === 0 && gmailCalls.length === from + 2)
  refuseNext = 0

  later()
  forgetAccessTokens()
  setGoogle({ expired: true })
  from = gmailCalls.length
  check('a grant Google has ended reads nothing and is recorded as "reconnect"', (await run(sarah)).added === 0 && gmailCalls.length === from && connectionOf(SARAH).last_error === 'reconnect' && (await connectionStatus(sarah)).reconnect === true)
  later()
  check('…and while it needs reconnecting, nothing is tried', (await run(sarah)).added === 0 && gmailCalls.length === from)
  setGoogle({})
  connectionOf(SARAH).last_error = null
  forgetAccessTokens()

  for (const status of [429, 500, 403]) {
    later()
    threads.set(GONE, status)
    from = gmailCalls.length
    check(`${status} from Gmail ends the check quietly`, (await run(sarah)).added === 0 && gmailCalls.length === from + 1)
  }
  threads.delete(GONE)
  later()
  threads.set(T1, 'not a conversation' as unknown as number)
  check('an answer that is not a conversation is passed over', (await run(sarah)).added === 0)
  threads.delete(T1)
}

// ── 6. Emails sent before their conversation was kept ───────────────────────

{
  const M1 = '18c1a00000001001'
  const TB = '18c1a00000001002'
  const known = sentEmail({ provider_message_id: M1, sent_at: daysAgo(0, -3) })
  const logged = sentEmail({ provider_message_id: 'log_abc', sent_at: daysAgo(0, -3) })
  const deleted = sentEmail({ provider_message_id: '18c1a00000001003', sent_at: daysAgo(0, -3) })
  messages.set(M1, TB)
  threads.set(TB, [mail('18c1a00000001004', 'Kevin Zhang <kevin.zhang@example.com>', daysAgo(0, -2), plain('To an email sent before replies were on.'))])
  later()
  let from = gmailCalls.length
  const done = await run(sarah)
  check('the conversation of an earlier email is looked up by its message id, then read', done.added === 1 && outboxRow(known).gmail_thread_id === TB && replyTo('18c1a00000001004')?.outbox_id === known)
  check('…with a read that returns no content (format=minimal)', gmailCalls.slice(from).filter((c) => c.path.includes('/messages/')).every((c) => c.search === '?format=minimal') && messageReads().includes(M1))
  check('…and only for an id Gmail gave: not a logged send’s', !messageReads().some((id) => id.startsWith('log')) && outboxRow(logged).gmail_thread_id === null)
  later()
  from = gmailCalls.length
  await run(sarah)
  check('a message Gmail no longer has is not asked for on every check', outboxRow(deleted).gmail_thread_id === null && !gmailCalls.slice(from).some((c) => c.path.includes('/messages/')))

  // More than one check takes.
  forgetGoneMessages()
  for (let i = 0; i < MAX_BACKFILL + 5; i++) sentEmail({ provider_message_id: `18c1a0000002${String(i).padStart(4, '0')}`, sent_at: daysAgo(0, -4) })
  later()
  from = gmailCalls.length
  await run(sarah)
  check(`at most ${MAX_BACKFILL} are looked up in one check`, gmailCalls.slice(from).filter((c) => c.path.includes('/messages/')).length === MAX_BACKFILL)
  for (let i = 0; i < MAX_THREADS + 10; i++) sentEmail({ gmail_thread_id: `18c1a0000003${String(i).padStart(4, '0')}`, sent_at: daysAgo(0, -5) })
  later()
  from = gmailCalls.length
  await run(sarah)
  check(`at most ${MAX_THREADS} conversations are read in one check`, gmailCalls.slice(from).filter((c) => c.path.includes('/threads/')).length === MAX_THREADS)
  later()
  let ticks = 0
  const steady = repliesClock.now
  // Every look at the clock is ten seconds later: the budget runs out after two reads.
  repliesClock.now = () => now + ticks++ * 10_000
  from = gmailCalls.length
  await run(sarah)
  repliesClock.now = steady
  check('a check stops opening conversations when its time is up', gmailCalls.length - from > 0 && gmailCalls.length - from < 5, `${gmailCalls.length - from}`)
}

// ── 7. The one read ─────────────────────────────────────────────────────────

check('no Gmail address but the conversation read and the message read was ever asked for', otherGmail.length === 0, otherGmail.join(' | '))
check('…never a list, a search, a label, the history or a watch', gmailCalls.every((c) => c.method === 'GET' && !/(\?|&)(q|labelIds|pageToken|maxResults|startHistoryId)=/.test(c.search) && !/\/(labels|history|watch|drafts|profile|attachments)\b/.test(c.path)))
{
  const { readFileSync, readdirSync, statSync } = await import('node:fs')
  const root = new URL('../', import.meta.url)
  const files: string[] = []
  const walk = (dir: URL) => {
    for (const name of readdirSync(dir)) {
      const at = new URL(`${name}${statSync(new URL(name, dir)).isDirectory() ? '/' : ''}`, dir)
      if (at.pathname.endsWith('/')) walk(at)
      else if (/\.(ts|tsx)$/.test(name)) files.push(at.pathname)
    }
  }
  for (const dir of ['server/', 'api/', 'shared/', 'src/']) walk(new URL(dir, root))
  const source = (path: string) => readFileSync(path, 'utf8')
  const readers = files.filter((f) => /GMAIL_API\b/.test(source(f)) && !f.endsWith('server/google/config.ts'))
  check('server/google/replies.ts is the only file that builds a Gmail read address', readers.length === 1 && readers[0].endsWith('server/google/replies.ts'), readers.join())
  const literal = files.filter((f) => /gmail\/v1\/users/.test(source(f)) && !/server\/google\/(config|fakeDrive)\.ts$/.test(f))
  check('…and no other file spells a Gmail address out', literal.length === 0, literal.join())
  const model = files.filter((f) => /server\/(agent|ai|prompts)/.test(f) && /inbound_messages|\.replies\b|replyText|replyFrom|google\/replies|\bReply\[\]|: Reply\b/.test(source(f)))
  check('nothing under the assistant or the model code touches replies', model.length === 0, model.join())
}
check('nothing private was printed: no text, name, address or token', !/Thanks, I will|陳志豪|老師您好|kevin\.zhang|chihhao|fake-access-token|fake-refresh|must never be kept/.test(printed.join('\n')), printed.join(' | ').slice(0, 300))
check('nothing was written to the activity log', db.table('activity').length === 0)

// ── 8. Sending never depends on it ──────────────────────────────────────────

{
  const queue = (patch: Record<string, unknown> = {}) => sentEmail({ status: 'queued', send_after: new Date(Date.now() - 1000).toISOString(), student_id: EMILY, to_kind: 'parent', to_name: 'Chen Chih-hao', parent_id: PARENT, language: 'zh-Hant', kind: 'parent_report', body: '陳先生您好。', ...patch })
  const dispatch = async () => {
    process.env.TRANSPORT_EMAIL = 'gmail'
    process.env.SEND_ALLOWLIST = 'allowed@example.com'
    try {
      return await quietly(() => dispatchFirm(FIRM))
    } finally {
      delete process.env.TRANSPORT_EMAIL
      delete process.env.SEND_ALLOWLIST
    }
  }
  const a = queue()
  const summary = await dispatch()
  check('after a send, the conversation’s id is saved on the row', summary.sent === 1 && outboxRow(a).status === 'sent' && /^[0-9a-f]{16}$/.test(String(outboxRow(a).gmail_thread_id)) && outboxRow(a).gmail_thread_id === outboxRow(a).provider_message_id)

  // The migration has not been pushed: the column is not there.
  db.missing.add('outbox.gmail_thread_id')
  const b = queue()
  const without = await dispatch()
  check('with the column missing, the message is still marked sent', without.sent === 1 && without.failed === 0 && outboxRow(b).status === 'sent' && Boolean(outboxRow(b).provider_message_id) && outboxRow(b).gmail_thread_id === null && outboxRow(b).error === null)
  later()
  const from = gmailCalls.length
  check('…and a check does nothing, without failing', (await run(sarah)).added === 0 && gmailCalls.length === from)
  db.missing.delete('outbox.gmail_thread_id')

  delete process.env.GMAIL_REPLIES
  const c = queue()
  await dispatch()
  check('with GMAIL_REPLIES off, a send keeps no conversation id', outboxRow(c).status === 'sent' && outboxRow(c).gmail_thread_id === null)
  process.env.GMAIL_REPLIES = 'on'

  // Gmail answers a send without a conversation id.
  const real = google.fetch
  google.fetch = async (input, init) => (new URL(input).pathname.endsWith('/messages/send') ? new Response(JSON.stringify({ id: '18c1a0000000aaaa' }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init))
  const d = queue()
  await dispatch()
  google.fetch = real
  check('a send answered without a conversation id is still sent', outboxRow(d).status === 'sent' && outboxRow(d).provider_message_id === '18c1a0000000aaaa' && outboxRow(d).gmail_thread_id === null)

  db.missing.add('google_connections.replies_checked_at')
  later()
  check('with the connection’s column missing, a check does nothing', (await run(sarah)).added === 0)
  check('…and the connection’s status still loads', (await connectionStatus(sarah)).connected === true)
  db.missing.delete('google_connections.replies_checked_at')
}

// ── 9. Loading the firm ─────────────────────────────────────────────────────

{
  const browser = createClient<Database>(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false, autoRefreshToken: false } })
  const before = replies().length
  const loaded = await loadCaseload(browser, FIRM, SARAH, undefined, { replies: true })
  check('the browser loads the replies, oldest first', loaded.replies.length === before && before > 3 && loaded.replies.every((r, i, all) => i === 0 || all[i - 1].receivedAt <= r.receivedAt) && loaded.replies.some((r) => r.fromName === '陳志豪' && r.attachments === 1))
  let from = tablesAsked.length
  const forAssistant = await loadCaseload(browser, FIRM, SARAH)
  check('the assistant’s copy of the caseload holds no reply and never asks for the table', forAssistant.replies.length === 0 && !tablesAsked.slice(from).includes('inbound_messages') && forAssistant.outbox.length > 0)

  db.missing.add('inbound_messages')
  from = tablesAsked.length
  const withoutTable = await loadCaseload(browser, FIRM, SARAH, undefined, { replies: true })
  check('with the table missing, the firm loads as it does today, with no replies', withoutTable.replies.length === 0 && withoutTable.students.length === 2 && withoutTable.outbox.length === loaded.outbox.length && tablesAsked.slice(from).includes('inbound_messages'))
  later()
  const added = await run(sarah)
  check('…and a check stores nothing and does not fail', added.added === 0)
  db.missing.delete('inbound_messages')
}

// ── 10. The invented Gmail (GOOGLE_FAKE=1), end to end ──────────────────────

{
  // Everything goes to the invented Google now, as it does under `GOOGLE_FAKE=1 npm run dev`.
  const stub = google.fetch
  google.fetch = (input, init) => fakeGoogle(input, init)
  forgetAccessTokens()
  const id = sentEmail({ status: 'queued', send_after: new Date(Date.now() - 1000).toISOString(), student_id: EMILY, to_kind: 'parent', to_name: 'Chen Chih-hao', parent_id: PARENT, body: 'An email to try replies with.' })
  process.env.TRANSPORT_EMAIL = 'gmail'
  process.env.SEND_ALLOWLIST = 'allowed@example.com'
  await quietly(() => dispatchFirm(FIRM))
  delete process.env.TRANSPORT_EMAIL
  delete process.env.SEND_ALLOWLIST
  const thread = String(outboxRow(id).gmail_thread_id)
  // Only this conversation is in the invented mailbox's window: the others above are told apart by who approved them.
  for (const row of db.table('outbox')) if (row.id !== id && row.approved_by === SARAH) row.approved_by = PRIYA
  later()
  const before = replies().length
  const done = await run(sarah)
  const made = replies().find((r) => r.outbox_id === id)
  check('with the invented Gmail, an email sent and then checked shows one invented reply', /^[0-9a-f]{16}$/.test(thread) && done.added === 1 && replies().length === before + 1 && made?.from_name === 'Sample Parent' && made.from_address === 'sample.parent@example.com')
  check('…its quoted message removed, and the email itself not taken for a reply', made?.body === 'Thank you. An invented reply, for trying the screen.\n\nSample Parent')
  later()
  check('…and it is not stored again', (await run(sarah)).added === 0 && replies().length === before + 1)
  google.fetch = stub
}

console.log(failed ? `${failed} FAILED` : 'All replies checks passed.')
process.exit(failed ? 1 : 0)
