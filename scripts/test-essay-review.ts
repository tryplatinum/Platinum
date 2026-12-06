// Offline checks of the review functions (shared/essayReview.ts): review items
// followed from the Google Doc's threads, and a held item placed in the doc
// before it is sent. No keys, no network, no database: both are pure, so every
// case is plain data in and plain data out. Only invented people.

import { isDeepStrictEqual } from 'node:util'
import { followReviewItems, placeHeldItem } from '../shared/essayReview.js'
import { blockText, cleanText, emptyParagraph, reviewItem, type Block, type DocThread, type EssayDoc, type FollowReviewItems, type LockedBlock, type ParagraphBlock, type ReviewItem, type Run } from '../shared/essayWorkspace.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const show = (value: unknown): string => JSON.stringify(value)

// ── Following: the pieces ────────────────────────────────────────────────────

const NOW = '2026-12-06T10:00:00.000Z'
const COUNSELOR = 'alvarez@example.test'
const STUDENT = 'maya@example.test'

/** Who an address is. No address: the person whose connection read the doc, here the counselor. */
const who: Parameters<FollowReviewItems>[0]['who'] = (email) =>
  email === undefined || email === COUNSELOR ? { name: 'Ms. Alvarez', kind: 'counselor' } : email === STUDENT ? { name: 'Maya Chen', kind: 'student' } : { kind: 'other' }

const item = (extra: Partial<ReviewItem> = {}): ReviewItem => ({ id: 'i1', essayId: 'e1', reviewId: 'r1', where: 'doc', kind: 'comment', googleId: 'g1', author: 'Ms. Alvarez', authorKind: 'counselor', quote: 'the river', before: 'down to ', comment: 'Say which river.', replies: [], state: 'open', createdAt: '2026-12-01T09:00:00.000Z', ...extra })
const suggestion = (extra: Partial<ReviewItem> = {}): ReviewItem => item({ kind: 'suggestion', googleId: 's1', comment: undefined, quote: 'ran', before: 'I ', replacement: 'walked', ...extra })
const thread = (extra: Partial<DocThread> = {}): DocThread => ({ googleId: 'g1', kind: 'comment', authorName: 'Ms. Alvarez', authorUser: 'users/1', authorIsReader: true, quote: 'the river', before: 'down to ', comment: 'Say which river.', resolved: false, replies: [], ...extra })
const reply = (extra: Partial<DocThread['replies'][number]> = {}): DocThread['replies'][number] => ({ authorName: 'Maya Chen', authorUser: 'users/2', authorEmail: STUDENT, body: 'The Hanlow, behind the school.', at: '2026-12-05T08:00:00.000Z', ...extra })

function follow(items: ReviewItem[], threads: DocThread[], text = '') {
  let n = 0
  return followReviewItems({ items, threads, text, who, now: NOW, newId: () => `new${++n}` })
}

// ── Following: a thread with no item ─────────────────────────────────────────
{
  const out = follow([item()], [thread(), thread({ googleId: 'g2', authorName: 'Maya Chen', authorUser: 'users/2', authorIsReader: undefined, authorEmail: STUDENT, quote: 'my brother', before: 'and ', comment: 'Should I name him?', createdAt: '2026-12-04T12:00:00.000Z' })])
  const made = out.add[0]
  check('a thread with no item is added, and a thread with one is not', out.add.length === 1 && made?.googleId === 'g2', show(out.add.map((i) => i.googleId)))
  check('the new item is in the doc, open, with the thread’s words', made?.where === 'doc' && made.state === 'open' && made.kind === 'comment' && made.quote === 'my brother' && made.before === 'and ' && made.comment === 'Should I name him?', show(made))
  check('its author is named from the address: the student', made?.author === 'Maya Chen' && made.authorKind === 'student')
  check('it takes its id from newId, its essay from the items given, its time from the thread, and no review', made?.id === 'new1' && made.essayId === 'e1' && made.createdAt === '2026-12-04T12:00:00.000Z' && made.reviewId === undefined, show(made))
  check('a new item is a whole review item by the contract’s own schema', reviewItem.safeParse(made).success)
  check('an item that matches its thread and has not changed is not in the changes', out.change.length === 0, show(out.change))
}
{
  const out = follow([], [thread({ googleId: 'g9' })])
  check('a thread by the reader with no address is the counselor’s: who(undefined) answers', out.add[0]?.authorKind === 'counselor' && out.add[0].author === 'Ms. Alvarez' && out.add[0].state === 'open', show(out.add[0]))
  check('with no items given the new item has an empty essay id for the caller to fill, and now as its time', out.add[0]?.essayId === '' && out.add[0].createdAt === NOW)
}
{
  const out = follow([], [thread({ googleId: 'g3', authorName: 'Dana Whitlock', authorUser: 'users/7', authorIsReader: undefined })])
  check('a thread by someone else with no address is “other” under Google’s name, and nobody is asked', out.add[0]?.authorKind === 'other' && out.add[0].author === 'Dana Whitlock', show(out.add[0]))
}
{
  const out = follow([], [thread({ googleId: 'g4', authorName: undefined, authorUser: undefined, authorIsReader: undefined, replies: [reply()] })])
  check('a thread with no author at all is added as “other” with no name', out.add.length === 1 && out.add[0].authorKind === 'other' && out.add[0].author === undefined, show(out.add[0]))
  check('a reply cannot be told from an author nobody named, so the thread stays open', out.add[0]?.state === 'open' && out.add[0].replies.length === 1)
}
{
  const out = follow([], [thread({ googleId: 'dup', comment: 'first' }), thread({ googleId: 'dup', comment: 'second' }), thread({ googleId: '' })])
  check('two threads with one id make one item, the first; a thread with no id makes none', out.add.length === 1 && out.add[0].comment === 'first', show(out.add.map((i) => i.comment)))
}
{
  const out = follow([], [thread({ googleId: 'same' }), thread({ googleId: 'same', kind: 'suggestion', comment: undefined, quote: 'ran', before: 'I ', replacement: 'walked' })])
  check('a comment and a suggestion with one id are two things', out.add.length === 2 && out.add[1].kind === 'suggestion' && out.add[1].replacement === 'walked' && out.add[1].comment === undefined, show(out.add.map((i) => i.kind)))
}
{
  const out = follow([], [thread({ googleId: 'g5', resolved: true }), thread({ googleId: 'g6', authorEmail: COUNSELOR, replies: [reply()] }), thread({ googleId: 's7', kind: 'suggestion', comment: undefined, quote: '', before: 'I ', replacement: 'really ', replies: [reply()] })])
  check('a new thread already resolved is added resolved, settled now', out.add[0]?.state === 'resolved' && out.add[0].settledAt === NOW)
  check('a new thread already answered by someone else is added replied, with the reply named', out.add[1]?.state === 'replied' && isDeepStrictEqual(out.add[1].replies, [{ author: 'Maya Chen', authorKind: 'student', body: 'The Hanlow, behind the school.', at: '2026-12-05T08:00:00.000Z' }]), show(out.add[1]?.replies))
  check('a new suggestion is open even with a reply, and an insertion keeps its empty quote', out.add[2]?.state === 'open' && out.add[2].quote === '' && out.add[2].replacement === 'really ' && out.add[2].replies.length === 1)
}
{
  const out = follow([], [thread({ googleId: 'long', quote: 'q'.repeat(2500), before: `${'a'.repeat(90)}END`, comment: 'c'.repeat(2500) })])
  check('over-long words from the doc are cut to the contract’s limits, keeping the end of `before`', out.add[0]?.quote.length === 2000 && out.add[0].comment?.length === 2000 && out.add[0].before.length === 80 && out.add[0].before.endsWith('END') && reviewItem.safeParse(out.add[0]).success)
}

// ── Following: a comment still in the doc ────────────────────────────────────
{
  const out = follow([item()], [thread({ replies: [reply()] })])
  check('a comment that gained a reply from someone else is replied, with the replies', out.change.length === 1 && out.change[0].id === 'i1' && out.change[0].state === 'replied' && out.change[0].replies?.length === 1 && out.change[0].replies[0].authorKind === 'student', show(out.change))
  check('replied is not settled: no settled time', out.change[0]?.settledAt === undefined && out.change[0]?.settledBy === undefined)
}
{
  const out = follow([item()], [thread({ replies: [reply({ authorName: 'Ms. Alvarez', authorUser: 'users/1', authorEmail: undefined, authorIsReader: true, body: 'One more thought.' })] })])
  check('a reply by the comment’s own author leaves it open, and the reply is still kept', out.change.length === 1 && out.change[0].state === 'open' && out.change[0].replies?.[0].authorKind === 'counselor' && out.change[0].replies[0].author === 'Ms. Alvarez', show(out.change))
}
{
  const sameUser = follow([item()], [thread({ replies: [reply({ authorName: 'A. Alvarez', authorUser: 'users/1', authorEmail: undefined })] })])
  check('the same Google user under another display name is still the author', sameUser.change[0]?.state === 'open')
  const byEmail = follow([item()], [thread({ authorUser: undefined, authorEmail: COUNSELOR, replies: [reply({ authorUser: undefined, authorEmail: ' Alvarez@Example.test ' })] }), thread({ googleId: 'gx', authorUser: undefined, authorEmail: COUNSELOR, replies: [reply({ authorUser: undefined })] })])
  check('with no user ids the addresses are compared, whatever their case', byEmail.change[0]?.state === 'open' && byEmail.add[0]?.state === 'replied', show([byEmail.change, byEmail.add[0]?.state]))
  const byName = follow([item()], [thread({ authorUser: undefined, authorIsReader: undefined, replies: [reply({ authorUser: undefined, authorEmail: undefined })] })])
  check('with neither, the display names are compared', byName.change[0]?.state === 'replied')
}
{
  const out = follow([item()], [thread({ resolved: true, replies: [reply()] })])
  check('a comment marked resolved is resolved, settled now, even with a reply', out.change[0]?.state === 'resolved' && out.change[0].settledAt === NOW, show(out.change))
}
{
  const settled = { state: 'resolved' as const, settledAt: '2026-12-02T09:00:00.000Z' }
  const reopened = follow([item(settled)], [thread()])
  check('a resolved comment reopened is open again', reopened.change.length === 1 && reopened.change[0].state === 'open' && reopened.change[0].settledAt === undefined && reopened.change[0].replies === undefined, show(reopened.change))
  const kept = [{ author: 'Maya Chen', authorKind: 'student' as const, body: 'The Hanlow, behind the school.', at: '2026-12-05T08:00:00.000Z' }]
  const withReply = follow([item({ ...settled, replies: kept })], [thread({ replies: [reply()] })])
  check('reopened with a reply from someone else, it is replied; replies that did not change are not sent again', withReply.change[0]?.state === 'replied' && withReply.change[0].replies === undefined, show(withReply.change))
  const still = follow([item({ ...settled, replies: kept })], [thread({ resolved: true, replies: [reply()] })])
  check('a resolved comment still resolved, same replies, is no change at all', still.change.length === 0, show(still.change))
  const more = follow([item({ state: 'replied', replies: kept })], [thread({ replies: [reply(), reply({ body: 'Or should I leave it out?', at: '2026-12-05T09:00:00.000Z' })] })])
  check('a second reply changes the replies and not the state', more.change.length === 1 && more.change[0].state === 'replied' && more.change[0].replies?.length === 2)
}

// ── Following: a thread that is gone ─────────────────────────────────────────
{
  const out = follow([item({ state: 'replied' })], [])
  check('a comment gone from the doc is resolved, settled now', out.change.length === 1 && out.change[0].state === 'resolved' && out.change[0].settledAt === NOW && out.add.length === 0, show(out))
  const done = follow([item({ state: 'resolved', settledAt: '2026-12-02T09:00:00.000Z' }), suggestion({ id: 'i2', state: 'accepted' }), suggestion({ id: 'i3', googleId: 's3', state: 'rejected' })], [], 'I ran home.')
  check('an item already resolved, accepted or rejected whose thread is gone stays as it is', done.change.length === 0, show(done.change))
}
{
  check('a gone suggestion whose replacement is where the quote was is accepted, settled now', isDeepStrictEqual(follow([suggestion()], [], 'Then I walked home.').change, [{ id: 'i1', state: 'accepted', settledAt: NOW }]))
  check('a gone suggestion whose quote still stands is rejected, settled now', isDeepStrictEqual(follow([suggestion()], [], 'Then I ran home.').change, [{ id: 'i1', state: 'rejected', settledAt: NOW }]))
  check('neither the quote nor the replacement there any more: rejected', follow([suggestion()], [], 'We drove home.').change[0]?.state === 'rejected')
  check('the replacement somewhere else, not after `before`, is not an acceptance', follow([suggestion()], [], 'You ran home. They walked.').change[0]?.state === 'rejected')
}
{
  const removal = suggestion({ quote: ' very', before: 'It was', replacement: '' })
  check('a removal whose quote is gone is accepted', follow([removal], [], 'It was cold.').change[0]?.state === 'accepted')
  check('a removal whose quote still stands is rejected', follow([removal], [], 'It was very cold.').change[0]?.state === 'rejected')
  check('a removal with no replacement field at all is read the same way', follow([suggestion({ quote: ' very', before: 'It was', replacement: undefined })], [], 'It was cold.').change[0]?.state === 'accepted')
  check('a removal: the same words standing elsewhere do not hide an acceptance', follow([removal], [], 'It was cold. She was very tired.').change[0]?.state === 'accepted')
  check('a removal: the words before rewritten and the quote kept is rejected', follow([removal], [], 'That night felt very cold.').change[0]?.state === 'rejected')
}
{
  const insertion = suggestion({ quote: '', before: 'I ', replacement: 'really ' })
  check('an insertion now in the essay after `before` is accepted', follow([insertion], [], 'I really ran home.').change[0]?.state === 'accepted')
  check('an insertion not in the essay is rejected', follow([insertion], [], 'I ran home.').change[0]?.state === 'rejected')
  check('a suggestion with neither a quote nor a replacement is rejected', follow([suggestion({ quote: '', replacement: '' })], [], 'I ran home.').change[0]?.state === 'rejected')
}
{
  const twice = suggestion({ quote: 'ran', before: 'I ', replacement: 'walked' })
  check('the same words twice, one edited: accepted', follow([twice], [], 'I walked home. Then I ran again.').change[0]?.state === 'accepted')
  check('the same words twice, none edited: rejected', follow([twice], [], 'I ran home. Then I ran again.').change[0]?.state === 'rejected')
  const longer = suggestion({ quote: 'ran fast', before: 'I ', replacement: 'ran' })
  check('a replacement that is the start of the quote: the quote still whole is rejected', follow([longer], [], 'I ran fast today.').change[0]?.state === 'rejected')
  check('a replacement that is the start of the quote: the rest gone is accepted', follow([longer], [], 'I ran today.').change[0]?.state === 'accepted')
  const grown = suggestion({ quote: 'ran', before: 'I ', replacement: 'ran fast' })
  check('a replacement that starts with the quote: accepted when the whole of it is there', follow([grown], [], 'I ran fast today.').change[0]?.state === 'accepted' && follow([grown], [], 'I ran today.').change[0]?.state === 'rejected')
}
{
  const across = suggestion({ quote: 'the end.A new start', before: 'This was ', replacement: 'over. A beginning' })
  check('a suggestion over two paragraphs is found whichever way its parts were joined', follow([across], [], 'This was the end.\nA new start today.').change[0]?.state === 'rejected' && follow([across], [], 'This was over. A beginning today.').change[0]?.state === 'accepted')
  const cjk = suggestion({ quote: '跑步', before: '我每天', replacement: '散步' })
  check('Chinese text: accepted and rejected are told the same way', follow([cjk], [], '我每天散步回家。').change[0]?.state === 'accepted' && follow([cjk], [], '我每天跑步回家。').change[0]?.state === 'rejected')
}
{
  const back = follow([suggestion({ state: 'accepted', settledAt: '2026-12-02T09:00:00.000Z' })], [thread({ googleId: 's1', kind: 'suggestion', comment: undefined, quote: 'ran', before: 'I ', replacement: 'walked', replies: [reply()] })])
  check('a suggestion that is in the doc is open, and a reply does not make it replied', back.change.length === 1 && back.change[0].state === 'open' && back.change[0].replies?.length === 1 && back.change[0].settledAt === undefined, show(back.change))
}

// ── Following: what is never touched ─────────────────────────────────────────
{
  const held = item({ id: 'h1', where: 'held', googleId: undefined, reviewId: undefined })
  const heldWithId = item({ id: 'h2', where: 'held', googleId: 'g1' })
  const changed = item({ id: 'x1', googleId: 'g7', state: 'text_changed' })
  const changedInDoc = item({ id: 'x2', googleId: 'g8', state: 'text_changed' })
  const noId = item({ id: 'n1', googleId: undefined })
  const out = follow([held, heldWithId, changed, changedInDoc, noId], [thread({ resolved: true, replies: [reply()] }), thread({ googleId: 'g8', resolved: true })])
  check('held items, text_changed items and items with no Google id are never changed, thread or no thread', out.change.length === 0, show(out.change))
  check('a thread whose id an untouched item carries is not added a second time', out.add.length === 0, show(out.add))
}
{
  const out = follow([item({ id: 'a' }), item({ id: 'b' })], [thread({ resolved: true })])
  check('two items with one Google id both follow the thread', out.change.map((c) => `${c.id}:${c.state}`).join(' ') === 'a:resolved b:resolved' && out.add.length === 0)
  const mixed = follow([item({ googleId: 'same' })], [thread({ googleId: 'same', kind: 'suggestion', comment: undefined, replacement: 'x' })])
  check('a suggestion with a comment item’s id is not that item’s thread: the comment is gone, the suggestion is new', mixed.change[0]?.state === 'resolved' && mixed.add.length === 1 && mixed.add[0].kind === 'suggestion')
}
{
  const items = [item(), suggestion({ id: 'i2' }), item({ id: 'h1', where: 'held', googleId: undefined })]
  const threads = [thread({ replies: [reply()] }), thread({ googleId: 'g2' })]
  const was = structuredClone({ items, threads })
  const out = follow(items, threads, 'I walked home.')
  check('the input is not changed', isDeepStrictEqual({ items, threads }, was))
  check('nothing is deleted: every answer is an addition or a change to an item that was given', out.change.every((c) => items.some((i) => i.id === c.id)) && new Set(out.change.map((c) => c.id)).size === out.change.length && out.add.every((a) => !items.some((i) => i.id === a.id)))
  check('nothing in, nothing out', isDeepStrictEqual(follow([], []), { add: [], change: [] }))
}

// ── Placing: building documents ──────────────────────────────────────────────

const para = (id: string, text: string | Run[]): ParagraphBlock => ({ ...emptyParagraph(id), runs: typeof text === 'string' ? (text ? [{ text }] : []) : text })
const locked = (id: string, what: LockedBlock['what'] = 'table'): LockedBlock => ({ type: 'locked', id, what })
const inserted = (text: string, held = false): Run => ({ text, suggestion: { id: `ins-${text}`, kind: 'insert', ...(held ? { held: true } : {}) } })
const deleted = (text: string, held = false): Run => ({ text, suggestion: { id: `del-${text}`, kind: 'delete', ...(held ? { held: true } : {}) } })

/**
 * A document as Google returns it: every block has its place, counted the way
 * the Docs API counts. A held insertion is not in the doc and takes no room.
 */
function asRead(blocks: Block[]): EssayDoc {
  let index = 1
  return {
    blocks: blocks.map((b): Block => {
      const length = b.type === 'paragraph' ? b.runs.filter((r) => !(r.suggestion?.held && r.suggestion.kind === 'insert')).reduce((n, r) => n + r.text.length, 0) + 1 : 2
      const at = { start: index, end: index + length }
      index += length
      return { ...b, at }
    }),
  }
}

/** What the doc holds between two indexes, worked out apart from the function: every character the doc has, in order, from index 1. */
function docSlice(doc: EssayDoc, range: { startIndex: number; endIndex: number }): string {
  let all = ''
  for (const b of doc.blocks) {
    if (b.type !== 'paragraph') all += '\u0000\u0000'
    else all += `${b.runs.filter((r) => !(r.suggestion?.held && r.suggestion.kind === 'insert')).map((r) => r.text).join('')}\n`
  }
  return all.slice(range.startIndex - 1, range.endIndex - 1)
}

const place = (doc: EssayDoc, quote: string, before = '') => placeHeldItem({ quote, before }, doc)
/** Fits, at a range that holds exactly the quote. */
function fitsAt(doc: EssayDoc, quote: string, before: string, startIndex: number): boolean {
  const out = place(doc, quote, before)
  return out.fits && out.range.startIndex === startIndex && out.range.endIndex === startIndex + quote.length && docSlice(doc, out.range) === quote
}

// ── Placing ──────────────────────────────────────────────────────────────────
{
  const doc = asRead([para('p1', 'We walked down to the river.'), para('p2', 'My brother carried the net.')])
  check('a quote found once is placed at the doc’s own indexes', fitsAt(doc, 'the river', '', 19), show(place(doc, 'the river')))
  check('a quote in the second paragraph is counted past the first one’s newline', fitsAt(doc, 'My brother', '', 30), show(place(doc, 'My brother')))
  check('with `before` right before it, the same place', fitsAt(doc, 'the river', 'down to ', 19))
  check('with a `before` that is not what comes before it, it does not fit, even though the quote stands once', place(doc, 'the river', 'up to ').fits === false)
  check('a quote that is not in the doc does not fit', place(doc, 'the ocean').fits === false)
  check('letter case is as in the doc', place(doc, 'The River').fits === false)
  check('spaces are as in the doc: two for one does not fit', place(doc, 'the  river').fits === false && place(doc, 'the river ', '').fits === false)
  check('a whole paragraph can be quoted', fitsAt(doc, 'My brother carried the net.', '', 30))
}
{
  const doc = asRead([para('p1', 'I ran home. Then I ran again.'), para('p2', 'Nobody ran after me.')])
  check('the same words three times and no `before`: it does not fit', place(doc, 'ran').fits === false)
  check('`before` picks the one meant', fitsAt(doc, 'ran', 'Then I ', 20) && fitsAt(doc, 'ran', 'Nobody ', 38), show([place(doc, 'ran', 'Then I '), place(doc, 'ran', 'Nobody ')]))
  check('a `before` that still fits two places does not fit', place(doc, 'ran', 'I ').fits === false)
  const same = asRead([para('p1', 'aaa')])
  check('places that overlap are still two places', place(same, 'aa').fits === false)
}
{
  const doc = asRead([para('p1', [{ text: 'We walked ' }, { text: 'down to', bold: true }, { text: ' the ', italic: true, comments: ['c1'] }, { text: 'river.', highlight: 'yellow' }])])
  check('a quote split over runs with different marks is found', fitsAt(doc, 'down to the river', '', 11), show(place(doc, 'down to the river')))
  check('and so is its `before`', fitsAt(doc, 'the river', 'walked down to ', 19))
}
{
  const doc = asRead([para('p1', 'This was the end.'), para('p2', 'A new start came.'), para('p3', '')])
  const out = place(doc, 'the end.\nA new start')
  check('a quote over two paragraphs, both there, fits and covers the newline between them', out.fits && out.range.startIndex === 10 && out.range.endIndex === 30 && docSlice(doc, out.range) === 'the end.\nA new start', show(out))
  check('the same quote without the newline does not fit: whitespace is exact', place(doc, 'the end.A new start').fits === false && place(doc, 'the end. A new start').fits === false)
  check('`before` may reach back over a paragraph’s end', fitsAt(doc, 'A new', 'end.\n', 19))
  const gone = asRead([para('p1', 'This was the end.'), para('p9', 'Something else.'), para('p2', 'A new start came.')])
  check('a paragraph now between the two: it does not fit', place(gone, 'the end.\nA new start').fits === false)
  const one = asRead([para('p1', 'This was the end.')])
  check('the second paragraph gone: it does not fit', place(one, 'the end.\nA new start').fits === false)
}
{
  const doc = asRead([para('p1', 'Before the table.'), locked('l1'), para('p2', 'After the table.')])
  check('a quote across a locked block does not fit', place(doc, 'table.\nAfter').fits === false && place(doc, 'table.After').fits === false)
  check('paragraphs on either side of a locked block are still placed, past its indexes', fitsAt(doc, 'After', '', 21) && fitsAt(doc, 'Before', '', 1), show(place(doc, 'After')))
  check('a `before` across a locked block does not fit', place(doc, 'After', 'table.\n').fits === false)
  const only = asRead([locked('l1'), locked('l2', 'image')])
  check('a doc of locked blocks only: nothing fits, since a locked block has no words', place(only, 'cell text').fits === false && place(only, '').fits === false)
}
{
  check('an empty doc: nothing fits', place({ blocks: [] }, 'anything').fits === false && place(asRead([para('p1', '')]), 'anything').fits === false)
  const doc = asRead([para('p1', 'I ran home.')])
  check('an empty quote with no `before` does not fit', place(doc, '').fits === false)
  const point = place(doc, '', 'I ')
  check('an empty quote with a `before` found once is the empty range right after it', point.fits && point.range.startIndex === 3 && point.range.endIndex === 3, show(point))
  check('an empty quote whose `before` is found twice does not fit', place(asRead([para('p1', 'I ran and I ran.')]), '', 'I ').fits === false)
}
{
  // The doc holds "I really ran home." with "really " a suggested insertion: the essay still says "I ran home."
  const doc = asRead([para('p1', [{ text: 'I ' }, inserted('really '), { text: 'ran home.' }])])
  check('the clean text leaves an open insertion out', cleanText(doc) === 'I ran home.')
  check('a quote of the insertion’s own words does not fit: they are not in the essay', place(doc, 'really').fits === false)
  check('a quote with an open insertion in the middle of it does not fit', place(doc, 'I ran').fits === false)
  check('a quote right after an insertion is placed past it', fitsAt(doc, 'ran home', '', 10), show(place(doc, 'ran home')))
  check('a quote right before an insertion stops short of it', fitsAt(doc, 'I ', '', 1))
  check('`before` is read in the essay’s words, over the insertion', fitsAt(doc, 'ran', 'I ', 10))
  const edges = asRead([para('p1', [{ text: 'One.' }, inserted(' Added.')]), para('p2', [inserted('More. '), { text: 'Two.' }])])
  check('an insertion at a paragraph’s end or start is not crossed either', place(edges, 'One.\nTwo.').fits === false && fitsAt(edges, 'Two.', '', 19) && fitsAt(edges, 'One.', '', 1), show(place(edges, 'Two.')))
}
{
  const doc = asRead([para('p1', [{ text: 'It was ' }, deleted('very '), { text: 'cold.' }])])
  check('an open deletion is still essay words: a quote on it and over it fits', fitsAt(doc, 'very', '', 8) && fitsAt(doc, 'was very cold', '', 4))
  // A held edit of the counselor's own: "very " to go, "bitterly " to come. Only the deletion's words are in the doc.
  const held = asRead([para('p1', [{ text: 'It was ' }, deleted('very ', true), inserted('bitterly ', true), { text: 'cold.' }])])
  check('a held insertion is not in the doc: it takes no index and breaks no quote', fitsAt(held, 'was very cold', '', 4) && fitsAt(held, 'cold', 'very ', 13) && place(held, 'bitterly').fits === false, show(place(held, 'was very cold')))
}
{
  const doc = asRead([para('p1', '我每天跑步回家。'), para('p2', '弟弟也跑步。')])
  check('Chinese text: the same words twice do not fit without `before`', place(doc, '跑步').fits === false)
  check('Chinese text: `before` picks one, counted a character an index', fitsAt(doc, '跑步', '每天', 4) && fitsAt(doc, '跑步', '也', 13), show(place(doc, '跑步', '也')))
  const pairs = asRead([para('p1', 'A 😀 day at the 𠮷野 shop.')])
  check('a character of two code units counts two, as the Docs API counts', fitsAt(pairs, 'day', '', 6) && fitsAt(pairs, '𠮷野', '', 17) && fitsAt(pairs, 'shop', '野 ', 21), show(place(pairs, 'shop')))
}
{
  const typed: EssayDoc = { blocks: [...asRead([para('p1', 'In the doc.')]).blocks, para('p2', 'Typed here, not sent yet.')] }
  check('a paragraph with no place in the doc cannot hold an item', place(typed, 'Typed here').fits === false && place(typed, 'doc.\nTyped').fits === false && fitsAt(typed, 'In the doc', '', 1))
  const wrong = asRead([para('p1', 'In the doc.'), para('p2', 'Second one.')])
  const bent: EssayDoc = { blocks: wrong.blocks.map((b) => (b.id === 'p2' && b.at ? { ...b, at: { start: b.at.start, end: b.at.end + 3 } } : b)) }
  check('a paragraph whose place is not as long as its text is not trusted', place(bent, 'Second').fits === false && fitsAt(bent, 'In the doc', '', 1))
  const apart = asRead([para('p1', 'First one.'), para('p2', 'Second one.')])
  const moved: EssayDoc = { blocks: apart.blocks.map((b) => (b.id === 'p2' && b.at ? { ...b, at: { start: b.at.start + 5, end: b.at.end + 5 } } : b)) }
  check('two paragraphs not side by side in the doc are not crossed, and each is still placed', place(moved, 'one.\nSecond').fits === false && fitsAt(moved, 'First', '', 1) && place(moved, 'Second').fits === true)
}
{
  const doc = asRead([para('p1', [{ text: 'We walked ' }, { text: 'down', bold: true }, inserted(' slowly'), { text: ' to the river.' }]), locked('l1'), para('p2', 'My brother carried the net.')])
  const was = structuredClone(doc)
  place(doc, 'the river', 'to ')
  place(doc, 'net.\n')
  check('the doc is not changed', isDeepStrictEqual(doc, was))
  // Every stretch of the essay's words that fits must come back as a range holding exactly those words.
  const words = doc.blocks.filter((b): b is ParagraphBlock => b.type === 'paragraph').map((b) => blockText(b))
  let bad = ''
  let fitted = 0
  for (const line of words) {
    for (let s = 0; s < line.length; s++) {
      for (let e = s + 1; e <= Math.min(line.length, s + 12); e++) {
        const quote = line.slice(s, e)
        const out = place(doc, quote)
        if (!out.fits) continue
        fitted++
        if (docSlice(doc, out.range) !== quote && !bad) bad = `${show(quote)} came back as ${show(docSlice(doc, out.range))}`
      }
    }
  }
  check('every placed quote’s range holds exactly the quote, over every short stretch of a mixed doc', bad === '' && fitted > 100, bad || `${fitted} placed`)
}

console.log(failed === 0 ? `\nAll ${count} essay review checks passed.` : `\n${failed} of ${count} essay review checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
