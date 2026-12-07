// The merge of a fresh read of the Google Doc with what this person has typed
// and not yet sent. A pure function: no network, no clock, no randomness, and
// the same three documents always give the same answer.
//
// The rules it keeps:
//   * nobody's words are lost. A paragraph I changed or added is always in the
//     result exactly as I have it; a paragraph they changed or added is in the
//     result, or waiting in `deferred`, or the `theirs` side of a conflict;
//   * the paragraph under the caret is never replaced;
//   * "changed" means the doc content differs: held marks are Platinum's own
//     and are not content, adjacent runs with the same marks are one run, and
//     `at` is where a block sat, not what it says;
//   * the ids of a fresh read mean nothing. Its blocks are matched to the last
//     read by content and position, and the old ids are carried over, so a
//     block keeps its id from one read to the next;
//   * locked blocks follow the fresh read always;
//   * the order of the result is the fresh read's. What only I have (a block I
//     added, or one I changed that they deleted) sits after the block it
//     follows in the editor.
//
// Three things the contract's types cannot say, and what is done instead, are
// marked GAP below.

import { HELD_COMMENT, blockText, sameMarks, withoutHeld, type Block, type EssayDoc, type MergeIncoming, type MergeResult, type ParagraphBlock, type Run } from './essayWorkspace.js'

// ── What a block says ────────────────────────────────────────────────────────

/** A paragraph's runs as the doc holds them: held marks off, like runs joined, empty runs gone. */
function docRuns(p: ParagraphBlock): Run[] {
  const [plain] = withoutHeld({ blocks: [p] }).blocks
  return plain.type === 'paragraph' ? plain.runs : []
}

const sameAttributes = (a: ParagraphBlock, b: ParagraphBlock): boolean =>
  a.style === b.style && a.align === b.align && a.lineSpacing === b.lineSpacing && a.spaceAfter === b.spaceAfter && a.indentFirstLine === b.indentFirstLine && a.indentStart === b.indentStart && a.list === b.list && a.noteSource === b.noteSource && (a.lit ?? false) === (b.lit ?? false)

/**
 * Two blocks with the same doc content. This is the one meaning of "not
 * changed" in the merge: ids, `at` and held marks are not looked at.
 */
export function sameContent(a: Block, b: Block): boolean {
  if (a.type === 'locked' || b.type === 'locked') return a.type === 'locked' && b.type === 'locked' && a.what === b.what
  if (!sameAttributes(a, b)) return false
  const ra = docRuns(a)
  const rb = docRuns(b)
  return ra.length === rb.length && ra.every((r, i) => r.text === rb[i].text && sameMarks(r, rb[i]))
}

/** A block without its comment anchors: what it says, apart from where someone commented. */
function noAnchors(b: Block): Block {
  if (b.type !== 'paragraph') return b
  return { ...b, runs: b.runs.map(({ comments: _comments, ...run }) => run) }
}

/**
 * A string that is equal for two blocks with the same doc content. It is only
 * used to find the anchors of the matching quickly; whether a block changed is
 * always decided by `sameContent`. The marks listed are the ones `sameMarks`
 * compares.
 */
export function fingerprint(b: Block): string {
  if (b.type === 'locked') return `locked:${b.what}`
  const runs = docRuns(b).map((r) => [r.text, r.bold ?? false, r.italic ?? false, r.underline ?? false, r.strike ?? false, r.highlight ?? '', r.link ?? '', r.font ?? '', r.size ?? 0, [...(r.comments ?? [])].sort(), r.suggestion ? [r.suggestion.id, r.suggestion.kind] : null, r.note ?? ''])
  return JSON.stringify([b.style, b.align, b.lineSpacing, b.spaceAfter, b.indentFirstLine, b.indentStart, b.list ?? '', b.noteSource ?? '', b.lit ?? false, runs])
}

/** The text of a paragraph as the doc holds it. */
const docText = (b: Block): string => (b.type === 'paragraph' ? blockText({ ...b, runs: docRuns(b) }) : '')

// ── How alike two paragraphs are ─────────────────────────────────────────────

/** Words, lower case; a Chinese character is a word of its own, since Chinese has no spaces to split on. */
function words(text: string): Map<string, number> {
  const bag = new Map<string, number>()
  for (const w of text.toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? []) bag.set(w, (bag.get(w) ?? 0) + 1)
  return bag
}
const bagSize = (bag: Map<string, number>): number => {
  let n = 0
  for (const c of bag.values()) n += c
  return n
}

/**
 * From 0 (no word in common) to 1. One text that opens with the whole of the
 * other counts as 1: that is typing on at the end, and it is also the first
 * half of a split and the first paragraph of a join, which is how the first
 * part comes to keep the id.
 */
function alike(a: { text: string; bag: Map<string, number> }, b: { text: string; bag: Map<string, number> }): number {
  const [short, long] = a.text.length <= b.text.length ? [a.text, b.text] : [b.text, a.text]
  if (short.length > 0 && long.startsWith(short)) return 1
  const total = bagSize(a.bag) + bagSize(b.bag)
  if (total === 0) return 0
  let common = 0
  for (const [w, c] of a.bag) common += Math.min(c, b.bag.get(w) ?? 0)
  return (2 * common) / total
}

// ── Matching a fresh read to the last one ────────────────────────────────────

/** Any two paragraphs between the same anchors may be the same paragraph, however little they share: this small score is what position alone is worth. */
const PAIR = 0.01
/** Above this many pairs to weigh, likeness is not worked out and position alone pairs what is left: an essay is never this long, and a merge must not stall the editor. */
const ALIKE_CELLS_MAX = 250_000

/**
 * For each block of `theirs`, the index of the `base` block it is, or -1 for a
 * block that is new. The matching keeps the order of both documents.
 *
 * It is one alignment with two kinds of score. Blocks with the same content
 * score more than every other pairing put together, so the alignment first
 * keeps as many exact matches as it can, in order (the longest common
 * subsequence: the anchors). Among the alignments that do, it then takes the
 * one whose left-over paragraphs pair up best by likeness, and where likeness
 * does not decide, the earlier pairing wins. That second part is what picks
 * the right one of three identical paragraphs, and what lets a paragraph that
 * was rewritten from end to end still be the same paragraph.
 *
 * A paragraph is never matched to a locked block, and a locked block only to
 * one of the same `what`.
 */
export function matchToBase(base: readonly Block[], theirs: readonly Block[]): number[] {
  const match = new Array<number>(theirs.length).fill(-1)
  const fa = base.map(fingerprint)
  const fb = theirs.map(fingerprint)

  // What both documents open and close with is matched as it stands. Most
  // reads differ from the last in a paragraph or two, so this is most of the work.
  let head = 0
  while (head < fa.length && head < fb.length && fa[head] === fb[head]) {
    match[head] = head
    head++
  }
  let endA = fa.length
  let endB = fb.length
  while (endA > head && endB > head && fa[endA - 1] === fb[endB - 1]) {
    endA--
    endB--
    match[endB] = endA
  }
  const n = endA - head
  const m = endB - head
  if (n === 0 || m === 0) return match

  const weigh = n * m <= ALIKE_CELLS_MAX
  const side = (blocks: readonly Block[], from: number, count: number) =>
    Array.from({ length: count }, (_, i) => {
      const text = weigh ? docText(blocks[from + i]).trimEnd() : ''
      return { text, bag: words(text) }
    })
  const a = side(base, head, n)
  const b = side(theirs, head, m)
  const exact = 2 * (Math.min(n, m) + 1)
  /** What pairing base block `i` with their block `j` is worth, or -1 when the two can never be the same block. */
  const worth = (i: number, j: number): number => {
    if (fa[head + i] === fb[head + j]) return exact
    if (base[head + i].type !== 'paragraph' || theirs[head + j].type !== 'paragraph') return -1
    return PAIR + (weigh ? alike(a[i], b[j]) : 0)
  }

  // best[i][j]: the most that base[i..] and theirs[j..] can score together.
  const width = m + 1
  const best = new Float64Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const w = worth(i, j)
      const paired = w < 0 ? -1 : w + best[(i + 1) * width + j + 1]
      best[i * width + j] = Math.max(paired, best[(i + 1) * width + j], best[i * width + j + 1])
    }
  }
  // Walk it from the top, taking a pairing whenever it is as good as anything
  // else, so that of two equal answers the earlier block keeps the id.
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const w = worth(i, j)
    const here = best[i * width + j]
    if (w >= 0 && here === w + best[(i + 1) * width + j + 1]) {
      match[head + j] = head + i
      i++
      j++
    } else if (here === best[(i + 1) * width + j]) i++
    else j++
  }
  return match
}

// ── The merge ────────────────────────────────────────────────────────────────

/** A block with the `at` given, or with none. */
function withAt<B extends Block>(b: B, at: Block['at']): B {
  const { at: _was, ...rest } = b
  return (at ? { ...rest, at } : rest) as B
}

/** An id for a block they added: their own id for it when nothing here has that id, else that id with a number after it. Ids are at most 80 characters. */
function freshId(theirsId: string, used: Set<string>): string {
  let id = theirsId
  for (let k = 2; used.has(id); k++) id = `${theirsId.slice(0, 68)}-${k}`
  used.add(id)
  return id
}

/** A paragraph in which I hold a suggestion that is not in the doc yet. */
const hasHeld = (b: Block): boolean => b.type === 'paragraph' && b.runs.some((r) => r.suggestion?.held === true || r.comments?.some((id) => id.startsWith(HELD_COMMENT)) === true)

const firstIndexById = (blocks: readonly Block[]): Map<string, number> => {
  const byId = new Map<string, number>()
  blocks.forEach((b, i) => {
    if (b.type === 'paragraph' && !byId.has(b.id)) byId.set(b.id, i)
  })
  return byId
}

export const mergeIncoming: MergeIncoming = ({ base, mine, theirs, caretBlockId }) => {
  const match = matchToBase(base.blocks, theirs.blocks)

  // The fresh read with the old ids carried over. A block they added gets an
  // id no block of the last read or of the editor has.
  const used = new Set<string>([...base.blocks, ...mine.blocks].map((b) => b.id))
  const readBlocks = theirs.blocks.map((t, j): Block => ({ ...t, id: match[j] >= 0 ? base.blocks[match[j]].id : freshId(t.id, used) }))
  const theirsOfBase = new Map<number, number>()
  match.forEach((i, j) => {
    if (i >= 0) theirsOfBase.set(i, j)
  })
  const baseIndex = firstIndexById(base.blocks)
  const mineIndex = firstIndexById(mine.blocks)

  const incoming: string[] = []
  const conflicts: MergeResult['conflicts'] = []
  const deferred: MergeResult['deferred'] = []

  // First the blocks of the fresh read, in its order: for each, whose version
  // the editor shows.
  const fromRead: Block[] = []
  readBlocks.forEach((r, j) => {
    const i = match[j]
    if (i < 0) {
      fromRead.push(r)
      incoming.push(r.id)
      return
    }
    const b = base.blocks[i]
    // A locked block follows theirs, whatever the editor holds.
    if (r.type === 'locked') {
      fromRead.push(r)
      return
    }
    const k = mineIndex.get(b.id)
    const m = k === undefined ? undefined : mine.blocks[k]
    const theyChanged = !sameContent(r, b)
    if (!m) {
      // I deleted it. If they left it alone it stays deleted: the next
      // difference against `read` removes it from the doc.
      // GAP: if they changed it, a conflict cannot say so, because a conflict's
      // `mine` must be a block. Their words are not dropped: the block comes
      // back as they have it and is marked as incoming.
      if (theyChanged) {
        fromRead.push(r)
        incoming.push(r.id)
      }
      return
    }
    // From here the editor has the block. Wherever it stays mine it takes the
    // fresh read's `at`, so the next difference writes at the right place.
    const kept = withAt(m, r.at)
    if (!theyChanged) {
      // Mine, changed or not: an unchanged block keeps its held marks this way.
      fromRead.push(kept)
      return
    }
    if (!sameContent(m, b)) {
      // Both changed it. The same change is no conflict; nor is a comment someone anchored on words
      // they left as they were: my paragraph stays, and the anchor is read again after my write.
      if (!sameContent(m, r) && !sameContent(noAnchors(r), noAnchors(b))) conflicts.push({ blockId: m.id, mine: kept, theirs: r })
      fromRead.push(kept)
      return
    }
    if (m.id === caretBlockId || hasHeld(m)) {
      // Only they changed it, and the caret is in it: it waits. The contract's
      // comment on `MergeIncoming` says such a block is still listed in `incoming`.
      // A block where I hold a suggestion waits the same way: a held run sits
      // on words of my copy, and there is no telling here where it belongs in
      // theirs, so taking theirs would drop it.
      deferred.push({ blockId: m.id, theirs: r })
      incoming.push(m.id)
      fromRead.push(kept)
      return
    }
    // Only they changed it, and I hold nothing in it: theirs.
    fromRead.push(r)
    incoming.push(r.id)
  })

  // Then what only the editor has, each after the block it follows there.
  const placed = new Set(fromRead.map((b) => b.id))
  const atStart: Block[] = []
  const after = new Map<string, Block[]>()
  let anchor: string | undefined
  const place = (b: Block): void => {
    if (anchor === undefined) atStart.push(b)
    else after.set(anchor, [...(after.get(anchor) ?? []), b])
  }
  mine.blocks.forEach((m, k) => {
    // The editor cannot make a locked block, so one that is not in the read is not kept.
    if (m.type === 'locked') {
      if (placed.has(m.id)) anchor = m.id
      return
    }
    const i = mineIndex.get(m.id) === k ? baseIndex.get(m.id) : undefined
    if (i === undefined) {
      // A block I added. It is not in the doc yet, so it has no place there.
      place(withAt(m, undefined))
      return
    }
    if (theirsOfBase.has(i)) {
      anchor = m.id
      return
    }
    // They deleted it. Untouched and away from the caret, it goes.
    const iChanged = !sameContent(m, base.blocks[i])
    if (!iChanged && m.id !== caretBlockId) return
    // Changed by me, it stays and is a conflict with no `theirs`.
    // GAP: untouched but under the caret, it also stays, and `deferred` cannot
    // say "they deleted this" because its `theirs` must be a block. It is
    // reported the same way, as a conflict with no `theirs`, so the person
    // sees it and picks; it is not in `deferred`. It has no `at`: it is no
    // longer in the doc.
    const kept = withAt(m, undefined)
    conflicts.push({ blockId: m.id, mine: kept })
    place(kept)
  })

  const blocks: Block[] = [...atStart]
  for (const b of fromRead) {
    blocks.push(b)
    const mineAfter = after.get(b.id)
    if (mineAfter) {
      blocks.push(...mineAfter)
      // Once only, should two blocks of an odd document share an id.
      after.delete(b.id)
    }
  }

  const order = new Map(blocks.map((b, i) => [b.id, i]))
  const inOrder = <T extends { blockId: string }>(list: T[]): T[] => [...list].sort((x, y) => (order.get(x.blockId) ?? 0) - (order.get(y.blockId) ?? 0))
  const revision = theirs.revision === undefined ? {} : { revision: theirs.revision }
  return { doc: { blocks, ...revision }, incoming, conflicts: inOrder(conflicts), deferred: inOrder(deferred), read: { blocks: readBlocks, ...revision } }
}

// ── For the caller ───────────────────────────────────────────────────────────
// A waiting block and a conflicted block are in `doc` as mine and in `read` as
// theirs, under one id. A difference of the two would write mine over their
// change, so the caller leaves these blocks out of what it writes until the
// wait is over or the person has picked.

/** The ids of the blocks that must not be written yet: the waiting ones and the conflicted ones. */
export function heldBack(result: MergeResult): Set<string> {
  return new Set([...result.deferred, ...result.conflicts].map((x) => x.blockId))
}

/**
 * The document with waiting changes put in: `theirs` in place of the block
 * with that id, for every waiting block or only for `ids`. The order stays,
 * every other block is the same object as before, and a waiting block that is
 * no longer in the document is passed over. What I held in a replaced block
 * goes with my copy of it; the caller places held items again afterwards.
 */
export function applyDeferred(doc: EssayDoc, deferred: MergeResult['deferred'], ids?: readonly string[]): EssayDoc {
  const theirs = new Map<string, Block>()
  for (const d of deferred) if (!ids || ids.includes(d.blockId)) theirs.set(d.blockId, d.theirs)
  return { ...doc, blocks: doc.blocks.map((b) => theirs.get(b.id) ?? b) }
}
