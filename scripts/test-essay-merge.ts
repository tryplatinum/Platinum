// Offline checks of the essay merge (shared/essayMerge.ts): what came in from
// the Google Doc, merged with what this person has typed and not yet sent. No
// keys, no network, no database: the function is pure, so every case is three
// documents in and one result out.
//
// Every case also passes `problems`, the one statement of what must hold for
// any three documents: nothing of mine or theirs is lost, the caret's block is
// as I have it, locked blocks follow theirs, `read` is theirs with ids carried
// over and agrees with `doc`, and the inputs are not changed. The last case is
// a seeded run of several hundred random scenarios against the same statement.
// Only invented people and schools.

import { isDeepStrictEqual } from 'node:util'
import { applyDeferred, fingerprint, heldBack, matchToBase, mergeIncoming, sameContent } from '../shared/essayMerge.js'
import { blockText, emptyParagraph, type Block, type EssayDoc, type LockedBlock, type MergeIncoming, type MergeResult, type ParagraphBlock, type Run } from '../shared/essayWorkspace.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

type Input = Parameters<MergeIncoming>[0]

// ── Building documents ───────────────────────────────────────────────────────

const para = (id: string, text: string, extra: Partial<ParagraphBlock> = {}): ParagraphBlock => ({ ...emptyParagraph(id), runs: text ? [{ text }] : [], ...extra })
const locked = (id: string, what: LockedBlock['what'] = 'table'): LockedBlock => ({ type: 'locked', id, what })
const retext = (b: Block, text: string): Block => (b.type === 'paragraph' ? { ...b, runs: text ? [{ text }] : [] } : b)

/** A document as Google returns it: every block has its place, counted the way the Docs API counts. */
function asRead(blocks: Block[], revision?: string): EssayDoc {
  let index = 1
  const placed = blocks.map((b): Block => {
    const length = b.type === 'paragraph' ? blockText(b).length + 1 : 2
    const at = { start: index, end: index + length }
    index += length
    return { ...b, at }
  })
  return revision === undefined ? { blocks: placed } : { blocks: placed, revision }
}
/** A fresh read: the same kind of document, with ids that have nothing to do with the last read's. */
const their = (blocks: Block[], revision = 'r2'): EssayDoc => asRead(blocks.map((b, i) => ({ ...b, id: `t${i + 1}` })), revision)
/** The editor's document: the last read with some blocks retyped (a string), replaced (a block) or deleted (null). */
function edited(doc: EssayDoc, changes: Record<string, string | Block | null>): EssayDoc {
  const blocks: Block[] = []
  for (const b of doc.blocks) {
    if (!(b.id in changes)) blocks.push(b)
    else {
      const change = changes[b.id]
      if (typeof change === 'string') blocks.push(retext(b, change))
      else if (change) blocks.push(change)
    }
  }
  return { ...doc, blocks }
}
/** The editor's document with a block typed in after the one named, or at the start. */
function added(doc: EssayDoc, afterId: string | null, block: Block): EssayDoc {
  const at = afterId === null ? 0 : doc.blocks.findIndex((b) => b.id === afterId) + 1
  return { ...doc, blocks: [...doc.blocks.slice(0, at), block, ...doc.blocks.slice(at)] }
}

const ids = (doc: EssayDoc): string => doc.blocks.map((b) => b.id).join(' ')
const texts = (doc: EssayDoc): string[] => doc.blocks.map((b) => (b.type === 'locked' ? `[${b.what}]` : blockText(b)))
const find = (doc: EssayDoc, id: string): Block | undefined => doc.blocks.find((b) => b.id === id)
const textOf = (doc: EssayDoc, id: string): string | undefined => {
  const b = find(doc, id)
  return b ? blockText(b) : undefined
}
const noAt = (b: Block | undefined): unknown => {
  if (!b) return undefined
  const { at: _at, ...rest } = b
  return rest
}
const sameButAt = (a: Block | undefined, b: Block | undefined): boolean => isDeepStrictEqual(noAt(a), noAt(b))

// ── What must hold for any three documents ───────────────────────────────────

function problems(input: Input, out: MergeResult): string[] {
  const bad: string[] = []
  const { base, mine, theirs, caretBlockId } = input
  const byId = (doc: EssayDoc) => new Map(doc.blocks.map((b) => [b.id, b]))
  const baseById = byId(base)
  const mineById = byId(mine)
  const readById = byId(out.read)
  const docById = byId(out.doc)
  const conflicted = new Map(out.conflicts.map((c) => [c.blockId, c]))
  const waiting = new Map(out.deferred.map((d) => [d.blockId, d]))

  // `read` is theirs, block for block, with only the ids different.
  if (out.read.blocks.length !== theirs.blocks.length) bad.push('read is not as long as theirs')
  else if (!out.read.blocks.every((r, j) => isDeepStrictEqual({ ...r, id: '' }, { ...theirs.blocks[j], id: '' }))) bad.push('read differs from theirs in more than ids')
  if (readById.size !== out.read.blocks.length) bad.push('read has an id twice')
  if (docById.size !== out.doc.blocks.length) bad.push('doc has an id twice')
  if (out.doc.revision !== theirs.revision || out.read.revision !== theirs.revision) bad.push('the revision is not theirs')
  for (const r of out.read.blocks) {
    const b = baseById.get(r.id)
    if (b && b.type !== r.type) bad.push(`read ${r.id} carries the id of a block of another kind`)
  }

  // `doc` agrees with `read` wherever the block is not mine.
  for (const d of out.doc.blocks) {
    const r = readById.get(d.id)
    const m = mineById.get(d.id)
    const b = baseById.get(d.id)
    if (!r) {
      if (!m) bad.push(`doc ${d.id} is from nowhere`)
      else if (b && !conflicted.has(d.id)) bad.push(`doc ${d.id} was deleted by them and is kept without a conflict`)
      if (d.at) bad.push(`doc ${d.id} is not in the read and has a place`)
      if (!sameButAt(d, m)) bad.push(`doc ${d.id} is mine alone and is not as I have it`)
      continue
    }
    if (!isDeepStrictEqual(d.at, r.at)) bad.push(`doc ${d.id} does not carry the read's place`)
    const iChanged = m !== undefined && (!b || !sameContent(m, b))
    if (conflicted.has(d.id) || waiting.has(d.id) || iChanged) {
      if (!sameButAt(d, m)) bad.push(`doc ${d.id} should be as I have it`)
    } else if (!sameContent(d, r)) bad.push(`doc ${d.id} is not mine and differs from the read`)
  }

  // Locked blocks are the read's, in the read's order.
  const lockedOf = (doc: EssayDoc) => doc.blocks.filter((b) => b.type === 'locked')
  if (!isDeepStrictEqual(lockedOf(out.doc), lockedOf(out.read))) bad.push('locked blocks do not follow theirs')

  // Nothing of mine is lost: what I changed or added is in the doc as I have it.
  for (const m of mine.blocks) {
    if (m.type !== 'paragraph') continue
    const b = baseById.get(m.id)
    if (b && sameContent(m, b)) continue
    if (!sameButAt(docById.get(m.id), m)) bad.push(`my paragraph ${m.id} is not in the doc as I have it`)
  }
  // Nothing of theirs is lost: a paragraph of theirs that the last read did not
  // hold is in the doc, or waiting, or the other side of a conflict.
  const known = new Set(base.blocks.map(fingerprint))
  const shown = new Set([...out.doc.blocks, ...out.deferred.map((d) => d.theirs), ...out.conflicts.flatMap((c) => (c.theirs ? [c.theirs] : []))].map(fingerprint))
  for (const t of theirs.blocks) {
    if (t.type === 'paragraph' && !known.has(fingerprint(t)) && !shown.has(fingerprint(t))) bad.push(`their paragraph "${blockText(t).slice(0, 30)}" is nowhere`)
  }
  // The caret's block is exactly mine.
  const caret = caretBlockId === undefined ? undefined : mineById.get(caretBlockId)
  if (caret?.type === 'paragraph' && !sameButAt(docById.get(caret.id), caret)) bad.push('the block under the caret was changed')

  // The lists name blocks of the doc and say what the doc and the read hold.
  if (new Set(out.incoming).size !== out.incoming.length) bad.push('incoming names a block twice')
  for (const id of out.incoming) if (!docById.has(id)) bad.push(`incoming names ${id}, which is not in the doc`)
  for (const c of out.conflicts) {
    if (!isDeepStrictEqual(c.mine, docById.get(c.blockId))) bad.push(`conflict ${c.blockId}: mine is not what the doc holds`)
    if (c.theirs ? !isDeepStrictEqual(c.theirs, readById.get(c.blockId)) : readById.has(c.blockId)) bad.push(`conflict ${c.blockId}: theirs is not what the read holds`)
    if (c.theirs && sameContent(c.mine, c.theirs)) bad.push(`conflict ${c.blockId}: the two sides are the same`)
  }
  for (const d of out.deferred) {
    const mineHere = mineById.get(d.blockId)
    const holding = mineHere?.type === 'paragraph' && mineHere.runs.some((r) => r.suggestion?.held === true || r.comments?.some((id) => id.startsWith('held-')) === true)
    if (d.blockId !== caretBlockId && !holding) bad.push(`deferred ${d.blockId} is neither the caret's block nor one I hold a suggestion or a comment in`)
    if (!isDeepStrictEqual(d.theirs, readById.get(d.blockId))) bad.push(`deferred ${d.blockId}: theirs is not what the read holds`)
    if (conflicted.has(d.blockId)) bad.push(`${d.blockId} is both deferred and a conflict`)
  }
  return bad
}

/** One merge, with the statement above checked, the inputs checked for changes, and a second run compared with the first. */
function merge(input: Input): MergeResult & { bad: string[] } {
  const before = JSON.stringify(input)
  const out = mergeIncoming(input)
  const bad = problems(input, out)
  if (JSON.stringify(input) !== before) bad.push('an input was changed')
  if (!isDeepStrictEqual(mergeIncoming(input), out)) bad.push('the same input gave another answer')
  return { ...out, bad }
}
/** A case: what it expects, and the statement above. */
function expect(name: string, out: MergeResult & { bad: string[] }, pass: boolean): void {
  check(name, pass && out.bad.length === 0, out.bad.length > 0 ? out.bad.join('; ') : pass ? '' : `doc: ${ids(out.doc)} | incoming: ${out.incoming.join(' ')} | conflicts: ${out.conflicts.map((c) => c.blockId).join(' ')} | deferred: ${out.deferred.map((d) => d.blockId).join(' ')}`)
}
const quiet = (out: MergeResult): boolean => out.incoming.length === 0 && out.conflicts.length === 0 && out.deferred.length === 0

// ── The sample essay: Maya Chen's personal statement ─────────────────────────

const P1 = 'The summer I turned fifteen, I spent every afternoon at Mr. Liao’s repair stall.'
const P2 = 'He fixed radios the way other people tell stories, slowly and with detours.'
const P3 = 'I learned to solder before I learned to drive.'
const P4 = 'At Halden University I want to study electrical engineering.'
const P5 = 'A broken thing is only a question nobody has finished asking.'
const base = asRead([para('a', P1), para('b', P2), para('c', P3)], 'r1')
const same = (): Block[] => [para('', P1), para('', P2), para('', P3)]

// ── One side changes, or neither ─────────────────────────────────────────────
{
  const out = merge({ base, mine: base, theirs: their(same()) })
  expect('nothing changed on either side: the same blocks, the same ids, nothing reported', out, ids(out.doc) === 'a b c' && quiet(out) && isDeepStrictEqual(out.doc, out.read))
}
{
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('only they changed one paragraph: it is replaced and marked as incoming', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === `${P2} He never hurried.` && isDeepStrictEqual(out.incoming, ['b']) && out.conflicts.length === 0 && out.deferred.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their(same()) })
  expect('only I changed one paragraph: it stays mine', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === 'He fixed radios slowly.' && quiet(out))
}
{
  const out = merge({ base, mine: edited(base, { c: 'I learned to solder at fifteen.' }), theirs: their([para('', `${P1} It was hot.`), para('', P2), para('', P3)]) })
  expect('each changed a different paragraph: both are kept and there is no conflict', out, textOf(out.doc, 'a') === `${P1} It was hot.` && textOf(out.doc, 'c') === 'I learned to solder at fifteen.' && isDeepStrictEqual(out.incoming, ['a']) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', 'He repaired radios and told stories.'), para('', P3)]) })
  const c = out.conflicts[0] as MergeResult['conflicts'][number] | undefined
  expect('both changed the same paragraph differently: a conflict, mine in the doc, both reported', out, textOf(out.doc, 'b') === 'He fixed radios slowly.' && out.conflicts.length === 1 && c?.blockId === 'b' && blockText(c.mine) === 'He fixed radios slowly.' && c.theirs !== undefined && blockText(c.theirs) === 'He repaired radios and told stories.' && c.theirs.id === 'b' && out.incoming.length === 0 && out.deferred.length === 0)
  expect('a conflict’s theirs is in the read, so nothing of theirs is lost', out, textOf(out.read, 'b') === 'He repaired radios and told stories.')
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', 'He fixed radios slowly.'), para('', P3)]) })
  expect('both made the same change: no conflict and nothing marked', out, textOf(out.doc, 'b') === 'He fixed radios slowly.' && quiet(out))
}

// ── The caret ────────────────────────────────────────────────────────────────
{
  const mine = edited(base, {})
  const out = merge({ base, mine, caretBlockId: 'b', theirs: their([para('', 'The summer I turned fifteen I worked at a repair stall.'), para('', P2), para('', P3)]) })
  expect('a change above the caret: the paragraph above is replaced, the caret’s paragraph and its id are untouched', out, textOf(out.doc, 'a') === 'The summer I turned fifteen I worked at a repair stall.' && ids(out.doc) === 'a b c' && sameButAt(find(out.doc, 'b'), find(mine, 'b')) && isDeepStrictEqual(out.incoming, ['a']) && out.deferred.length === 0)
}
{
  const out = merge({ base, mine: base, caretBlockId: 'b', theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  const d = out.deferred[0] as MergeResult['deferred'][number] | undefined
  expect('they changed the caret’s paragraph and I did not: it waits in deferred and is not applied', out, textOf(out.doc, 'b') === P2 && out.deferred.length === 1 && d?.blockId === 'b' && blockText(d.theirs) === `${P2} He never hurried.` && d.theirs.id === 'b' && out.conflicts.length === 0)
  expect('a waiting block is still listed in incoming, as the contract’s comment says', out, isDeepStrictEqual(out.incoming, ['b']))
  const later = merge({ base, mine: base, caretBlockId: 'a', theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('the same change with the caret elsewhere is applied', later, textOf(later.doc, 'b') === `${P2} He never hurried.` && later.deferred.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), caretBlockId: 'b', theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('they changed the caret’s paragraph and so did I: a conflict, not a deferral', out, textOf(out.doc, 'b') === 'He fixed radios slowly.' && out.conflicts.length === 1 && out.conflicts[0].blockId === 'b' && out.deferred.length === 0)
}
{
  const out = merge({ base, mine: base, caretBlockId: 'b', theirs: their([para('', P1), para('', P3)]) })
  expect('they deleted the caret’s untouched paragraph: it is kept, and reported as a conflict with no theirs (deferred cannot say it)', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === P2 && out.deferred.length === 0 && out.conflicts.length === 1 && out.conflicts[0].blockId === 'b' && out.conflicts[0].theirs === undefined && find(out.doc, 'b')?.at === undefined)
}
{
  const mine = added(base, 'b', para('n1', 'His hands were always stained'))
  const out = merge({ base, mine, caretBlockId: 'n1', theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('the caret in a paragraph I am adding: it is untouched while the one above is replaced', out, ids(out.doc) === 'a b n1 c' && textOf(out.doc, 'n1') === 'His hands were always stained' && textOf(out.doc, 'b') === `${P2} He never hurried.` && out.deferred.length === 0)
}

// ── Splits and joins ─────────────────────────────────────────────────────────
{
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', 'He fixed radios the way other people tell stories,'), para('', 'slowly and with detours.'), para('', P3)]) })
  const second = out.doc.blocks[2].id
  expect('a paragraph split by them: the first part keeps the id, the second is a new block', out, out.doc.blocks.length === 4 && out.doc.blocks[1].id === 'b' && !['a', 'b', 'c'].includes(second) && out.doc.blocks[3].id === 'c' && textOf(out.doc, second) === 'slowly and with detours.' && isDeepStrictEqual(out.incoming, ['b', second]))
}
{
  const mine = added(edited(base, { b: 'He fixed radios the way other people tell stories,' }), 'b', para('n1', 'slowly and with detours.'))
  const out = merge({ base, mine, theirs: their(same()) })
  expect('a paragraph split by me: both halves stay, in my order', out, ids(out.doc) === 'a b n1 c' && textOf(out.doc, 'b') === 'He fixed radios the way other people tell stories,' && textOf(out.doc, 'n1') === 'slowly and with detours.' && quiet(out))
}
{
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', `${P2} ${P3}`)]) })
  expect('two paragraphs joined by them: the first keeps its id, the second is gone', out, ids(out.doc) === 'a b' && textOf(out.doc, 'b') === `${P2} ${P3}` && isDeepStrictEqual(out.incoming, ['b']) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { c: 'I learned to solder at fifteen.' }), theirs: their([para('', P1), para('', `${P2} ${P3}`)]) })
  expect('joined by them while I changed the second: mine stays, as a conflict with no theirs', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'c') === 'I learned to solder at fifteen.' && out.conflicts.length === 1 && out.conflicts[0].blockId === 'c' && out.conflicts[0].theirs === undefined)
}
{
  const mine = edited(base, { b: `${P2} ${P3}`, c: null })
  const out = merge({ base, mine, theirs: their(same()) })
  expect('two paragraphs joined by me: the join stays', out, ids(out.doc) === 'a b' && textOf(out.doc, 'b') === `${P2} ${P3}` && quiet(out))
}

// ── Deletions ────────────────────────────────────────────────────────────────
{
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', P3)]) })
  expect('a paragraph deleted by them that I had not touched is removed', out, ids(out.doc) === 'a c' && quiet(out))
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', P3)]) })
  expect('a paragraph deleted by them that I had changed stays mine: a conflict with theirs absent', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === 'He fixed radios slowly.' && out.conflicts.length === 1 && out.conflicts[0].blockId === 'b' && !('theirs' in out.conflicts[0]) && blockText(out.conflicts[0].mine) === 'He fixed radios slowly.')
}
{
  const out = merge({ base, mine: edited(base, { b: null }), theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('a paragraph deleted by me while they changed it comes back with their words, marked as incoming', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === `${P2} He never hurried.` && isDeepStrictEqual(out.incoming, ['b']) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { b: null }), theirs: their(same()) })
  expect('a paragraph deleted by me that they left alone stays deleted, and the read still holds it', out, ids(out.doc) === 'a c' && ids(out.read) === 'a b c' && quiet(out))
}
{
  const out = merge({ base, mine: edited(base, { b: null }), theirs: their([para('', P1), para('', P3)]) })
  expect('a paragraph both deleted is gone, quietly', out, ids(out.doc) === 'a c' && ids(out.read) === 'a c' && quiet(out))
}
{
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', `${P3} My mother still has the scar from the iron.`)]) })
  expect('they deleted one paragraph and changed the next: the changed one keeps its own id', out, ids(out.doc) === 'a c' && isDeepStrictEqual(out.incoming, ['c']))
}

// ── Additions ────────────────────────────────────────────────────────────────
for (const [where, at] of [['start', 0], ['middle', 2], ['end', 3]] as const) {
  const blocks = same()
  blocks.splice(at, 0, para('', P4))
  const out = merge({ base, mine: base, theirs: their(blocks) })
  const id = out.doc.blocks[at].id
  const kept = out.doc.blocks.filter((_, i) => i !== at)
  expect(`a paragraph added by them at the ${where}: in its place, with a new id, marked as incoming`, out, out.doc.blocks.length === 4 && textOf(out.doc, id) === P4 && !['a', 'b', 'c'].includes(id) && kept.map((b) => b.id).join(' ') === 'a b c' && isDeepStrictEqual(out.incoming, [id]) && out.read.blocks[at].id === id)
}
for (const [where, after, want] of [['start', null, 'n1 a b c'], ['middle', 'b', 'a b n1 c'], ['end', 'c', 'a b c n1']] as const) {
  const out = merge({ base, mine: added(base, after, para('n1', P4)), theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect(`a paragraph added by me at the ${where} stays where I put it, while their change comes in`, out, ids(out.doc) === want && textOf(out.doc, 'n1') === P4 && find(out.doc, 'n1')?.at === undefined && isDeepStrictEqual(out.incoming, ['b']) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: added(base, 'a', para('n1', P4)), theirs: their([para('', P1), para('', P5), para('', P2), para('', P3)]) })
  const theirId = out.read.blocks[1].id
  expect('both added a paragraph at the same place: both are there, mine first, and nothing is a conflict', out, ids(out.doc) === `a n1 ${theirId} b c` && textOf(out.doc, theirId) === P5 && isDeepStrictEqual(out.incoming, [theirId]) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: added(added(base, 'a', para('n1', P4)), 'n1', para('n2', P5)), theirs: their(same()) })
  expect('two paragraphs I added in a row keep their order', out, ids(out.doc) === 'a n1 n2 b c' && quiet(out))
}
{
  // A reader that names blocks by position gives the new first block the id the old first block had.
  const theirs = asRead([para('a', P4), para('b', P1), para('c', P2), para('d', P3)], 'r2')
  const out = merge({ base, mine: added(base, 'c', para('d', P5)), theirs })
  const id = out.doc.blocks[0].id
  expect('an added block never takes an id the last read or the editor already uses', out, !['a', 'b', 'c', 'd'].includes(id) && textOf(out.doc, id) === P4 && ids(out.doc) === `${id} a b c d` && textOf(out.doc, 'a') === P1 && textOf(out.doc, 'd') === P5)
  expect('an added block’s id is the same every time for the same read', out, mergeIncoming({ base, mine: base, theirs }).doc.blocks[0].id === id)
}

// ── Locked blocks ────────────────────────────────────────────────────────────
{
  const withTable = asRead([para('a', P1), locked('k', 'table'), para('c', P3)], 'r1')
  const out = merge({ base: withTable, mine: edited(withTable, { c: 'I learned to solder at fifteen.' }), theirs: their([para('', `${P1} It was hot.`), locked('', 'table'), para('', P3)]) })
  expect('a locked block in the middle with a change on each side: it keeps its id and both changes are kept', out, ids(out.doc) === 'a k c' && textOf(out.doc, 'a') === `${P1} It was hot.` && textOf(out.doc, 'c') === 'I learned to solder at fifteen.' && isDeepStrictEqual(out.incoming, ['a']) && out.conflicts.length === 0)
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), locked('', 'image'), para('', P2), para('', P3)]) })
  const id = out.doc.blocks[1].id
  expect('a locked block they added appears where they put it', out, out.doc.blocks.length === 4 && out.doc.blocks[1].type === 'locked' && out.doc.blocks[1].what === 'image' && isDeepStrictEqual(out.incoming, [id]) && textOf(out.doc, 'b') === 'He fixed radios slowly.')
}
{
  const withTable = asRead([para('a', P1), locked('k', 'table'), para('c', P3)], 'r1')
  const out = merge({ base: withTable, mine: withTable, caretBlockId: 'c', theirs: their([para('', P1), para('', P3)]) })
  expect('a locked block they removed is removed', out, ids(out.doc) === 'a c' && quiet(out))
}
{
  const withTable = asRead([para('a', P1), locked('k', 'table'), para('c', P3)], 'r1')
  const out = merge({ base: withTable, mine: edited(withTable, { k: null }), theirs: their([para('', P1), locked('', 'table'), para('', P3)]) })
  expect('a locked block the editor left out is still there: locked blocks follow theirs', out, ids(out.doc) === 'a k c')
}
{
  const two = asRead([locked('k1', 'table'), para('a', P1), locked('k2', 'table'), locked('k3', 'image')], 'r1')
  const out = merge({ base: two, mine: two, theirs: their([para('', `${P1} It was hot.`), locked('', 'table'), locked('', 'image')]) })
  expect('locked blocks are matched by what they are and their order', out, ids(out.doc) === 'a k2 k3')
  const swapped = merge({ base: two, mine: two, theirs: their([locked('', 'image'), para('', P1), locked('', 'table'), locked('', 'image')]) })
  expect('a locked block is never matched to one of another kind', swapped, swapped.doc.blocks[0].id !== 'k1' && swapped.doc.blocks[0].type === 'locked' && swapped.doc.blocks.slice(1).map((b) => b.id).join(' ') === 'a k2 k3')
}
{
  const only = asRead([locked('k1', 'image'), locked('k2', 'break')], 'r1')
  const out = merge({ base: only, mine: only, theirs: their([locked('', 'break'), locked('', 'footnote')]) })
  expect('a document of locked blocks only', out, out.doc.blocks.length === 2 && out.doc.blocks[0].id === 'k2' && out.doc.blocks[1].type === 'locked' && out.doc.blocks[1].what === 'footnote')
}

// ── Finding the same paragraph again ─────────────────────────────────────────
{
  const three = asRead([para('x1', 'Why?'), para('x2', 'Why?'), para('x3', 'Why?')], 'r1')
  const out = merge({ base: three, mine: three, theirs: their([para('', 'Why?'), para('', 'Why not?'), para('', 'Why?')]) })
  expect('three identical short paragraphs, the middle one changed by them: the middle one is the one replaced', out, ids(out.doc) === 'x1 x2 x3' && textOf(out.doc, 'x2') === 'Why not?' && isDeepStrictEqual(out.incoming, ['x2']))
  const first = merge({ base: three, mine: edited(three, { x3: 'Why me?' }), theirs: their([para('', 'Because.'), para('', 'Why?'), para('', 'Why?')]) })
  expect('three identical short paragraphs, the first changed by them and the last by me', first, ids(first.doc) === 'x1 x2 x3' && textOf(first.doc, 'x1') === 'Because.' && textOf(first.doc, 'x3') === 'Why me?' && first.conflicts.length === 0)
  const gone = merge({ base: three, mine: three, theirs: their([para('', 'Why?'), para('', 'Why?')]) })
  expect('three identical short paragraphs, one deleted by them: two are left and nothing throws', gone, gone.doc.blocks.length === 2 && quiet(gone))
}
{
  const rewritten = 'Nobody in my family could tell me why the old set hummed, so I went looking.'
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', rewritten), para('', P3)]) })
  expect('a paragraph they rewrote from end to end is still the same paragraph, by its place between its neighbours', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'b') === rewritten && isDeepStrictEqual(out.incoming, ['b']))
  const both = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', rewritten), para('', P3)]) })
  expect('a paragraph they rewrote and I changed is a conflict with both versions', both, both.conflicts.length === 1 && both.conflicts[0].theirs !== undefined && blockText(both.conflicts[0].theirs) === rewritten && textOf(both.doc, 'b') === 'He fixed radios slowly.')
}
{
  const zh = asRead([para('z1', '那年夏天，我每天下午都待在廖师傅的修理摊。'), para('z2', '他修收音机的时候，像别人讲故事一样，不紧不慢。')], 'r1')
  const out = merge({ base: zh, mine: zh, theirs: their([para('', '他修收音机的时候，像别人讲故事一样，不紧不慢，还爱绕弯。')]) })
  expect('Chinese paragraphs are told apart by their characters: the changed one keeps its id and the other is removed', out, ids(out.doc) === 'z2' && isDeepStrictEqual(out.incoming, ['z2']))
}
{
  const out = merge({ base, mine: edited(base, { a: `${P1} It was hot.` }), theirs: their([para('', P3), para('', P1), para('', P2)]) })
  expect('a paragraph they moved: every paragraph of theirs and mine is still there', out, out.conflicts.length <= 1 && texts(out.doc).includes(`${P1} It was hot.`) && texts(out.doc).includes(P2) && texts(out.doc).includes(P3))
}
{
  const m = matchToBase(base.blocks, their([para('', P4), para('', P1), para('', `${P2} He never hurried.`), para('', P3)]).blocks)
  check('the matching: a new block is -1, an exact block and a changed block get their old index', isDeepStrictEqual(m, [-1, 0, 1, 2]), m.join(' '))
  check('the matching of nothing to something, and of something to nothing', isDeepStrictEqual(matchToBase([], base.blocks), [-1, -1, -1]) && isDeepStrictEqual(matchToBase(base.blocks, []), []))
}

// ── What counts as a change ──────────────────────────────────────────────────
{
  const bold: Run[] = [{ text: 'He fixed radios ' }, { text: 'the way other people tell stories', bold: true }, { text: ', slowly and with detours.' }]
  const out = merge({ base, mine: base, theirs: their([para('', P1), para('', P2, { runs: bold }), para('', P3)]) })
  const b = find(out.doc, 'b')
  expect('a style-only change by them (bold on a few words) is a change', out, isDeepStrictEqual(out.incoming, ['b']) && b?.type === 'paragraph' && isDeepStrictEqual(b.runs, bold))
}
{
  const out = merge({ base, mine: base, theirs: their([para('', P1, { align: 'center', style: 'title' }), para('', P2), para('', P3, { lineSpacing: 2 })]) })
  const a = find(out.doc, 'a')
  const c = find(out.doc, 'c')
  expect('a paragraph-attribute-only change by them (alignment, style, line spacing) is a change', out, isDeepStrictEqual(out.incoming, ['a', 'c']) && a?.type === 'paragraph' && a.align === 'center' && a.style === 'title' && c?.type === 'paragraph' && c.lineSpacing === 2)
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', P2, { list: 'bullet' }), para('', P3)]) })
  expect('they made a paragraph a list item and I retyped it: a conflict', out, out.conflicts.length === 1 && out.conflicts[0].blockId === 'b')
  const mineToo = merge({ base, mine: edited(base, { b: para('b', P2, { list: 'bullet', at: find(base, 'b')?.at }) }), theirs: their([para('', P1), para('', P2, { list: 'bullet' }), para('', P3)]) })
  expect('the same attribute change on both sides is no conflict', mineToo, quiet(mineToo))
}
{
  const split: Run[] = [{ text: P2.slice(0, 20) }, { text: P2.slice(20) }]
  const out = merge({ base, mine: edited(base, { b: para('b', P2, { runs: split, at: find(base, 'b')?.at }) }), theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('the same words in two runs with the same marks are not a change of mine', out, textOf(out.doc, 'b') === `${P2} He never hurried.` && out.conflicts.length === 0 && isDeepStrictEqual(out.incoming, ['b']))
}
{
  const out = merge({ base: { blocks: base.blocks.map((b) => ({ ...b, at: { start: 900, end: 950 } })), revision: 'r1' }, mine: base, theirs: their(same()) })
  expect('a block that only sits somewhere else is not changed', out, quiet(out))
}
check('sameContent and fingerprint agree on what content is', sameContent(para('a', P1), para('z', P1, { at: { start: 5, end: 9 }, runs: [{ text: P1.slice(0, 9) }, { text: P1.slice(9) }] })) && fingerprint(para('a', P1)) === fingerprint(para('z', P1, { runs: [{ text: P1.slice(0, 9) }, { text: P1.slice(9) }] })) && !sameContent(para('a', P1), para('a', P1, { spaceAfter: true })) && fingerprint(para('a', P1)) !== fingerprint(para('a', P1, { runs: [{ text: P1, italic: true }] })) && !sameContent(para('a', ''), locked('a')) && sameContent(locked('a', 'image'), locked('b', 'image')))

// ── Held marks ───────────────────────────────────────────────────────────────
const heldRuns: Run[] = [
  { text: 'He fixed radios ' },
  { text: 'the way other people tell stories', suggestion: { id: 'h1', kind: 'delete', held: true, who: 'Ms. Alvarez' } },
  { text: 'like a storyteller', suggestion: { id: 'h1', kind: 'insert', held: true, who: 'Ms. Alvarez' } },
  { text: ', slowly and with detours.', comments: ['held-c1'] },
]
const heldPlain: Run[] = [{ text: 'He fixed radios the way other people tell stories' }, { text: ', slowly and with detours.', comments: ['held-c1'] }]
{
  const withComment = asRead([para('a', P1), para('b', P2, { runs: heldPlain }), para('c', P3)], 'r1')
  const mine = edited(withComment, { b: para('b', P2, { runs: heldRuns, at: find(withComment, 'b')?.at }) })
  const out = merge({ base: withComment, mine, theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  const b = find(out.doc, 'b')
  expect('a held suggestion of mine is not a change of mine: a paragraph they changed is no conflict', out, out.conflicts.length === 0 && isDeepStrictEqual(out.incoming, ['b']))
  expect('a held suggestion of mine in a paragraph they changed: my held runs are still in the doc, and their change waits in deferred', out, b?.type === 'paragraph' && isDeepStrictEqual(b.runs, heldRuns) && out.deferred.length === 1 && out.deferred[0].blockId === 'b' && blockText(out.deferred[0].theirs) === `${P2} He never hurried.`)
  const applied = applyDeferred(out.doc, out.deferred)
  const taken = find(applied, 'b')
  expect('that waiting change, once applied, is theirs and the held runs are gone with my copy', out, textOf(applied, 'b') === `${P2} He never hurried.` && taken?.type === 'paragraph' && taken.runs.every((r) => !r.suggestion))
  const commentOnly = merge({ base: withComment, mine: withComment, theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('a paragraph where I hold a comment waits too: taking theirs would drop its anchor', commentOnly, textOf(commentOnly.doc, 'b') === P2 && commentOnly.deferred.length === 1 && commentOnly.deferred[0].blockId === 'b' && isDeepStrictEqual(commentOnly.incoming, ['b']))
  const plainOnly = merge({ base: asRead([para('a', P1), para('b', P2), para('c', P3)], 'r1'), mine: asRead([para('a', P1), para('b', P2), para('c', P3)], 'r1'), theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('a paragraph where I hold nothing is replaced by theirs at once', plainOnly, textOf(plainOnly.doc, 'b') === `${P2} He never hurried.` && plainOnly.deferred.length === 0)
  const still = merge({ base: withComment, mine, theirs: their([para('', `${P1} It was hot.`), para('', P2, { runs: heldPlain }), para('', P3)]) })
  const kept = find(still.doc, 'b')
  expect('held marks of mine in a paragraph they did not change are kept, and the block is not marked', still, kept?.type === 'paragraph' && isDeepStrictEqual(kept.runs, heldRuns) && isDeepStrictEqual(still.incoming, ['a']) && isDeepStrictEqual(kept.at, find(still.read, 'b')?.at))
  const caret = merge({ base: withComment, mine, caretBlockId: 'b', theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  const under = find(caret.doc, 'b')
  expect('held marks of mine under the caret stay while their change waits', caret, under?.type === 'paragraph' && isDeepStrictEqual(under.runs, heldRuns) && caret.deferred.length === 1 && caret.conflicts.length === 0)
}

// ── What the caller does with waiting and conflicted blocks ──────────────────
{
  const theirBlocks = (): Block[] => [para('', `${P1} It was hot.`), para('', `${P2} He never hurried.`), para('', 'I learned to solder from him.')]
  const out = merge({ base, mine: edited(base, { c: 'I learned to solder at fifteen.' }), caretBlockId: 'b', theirs: their(theirBlocks()) })
  check('heldBack names the waiting block and the conflicted block, and no other', isDeepStrictEqual([...heldBack(out)].sort(), ['b', 'c']) && heldBack(merge({ base, mine: base, theirs: their(same()) })).size === 0)
  const applied = applyDeferred(out.doc, out.deferred)
  check('applyDeferred puts theirs in place of the waiting block, keeps the order and leaves every other block the very same', ids(applied) === 'a b c' && isDeepStrictEqual(find(applied, 'b'), find(out.read, 'b')) && applied.blocks[0] === out.doc.blocks[0] && applied.blocks[2] === out.doc.blocks[2] && applied.revision === out.doc.revision && textOf(out.doc, 'b') === P2)
  check('applyDeferred with ids applies only those, and passes over an id that is not in the doc', applyDeferred(out.doc, out.deferred, ['a']).blocks.every((b, i) => b === out.doc.blocks[i]) && textOf(applyDeferred(out.doc, out.deferred, ['b', 'zz']), 'b') === `${P2} He never hurried.` && isDeepStrictEqual(applyDeferred(out.doc, [{ blockId: 'gone', theirs: para('gone', P5) }]), out.doc) && isDeepStrictEqual(applyDeferred(out.doc, []), out.doc))
  const only = merge({ base, mine: base, caretBlockId: 'b', theirs: their(theirBlocks()) })
  const again = merge({ base: only.read, mine: applyDeferred(only.doc, only.deferred), caretBlockId: 'b', theirs: their(theirBlocks(), 'r3') })
  expect('after applyDeferred, merging again against the same read reports nothing incoming, no conflict and nothing deferred', again, quiet(again) && isDeepStrictEqual(again.doc.blocks, again.read.blocks))
  const unapplied = merge({ base: only.read, mine: only.doc, caretBlockId: 'a', theirs: their(theirBlocks(), 'r3') })
  check('without applyDeferred the waiting block reads as my own change next time, which is why the caller holds it back', textOf(unapplied.doc, 'b') === P2 && unapplied.deferred.length === 0)
}

// ── Places and revisions ─────────────────────────────────────────────────────
{
  const mine = added(edited(base, { c: 'I learned to solder at fifteen.' }), 'c', para('n1', P5))
  const theirs = their([para('', P4), para('', P1), para('', `${P2} He never hurried.`), para('', P3)])
  const out = merge({ base, mine, theirs })
  const placeOf = (doc: EssayDoc, id: string) => find(doc, id)?.at
  expect('places: a block of theirs, an unchanged block and a block that stays mine all carry the new read’s place; a block I added has none', out, isDeepStrictEqual(placeOf(out.doc, 'a'), theirs.blocks[1].at) && isDeepStrictEqual(placeOf(out.doc, 'b'), theirs.blocks[2].at) && isDeepStrictEqual(placeOf(out.doc, 'c'), theirs.blocks[3].at) && !isDeepStrictEqual(placeOf(out.doc, 'c'), placeOf(base, 'c')) && isDeepStrictEqual(out.doc.blocks[0].at, theirs.blocks[0].at) && find(out.doc, 'n1') !== undefined && !('at' in (find(out.doc, 'n1') ?? {})))
  expect('the revision of the doc and of the read is theirs', out, out.doc.revision === 'r2' && out.read.revision === 'r2')
}
{
  const out = merge({ base, mine: edited(base, { b: 'He fixed radios slowly.' }), theirs: their([para('', P1), para('', P3)]) })
  expect('a block of mine that they deleted has no place: it is not in the doc any more', out, find(out.doc, 'b') !== undefined && !('at' in (find(out.doc, 'b') ?? {})))
}
{
  const plain = (doc: EssayDoc): EssayDoc => ({ blocks: doc.blocks.map((b) => noAt(b) as Block) })
  const out = merge({ base: plain(base), mine: plain(edited(base, { a: `${P1} It was hot.` })), theirs: plain(their([para('', P1), para('', P2), para('', P5)])) })
  expect('an essay kept in Platinum, with no places and no revision, merges the same way', out, ids(out.doc) === 'a b c' && textOf(out.doc, 'c') === P5 && !('revision' in out.doc) && !('revision' in out.read) && out.doc.blocks.every((b) => !('at' in b)))
}

// ── From one read to the next ────────────────────────────────────────────────
{
  const first = merge({ base, mine: added(base, 'c', para('n1', P5)), theirs: their([para('', P1), para('', P4), para('', P2), para('', P3)]) })
  const newId = first.read.blocks[1].id
  const again = merge({ base: first.read, mine: first.doc, theirs: their([para('', P1), para('', P4), para('', P2), para('', P3)], 'r3') })
  expect('the same read a second time changes nothing and marks nothing', again, ids(again.doc) === ids(first.doc) && quiet(again) && ids(again.read) === ids(first.read))
  const second = merge({ base: first.read, mine: first.doc, theirs: their([para('', P1), para('', `${P4} Their lab builds radios for villages without power.`), para('', P2), para('', P3)], 'r3') })
  expect('ids are stable across two successive merges: the block they added keeps the id it was given', second, ids(second.doc) === `a ${newId} b c n1` && ids(second.read) === `a ${newId} b c` && isDeepStrictEqual(second.incoming, [newId]) && second.doc.revision === 'r3')
  const third = merge({ base: second.read, mine: edited(second.doc, { [newId]: 'At Halden University I want to build radios.' }), theirs: their([para('', P1), para('', `${P4} Their lab builds radios for villages without power.`), para('', P3)], 'r4') })
  expect('and a third: my change to that block stays, and their deletion elsewhere is applied', third, ids(third.doc) === `a ${newId} c n1` && textOf(third.doc, newId) === 'At Halden University I want to build radios.' && quiet(third))
}

// ── Odd documents ────────────────────────────────────────────────────────────
{
  const none: EssayDoc = { blocks: [] }
  const out = merge({ base: none, mine: none, theirs: none })
  expect('three empty documents', out, out.doc.blocks.length === 0 && out.read.blocks.length === 0 && quiet(out))
  const filled = merge({ base: none, mine: none, theirs: their(same()) })
  expect('an empty essay that they filled', filled, isDeepStrictEqual(texts(filled.doc), [P1, P2, P3]) && filled.incoming.length === 3)
  const typed = merge({ base: none, mine: { blocks: [para('n1', P5)] }, theirs: their(same()) })
  expect('an empty essay both wrote in: mine first, then theirs', typed, isDeepStrictEqual(texts(typed.doc), [P5, P1, P2, P3]))
  const emptied = merge({ base, mine: base, theirs: { blocks: [], revision: 'r2' } })
  expect('they deleted every block and I had touched none: the doc is empty', emptied, emptied.doc.blocks.length === 0 && quiet(emptied))
  const held = merge({ base, mine: added(edited(base, { b: 'He fixed radios slowly.' }), 'c', para('n1', P4)), caretBlockId: 'a', theirs: { blocks: [], revision: 'r2' } })
  expect('they deleted every block: what I changed, what I added and the caret’s block stay', held, ids(held.doc) === 'a b n1' && held.conflicts.map((c) => c.blockId).join(' ') === 'a b' && held.conflicts.every((c) => c.theirs === undefined))
  const cleared = merge({ base, mine: { blocks: [], revision: 'r1' }, theirs: their([para('', P1), para('', `${P2} He never hurried.`), para('', P3)]) })
  expect('I deleted every block and they changed one: that one comes back', cleared, ids(cleared.doc) === 'b' && isDeepStrictEqual(cleared.incoming, ['b']))
}
{
  const blanks = asRead([para('e1', ''), para('e2', ''), para('a', P1), para('e3', '')], 'r1')
  const out = merge({ base: blanks, mine: edited(blanks, { e2: 'Notes for Maya' }), theirs: their([para('', ''), para('', ''), para('', P1), para('', ''), para('', '')]) })
  expect('empty paragraphs: mine keeps its words and theirs adds a blank line at the end', out, out.doc.blocks.length === 5 && textOf(out.doc, 'e2') === 'Notes for Maya' && out.doc.blocks.slice(0, 4).map((b) => b.id).join(' ') === 'e1 e2 a e3' && out.conflicts.length === 0)
}
{
  let threw = ''
  let out: MergeResult | undefined
  try {
    const twice = asRead([para('a', P1), para('a', P2), locked('a', 'image'), para('b', P3)], 'r1')
    out = mergeIncoming({ base: twice, mine: { blocks: [para('a', 'Mine'), para('a', P2), para('b', P3), para('b', 'Again')] }, caretBlockId: 'nowhere', theirs: asRead([para('a', P2), para('a', P2), locked('b', 'image')], 'r2') })
  } catch (error) {
    threw = String(error)
  }
  const kept = out ? texts(out.doc) : []
  check('documents with the same id twice, and a caret in no block, do not throw and lose no words of mine', threw === '' && ['Mine', 'Again'].every((t) => kept.includes(t)), threw)
}
{
  const long = asRead(Array.from({ length: 600 }, (_, i) => para(`p${i}`, i % 7 === 0 ? 'Why?' : `Paragraph ${i} about Mr. Liao’s repair stall and the radio with the cracked dial.`)), 'r1')
  const theirBlocks = long.blocks.map((b, i) => (i === 300 ? retext(b, 'A new paragraph about Halden University.') : b)).filter((_, i) => i !== 450)
  const started = Date.now()
  const out = merge({ base: long, mine: edited(long, { p10: 'Mine now.' }), caretBlockId: 'p10', theirs: their(theirBlocks) })
  expect('a long essay: one change, one deletion and my own change, each in the right block', out, out.doc.blocks.length === 599 && textOf(out.doc, 'p300') === 'A new paragraph about Halden University.' && find(out.doc, 'p450') === undefined && textOf(out.doc, 'p10') === 'Mine now.' && isDeepStrictEqual(out.incoming, ['p300']) && Date.now() - started < 5000)
}

// ── A seeded run of random scenarios ─────────────────────────────────────────
{
  // A small generator with a fixed seed, so a failure can be run again.
  let state = 20261205
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]
  const POOL = [P1, P2, P3, P4, P5, 'Why?', 'Why?', '', 'Maya Chen', 'The dial was cracked and the speaker hummed.', 'My grandmother kept the receipt for thirty years.', 'I did not fix it that day.'] as const
  const WORDS = ['solder', 'antenna', 'Halden', 'stall', 'afternoon', 'copper', 'static', 'patience', 'Liao', 'dial'] as const
  const WHATS = ['table', 'image', 'break'] as const
  const sentence = (): string => Array.from({ length: 2 + Math.floor(random() * 6) }, () => pick(WORDS)).join(' ')
  const retype = (text: string): string => {
    const roll = random()
    if (roll < 0.35) return `${text} ${pick(WORDS)}`
    if (roll < 0.55) return `${pick(WORDS)} ${text}`
    if (roll < 0.75) return text.split(' ').slice(0, -1).join(' ')
    return sentence()
  }
  const change = (b: ParagraphBlock): ParagraphBlock => {
    const roll = random()
    if (roll < 0.7) return { ...b, runs: [{ text: retype(blockText(b)) }] }
    if (roll < 0.85) return { ...b, align: b.align === 'left' ? 'center' : 'left' }
    return { ...b, runs: b.runs.map((r) => ({ ...r, bold: !r.bold })) }
  }

  const RUNS = 400
  const failures: string[] = []
  let withConflict = 0
  let withDeferred = 0
  for (let n = 0; n < RUNS; n++) {
    const length = Math.floor(random() * 8)
    const baseDoc = asRead(Array.from({ length }, (_, i): Block => (random() < 0.12 ? locked(`p${i}`, pick(WHATS)) : para(`p${i}`, pick(POOL)))), `r${n}`)

    let fresh = 0
    const mineBlocks: Block[] = []
    if (random() < 0.15) mineBlocks.push(para(`m${fresh++}`, sentence()))
    for (const b of baseDoc.blocks) {
      const roll = random()
      if (b.type === 'locked') {
        if (roll < 0.9) mineBlocks.push(b)
        continue
      }
      if (roll < 0.5) mineBlocks.push(b)
      else if (roll < 0.72) mineBlocks.push(change(b))
      else if (roll < 0.82) mineBlocks.push({ ...b, runs: [...b.runs, { text: ' held words', suggestion: { id: `h${n}`, kind: 'insert', held: true } }] })
      else if (roll < 0.92) mineBlocks.push(b, para(`m${fresh++}`, random() < 0.3 ? pick(POOL) : sentence()))
      // Otherwise I deleted it.
    }

    const theirBlocks: Block[] = []
    if (random() < 0.12) theirBlocks.push(para('', sentence()))
    for (let i = 0; i < baseDoc.blocks.length; i++) {
      const b = baseDoc.blocks[i]
      const roll = random()
      if (b.type === 'locked') {
        if (roll < 0.8) theirBlocks.push(b)
        else if (roll < 0.9) theirBlocks.push(b, locked('', pick(WHATS)))
        continue
      }
      const text = blockText(b)
      const next = baseDoc.blocks[i + 1] as Block | undefined
      if (roll < 0.5) theirBlocks.push(b)
      else if (roll < 0.7) theirBlocks.push(change(b))
      else if (roll < 0.8) theirBlocks.push(b, para('', random() < 0.3 ? pick(POOL) : sentence()))
      else if (roll < 0.86 && text.length > 8) theirBlocks.push(retext(b, text.slice(0, Math.floor(text.length / 2))), retext(b, text.slice(Math.floor(text.length / 2))))
      else if (roll < 0.91 && next?.type === 'paragraph') {
        theirBlocks.push(retext(b, `${text} ${blockText(next)}`))
        i++
      }
      // Otherwise they deleted it.
    }
    // Their ids are positions, like the last read's: the same strings, meaning other blocks.
    const theirDoc = asRead(theirBlocks.map((b, j) => ({ ...b, id: `p${j}` })), `r${n}+`)

    const mineParagraphs = mineBlocks.filter((b) => b.type === 'paragraph')
    const caretBlockId = mineParagraphs.length > 0 && random() < 0.7 ? pick(mineParagraphs).id : undefined
    const input: Input = { base: baseDoc, mine: { blocks: mineBlocks, revision: baseDoc.revision }, theirs: theirDoc, caretBlockId }
    try {
      const out = merge(input)
      if (out.conflicts.length > 0) withConflict++
      if (out.deferred.length > 0) withDeferred++
      if (out.bad.length > 0) failures.push(`run ${n}: ${out.bad.join('; ')}`)
      // What the next poll will do with this result must hold too.
      const next = merge({ base: out.read, mine: out.doc, theirs: asRead(theirBlocks.map((b, j) => ({ ...b, id: `q${j}` })), `r${n}++`), caretBlockId })
      if (next.bad.length > 0) failures.push(`run ${n}, read again: ${next.bad.join('; ')}`)
      if (ids(next.read) !== ids(out.read)) failures.push(`run ${n}, read again: the ids moved`)
    } catch (error) {
      failures.push(`run ${n}: threw ${String(error)}`)
    }
  }
  check(`${RUNS} random three-way scenarios: nothing of mine or theirs is lost, the caret’s block is mine, the read agrees with the doc`, failures.length === 0, failures.slice(0, 3).join(' | '))
  check('the random scenarios reached conflicts and deferrals, so those paths were run', withConflict > 20 && withDeferred > 5, `${withConflict} with a conflict, ${withDeferred} with a deferral`)
}

console.log(failed === 0 ? `\nAll ${count} essay merge checks passed.` : `\n${failed} of ${count} essay merge checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
