// Review items followed from the Google Doc, and a held item checked against
// the doc before it is sent. Two pure functions: no network, no database, no
// editor library. The rules are the contract's (shared/essayWorkspace.ts, the
// "Reviews" section); where the contract says nothing, the choice made here is
// stated beside the code that makes it.

import { REVIEW_TEXT_MAX, type DocThread, type DocsRange, type FollowReviewItems, type PlaceHeldItem, type ReviewItem, type ReviewItemState } from './essayWorkspace.js'

type Who = Parameters<FollowReviewItems>[0]['who']
type Change = ReturnType<FollowReviewItems>['change'][number]
type Replies = ReviewItem['replies']
/** What Google says of whoever wrote a thread or a reply. */
type Head = Pick<DocThread, 'authorEmail' | 'authorName' | 'authorUser' | 'authorIsReader'>

/** The longest `before` an item keeps (the contract's own limit on the field). */
const BEFORE_MAX = 80

// ── Who wrote it ─────────────────────────────────────────────────────────────

/**
 * The name and kind of an author. The contract's `who` takes an address and
 * nothing else, so:
 *   * with an address, `who(address)` answers;
 *   * with no address but Google saying the author is the person whose
 *     connection made the read, `who(undefined)` answers: the caller knows who
 *     read the doc;
 *   * with neither, nobody is asked. `who(undefined)` means the reader, and
 *     asking it of a stranger would call the student's comment the
 *     counselor's. The author is `other`, under the name Google gave.
 */
function authorOf(head: Head, who: Who): { name?: string; kind: ReviewItem['authorKind'] } {
  const email = head.authorEmail?.trim() || undefined
  if (!email && !head.authorIsReader) return { name: head.authorName, kind: 'other' }
  const known = who(email)
  return { name: known.name ?? head.authorName, kind: known.kind }
}

/**
 * Whether two posts are by one person: by Google's user id when both have one,
 * else by address, else (both being the reader) yes, else by display name.
 * Undefined when there is nothing to compare them on.
 */
function samePerson(a: Head, b: Head): boolean | undefined {
  if (a.authorUser && b.authorUser) return a.authorUser === b.authorUser
  if (a.authorEmail && b.authorEmail) return a.authorEmail.trim().toLowerCase() === b.authorEmail.trim().toLowerCase()
  if (a.authorIsReader && b.authorIsReader) return true
  if (a.authorName && b.authorName) return a.authorName === b.authorName
  return undefined
}

/**
 * A reply from someone other than the thread's author. A reply that cannot be
 * compared with the author (no id, address or name on one side) does not
 * count: `replied` tells the counselor an item was handled, and that is not
 * said on a guess.
 */
const answered = (thread: DocThread): boolean => thread.replies.some((r) => samePerson(thread, r) === false)

const repliesOf = (thread: DocThread, who: Who): Replies =>
  thread.replies.map((r) => {
    const a = authorOf(r, who)
    return { ...(a.name ? { author: a.name } : {}), authorKind: a.kind, body: r.body, at: r.at }
  })

const sameReplies = (a: Replies, b: Replies): boolean => a.length === b.length && a.every((r, i) => r.author === b[i].author && r.authorKind === b[i].authorKind && r.body === b[i].body && r.at === b[i].at)

// ── A suggestion that is gone ────────────────────────────────────────────────

/**
 * Accepted or rejected, told from the essay's clean text now.
 *
 * Before it was settled the clean text held `before` + `quote` (a suggested
 * deletion is in the essay until accepted, a suggested insertion is not).
 * Accepted, it holds `before` + `replacement` there instead.
 *
 * Newlines are left out of everything compared: the read joins the parts of a
 * thread that runs over two paragraphs with nothing between them, and the
 * clean text joins paragraphs with a newline, so the two would never match.
 *
 *   * A removal (no replacement): accepted when the quote no longer follows
 *     `before`. If `before` itself is gone and the quote still stands
 *     somewhere, the words around it were rewritten and the quote was kept:
 *     rejected.
 *   * An edit or an insertion: accepted when the replacement follows `before`
 *     somewhere, as the contract says. The quote still following `before`
 *     somewhere else does not undo that, which is what makes the same words
 *     twice come out right: of two alike sentences, one edited, the edited one
 *     is found. A place where the replacement is only the start of the quote
 *     still standing ("ran" for "ran fast") is not counted.
 *   * Neither a quote nor a replacement: nothing to find, so rejected.
 *
 * What cannot be told from text alone: an insertion whose words were already
 * in the essay after the same `before` reads as accepted. The caller has
 * Google's own answer for a suggestion Google still remembers and should
 * prefer it; this is for the ones it does not.
 */
function settledAs(item: Pick<ReviewItem, 'quote' | 'before' | 'replacement'>, text: string): 'accepted' | 'rejected' {
  const flat = (s: string | undefined): string => (s ?? '').replace(/\n/g, '')
  const now = flat(text)
  const before = flat(item.before)
  const quote = flat(item.quote)
  const replacement = flat(item.replacement)
  if (!replacement) {
    if (!quote) return 'rejected'
    if (now.includes(before + quote)) return 'rejected'
    return now.includes(before) || !now.includes(quote) ? 'accepted' : 'rejected'
  }
  // An edit that changes nothing: there if the words are there.
  if (replacement === quote) return now.includes(before + quote) ? 'accepted' : 'rejected'
  const want = before + replacement
  const quoteHidesIt = quote.length > replacement.length && quote.startsWith(replacement)
  for (let p = now.indexOf(want); p !== -1; p = now.indexOf(want, p + 1)) {
    if (quoteHidesIt && now.startsWith(before + quote, p)) continue
    return 'accepted'
  }
  return 'rejected'
}

// ── Following the doc ────────────────────────────────────────────────────────

const SETTLED: readonly ReviewItemState[] = ['resolved', 'accepted', 'rejected']

/**
 * Review items brought up to date from the doc. The contract's rules, and what
 * it leaves open:
 *
 *   * An item is matched to a thread by `googleId`, among threads of its own
 *     kind: the read keeps comment ids and suggestion ids apart, so a comment
 *     and a suggestion with one id are two things.
 *   * Only an item with `where: 'doc'`, a `googleId` and a state other than
 *     `text_changed` is followed. A held item, a `text_changed` item and an
 *     item with no id are never in `change`. A thread whose id any item
 *     already carries, followed or not, is not added a second time.
 *   * Two threads with one id: the first is read, the rest are ignored. Two
 *     items with one id: each follows the thread. A thread with no id is
 *     ignored, since it could never be matched again and would be added at
 *     every read.
 *   * A comment in the doc is `resolved` when the doc says so, else `replied`
 *     when someone other than its author replied, else `open`; so a reopened
 *     one goes back to `open`, or to `replied` if it has such a reply.
 *   * A suggestion in the doc is `open`, replies or not: a reply does not
 *     handle a suggested edit, only accepting or rejecting it does.
 *   * A thread that is gone: a comment becomes `resolved`; a suggestion
 *     `accepted` or `rejected` (see `settledAs`). An item already resolved,
 *     accepted or rejected stays exactly as it is.
 *   * `change` lists only items whose state or replies differ. `replies` is
 *     given only when they differ. `settledAt` is `now` when the state
 *     becomes resolved, accepted or rejected. `settledBy` is never given: the
 *     doc does not say who settled a thread.
 *   * A new item's `essayId` is the one the given items carry, since the
 *     input names no essay; with no items it is empty and the caller fills it.
 *   * Nothing is deleted, and the input is not changed.
 */
export const followReviewItems: FollowReviewItems = ({ items, threads, text, who, now, newId }) => {
  const key = (kind: string, googleId: string): string => `${kind}:${googleId}`
  const inDoc = new Map<string, DocThread>()
  for (const t of threads) {
    if (!t.googleId) continue
    if (!inDoc.has(key(t.kind, t.googleId))) inDoc.set(key(t.kind, t.googleId), t)
  }

  const known = new Set<string>()
  const change: Change[] = []
  for (const item of items) {
    if (!item.googleId) continue
    known.add(key(item.kind, item.googleId))
    if (item.where !== 'doc' || item.state === 'text_changed') continue
    const thread = inDoc.get(key(item.kind, item.googleId))

    let state: ReviewItemState
    let replies: Replies | undefined
    if (thread) {
      state = item.kind === 'comment' ? (thread.resolved ? 'resolved' : answered(thread) ? 'replied' : 'open') : 'open'
      const next = repliesOf(thread, who)
      if (!sameReplies(item.replies ?? [], next)) replies = next
    } else if (SETTLED.includes(item.state)) {
      continue
    } else {
      state = item.kind === 'comment' ? 'resolved' : settledAs(item, text)
    }
    if (state === item.state && !replies) continue
    change.push({ id: item.id, state, ...(replies ? { replies } : {}), ...(state !== item.state && SETTLED.includes(state) ? { settledAt: now } : {}) })
  }

  const essayId = items.find((i) => i.essayId)?.essayId ?? ''
  const add: ReviewItem[] = []
  for (const [k, t] of inDoc) {
    if (known.has(k)) continue
    const author = authorOf(t, who)
    const state: ReviewItemState = t.kind === 'comment' ? (t.resolved ? 'resolved' : answered(t) ? 'replied' : 'open') : 'open'
    add.push({
      id: newId(),
      essayId,
      where: 'doc',
      kind: t.kind,
      googleId: t.googleId,
      ...(author.name ? { author: author.name } : {}),
      authorKind: author.kind,
      quote: (t.quote ?? '').slice(0, REVIEW_TEXT_MAX),
      // The words nearest the quote are the ones that tell two places apart.
      before: (t.before ?? '').slice(-BEFORE_MAX),
      ...(t.kind === 'comment' ? { comment: (t.comment ?? '').slice(0, REVIEW_TEXT_MAX) } : { replacement: (t.replacement ?? '').slice(0, REVIEW_TEXT_MAX) }),
      replies: repliesOf(t, who),
      state,
      ...(state === 'resolved' ? { settledAt: now } : {}),
      createdAt: t.createdAt || now,
    })
  }
  return { add, change }
}

// ── Placing a held item ──────────────────────────────────────────────────────

/** One character of the essay's words (a UTF-16 code unit, as the Docs API counts) and its index in the Google Doc. */
type Unit = { ch: string; index: number }

/**
 * The essay's words in stretches a quote may lie in, each character with its
 * index in the Google Doc.
 *
 * A paragraph's place is `at` from the read; a character's index is `at.start`
 * plus its offset among the characters the doc holds. An open suggested
 * insertion is in the doc and takes up indexes, but is not essay words, so it
 * gives no character here. A held insertion is not in the doc at all: no
 * character and no index. The newline between two paragraphs side by side is
 * a character of the stretch, at the index of the first one's own newline.
 *
 * A stretch ends at a locked block, at a paragraph with no place (typed here
 * and not yet in the doc) and at a paragraph whose place is not as long as
 * its text, where no index could be trusted; so no quote is ever found inside
 * or across one of those.
 */
function stretches(doc: Parameters<PlaceHeldItem>[1]): Unit[][] {
  const out: Unit[][] = []
  let current: Unit[] | undefined
  let lastEnd = -1
  for (const b of doc.blocks) {
    if (b.type !== 'paragraph' || !b.at) {
      current = undefined
      continue
    }
    const runs = b.runs.filter((r) => !(r.suggestion?.held && r.suggestion.kind === 'insert'))
    const length = runs.reduce((n, r) => n + r.text.length, 0)
    if (!Number.isInteger(b.at.start) || b.at.start < 1 || b.at.end - b.at.start !== length + 1) {
      current = undefined
      continue
    }
    if (current && lastEnd === b.at.start) current.push({ ch: '\n', index: lastEnd - 1 })
    else {
      current = []
      out.push(current)
    }
    let index = b.at.start
    for (const r of runs) {
      if (r.suggestion?.kind === 'insert') {
        index += r.text.length
        continue
      }
      for (let i = 0; i < r.text.length; i++) current.push({ ch: r.text[i], index: index++ })
    }
    lastEnd = b.at.end
  }
  return out
}

/**
 * A held item checked against the doc as it is now.
 *
 *   * The quote is looked for in the essay's clean words, exactly: spaces,
 *     case and punctuation as in the doc, and one newline between paragraphs.
 *     Runs do not matter, so a quote over bold and plain words is found.
 *   * `before`, when the item has one, must come right before the quote. It
 *     is not only a tie-break: if the words before were rewritten the item
 *     does not fit, even if the quote stands once. Putting a comment on the
 *     wrong words of a student's essay is worse than asking the counselor to
 *     look again.
 *   * Exactly one such place, over the whole doc. None, or two, does not fit.
 *   * The range must hold essay words only. A quote with someone's open
 *     suggested insertion in the middle of it does not fit, since the range
 *     would cover words that are not in the essay. An insertion right before
 *     or right after the quote is outside the range and does not matter. An
 *     open suggested deletion is still essay words, and a quote may lie on it.
 *   * An empty quote (a held insertion with nothing to replace) fits when
 *     `before` is given and found once: the answer is the empty range right
 *     after it. With no `before` either there is nothing to find.
 */
export const placeHeldItem: PlaceHeldItem = (item, doc) => {
  const quote = item.quote ?? ''
  const before = item.before ?? ''
  const needle = before + quote
  if (!needle) return { fits: false }
  let place: { units: Unit[]; start: number } | undefined
  for (const units of stretches(doc)) {
    const words = units.map((u) => u.ch).join('')
    for (let p = words.indexOf(needle); p !== -1; p = words.indexOf(needle, p + 1)) {
      if (place) return { fits: false }
      place = { units, start: p + before.length }
    }
  }
  if (!place) return { fits: false }
  const { units, start } = place
  if (!quote) {
    const index = units[start - 1].index + 1
    return { fits: true, range: { startIndex: index, endIndex: index } }
  }
  const end = start + quote.length
  for (let i = start + 1; i < end; i++) if (units[i].index !== units[i - 1].index + 1) return { fits: false }
  const range: DocsRange = { startIndex: units[start].index, endIndex: units[end - 1].index + 1 }
  return { fits: true, range }
}
