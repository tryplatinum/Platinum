// Reviews: a counselor's comments and suggested edits, delivered once.
//
// While the counselor reads, what they comment and suggest is held in their
// own editor and reaches nobody. `Send review` brings the held items here in
// one request. For an essay that is a Google Doc they are checked against the
// doc as it is now and the ones that still fit are written in ONE batchUpdate,
// through the counselor's own Google connection, as real Google comments and
// suggested edits; the rest are kept and marked "The text changed". For an
// essay kept in Platinum they are stored as sent. Either way the student gets
// one chat message, the review's card (an `essay_comments` row that names the
// review), never one line per comment.
//
// After that the doc is the truth: every full read brings the items up to
// date from the doc's own comments and suggestions (followReviewItems), so an
// item settled in Google Docs and one settled from Platinum are the same item.
// Accept, Reject, Reply and Resolve from Platinum are the Docs API's own
// requests on the acting person's connection.
//
// What is written into a doc here is only what the signed-in person typed:
// the items arrive from their own editor, in the request they pressed. Nothing
// the assistant produced has a path to this file. Reads are the member's own
// (row level security); the rows are written by the server after that read.
// Nothing of a comment, a suggestion or an essay is logged.

import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { readEssayDoc, settleInDoc, writeReview, type DocConnection } from '../../shared/essayDocsApi.js'
import type { GoogleRead } from '../../shared/essayGoogle.js'
import { followReviewItems, placeHeldItem } from '../../shared/essayReview.js'
import { HANDLED_STATES, REVIEW_LINE_MAX, REVIEW_TEXT_MAX, cleanText, type DocsRequest, type EssayDoc, type Review, type ReviewItem, type ReviewItemState } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export class ReviewError extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'reconnect' | 'database',
    message: string,
  ) {
    super(message)
  }
}

export interface ReviewCaller {
  firmId: string
  userId: string
  client: Db
  service: Db
}

/** One held item as the editor sends it at `Send review`. */
export const heldItem = z.object({
  kind: z.enum(['comment', 'suggestion']),
  quote: z.string().max(REVIEW_TEXT_MAX),
  before: z.string().max(80).default(''),
  comment: z.string().trim().min(1).max(REVIEW_TEXT_MAX).optional(),
  replacement: z.string().max(REVIEW_TEXT_MAX).optional(),
})
export type HeldItem = z.infer<typeof heldItem>
export const REVIEW_ITEMS_MAX = 120

const ITEM_COLUMNS = 'id, firm_id, student_id, document_id, review_id, place, kind, google_id, author_user, author_student_id, author_name, quote, before_text, comment, replacement, replies, state, settled_by_user, settled_by_student_id, settled_name, settled_at, created_at'
const REVIEW_COLUMNS = 'id, document_id, sent_by, line, sent_at, finished_at'

export interface ItemRow {
  id: string
  firm_id: string
  student_id: string
  document_id: string
  review_id: string | null
  place: string
  kind: string
  google_id: string | null
  author_user: string | null
  author_student_id: string | null
  author_name: string | null
  quote: string
  before_text: string
  comment: string | null
  replacement: string | null
  replies: unknown
  state: string
  settled_by_user: string | null
  settled_by_student_id: string | null
  settled_name: string | null
  settled_at: string | null
  created_at: string
}
type ReviewRow = { id: string; document_id: string; sent_by: string | null; line: string | null; sent_at: string; finished_at: string | null }

const failed = (what = 'The review could not be read.'): ReviewError => new ReviewError('database', what)

const replyShape = z.array(z.object({ author: z.string().optional(), authorKind: z.enum(['counselor', 'student', 'other']), body: z.string(), at: z.string() }))

/** A stored item as the screens read it. Never an author's id. */
export function itemFrom(r: ItemRow): ReviewItem {
  const replies = replyShape.safeParse(r.replies)
  return {
    id: r.id,
    essayId: r.document_id,
    ...(r.review_id ? { reviewId: r.review_id } : {}),
    where: r.place === 'doc' ? 'doc' : 'held',
    kind: r.kind === 'suggestion' ? 'suggestion' : 'comment',
    ...(r.google_id ? { googleId: r.google_id } : {}),
    ...(r.author_name ? { author: r.author_name } : {}),
    authorKind: r.author_student_id ? 'student' : r.author_user ? 'counselor' : 'other',
    quote: r.quote,
    before: r.before_text,
    ...(r.comment !== null ? { comment: r.comment } : {}),
    ...(r.replacement !== null ? { replacement: r.replacement } : {}),
    replies: replies.success ? replies.data : [],
    state: (['open', 'replied', 'resolved', 'accepted', 'rejected', 'text_changed'] as const).includes(r.state as ReviewItemState) ? (r.state as ReviewItemState) : 'open',
    ...(r.settled_name ? { settledBy: r.settled_name } : {}),
    ...(r.settled_at ? { settledAt: r.settled_at } : {}),
    createdAt: r.created_at,
  }
}

type EssayRow = { id: string; student_id: string; name: string; current_version_id: string | null; drive_file_id: string | null; google_doc_owner: string | null }

async function essayOf(who: ReviewCaller, documentId: string): Promise<EssayRow> {
  const { data, error } = await who.client.from('documents').select('id, student_id, kind, name, current_version_id, drive_file_id, google_doc_owner').eq('firm_id', who.firmId).eq('id', documentId).maybeSingle()
  if (error) throw failed('The essay could not be read.')
  const row = data as (EssayRow & { kind: string; student_id: string | null }) | null
  if (!row || row.kind !== 'essay' || !row.student_id) throw new ReviewError('not_found', 'That essay was not found.')
  return row
}

async function memberName(db: Db, firmId: string, userId: string): Promise<string> {
  const { data } = await db.from('firm_members').select('display_name').eq('firm_id', firmId).eq('user_id', userId).maybeSingle()
  return data?.display_name?.trim() || 'Your counselor'
}

/** An essay's reviews, newest last, each with its items; and the items in the doc that belong to no review (made directly in Google Docs). */
export async function reviewsFor(who: ReviewCaller, documentId: string): Promise<{ reviews: Review[]; loose: ReviewItem[] }> {
  const essay = await essayOf(who, documentId)
  const [reviews, items] = await Promise.all([
    who.client.from('essay_reviews').select(REVIEW_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).order('sent_at', { ascending: true }).limit(100),
    who.client.from('essay_review_items').select(ITEM_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).order('created_at', { ascending: true }).limit(1000),
  ])
  if (reviews.error || items.error) throw failed()
  return reviewsFrom((reviews.data ?? []) as ReviewRow[], (items.data ?? []) as ItemRow[], await senderNames(who.client, who.firmId, (reviews.data ?? []) as ReviewRow[]))
}

async function senderNames(db: Db, firmId: string, reviews: ReviewRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(reviews.map((r) => r.sent_by).filter((id): id is string => Boolean(id)))]
  if (ids.length === 0) return new Map()
  const { data } = await db.from('firm_members').select('user_id, display_name').eq('firm_id', firmId).in('user_id', ids)
  return new Map(((data ?? []) as { user_id: string; display_name: string | null }[]).map((m) => [m.user_id, m.display_name?.trim() || 'Your counselor']))
}

/** Rows as reviews with their items. Exported for the student's read, which passes only what a student may see. */
export function reviewsFrom(reviews: ReviewRow[], items: ItemRow[], names: ReadonlyMap<string, string>): { reviews: Review[]; loose: ReviewItem[] } {
  return {
    reviews: reviews.map((r) => ({
      id: r.id,
      essayId: r.document_id,
      sentBy: (r.sent_by && names.get(r.sent_by)) || 'Your counselor',
      ...(r.line ? { line: r.line } : {}),
      sentAt: r.sent_at,
      items: items.filter((i) => i.review_id === r.id).map(itemFrom),
    })),
    loose: items.filter((i) => !i.review_id && i.place === 'doc').map(itemFrom),
  }
}

// ── Sending ──────────────────────────────────────────────────────────────────

/** The requests one held item becomes, at the place it fits. A suggested edit is a delete and an insert, written in the mode that makes them suggestions. */
export function requestsFor(item: HeldItem, range: { startIndex: number; endIndex: number }): DocsRequest[] {
  if (item.kind === 'comment') return [{ insertComment: { range, content: item.comment ?? '' } }]
  const out: DocsRequest[] = []
  // The insert first, at the start of the words: then the delete's range, moved along by what was inserted, still names the old words.
  const added = item.replacement ?? ''
  if (range.endIndex > range.startIndex) out.push({ deleteContentRange: { range } })
  if (added) out.push({ insertText: { location: { index: range.startIndex }, text: added } })
  return out
}

/**
 * The held items placed in the doc as it is now. Those that fit become
 * requests, ordered from the end of the doc to the start so earlier indexes
 * stay true; two that would touch the same words are not both written (the
 * later one is told the text changed, and the counselor can redo it).
 */
export function planReview(items: readonly HeldItem[], doc: EssayDoc): { requests: DocsRequest[]; written: number[]; changed: number[] } {
  const placed: { index: number; range: { startIndex: number; endIndex: number } }[] = []
  const changed: number[] = []
  items.forEach((item, index) => {
    const place = placeHeldItem({ quote: item.quote, before: item.before }, doc)
    // A comment needs words to sit on.
    if (!place.fits || (item.kind === 'comment' && place.range.endIndex <= place.range.startIndex)) return void changed.push(index)
    const clash = item.kind === 'suggestion' && placed.some((p) => items[p.index].kind === 'suggestion' && p.range.startIndex < place.range.endIndex && place.range.startIndex < p.range.endIndex)
    if (clash) return void changed.push(index)
    placed.push({ index, range: place.range })
  })
  placed.sort((a, b) => b.range.startIndex - a.range.startIndex || b.range.endIndex - a.range.endIndex)
  return { requests: placed.flatMap((p) => requestsFor(items[p.index], p.range)), written: placed.map((p) => p.index), changed }
}

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** Which of the doc's threads each written item became: the reader's own threads not known before, matched by their words. */
export function matchWritten(items: readonly HeldItem[], written: readonly number[], read: Pick<GoogleRead, 'threads'>, known: ReadonlySet<string>): Map<number, string> {
  const pool = read.threads.filter((t) => !known.has(`${t.kind}:${t.googleId}`) && t.authorIsReader !== false)
  const out = new Map<number, string>()
  const take = (index: number, fits: (t: (typeof pool)[number]) => boolean) => {
    if (out.has(index)) return
    const at = pool.findIndex((t) => t.kind === items[index].kind && fits(t))
    if (at >= 0) out.set(index, pool.splice(at, 1)[0].googleId)
  }
  // By the words first; then whatever of the same kind is left, in order.
  for (const index of written) take(index, (t) => (items[index].kind === 'comment' ? same(t.comment ?? '', items[index].comment ?? '') && same(t.quote, items[index].quote) : same(t.replacement ?? '', items[index].replacement ?? '') && same(t.quote, items[index].quote)))
  for (const index of written) take(index, (t) => (items[index].kind === 'comment' ? same(t.comment ?? '', items[index].comment ?? '') : same(t.replacement ?? '', items[index].replacement ?? '')))
  return out
}

export interface SendDeps {
  /** The caller's own Google connection. Absent: Google is not set up or the essay's docs are switched off. */
  connection?: (who: ReviewCaller) => DocConnection
  newId: () => string
}

/**
 * `Send review`. One review row, the items, at most one write to the doc, and
 * one chat message. Answers the review as sent.
 */
export async function sendReview(who: ReviewCaller, input: { documentId: string; line?: string; items: HeldItem[] }, deps: SendDeps): Promise<Review> {
  const essay = await essayOf(who, input.documentId)
  const items = input.items.filter((i) => (i.kind === 'comment' ? Boolean(i.comment?.trim()) && Boolean(i.quote) : i.quote !== '' || Boolean(i.replacement)))
  if (items.length === 0) throw new ReviewError('refused', 'There is nothing to send yet: no comment and no suggested edit.')
  if (items.length > REVIEW_ITEMS_MAX) throw new ReviewError('refused', `A review holds up to ${REVIEW_ITEMS_MAX} comments and suggested edits. Send this in two.`)
  if (!essay.current_version_id) throw new ReviewError('refused', 'This essay has no text yet, so there is nothing to review.')
  const line = input.line?.replace(/\s+/g, ' ').trim().slice(0, REVIEW_LINE_MAX) || undefined
  const name = await memberName(who.client, who.firmId, who.userId)
  const inDoc = Boolean(essay.drive_file_id && essay.google_doc_owner)

  // The doc first: nothing is recorded as sent that was not written.
  let googleIds = new Map<number, string>()
  let changed: number[] = []
  if (inDoc) {
    if (essay.google_doc_owner !== who.userId) throw new ReviewError('refused', 'This essay’s Google Doc is in another counselor’s Drive, so only they can send a review into it.')
    if (!deps.connection) throw new ReviewError('refused', 'Google Docs is not available right now, so the review was not sent. Your comments are still here.')
    const conn = deps.connection(who)
    const known = await knownThreads(who, essay.id)
    let sent = false
    for (let attempt = 0; attempt < 3 && !sent; attempt++) {
      const read = await readEssayDoc(conn, essay.drive_file_id!, deps.newId)
      const plan = planReview(items, read.doc)
      changed = plan.changed
      if (plan.requests.length === 0) {
        sent = true
        break
      }
      // Against the revision just read: if the doc moved in between, nothing is written and the items are placed again.
      const wrote = await writeReview(conn, essay.drive_file_id!, { requests: plan.requests, revision: read.doc.revision ?? '' })
      if (!wrote.ok) continue
      sent = true
      googleIds = matchWritten(items, plan.written, await readEssayDoc(conn, essay.drive_file_id!, deps.newId), known)
      // One written whose thread cannot be found again is not claimed as written.
      changed = [...changed, ...plan.written.filter((i) => !googleIds.has(i))]
    }
    if (!sent) throw new ReviewError('refused', 'The doc kept changing while the review was being sent, so nothing was written. Try again in a moment.')
  }

  const made = await who.service.from('essay_reviews').insert({ firm_id: who.firmId, student_id: essay.student_id, document_id: essay.id, sent_by: who.userId, line: line ?? null } as never).select(REVIEW_COLUMNS).single()
  if (made.error || !made.data) throw failed('The review was written but could not be recorded. Reload the essay.')
  const review = made.data as ReviewRow
  const rows = items.map((item, index) => ({
    firm_id: who.firmId,
    student_id: essay.student_id,
    document_id: essay.id,
    review_id: review.id,
    place: googleIds.has(index) ? 'doc' : 'held',
    kind: item.kind,
    google_id: googleIds.get(index) ?? null,
    author_user: who.userId,
    author_name: name.slice(0, 120),
    quote: item.quote,
    before_text: item.before.slice(-80),
    comment: item.kind === 'comment' ? (item.comment ?? '') : null,
    replacement: item.kind === 'suggestion' ? (item.replacement ?? '') : null,
    state: changed.includes(index) ? 'text_changed' : 'open',
  }))
  const put = await who.service.from('essay_review_items').insert(rows as never).select(ITEM_COLUMNS)
  if (put.error) throw failed('The review was written but its items could not be recorded. Reload the essay.')

  // The one chat message: the card. Its words are the counselor's line, or a plain one.
  const went = rows.filter((r) => r.state !== 'text_changed')
  if (went.length) {
    const card = await who.service.from('essay_comments').insert({ id: review.id, firm_id: who.firmId, student_id: essay.student_id, document_id: essay.id, version_id: essay.current_version_id, start_offset: 0, end_offset: 0, quote: '', body: line ?? reviewWords(went), kind: 'counselor', author_user: who.userId, review_id: review.id } as never)
    if (card.error) throw failed('The review was sent, but its message in the chat could not be posted. Reload the essay.')
  }
  return { id: review.id, essayId: essay.id, sentBy: name, ...(line ? { line } : {}), sentAt: review.sent_at, items: ((put.data ?? []) as ItemRow[]).map(itemFrom) }
}

/** "5 comments, 3 suggested edits". */
export function reviewWords(items: readonly { kind: string }[]): string {
  const comments = items.filter((i) => i.kind === 'comment').length
  const edits = items.length - comments
  const parts = [comments ? `${comments} ${comments === 1 ? 'comment' : 'comments'}` : '', edits ? `${edits} suggested ${edits === 1 ? 'edit' : 'edits'}` : ''].filter(Boolean)
  return parts.join(', ') || 'A review'
}

async function knownThreads(who: ReviewCaller, essayId: string): Promise<Set<string>> {
  const { data, error } = await who.client.from('essay_review_items').select('kind, google_id').eq('firm_id', who.firmId).eq('document_id', essayId).not('google_id', 'is', null).limit(2000)
  if (error) throw failed()
  return new Set(((data ?? []) as { kind: string; google_id: string }[]).map((r) => `${r.kind}:${r.google_id}`))
}

// ── Following the doc ────────────────────────────────────────────────────────

/**
 * Brings the essay's items up to date from a read of its doc: new comments
 * and suggestions made in Google Docs, changed states, ones that are gone.
 * The reader's own, made there, count as already sent (they join no review).
 * Marks a review finished the first time every item of it is handled. Never
 * throws: a read of the essay does not fail because its items could not be
 * followed.
 */
export async function followDoc(who: ReviewCaller, essay: { id: string; student_id: string }, read: Pick<GoogleRead, 'threads' | 'doc' | 'settled'>): Promise<void> {
  try {
    const had = await who.client.from('essay_review_items').select(ITEM_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).limit(2000)
    if (had.error) return
    const rows = (had.data ?? []) as ItemRow[]
    if (rows.length === 0 && read.threads.length === 0) return
    const name = await memberName(who.client, who.firmId, who.userId)
    const now = new Date().toISOString()
    const result = followReviewItems({ items: rows.map(itemFrom), threads: read.threads, text: cleanText(read.doc), who: () => ({ name, kind: 'counselor' }), now, newId: () => crypto.randomUUID() })
    // Google's own word on a suggestion that is gone beats the guess from the text.
    const said = new Map(read.settled.map((s) => [s.googleId, s.state]))
    const byId = new Map(rows.map((r) => [r.id, r]))
    for (const change of result.change) {
      const row = byId.get(change.id)
      if (!row) continue
      const state = row.kind === 'suggestion' && row.google_id && said.has(row.google_id) && (change.state === 'accepted' || change.state === 'rejected') ? said.get(row.google_id)! : change.state
      const reopened = state === 'open' || state === 'replied'
      await who.service
        .from('essay_review_items')
        .update({ state, ...(change.replies ? { replies: change.replies } : {}), ...(reopened ? { settled_at: null, settled_name: null, settled_by_user: null, settled_by_student_id: null } : change.settledAt && !row.settled_at ? { settled_at: change.settledAt } : {}) } as never)
        .eq('firm_id', who.firmId)
        .eq('id', row.id)
    }
    if (result.add.length) {
      const add = result.add.map((item) => ({
        firm_id: who.firmId,
        student_id: essay.student_id,
        document_id: essay.id,
        review_id: null,
        place: 'doc',
        kind: item.kind,
        google_id: item.googleId ?? null,
        author_user: item.authorKind === 'counselor' ? who.userId : null,
        author_name: item.author?.slice(0, 120) ?? null,
        quote: item.quote.slice(0, REVIEW_TEXT_MAX),
        before_text: item.before.slice(-80),
        comment: item.kind === 'comment' ? (item.comment ?? '').slice(0, REVIEW_TEXT_MAX) : null,
        replacement: item.kind === 'suggestion' ? (item.replacement ?? '').slice(0, REVIEW_TEXT_MAX) : null,
        replies: item.replies,
        state: item.state,
        settled_at: item.settledAt ?? null,
      }))
      // Two reads at once may both see a new thread: the second insert is passed over.
      await who.service.from('essay_review_items').upsert(add.filter((a) => a.google_id) as never, { onConflict: 'document_id,kind,google_id', ignoreDuplicates: true })
    }
    await markFinished(who.service, who.firmId, essay.id)
  } catch {
    // The essay still opens.
  }
}

/** Sets `finished_at` on each review of the essay whose items are all handled, once. */
export async function markFinished(service: Db, firmId: string, essayId: string): Promise<void> {
  const open = await service.from('essay_reviews').select('id').eq('firm_id', firmId).eq('document_id', essayId).is('finished_at', null).limit(50)
  if (open.error || (open.data ?? []).length === 0) return
  const items = await service.from('essay_review_items').select('review_id, state').eq('firm_id', firmId).eq('document_id', essayId).not('review_id', 'is', null).limit(2000)
  if (items.error) return
  for (const review of (open.data ?? []) as { id: string }[]) {
    const mine = ((items.data ?? []) as { review_id: string; state: string }[]).filter((i) => i.review_id === review.id && i.state !== 'text_changed')
    if (mine.length && mine.every((i) => (HANDLED_STATES as readonly string[]).includes(i.state))) await service.from('essay_reviews').update({ finished_at: new Date().toISOString() } as never).eq('firm_id', firmId).eq('id', review.id).is('finished_at', null)
  }
}

// ── Settling from Platinum ───────────────────────────────────────────────────

export type SettleAct = 'accept' | 'reject' | 'reply' | 'resolve' | 'reopen' | 'drop'

/** The Docs API's own request for one act on one item that is in the doc. */
export function settleRequest(item: Pick<ReviewItem, 'kind' | 'googleId'>, act: SettleAct, body?: string): DocsRequest | undefined {
  if (!item.googleId) return undefined
  if (item.kind === 'suggestion') return act === 'accept' ? { acceptSuggestion: { suggestionId: item.googleId } } : act === 'reject' ? { rejectSuggestion: { suggestionId: item.googleId } } : undefined
  if (act === 'reply') return body?.trim() ? { addCommentReply: { commentId: item.googleId, post: { content: body.trim() } } } : undefined
  if (act === 'resolve') return { addCommentReply: { commentId: item.googleId, post: { commentAction: 'RESOLVE' } } }
  if (act === 'reopen') return { addCommentReply: { commentId: item.googleId, post: { commentAction: 'REOPEN' } } }
  return undefined
}

/** What an act leaves an item as. Undefined: the act does not fit the item. */
export function stateAfter(item: Pick<ReviewItem, 'kind' | 'state'>, act: SettleAct): ReviewItemState | undefined {
  if (item.kind === 'suggestion') return act === 'accept' ? 'accepted' : act === 'reject' ? 'rejected' : undefined
  return act === 'reply' ? 'replied' : act === 'resolve' ? 'resolved' : act === 'reopen' ? 'open' : undefined
}

/**
 * A member settles one item: Accept or Reject a suggested edit, Reply to or
 * Resolve a comment, or drop one of their own that was never written ("The
 * text changed"). In a doc this is the Docs API's request on the member's own
 * connection, so Google records who.
 */
export async function settleItem(who: ReviewCaller, input: { itemId: string; act: SettleAct; body?: string }, deps: SendDeps): Promise<ReviewItem> {
  const { data, error } = await who.client.from('essay_review_items').select(ITEM_COLUMNS).eq('firm_id', who.firmId).eq('id', input.itemId).maybeSingle()
  if (error) throw failed()
  const row = data as ItemRow | null
  if (!row) throw new ReviewError('not_found', 'That item was not found.')
  const essay = await essayOf(who, row.document_id)
  const item = itemFrom(row)
  if (input.act === 'drop') {
    if (row.state !== 'text_changed' || row.author_user !== who.userId) throw new ReviewError('refused', 'Only an item of yours that was not written can be dropped.')
    const gone = await who.service.from('essay_review_items').delete().eq('firm_id', who.firmId).eq('id', row.id).eq('state', 'text_changed')
    if (gone.error) throw failed('The item could not be dropped.')
    return item
  }
  const state = stateAfter(item, input.act)
  if (!state || row.state === 'text_changed') throw new ReviewError('refused', 'That cannot be done to this item.')
  const body = input.body?.trim().slice(0, REVIEW_TEXT_MAX)
  if (input.act === 'reply' && !body) throw new ReviewError('refused', 'Write the reply first.')
  const name = await memberName(who.client, who.firmId, who.userId)
  if (row.place === 'doc') {
    const request = settleRequest(item, input.act, body)
    if (!request || !essay.drive_file_id) throw new ReviewError('refused', 'That cannot be done to this item.')
    if (essay.google_doc_owner !== who.userId || !deps.connection) throw new ReviewError('refused', 'This essay’s Google Doc is not open to your Google connection, so do this in Google Docs.')
    const done = await settleInDoc(deps.connection(who), essay.drive_file_id, [request])
    if (!done.ok) throw new ReviewError('refused', 'The doc changed. Reload the essay and try again.')
  }
  const settled = state === 'open' || state === 'replied' ? { settled_at: null, settled_name: null, settled_by_user: null } : { settled_at: new Date().toISOString(), settled_name: name.slice(0, 120), settled_by_user: who.userId }
  const replies = input.act === 'reply' ? [...item.replies, { author: name, authorKind: 'counselor' as const, body: body!, at: new Date().toISOString() }] : item.replies
  // A counselor's reply to their own comment is not the student's answer: the item stays open for them.
  const next = input.act === 'reply' && row.author_user === who.userId ? row.state : state
  const write = await who.service.from('essay_review_items').update({ state: next, replies, ...settled } as never).eq('firm_id', who.firmId).eq('id', row.id).select(ITEM_COLUMNS).single()
  if (write.error || !write.data) throw failed('The item could not be saved.')
  await markFinished(who.service, who.firmId, essay.id)
  return itemFrom(write.data as ItemRow)
}
