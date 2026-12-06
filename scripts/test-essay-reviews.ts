// Offline checks of reviews (server/essays/reviews.ts) against the in-memory
// database and the invented Google: held comments and suggested edits reach
// the doc only at `Send review`, in one write and one chat message; an item
// whose words changed is not written; the items follow the doc afterwards;
// a student reads only what was sent to them. No keys, no network, only
// invented people.
//
//   node --import tsx scripts/test-essay-reviews.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import type { DocConnection } from '../shared/essayDocsApi'
import { WriteRefused } from '../shared/essayWrite'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase'

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
const db = fakeSupabase()
let left = 0
const { fakeGoogle } = await import('../server/google/fakeDrive')
const { fakeDocs, resetFakeDocs } = await import('../server/google/fakeDocs')
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  left++
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}
async function refusal(run: () => Promise<unknown>): Promise<{ code?: string; message: string; guard: boolean } | undefined> {
  try {
    await run()
    return undefined
  } catch (e) {
    const err = e as { code?: string; message: string }
    return { code: err.code, message: err.message, guard: e instanceof WriteRefused }
  }
}

const { createEssayDoc, readEssayDoc } = await import('../shared/essayDocsApi')
const { sendReview, reviewsFor, settleItem, followDoc, planReview, requestsFor, matchWritten, reviewWords, settleRequest, stateAfter } = await import('../server/essays/reviews')
const student = await import('../server/student/workspace')
const { cleanText } = await import('../shared/essayWorkspace')

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
type Db = Parameters<typeof reviewsFor>[0]['client']
const client = createClient(FAKE_SUPABASE_URL, 'anon', options) as unknown as Db
const service = createClient(FAKE_SUPABASE_URL, 'service', options) as unknown as Db

const FIRM = randomUUID()
const ME = randomUUID()
const OTHER_MEMBER = randomUUID()
const MAYA = randomUUID()
const ESSAY = randomUUID()
const KEPT = randomUUID()
const UNSHARED = randomUUID()
const V1 = randomUUID()
const V2 = randomUUID()
const V3 = randomUUID()
const TEXT = 'The radio came apart on my desk.\nI put it back together twice before it worked.\nMy grandfather listened to it every night.'

let n = 0
const newId = () => `t${++n}`
const actor = (userId: string) => ({ kind: 'member' as const, userId })
const conn = (person = actor(ME), connection = actor(ME), origin: DocConnection['actor']['origin'] = 'person'): DocConnection => ({ actor: { person, connection, origin }, token: async () => 'fake-access-token', dropToken: () => {}, fetch: (url, init) => fakeGoogle(url, init) })
const deps = { connection: () => conn(), newId }
const writes = () => fakeDocs.calls().filter((c) => c.method !== 'GET').length

resetFakeDocs()
const made = await createEssayDoc(conn(), { title: 'Maya Chen: Personal statement', text: TEXT })

db.table('firm_members').push({ firm_id: FIRM, user_id: ME, display_name: 'Ms. Alvarez', role: 'counselor' }, { firm_id: FIRM, user_id: OTHER_MEMBER, display_name: 'Mr. Okafor', role: 'counselor' })
db.table('students').push({ id: MAYA, firm_id: FIRM, first_name: 'Maya' })
db.table('documents').push(
  { id: ESSAY, firm_id: FIRM, student_id: MAYA, kind: 'essay', name: 'Personal statement', shared_with_student: true, current_version_id: V1, drive_file_id: made.documentId, google_doc_owner: ME, status: null, drafts: [] },
  { id: KEPT, firm_id: FIRM, student_id: MAYA, kind: 'essay', name: 'Why Halden', shared_with_student: true, current_version_id: V2, drive_file_id: null, google_doc_owner: null, status: null, drafts: [] },
  { id: UNSHARED, firm_id: FIRM, student_id: MAYA, kind: 'essay', name: 'Activity', shared_with_student: false, current_version_id: V3, drive_file_id: null, google_doc_owner: null, status: null, drafts: [] },
)
for (const [id, doc] of [[V1, ESSAY], [V2, KEPT], [V3, UNSHARED]]) db.table('essay_versions').push({ id, firm_id: FIRM, student_id: MAYA, document_id: doc, body: TEXT, word_count: 24, source: 'student', author_user: null, created_at: '2026-12-01T10:00:00Z' })

const me = { firmId: FIRM, userId: ME, client, service }
const maya = { firmId: FIRM, studentId: MAYA }
const items = () => db.table('essay_review_items') as { id: string; document_id: string; review_id: string | null; place: string; kind: string; google_id: string | null; state: string; quote: string; settled_at: string | null }[]
const reviews = () => db.table('essay_reviews') as { id: string; document_id: string; finished_at: string | null; line: string | null }[]
const chat = () => db.table('essay_comments') as { document_id: string; review_id: string | null; body: string; kind: string }[]

const HELD = [
  { kind: 'comment' as const, quote: 'came apart', before: 'The radio ', comment: 'What did it look like inside?' },
  { kind: 'comment' as const, quote: 'every night', before: 'listened to it ', comment: 'Say why this matters to you.' },
  { kind: 'suggestion' as const, quote: 'twice', before: 'I put it back together ', replacement: 'three times' },
  { kind: 'comment' as const, quote: 'a sentence that is no longer there', before: '', comment: 'This one has lost its words.' },
]

// ── Before sending: nothing is anywhere ──────────────────────────────────────
{
  const read = await readEssayDoc(conn(), made.documentId, newId)
  check('before Send review the doc has no comment and no suggestion', read.threads.length === 0 && items().length === 0 && chat().length === 0)
  const plan = planReview(HELD, read.doc)
  check('planReview: three fit and one does not', plan.written.length === 3 && plan.changed.length === 1 && plan.changed[0] === 3, plan)
  const starts = plan.requests.map((r) => ('insertComment' in r ? r.insertComment.range.startIndex : 'deleteContentRange' in r ? r.deleteContentRange.range.startIndex : 'insertText' in r ? r.insertText.location.index : -1))
  check('planReview: requests run from the end of the doc to the start', starts.every((s, i) => i === 0 || s <= starts[i - 1]), starts)
  check('planReview: only comments, and edits made of words', plan.requests.every((r) => 'insertComment' in r || 'deleteContentRange' in r || 'insertText' in r))
  check('requestsFor: a removal is one delete, an insertion one insert', requestsFor({ kind: 'suggestion', quote: 'x', before: '', replacement: '' }, { startIndex: 5, endIndex: 6 }).length === 1 && requestsFor({ kind: 'suggestion', quote: '', before: 'a', replacement: 'new' }, { startIndex: 5, endIndex: 5 }).length === 1)
  const twice = planReview([{ kind: 'suggestion', quote: 'twice', before: 'I put it back together ', replacement: 'again' }, { kind: 'suggestion', quote: 'together twice', before: 'I put it back ', replacement: 'up' }], read.doc)
  check('planReview: two suggested edits on the same words are not both written', twice.written.length === 1 && twice.changed.length === 1, twice)
  check('reviewWords', reviewWords([{ kind: 'comment' }, { kind: 'comment' }, { kind: 'suggestion' }]) === '2 comments, 1 suggested edit' && reviewWords([{ kind: 'suggestion' }]) === '1 suggested edit')
}

// ── Who may send ─────────────────────────────────────────────────────────────
{
  const before = writes()
  const none = await refusal(() => sendReview(me, { documentId: ESSAY, items: [] }, deps))
  check('a review with nothing in it is refused', none?.code === 'refused' && writes() === before, none)
  const far = await refusal(() => sendReview(me, { documentId: randomUUID(), items: HELD }, deps))
  check('an essay that is not the caller’s to read is not found', far?.code === 'not_found', far)
  const other = await refusal(() => sendReview({ ...me, userId: OTHER_MEMBER }, { documentId: ESSAY, items: HELD }, deps))
  check('a doc in another counselor’s Drive is not written through this counselor', other?.code === 'refused' && writes() === before, other)
  const borrowed = await refusal(() => sendReview(me, { documentId: ESSAY, items: HELD }, { connection: () => conn(actor(ME), actor(OTHER_MEMBER)), newId }))
  check('the guard refuses a review through someone else’s connection', borrowed?.guard === true && writes() === before && items().length === 0, borrowed)
  const assistant = await refusal(() => sendReview(me, { documentId: ESSAY, items: HELD }, { connection: () => conn(actor(ME), actor(ME), 'assistant'), newId }))
  check('the guard refuses a review whose words did not come from the person', assistant?.guard === true && writes() === before && items().length === 0 && chat().length === 0, assistant)
  const off = await refusal(() => sendReview(me, { documentId: ESSAY, items: HELD }, { newId }))
  check('with Google Docs off the review is not sent and nothing is recorded', off?.code === 'refused' && items().length === 0 && reviews().length === 0, off)
}

// ── Sending ──────────────────────────────────────────────────────────────────
let REVIEW: string
{
  const before = writes()
  const sent = await sendReview(me, { documentId: ESSAY, line: '  Look these over before Thursday.  ', items: HELD }, deps)
  REVIEW = sent.id
  check('Send review is one write to the doc', writes() === before + 1, writes() - before)
  const read = await readEssayDoc(conn(), made.documentId, newId)
  check('the doc now has two comments and one suggested edit, under the counselor’s name', read.threads.filter((t) => t.kind === 'comment').length === 2 && read.threads.filter((t) => t.kind === 'suggestion').length === 1 && read.threads.every((t) => t.authorIsReader !== false), read.threads.map((t) => t.kind))
  check('the essay’s words are unchanged: an edit went out as a suggestion', cleanText(read.doc) === TEXT, cleanText(read.doc))
  check('one review, with the counselor’s line', reviews().length === 1 && reviews()[0].line === 'Look these over before Thursday.' && sent.sentBy === 'Ms. Alvarez')
  check('four items: three in the doc with Google’s ids, one marked "The text changed"', items().length === 4 && items().filter((i) => i.place === 'doc' && i.google_id && i.state === 'open').length === 3 && items().filter((i) => i.state === 'text_changed' && i.place === 'held' && !i.google_id).length === 1, items().map((i) => [i.place, i.state]))
  check('each written item has its own Google id', new Set(items().filter((i) => i.google_id).map((i) => i.google_id)).size === 3)
  check('one chat message, the review’s card, never one per comment', chat().filter((c) => c.document_id === ESSAY).length === 1 && chat()[0].review_id === REVIEW && chat()[0].kind === 'counselor' && chat()[0].body === 'Look these over before Thursday.')
  check('the item that was not written is told to the counselor', sent.items.filter((i) => i.state === 'text_changed').length === 1)
  const mineRead = await reviewsFor(me, ESSAY)
  check('the counselor reads the review with all four items', mineRead.reviews.length === 1 && mineRead.reviews[0].items.length === 4 && mineRead.loose.length === 0)
}

// ── What the student reads ───────────────────────────────────────────────────
{
  const got = await student.listReviews(maya, ESSAY)
  const sent = JSON.stringify(got)
  check('the student reads one review with the three items that were sent', got.length === 1 && got[0].items.length === 3 && got[0].line === 'Look these over before Thursday.' && got[0].sentBy === 'Ms. Alvarez')
  check('the item that was not written never reaches the student', !sent.includes('lost its words') && !sent.includes('text_changed'))
  check('no member’s id reaches the student', !sent.includes(ME) && !sent.includes('author_user'))
  const far = await refusal(() => student.listReviews(maya, UNSHARED))
  check('an essay that is not shared answers like one that does not exist', far !== undefined, far)
}

// ── The items follow the doc ─────────────────────────────────────────────────
{
  const mayaG = { emailAddress: 'maya.chen@example.com', displayName: 'Maya Chen' }
  const suggestion = items().find((i) => i.kind === 'suggestion')!
  const first = items().find((i) => i.quote === 'came apart')!
  const second = items().find((i) => i.quote === 'every night')!
  // In Google Docs the student accepts the edit, resolves one comment, replies to the other, and adds a comment of her own.
  fakeDocs.other(made.documentId, mayaG, [{ acceptSuggestion: { suggestionId: suggestion.google_id! } }, { addCommentReply: { commentId: first.google_id!, post: { commentAction: 'RESOLVE' } } }, { addCommentReply: { commentId: second.google_id!, post: { content: 'Because he taught me to listen.' } } }])
  const read = await readEssayDoc(conn(), made.documentId, newId)
  const range = read.doc.blocks[0].at!
  fakeDocs.other(made.documentId, mayaG, [{ insertComment: { range: { startIndex: range.start, endIndex: range.start + 9 }, content: 'Is this opening too plain?' } }])
  const again = await readEssayDoc(conn(), made.documentId, newId)
  await followDoc(me, { id: ESSAY, student_id: MAYA }, again)
  check('an edit accepted in Google Docs is accepted here, and its words are in the essay', items().find((i) => i.id === suggestion.id)?.state === 'accepted' && cleanText(again.doc).includes('three times'), items().find((i) => i.id === suggestion.id)?.state)
  check('a comment resolved in Google Docs is resolved here', items().find((i) => i.id === first.id)?.state === 'resolved' && items().find((i) => i.id === first.id)?.settled_at != null)
  check('a comment the student answered is replied', items().find((i) => i.id === second.id)?.state === 'replied')
  const loose = items().filter((i) => !i.review_id)
  check('a comment made directly in Google Docs joins the list, in no review', loose.length === 1 && loose[0].place === 'doc' && loose[0].state === 'open' && loose[0].kind === 'comment')
  check('all three sent items are handled: the review is finished, once', reviews()[0].finished_at != null)
  const stamp = reviews()[0].finished_at
  const count = items().length
  await followDoc(me, { id: ESSAY, student_id: MAYA }, again)
  check('following the same read again changes nothing and adds nothing', items().length === count && reviews()[0].finished_at === stamp)
  const { essayFactsFor } = await import('../server/essays/facts')
  const fact = (await essayFactsFor(me, MAYA)).find((f) => f.id === ESSAY)
  check('the counselor’s list is told: the review is finished, three of three handled', fact?.reviewFinished?.handled === 3 && fact.reviewFinished.total === 3, fact?.reviewFinished)
  db.table('essay_views').push({ firm_id: FIRM, document_id: ESSAY, viewer_kind: 'counselor', viewer_user: ME, last_seen_at: '2099-01-01T00:00:00Z', last_seen_version_id: V1 })
  check('…and no longer once the counselor has opened the essay', (await essayFactsFor(me, MAYA)).find((f) => f.id === ESSAY)?.reviewFinished === undefined)
  const studentSees = await student.listReviews(maya, ESSAY)
  check('the student’s card moves too: three of three handled', studentSees[0].items.every((i) => ['accepted', 'resolved', 'replied'].includes(i.state)))
}

// ── Settling from Platinum ───────────────────────────────────────────────────
{
  const loose = items().find((i) => !i.review_id)!
  const before = writes()
  const replied = await settleItem(me, { itemId: loose.id, act: 'reply', body: 'Plain is fine here.' }, deps)
  check('Reply from Platinum is one request on the counselor’s own connection', writes() === before + 1 && replied.state === 'replied' && replied.replies.length === 1 && replied.replies[0].body === 'Plain is fine here.')
  const resolved = await settleItem(me, { itemId: loose.id, act: 'resolve' }, deps)
  const read = await readEssayDoc(conn(), made.documentId, newId)
  check('Resolve from Platinum resolves the comment in the doc', resolved.state === 'resolved' && read.threads.find((t) => t.googleId === loose.google_id)?.resolved === true)
  const wrong = await refusal(() => settleItem(me, { itemId: loose.id, act: 'accept' }, deps))
  check('a comment cannot be accepted', wrong?.code === 'refused', wrong)
  const empty = await refusal(() => settleItem(me, { itemId: loose.id, act: 'reply', body: '  ' }, deps))
  check('an empty reply is refused', empty?.code === 'refused', empty)
  const notMine = await refusal(() => settleItem({ ...me, userId: OTHER_MEMBER }, { itemId: loose.id, act: 'reopen' }, deps))
  check('another counselor does not settle through this counselor’s doc', notMine?.code === 'refused', notMine)
  const changed = items().find((i) => i.state === 'text_changed')!
  const cannot = await refusal(() => settleItem(me, { itemId: changed.id, act: 'resolve' }, deps))
  check('an item that was never written cannot be resolved', cannot?.code === 'refused', cannot)
  const w = writes()
  await settleItem(me, { itemId: changed.id, act: 'drop' }, deps)
  check('…but its own counselor can drop it, with no call to Google', !items().some((i) => i.id === changed.id) && writes() === w)
  check('settleRequest: the Docs API’s own requests', JSON.stringify(settleRequest({ kind: 'suggestion', googleId: 's1' }, 'reject')) === JSON.stringify({ rejectSuggestion: { suggestionId: 's1' } }) && JSON.stringify(settleRequest({ kind: 'comment', googleId: 'c1' }, 'resolve')) === JSON.stringify({ addCommentReply: { commentId: 'c1', post: { commentAction: 'RESOLVE' } } }) && settleRequest({ kind: 'comment', googleId: 'c1' }, 'accept') === undefined && settleRequest({ kind: 'comment' }, 'resolve') === undefined)
  check('stateAfter', stateAfter({ kind: 'suggestion', state: 'open' }, 'accept') === 'accepted' && stateAfter({ kind: 'comment', state: 'open' }, 'reply') === 'replied' && stateAfter({ kind: 'suggestion', state: 'open' }, 'resolve') === undefined)
}

// ── An essay kept in Platinum ────────────────────────────────────────────────
{
  const before = writes()
  const calls = fakeDocs.calls().length
  const sent = await sendReview(me, { documentId: KEPT, items: HELD.slice(0, 3) }, deps)
  check('a review of an essay kept in Platinum makes no call to Google', writes() === before && fakeDocs.calls().length === calls)
  check('its items are stored as sent, and the card’s words are the counts', sent.items.length === 3 && sent.items.every((i) => i.where === 'held' && i.state === 'open') && chat().find((c) => c.document_id === KEPT)?.body === '2 comments, 1 suggested edit')
  const got = await student.listReviews(maya, KEPT)
  check('the student reads it', got.length === 1 && got[0].items.length === 3)
  const item = sent.items.find((i) => i.kind === 'comment')!
  const done = await settleItem(me, { itemId: item.id, act: 'resolve' }, deps)
  check('a counselor resolves one of them with no call to Google', done.state === 'resolved' && writes() === before)
}

// ── matchWritten ─────────────────────────────────────────────────────────────
{
  const threads = [
    { googleId: 'c9', kind: 'comment' as const, quote: 'came apart', before: '', comment: 'What did it look like inside?', resolved: false, replies: [], authorIsReader: true },
    { googleId: 'old', kind: 'comment' as const, quote: 'came apart', before: '', comment: 'What did it look like inside?', resolved: false, replies: [], authorIsReader: true },
    { googleId: 'hers', kind: 'comment' as const, quote: 'every night', before: '', comment: 'Say why this matters to you.', resolved: false, replies: [], authorIsReader: false },
  ]
  const got = matchWritten(HELD, [0, 1], { threads }, new Set(['comment:old']))
  check('matchWritten: a thread already known, and one that is someone else’s, are never taken', got.get(0) === 'c9' && !got.has(1), [...got])
}

check('nothing tried to leave the machine', left === 0, left)
console.log(`\n${failed === 0 ? `All ${passed} essay review checks passed.` : `${failed} of ${passed + failed} essay review checks FAILED.`}`)
process.exit(failed === 0 ? 0 : 1)
