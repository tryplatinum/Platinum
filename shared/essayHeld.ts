// What Platinum holds and has not sent, carried onto a paragraph someone else
// changed. A held suggested edit and a held comment's anchor live only in the
// editor's copy of a paragraph; when the doc's copy of that paragraph changes,
// taking the doc's would drop them. This puts them back on the doc's copy
// where that can be done without guessing: where the other person's change
// lies wholly before or wholly after the words each held item is on. Where it
// cannot, the answer is undefined and the caller leaves the paragraph waiting.
//
// A pure function: no network, no editor library.

import { HELD_COMMENT, sameMarks, type ParagraphBlock, type Run } from './essayWorkspace.js'

const isHeldComment = (id: string): boolean => id.startsWith(HELD_COMMENT)

/** True when a block carries a held suggested edit or a held comment's anchor. */
export const holdsInBlock = (b: { type: string; runs?: readonly Run[] }): boolean => b.type === 'paragraph' && (b.runs ?? []).some((r) => r.suggestion?.held === true || r.comments?.some(isHeldComment) === true)

type Unit = Omit<Run, 'text'> & { ch: string }

const units = (runs: readonly Run[]): Unit[] => runs.flatMap(({ text, ...rest }) => Array.from({ length: text.length }, (_, i) => ({ ...rest, ch: text[i] })))

function runsOf(list: readonly Unit[]): Run[] {
  const out: Run[] = []
  for (const { ch, ...rest } of list) {
    const next: Run = { ...rest, text: ch }
    const last = out.at(-1)
    if (last && sameMarks(last, next)) last.text += ch
    else out.push(next)
  }
  return out
}

/**
 * `theirs` with everything held in `mine` put back on it, or undefined when a
 * held item sits on or beside words they changed.
 */
export function carryHeld(mine: ParagraphBlock, theirs: ParagraphBlock): ParagraphBlock | undefined {
  const my = units(mine.runs)
  // My copy as the doc knew it: held insertions are not in the doc.
  const inDoc = my.filter((u) => !(u.suggestion?.held && u.suggestion.kind === 'insert'))
  const their = units(theirs.runs)
  const a = inDoc.map((u) => u.ch).join('')
  const b = their.map((u) => u.ch).join('')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const shift = b.length - a.length
  /** A character of my doc text, in theirs. */
  const charAt = (i: number): number | undefined => (i < head ? i : i >= a.length - tail ? i + shift : undefined)
  /** A place between characters of my doc text, in theirs: before their change, or after it. */
  const placeAt = (p: number): number | undefined => (p <= head ? p : p >= a.length - tail ? p + shift : undefined)

  const out: Unit[] = their.map((u) => ({ ...u }))
  const inserts: { at: number; units: Unit[] }[] = []
  let p = 0
  for (let i = 0; i < my.length; i++) {
    const u = my[i]
    if (u.suggestion?.held && u.suggestion.kind === 'insert') {
      const at = placeAt(p)
      if (at === undefined) return undefined
      const last = inserts.at(-1)
      if (last && last.at === at) last.units.push(u)
      else inserts.push({ at, units: [u] })
      continue
    }
    const held = u.comments?.filter(isHeldComment) ?? []
    if (u.suggestion?.held || held.length > 0) {
      const at = charAt(p)
      if (at === undefined) return undefined
      if (u.suggestion?.held) {
        // Someone's own suggestion already on these words in the doc: the two cannot both be shown.
        if (out[at].suggestion) return undefined
        out[at].suggestion = u.suggestion
      }
      if (held.length > 0) out[at].comments = [...new Set([...(out[at].comments ?? []), ...held])]
    }
    p++
  }
  for (const ins of inserts.reverse()) out.splice(ins.at, 0, ...ins.units)
  return { ...theirs, id: mine.id, runs: runsOf(out) }
}

/** What `Send review` sends: every held suggested edit in the document and every held comment, each with the words just before it so the server can find its one place. */
export function heldItems(doc: { blocks: readonly { type: string; runs?: readonly Run[] }[] }, comments: readonly { id: string; quote: string; before: string; body: string }[]): { ids: string[]; items: { kind: 'comment' | 'suggestion'; quote: string; before: string; comment?: string; replacement?: string }[] } {
  const edits = new Map<string, { quote: string; before: string; replacement: string }>()
  for (const b of doc.blocks) {
    if (b.type !== 'paragraph') continue
    let text = ''
    for (const r of b.runs ?? []) {
      const s = r.suggestion
      if (s?.held) {
        const edit = edits.get(s.id) ?? { quote: '', before: text.slice(-80), replacement: '' }
        if (s.kind === 'insert') edit.replacement += r.text
        else edit.quote += r.text
        edits.set(s.id, edit)
      }
      // The essay's own words: an insertion nobody accepted yet is not among them.
      if (s?.kind !== 'insert') text += r.text
    }
  }
  const ids: string[] = []
  const items: ReturnType<typeof heldItems>['items'] = []
  for (const c of comments) {
    ids.push(c.id)
    items.push({ kind: 'comment', quote: c.quote, before: c.before.slice(-80), comment: c.body })
  }
  for (const [id, e] of edits) {
    ids.push(id)
    items.push({ kind: 'suggestion', quote: e.quote, before: e.before, replacement: e.replacement })
  }
  return { ids, items }
}
