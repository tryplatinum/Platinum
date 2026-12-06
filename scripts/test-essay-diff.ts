// Offline checks of the essay difference (shared/essayDiff.ts): the Google Doc
// as last read and the editor's document now, in; the smallest ordered list of
// Docs API requests, out. No keys, no network, no database.
//
// The check is a round trip. This file has its own small model of a Google
// Doc (`Model`), written apart from server/google/fakeDocs.ts so the two are
// independent. Every case builds `read` and `now`, asks for the requests,
// applies them to the model one at a time as Google would (each request's
// indexes are those of the doc at the moment it is applied), reads the model
// back and compares it with `now`: text, every mark of every run, every
// paragraph attribute and the list. Ids, `at`, comments and held marks are not
// part of the comparison.
//
// The index convention, the same as `at` and the Docs API: indexes count
// UTF-16 code units, the body starts at index 1, a paragraph takes its text
// and one newline, and a locked block takes the span its `at` gives.
//
// The model refuses, by throwing, a request that touches a locked block,
// deletes the doc's last newline or the newline before a locked block, types
// anywhere but inside a paragraph, cuts a surrogate pair, styles a newline,
// leaves a masked value out where the file promises one, or goes out of
// bounds. What Google does that nobody outside can be sure of is a rule set
// (`Rules`), and every case runs under all of them: which paragraph's style a
// join keeps, whether a paragraph's newline carries a style of its own,
// whether typed text next to a link joins the link, whether a named style
// resets a paragraph's other attributes, and whether taking a link off
// restyles the text.
//
// The last case is a seeded run of several hundred random documents and
// edits. A failure prints its seed; `SEED=n` runs that one alone.
// Only invented people and schools.

import { isDeepStrictEqual } from 'node:util'
import { ALIGNMENT, BULLET_PRESET, CONTROL_REQUESTS, EDIT_REQUEST_NAMES, EssayDiffError, NAMED_STYLE, PARAGRAPH_STYLE_FIELDS, TEXT_STYLE_FIELDS, lineSpacingPercent, writable, writeRequests } from '../shared/essayDiff.js'
import { ESSAY_FONTS, HIGHLIGHTS, HIGHLIGHT_RGB, INDENT_STEP_PT, SPACE_AFTER_PT, blockText, emptyParagraph, type Block, type DocsRequest, type EssayDoc, type LockedBlock, type ParagraphBlock, type Run } from '../shared/essayWorkspace.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail ? `  (${detail})` : ''}`)
}

// ── Building documents ───────────────────────────────────────────────────────

type Marks = Omit<Run, 'text'>
const r = (text: string, marks: Marks = {}): Run => ({ text, ...marks })
const P = (id: string, content: string | Run[] = '', extra: Partial<ParagraphBlock> = {}): ParagraphBlock => ({ ...emptyParagraph(id), runs: typeof content === 'string' ? (content ? [{ text: content }] : []) : content, ...extra })
const L = (id: string, what: LockedBlock['what'] = 'table'): LockedBlock => ({ type: 'locked', id, what })
const LOCK_SIZE: Record<LockedBlock['what'], number> = { table: 7, image: 2, footnote: 3, break: 2, other: 4 }

/** A document as Google returns it: every block has its place, the body starting at index 1. */
function asRead(blocks: Block[]): EssayDoc {
  let index = 1
  return {
    blocks: blocks.map((b): Block => {
      const length = b.type === 'paragraph' ? blockText(b).length + 1 : LOCK_SIZE[b.what]
      const at = { start: index, end: index + length }
      index += length
      return { ...b, at }
    }),
    revision: 'r1',
  }
}
const find = (doc: EssayDoc, id: string): Block => {
  const b = doc.blocks.find((x) => x.id === id)
  if (!b?.at) throw new Error(`The test's read has no placed block ${id}.`)
  return b
}
/** The index span of a phrase in a paragraph of the read. */
function rangeOf(doc: EssayDoc, id: string, phrase: string): { startIndex: number; endIndex: number } {
  const b = find(doc, id)
  const offset = blockText(b).indexOf(phrase)
  if (offset < 0) throw new Error(`The test's paragraph ${id} does not hold "${phrase}".`)
  return { startIndex: b.at!.start + offset, endIndex: b.at!.start + offset + phrase.length }
}
/** The index span of a whole paragraph of the read, newline and all. */
const wholeOf = (doc: EssayDoc, id: string): { startIndex: number; endIndex: number } => ({ startIndex: find(doc, id).at!.start, endIndex: find(doc, id).at!.end })

// ── A document as the comparison sees it ─────────────────────────────────────

type RunTuple = [text: string, bold: boolean, italic: boolean, underline: boolean, strike: boolean, highlight: string, link: string, font: string, size: number]
type Canon = { lock: string } | { style: string; align: string; lineSpacing: number; spaceAfter: string; indentFirstLine: number; indentStart: number; list: string; runs: RunTuple[] }

/** Google drops these from typed text, and keeps a line break inside a paragraph as U+000B. The test's own statement of the rule. */
const withoutDropped = (text: string): string => Array.from(text).filter((ch) => !(ch.length === 1 && (ch.charCodeAt(0) <= 8 || (ch.charCodeAt(0) >= 12 && ch.charCodeAt(0) <= 31) || (ch.charCodeAt(0) >= 0xe000 && ch.charCodeAt(0) <= 0xf8ff)))).join('')
const asTyped = (text: string): string => withoutDropped(text.replace(/\n/g, '\u000b'))

function joinRuns(runs: RunTuple[]): RunTuple[] {
  const out: RunTuple[] = []
  for (const run of runs) {
    if (!run[0]) continue
    const last = out.at(-1)
    if (last && isDeepStrictEqual(last.slice(1), run.slice(1))) last[0] += run[0]
    else out.push([...run])
  }
  return out
}

/** What a block of an editor's document should be in the doc: a held insertion is not there, a held deletion's words still are, and a suggestion, a comment and a note are not marks. */
function canonOf(b: Block, typed: boolean): Canon {
  if (b.type === 'locked') return { lock: b.id }
  const runs = b.runs.filter((x) => !(x.suggestion?.held && x.suggestion.kind === 'insert')).map((x): RunTuple => [typed ? asTyped(x.text) : x.text, x.bold ?? false, x.italic ?? false, x.underline ?? false, x.strike ?? false, x.highlight ?? '', x.link ?? '', x.font ?? '', x.size ?? 0])
  return { style: b.style, align: b.align, lineSpacing: Math.round(b.lineSpacing * 100), spaceAfter: b.spaceAfter ? 'on' : 'off', indentFirstLine: b.indentFirstLine, indentStart: b.indentStart, list: b.list ?? '', runs: joinRuns(runs) }
}

/**
 * What the doc should hold after the write, worked out from the two documents
 * alone: `now`'s paragraphs between the read's locked blocks. A stretch that
 * had paragraphs and now has none keeps its last one, empty, because its
 * newline cannot go. A case where `now` moves or leaves out a locked block, or
 * types where there is no paragraph, gives its own expected blocks.
 */
function expectedBlocks(read: EssayDoc, now: EssayDoc): Block[] {
  const readLocks = read.blocks.filter((b) => b.type === 'locked')
  const known = new Set(readLocks.map((b) => b.id))
  const nowLocks = now.blocks.filter((b) => b.type === 'locked' && known.has(b.id))
  if (!isDeepStrictEqual(readLocks.map((b) => b.id), nowLocks.map((b) => b.id))) throw new Error('This case needs its own expected blocks.')
  const groups = (doc: EssayDoc): ParagraphBlock[][] => {
    const out: ParagraphBlock[][] = [[]]
    for (const b of doc.blocks) {
      if (b.type === 'paragraph') out[out.length - 1].push(b)
      else if (known.has(b.id)) out.push([])
    }
    return out
  }
  const was = groups(read)
  const will = groups(now)
  const out: Block[] = []
  was.forEach((R, i) => {
    const S = will[i]
    if (R.length === 0 && S.length > 0) throw new Error('This case needs its own expected blocks.')
    if (S.length === 0 && R.length > 0) out.push({ ...R[R.length - 1], runs: [] })
    else out.push(...S)
    if (i < readLocks.length) out.push(readLocks[i])
  })
  return out
}

// ── The model of a Google Doc ────────────────────────────────────────────────

interface Rules {
  /** Which paragraph's style and list the one left by a join keeps: the first, the last, the first unless nothing of it is left (as fakeDocs has it), or any of them. */
  join: 'first' | 'last' | 'remnant' | 'any'
  /** A paragraph's newline has no marks, or has marks of its own that a read does not show. */
  newline: 'plain' | 'styled'
  /** Typed text next to a link becomes part of the link, or does not. */
  linkInherits: boolean
  /** Setting the named style resets the paragraph's other attributes first, or leaves them. */
  namedResets: boolean
  /** Taking a link off restyles the text in every mark the request does not name, or leaves it. */
  unlinkRestyles: boolean
  seed: number
}
const RULE_SETS: Rules[] = [
  { join: 'first', newline: 'plain', linkInherits: true, namedResets: false, unlinkRestyles: false, seed: 1 },
  { join: 'last', newline: 'styled', linkInherits: false, namedResets: true, unlinkRestyles: true, seed: 2 },
  { join: 'remnant', newline: 'plain', linkInherits: true, namedResets: true, unlinkRestyles: true, seed: 3 },
  { join: 'any', newline: 'styled', linkInherits: true, namedResets: false, unlinkRestyles: false, seed: 4 },
  { join: 'first', newline: 'styled', linkInherits: false, namedResets: false, unlinkRestyles: true, seed: 5 },
  { join: 'last', newline: 'plain', linkInherits: true, namedResets: false, unlinkRestyles: false, seed: 6 },
]
const rulesName = (rules: Rules): string => `join ${rules.join}, newline ${rules.newline}, link ${rules.linkInherits ? 'inherits' : 'does not inherit'}, named style ${rules.namedResets ? 'resets' : 'keeps'}, unlinking ${rules.unlinkRestyles ? 'restyles' : 'keeps'}`

function mulberry(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface TextStyle {
  bold: boolean
  italic: boolean
  underline: boolean
  strikethrough: boolean
  highlight: string
  link: string
  font: string
  size: number
}
const NO_STYLE: TextStyle = { bold: false, italic: false, underline: false, strikethrough: false, highlight: '', link: '', font: '', size: 0 }
/** A style no essay in these tests has, for the newline of an empty paragraph when newlines carry their own. */
const ODD_STYLE: TextStyle = { bold: true, italic: false, underline: true, strikethrough: false, highlight: 'pink', link: 'https://example.com/odd', font: 'Verdana', size: 19 }
interface ParaStyle {
  namedStyleType: string
  alignment: string
  lineSpacing: number
  spaceBelow: number
  indentFirstLine: number
  indentStart: number
}
/** What a named style is taken to reset a paragraph to, when it resets. Values no test asks for. */
const RESET_STYLE: Omit<ParaStyle, 'namedStyleType'> = { alignment: 'END', lineSpacing: 123, spaceBelow: 3, indentFirstLine: 5, indentStart: 7 }
interface Ch {
  c: string
  s: TextStyle
}
interface MPara {
  kind: 'paragraph'
  chars: Ch[]
  style: ParaStyle
  bullet?: string
}
interface MLock {
  kind: 'locked'
  id: string
  size: number
}
type El = MPara | MLock
interface Slot {
  el: El
  n: number
  start: number
  end: number
}

// The model's own tables of Google's values, written out here and not taken
// from the file under test.
const NAMED_OF: Record<string, string> = { normal: 'NORMAL_TEXT', title: 'TITLE', heading: 'HEADING_1' }
const ALIGN_OF: Record<string, string> = { left: 'START', center: 'CENTER', right: 'END', justify: 'JUSTIFIED' }
const PRESET_OF: Record<string, string> = { bullet: 'BULLET_DISC_CIRCLE_SQUARE', number: 'NUMBERED_DECIMAL_ALPHA_ROMAN' }
const back = (table: Record<string, string>, value: string): string => Object.keys(table).find((k) => table[k] === value) ?? `odd:${value}`
const TEXT_FIELDS = ['bold', 'italic', 'underline', 'strikethrough', 'backgroundColor', 'link', 'weightedFontFamily', 'fontSize']
const PARA_FIELDS = ['namedStyleType', 'alignment', 'lineSpacing', 'spaceBelow', 'indentFirstLine', 'indentStart']

const high = (c: string | undefined): boolean => c !== undefined && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdbff
const low = (c: string | undefined): boolean => c !== undefined && c.charCodeAt(0) >= 0xdc00 && c.charCodeAt(0) <= 0xdfff

class Refused extends Error {}

class Model {
  els: El[] = []
  private rand: () => number

  constructor(
    read: EssayDoc,
    private rules: Rules,
  ) {
    this.rand = mulberry(rules.seed)
    for (const b of read.blocks) {
      if (b.type === 'locked') {
        this.els.push({ kind: 'locked', id: b.id, size: b.at!.end - b.at!.start })
        continue
      }
      const chars: Ch[] = []
      for (const run of b.runs) {
        if (run.suggestion?.held && run.suggestion.kind === 'insert') continue
        const s: TextStyle = { bold: run.bold ?? false, italic: run.italic ?? false, underline: run.underline ?? false, strikethrough: run.strike ?? false, highlight: run.highlight ?? '', link: run.link ?? '', font: run.font ?? '', size: run.size ?? 0 }
        for (const c of run.text.split('')) chars.push({ c, s: { ...s } })
      }
      const newline = rules.newline === 'plain' ? NO_STYLE : (chars.at(-1)?.s ?? ODD_STYLE)
      chars.push({ c: '\n', s: { ...newline } })
      this.els.push({
        kind: 'paragraph',
        chars,
        style: { namedStyleType: NAMED_OF[b.style], alignment: ALIGN_OF[b.align], lineSpacing: Math.round(b.lineSpacing * 100), spaceBelow: b.spaceAfter ? 8 : 0, indentFirstLine: b.indentFirstLine, indentStart: b.indentStart },
        ...(b.list ? { bullet: PRESET_OF[b.list] } : {}),
      })
    }
    // The test's own read must be one a model can hold: every block where the layout puts it.
    const slots = this.layout()
    read.blocks.forEach((b, i) => {
      if (b.at!.start !== slots[i].start || b.at!.end !== slots[i].end) throw new Error(`The test's read places block ${b.id} where the model does not.`)
    })
  }

  layout(): Slot[] {
    let pos = 1
    return this.els.map((el, n) => {
      const start = pos
      pos += el.kind === 'paragraph' ? el.chars.length : el.size
      return { el, n, start, end: pos }
    })
  }
  private paraAt(slots: Slot[], i: number): (Slot & { el: MPara }) | undefined {
    return slots.find((s): s is Slot & { el: MPara } => s.el.kind === 'paragraph' && s.start <= i && i < s.end)
  }
  private charAt(slots: Slot[], i: number): Ch | undefined {
    const p = this.paraAt(slots, i)
    return p?.el.chars[i - p.start]
  }
  private notSplit(slots: Slot[], i: number): void {
    if (high(this.charAt(slots, i - 1)?.c) && low(this.charAt(slots, i)?.c)) throw new Refused(`index ${i} is inside a surrogate pair`)
  }
  /** A range a request may name: inside the body, not empty, on no locked block, cutting no surrogate pair. */
  private range(slots: Slot[], range: { startIndex: number; endIndex: number }): [number, number] {
    const a = range.startIndex
    const b = range.endIndex
    if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Refused('a range index is not a whole number')
    if (a < 1 || b > slots[slots.length - 1].end) throw new Refused(`the range ${a}-${b} is out of bounds`)
    if (a >= b) throw new Refused(`the range ${a}-${b} is empty`)
    for (const s of slots) if (s.el.kind === 'locked' && a < s.end && s.start < b) throw new Refused(`the range ${a}-${b} touches the locked block ${s.el.id}`)
    this.notSplit(slots, a)
    this.notSplit(slots, b)
    return [a, b]
  }
  private mask(fields: string, known: string[], given: object): string[] {
    const names = fields.split(',')
    if (!fields || names.some((f) => !known.includes(f))) throw new Refused(`the mask "${fields}" names a field Google does not have here`)
    if (new Set(names).size !== names.length) throw new Refused(`the mask "${fields}" names a field twice`)
    for (const key of Object.keys(given)) if (!names.includes(key)) throw new Refused(`a value for ${key} is given outside the mask "${fields}"`)
    return names
  }

  apply(request: DocsRequest): void {
    const slots = this.layout()
    if ('insertText' in request) {
      const i = request.insertText.location.index
      const p = this.paraAt(slots, i)
      if (!Number.isInteger(i) || !p) throw new Refused(`index ${i} is not inside a paragraph`)
      if (request.insertText.text === '') throw new Refused('the text to type is empty')
      this.notSplit(slots, i)
      const text = withoutDropped(request.insertText.text)
      const o = i - p.start
      // The character before in the same paragraph, or at its start the one after: for an empty paragraph, its newline.
      const from = o > 0 ? p.el.chars[o - 1] : p.el.chars[o]
      const s: TextStyle = { ...from.s, ...(this.rules.linkInherits ? {} : { link: '' }) }
      const all = [...p.el.chars.slice(0, o), ...text.split('').map((c) => ({ c, s: { ...s } })), ...p.el.chars.slice(o)]
      const parts: MPara[] = []
      let current: Ch[] = []
      for (const ch of all) {
        current.push(ch)
        if (ch.c !== '\n') continue
        // A split leaves every part with the paragraph's style and list.
        parts.push({ kind: 'paragraph', chars: current, style: { ...p.el.style }, ...(p.el.bullet ? { bullet: p.el.bullet } : {}) })
        current = []
      }
      this.els.splice(p.n, 1, ...parts)
      return
    }
    if ('deleteContentRange' in request) {
      const [a, b] = this.range(slots, request.deleteContentRange.range)
      for (const s of slots) {
        if (s.el.kind !== 'paragraph' || s.end - 1 < a || s.end - 1 >= b) continue
        const next = slots[s.n + 1]
        if (!next) throw new Refused("the range takes the doc's last newline")
        if (next.el.kind === 'locked') throw new Refused(`the range takes the newline before the locked block ${next.el.id}`)
      }
      const first = this.paraAt(slots, a)!
      const last = this.paraAt(slots, b)!
      let holder: MPara = first.el
      if (first !== last) {
        if (this.rules.join === 'last') holder = last.el
        else if (this.rules.join === 'remnant') holder = a > first.start ? first.el : last.el
        else if (this.rules.join === 'any') holder = slots[first.n + Math.floor(this.rand() * (last.n - first.n + 1))].el as MPara
      }
      const merged: MPara = { kind: 'paragraph', chars: [...first.el.chars.slice(0, a - first.start), ...last.el.chars.slice(b - last.start)], style: { ...holder.style }, ...(holder.bullet ? { bullet: holder.bullet } : {}) }
      this.els.splice(first.n, last.n - first.n + 1, merged)
      return
    }
    if ('updateTextStyle' in request) {
      const { textStyle, fields } = request.updateTextStyle
      const [a, b] = this.range(slots, request.updateTextStyle.range)
      const names = this.mask(fields, TEXT_FIELDS, textStyle)
      for (let i = a; i < b; i++) {
        const ch = this.charAt(slots, i)!
        if (ch.c === '\n') throw new Refused(`the text style range ${a}-${b} takes in a newline`)
        if (this.rules.unlinkRestyles && names.includes('link') && !textStyle.link && ch.s.link) {
          const kept = ch.s.link
          Object.assign(ch.s, ODD_STYLE, { link: kept })
        }
        for (const f of names) {
          if (f === 'bold' || f === 'italic' || f === 'underline' || f === 'strikethrough') {
            const value = textStyle[f]
            if (typeof value !== 'boolean') throw new Refused(`${f} is in the mask and is not true or false`)
            ch.s[f] = value
          } else if (f === 'backgroundColor') {
            const rgb = textStyle.backgroundColor && 'color' in textStyle.backgroundColor ? textStyle.backgroundColor.color.rgbColor : undefined
            ch.s.highlight = rgb ? (HIGHLIGHTS.find((h) => isDeepStrictEqual(HIGHLIGHT_RGB[h], rgb)) ?? 'odd') : ''
          } else if (f === 'link') ch.s.link = textStyle.link?.url ?? ''
          else if (f === 'weightedFontFamily') ch.s.font = textStyle.weightedFontFamily?.fontFamily ?? ''
          else {
            if (textStyle.fontSize && textStyle.fontSize.unit !== 'PT') throw new Refused('a font size is not in points')
            ch.s.size = textStyle.fontSize?.magnitude ?? 0
          }
        }
      }
      return
    }
    const touched = (range: { startIndex: number; endIndex: number }): MPara[] => {
      const [a, b] = this.range(slots, range)
      return slots.filter((s) => s.el.kind === 'paragraph' && s.start < b && a < s.end).map((s) => s.el as MPara)
    }
    if ('updateParagraphStyle' in request) {
      const { paragraphStyle, fields } = request.updateParagraphStyle
      const names = this.mask(fields, PARA_FIELDS, paragraphStyle)
      for (const el of touched(request.updateParagraphStyle.range)) {
        // Google applies the named style before the other properties.
        if (names.includes('namedStyleType')) {
          if (!paragraphStyle.namedStyleType) throw new Refused('namedStyleType is in the mask and absent')
          el.style.namedStyleType = paragraphStyle.namedStyleType
          if (this.rules.namedResets) Object.assign(el.style, RESET_STYLE)
        }
        for (const f of names) {
          if (f === 'namedStyleType') continue
          if (f === 'alignment' || f === 'lineSpacing') {
            const value = paragraphStyle[f]
            if (value === undefined) throw new Refused(`${f} is in the mask and absent`)
            if (f === 'alignment') el.style.alignment = value as string
            else el.style.lineSpacing = value as number
          } else {
            const value = paragraphStyle[f as 'spaceBelow' | 'indentFirstLine' | 'indentStart']
            if (!value || value.unit !== 'PT') throw new Refused(`${f} is in the mask and is not a size in points`)
            el.style[f as 'spaceBelow' | 'indentFirstLine' | 'indentStart'] = value.magnitude
          }
        }
      }
      return
    }
    if ('createParagraphBullets' in request) {
      const preset = request.createParagraphBullets.bulletPreset
      if (!Object.values(PRESET_OF).includes(preset)) throw new Refused('the bullet preset is not one Platinum uses')
      for (const el of touched(request.createParagraphBullets.range)) {
        el.bullet = preset
        // Google reads the tabs at the start as the nesting level and removes them.
        while (el.chars[0].c === '\t') el.chars.shift()
      }
      return
    }
    if ('deleteParagraphBullets' in request) {
      for (const el of touched(request.deleteParagraphBullets.range)) delete el.bullet
      return
    }
    throw new Refused(`${Object.keys(request)[0]} is not a request an edit may make`)
  }

  canon(): Canon[] {
    return this.els.map((el): Canon => {
      if (el.kind === 'locked') return { lock: el.id }
      const runs = el.chars.slice(0, -1).map((ch): RunTuple => [ch.c, ch.s.bold, ch.s.italic, ch.s.underline, ch.s.strikethrough, ch.s.highlight, ch.s.link, ch.s.font, ch.s.size])
      const space = el.style.spaceBelow === 8 ? 'on' : el.style.spaceBelow === 0 ? 'off' : `odd:${el.style.spaceBelow}`
      return { style: back(NAMED_OF, el.style.namedStyleType), align: back(ALIGN_OF, el.style.alignment), lineSpacing: el.style.lineSpacing, spaceAfter: space, indentFirstLine: el.style.indentFirstLine, indentStart: el.style.indentStart, list: el.bullet ? back(PRESET_OF, el.bullet) : '', runs: joinRuns(runs) }
    })
  }
}

// ── What must hold for any two documents ─────────────────────────────────────

const kindOf = (request: DocsRequest): string => Object.keys(request)[0]
function spanOf(request: DocsRequest): [number, number] {
  if ('insertText' in request) return [request.insertText.location.index, request.insertText.location.index]
  const body = Object.values(request)[0] as { range: { startIndex: number; endIndex: number } }
  return [body.range.startIndex, body.range.endIndex]
}
const RANK: Record<string, number> = { deleteContentRange: 0, insertText: 1, updateTextStyle: 2, createParagraphBullets: 3, deleteParagraphBullets: 3, updateParagraphStyle: 4 }

/**
 * The order, stated exactly. "From the end of the doc to the start" cannot
 * mean every start index is lower than the one before: a style request for
 * text just typed is written after the insert and reaches past it. What the
 * order is for is that no request moves text an earlier one counted on, and
 * that is checkable from the list alone:
 *
 *   1. an insert's index, and a delete's whole range, are at or before the
 *      lowest index any earlier request named. Only these two move text, so
 *      nothing already written, and nothing an earlier index was worked out
 *      against, is ever shifted;
 *   2. requests of one kind in a row run strictly backwards without
 *      overlapping: each ends at or before the start of the one before it;
 *   3. about one place the kinds come in the order delete, insert, text
 *      style, list, paragraph style: a style request of an earlier kind
 *      follows one of a later kind only when it starts before every request
 *      so far (a new place).
 */
function orderProblems(requests: DocsRequest[]): string[] {
  const bad: string[] = []
  let lowest = Infinity
  requests.forEach((request, n) => {
    const kind = kindOf(request)
    const [start, end] = spanOf(request)
    const before = n > 0 ? requests[n - 1] : undefined
    if (RANK[kind] <= 1 && end > lowest) bad.push(`request ${n} (${kind} ${start}-${end}) moves text after index ${lowest}, which an earlier request named`)
    if (before) {
      const [beforeStart] = spanOf(before)
      const beforeRank = RANK[kindOf(before)]
      if (beforeRank === RANK[kind] && !(end <= beforeStart && start < beforeStart)) bad.push(`request ${n} (${kind} ${start}-${end}) does not come before request ${n - 1} at ${beforeStart}`)
      if (RANK[kind] >= 2 && beforeRank > RANK[kind] && start >= lowest) bad.push(`request ${n} (${kind}) is out of the order of kinds`)
    }
    lowest = Math.min(lowest, start)
  })
  return bad
}

interface Options {
  /** What the doc should hold, when it is not simply `now` between the read's locked blocks. */
  expected?: Block[]
  /** Compare the paragraphs only: `now` left a locked block out, so where it sits is not `now`'s to say. */
  paragraphsOnly?: boolean
  /** The doc cannot come to equal `now` (Google took tabs off a list), so a second difference is not empty. */
  unsettled?: boolean
  rules?: Rules[]
}

/** Everything that must hold for any read and any document now. Empty when it all does. */
function problems(read: EssayDoc, now: EssayDoc, requests: DocsRequest[], options: Options = {}): string[] {
  const bad: string[] = []
  for (const request of requests) if (Object.keys(request).length !== 1 || !(EDIT_REQUEST_NAMES as readonly string[]).includes(kindOf(request))) bad.push(`a request is not one of the six: ${Object.keys(request).join(',')}`)
  bad.push(...orderProblems(requests))

  let expected: Block[]
  try {
    expected = options.expected ?? (options.paragraphsOnly ? now.blocks : expectedBlocks(read, now))
  } catch (error) {
    return [...bad, (error as Error).message]
  }
  const paragraphs = (list: Canon[]): Canon[] => (options.paragraphsOnly ? list.filter((c) => !('lock' in c)) : list)
  const want = paragraphs(expected.map((b) => canonOf(b, true)))
  const locksBefore = read.blocks.filter((b) => b.type === 'locked').map((b) => b.id)
  for (const rules of options.rules ?? RULE_SETS) {
    const model = new Model(read, rules)
    try {
      requests.forEach((request, n) => {
        try {
          model.apply(request)
        } catch (error) {
          if (error instanceof Refused) throw new Refused(`request ${n} (${kindOf(request)}): ${error.message}`)
          throw error
        }
      })
    } catch (error) {
      bad.push(`${rulesName(rules)}: refused, ${(error as Error).message}`)
      continue
    }
    const got = model.canon()
    if (!isDeepStrictEqual(got.flatMap((c) => ('lock' in c ? [c.lock] : [])), locksBefore)) bad.push(`${rulesName(rules)}: the locked blocks are not as they were`)
    if (!isDeepStrictEqual(paragraphs(got), want)) {
      const where = paragraphs(got).findIndex((c, i) => !isDeepStrictEqual(c, want[i]))
      const at = where < 0 ? want.length - 1 : where
      bad.push(`${rulesName(rules)}: block ${at} is ${JSON.stringify(paragraphs(got)[at])}, wanted ${JSON.stringify(want[at])}`)
    }
  }

  // Once the doc holds what `now` says, the difference against it is nothing.
  if (bad.length === 0 && !options.unsettled && !options.paragraphsOnly) {
    const settled = asRead(expected.map((b) => (b.type === 'locked' ? b : { ...b, runs: b.runs.filter((x) => !(x.suggestion?.held && x.suggestion.kind === 'insert')).map((x) => ({ ...x, text: asTyped(x.text) })) })))
    const sizes = new Map(read.blocks.map((b) => [b.id, b.at!.end - b.at!.start]))
    let index = 1
    settled.blocks = settled.blocks.map((b) => {
      const length = b.type === 'paragraph' ? blockText(b).length + 1 : (sizes.get(b.id) ?? 2)
      const at = { start: index, end: index + length }
      index += length
      return { ...b, at }
    })
    const again = writeRequests(settled, now)
    if (again.length > 0) bad.push(`a second difference, against the doc as written, is not empty: ${JSON.stringify(again).slice(0, 300)}`)
  }
  return bad
}

/** One case: the requests for `read` and `now`, with one check that everything in `problems` holds and that the inputs were not changed. */
function roundTrip(name: string, readBlocks: Block[], nowBlocks: Block[], options: Options = {}): { requests: DocsRequest[]; read: EssayDoc } {
  const read = asRead(readBlocks)
  const now: EssayDoc = { blocks: nowBlocks }
  const before = structuredClone({ read, now })
  let requests: DocsRequest[] = []
  let bad: string[]
  try {
    requests = writeRequests(read, now)
    bad = problems(read, now, requests, options)
    if (!isDeepStrictEqual(before, { read, now })) bad.push('the inputs were changed')
    if (!isDeepStrictEqual(requests, writeRequests(read, now))) bad.push('the same documents gave different requests the second time')
  } catch (error) {
    bad = [`threw: ${(error as Error).stack ?? String(error)}`]
  }
  check(`${name}: the doc becomes the document now`, bad.length === 0, bad.join(' | '))
  return { requests, read }
}

const same = (requests: DocsRequest[], wanted: DocsRequest[]): boolean => isDeepStrictEqual(requests, wanted)
const show = (requests: DocsRequest[]): string => JSON.stringify(requests).slice(0, 600)
const kinds = (requests: DocsRequest[]): string => requests.map(kindOf).join(' ')

// Every row of CONTROL_REQUESTS is exercised by name: the one change is made
// and the one request that comes out is the row's kind with the row's mask.
const exercised = new Set<string>()
function control(rowName: string, requests: DocsRequest[], wanted?: DocsRequest): void {
  exercised.add(rowName)
  const row = CONTROL_REQUESTS.find((c) => c.control === rowName)
  const only = requests.length === 1 ? requests[0] : undefined
  const fields = only ? (Object.values(only)[0] as { fields?: string }).fields : undefined
  const pass = row !== undefined && only !== undefined && kindOf(only) === row.request && fields === row.fields && (wanted === undefined || isDeepStrictEqual(only, wanted))
  check(`control "${rowName}": one ${row?.request ?? 'request'}${row?.fields ? ` naming ${row.fields}` : ''}`, pass, show(requests))
}

// ── The constants ────────────────────────────────────────────────────────────

check('the six edit requests are named, and no other', same(EDIT_REQUEST_NAMES as unknown as DocsRequest[], ['insertText', 'deleteContentRange', 'updateTextStyle', 'updateParagraphStyle', 'createParagraphBullets', 'deleteParagraphBullets'] as unknown as DocsRequest[]))
check('the masks name the fields the model knows', isDeepStrictEqual([...TEXT_STYLE_FIELDS], TEXT_FIELDS) && isDeepStrictEqual([...PARAGRAPH_STYLE_FIELDS], PARA_FIELDS))
check("the named styles, alignments and presets are Google's", isDeepStrictEqual({ ...NAMED_STYLE }, NAMED_OF) && isDeepStrictEqual({ ...ALIGNMENT }, ALIGN_OF) && isDeepStrictEqual({ ...BULLET_PRESET }, PRESET_OF))
check('line spacing is a percentage', lineSpacingPercent(1) === 100 && lineSpacingPercent(1.15) === 115 && lineSpacingPercent(1.5) === 150 && lineSpacingPercent(2) === 200)

// ── Nothing changed ──────────────────────────────────────────────────────────

const SENTENCE = 'We built a bridge of straw and it held.'
{
  const blocks = [P('a', 'Maya Okafor, Larkspur Academy'), P('b', SENTENCE), L('t'), P('c', [r('It held '), r('twice', { bold: true }), r('.')])]
  const same1 = roundTrip('nothing changed', blocks, asRead(blocks).blocks)
  check('nothing changed: no request', same1.requests.length === 0, show(same1.requests))
  const noPlaces = roundTrip('nothing changed, and the editor kept no places', blocks, blocks)
  check('nothing changed, and the editor kept no places: no request', noPlaces.requests.length === 0, show(noPlaces.requests))
  const renamed = blocks.map((b, i): Block => ({ ...b, id: `fresh${i}` }))
  const newIds = roundTrip('the same doc under new block ids, in the same order', blocks, renamed, { expected: blocks })
  check('the same doc under new block ids: no request', newIds.requests.length === 0, show(newIds.requests))
  const split = roundTrip('the same text cut into different runs', [P('a', 'One two three')], [P('a', [r('One '), r('two'), r(''), r(' three')])])
  check('the same text cut into different runs: no request', split.requests.length === 0, show(split.requests))
  const anchors = roundTrip('only comments and a note differ', [P('a', [r('One two', { comments: ['c1'] })])], [P('a', [r('One ', { comments: ['c2', 'c3'] }), r('two', { note: 'From the Nov 30 meeting' })])])
  check('only comments and a note differ: no request', anchors.requests.length === 0, show(anchors.requests))
  const equal = roundTrip('attributes that are the same to Google', [P('a', 'One', { lineSpacing: 1.5 })], [P('a', 'One', { lineSpacing: 1.5000001 })])
  check('attributes that are the same to Google: no request', equal.requests.length === 0, show(equal.requests))
}

// ── One small change in a long doc ───────────────────────────────────────────

const DAYS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']
const longDoc = (): ParagraphBlock[] => Array.from({ length: 24 }, (_, i) => P(`p${i}`, `Paragraph ${i + 1}. On the ${DAYS[i % 6]} morning at Larkspur Academy the robotics team carried its bridge of straw across the gym, and nobody breathed until it held.`))
const retext = (blocks: Block[], id: string, change: (text: string) => string): Block[] => blocks.map((b) => (b.id === id && b.type === 'paragraph' ? { ...b, runs: [{ text: change(blockText(b)) }] } : b))
{
  const word = roundTrip('one word changed in a long doc', longDoc(), retext(longDoc(), 'p12', (t) => t.replace('gym', 'cafeteria')))
  const gym = rangeOf(word.read, 'p12', 'gym')
  check('one word changed in a long doc: one delete and one insert, of the word only', same(word.requests, [{ deleteContentRange: { range: gym } }, { insertText: { location: { index: gym.startIndex }, text: 'cafeteria' } }]), show(word.requests))
  const paragraphLength = blockText(find(word.read, 'p12')).length
  check('one word changed in a long doc: both far shorter than the paragraph', word.requests.every((q) => ('deleteContentRange' in q ? q.deleteContentRange.range.endIndex - q.deleteContentRange.range.startIndex : 'insertText' in q ? q.insertText.text.length : Infinity) < paragraphLength / 4))

  const typed = roundTrip('one character typed in a long doc', longDoc(), retext(longDoc(), 'p7', (t) => t.replace('straw', 'straws')))
  control('Typing', typed.requests, { insertText: { location: { index: rangeOf(typed.read, 'p7', 'straw').endIndex }, text: 's' } })

  const cut = roundTrip('one character deleted in a long doc', longDoc(), retext(longDoc(), 'p19', (t) => t.replace('nobody', 'nobdy')))
  const o = rangeOf(cut.read, 'p19', 'nobody').startIndex + 3
  control('Deleting', cut.requests, { deleteContentRange: { range: { startIndex: o, endIndex: o + 1 } } })

  const two = roundTrip('two words changed far apart in one paragraph', longDoc(), retext(longDoc(), 'p3', (t) => t.replace('morning', 'evening').replace('held', 'stood')))
  const morning = rangeOf(two.read, 'p3', 'morning')
  const held = rangeOf(two.read, 'p3', 'held')
  check('two words changed far apart in one paragraph: two small deletes and two small inserts, last first', kinds(two.requests) === 'deleteContentRange insertText deleteContentRange insertText' && spanOf(two.requests[0])[0] >= held.startIndex && spanOf(two.requests[0])[1] <= held.endIndex && spanOf(two.requests[2])[0] >= morning.startIndex && spanOf(two.requests[2])[1] <= morning.endIndex, show(two.requests))
  check('two words changed far apart in one paragraph: the words between are never retyped', two.requests.every((q) => !('insertText' in q) || q.insertText.text.length <= 7))

  const sideBySide = roundTrip('a word changed in each of two paragraphs side by side', longDoc(), retext(retext(longDoc(), 'p4', (t) => t.replace('gym', 'hall')), 'p5', (t) => t.replace('straw', 'paper')))
  check('a word changed in each of two paragraphs side by side: four small requests, and the newline between is not retyped', sideBySide.requests.length === 4 && sideBySide.requests.every((q) => !('insertText' in q) || !q.insertText.text.includes('\n')) && sideBySide.requests.every((q) => spanOf(q)[1] - spanOf(q)[0] <= 5), show(sideBySide.requests))

  const start = roundTrip('a word typed at the very start of a long doc', longDoc(), retext(longDoc(), 'p0', (t) => `Draft. ${t}`))
  check('a word typed at the very start of a long doc: one insert at index 1', same(start.requests, [{ insertText: { location: { index: 1 }, text: 'Draft. ' } }]), show(start.requests))
  const end = roundTrip('a word typed at the very end of a long doc', longDoc(), retext(longDoc(), 'p23', (t) => `${t} The end.`))
  check('a word typed at the very end of a long doc: one insert before the last newline', same(end.requests, [{ insertText: { location: { index: find(end.read, 'p23').at!.end - 1 }, text: ' The end.' } }]), show(end.requests))

  const rewritten = roundTrip('a sentence retyped whole', [P('a', 'Before. The quick brown fox jumps over the lazy dog. After.')], [P('a', 'Before. A slow red hen walks under a sleepy cat. After.')])
  check('a sentence retyped whole: one delete and one insert, not a request a word', kinds(rewritten.requests) === 'deleteContentRange insertText', show(rewritten.requests))
}

// ── Text marks, each on and off ──────────────────────────────────────────────

{
  const phrase = 'bridge of straw'
  const [head, tail] = SENTENCE.split(phrase)
  const marked = (marks: Marks): Block[] => [P('a', 'Title line'), P('b', [r(head), r(phrase, marks), r(tail)])]
  const plain = marked({})
  const change = (name: string, from: Marks, to: Marks): { requests: DocsRequest[]; range: { startIndex: number; endIndex: number } } => {
    const out = roundTrip(name, marked(from), marked(to))
    return { requests: out.requests, range: rangeOf(out.read, 'b', phrase) }
  }
  const onOff: [string, keyof Run, string][] = [['Bold', 'bold', 'bold'], ['Italic', 'italic', 'italic'], ['Underline', 'underline', 'underline'], ['Strikethrough', 'strike', 'strikethrough']]
  for (const [row, mark, field] of onOff) {
    const on = change(`${row} put on a phrase`, {}, { [mark]: true })
    control(row, on.requests, { updateTextStyle: { range: on.range, textStyle: { [field]: true }, fields: field } })
    const off = change(`${row} taken off a phrase`, { [mark]: true }, {})
    check(`${row} taken off a phrase: one request, written false`, same(off.requests, [{ updateTextStyle: { range: off.range, textStyle: { [field]: false }, fields: field } }]), show(off.requests))
  }
  for (const colour of HIGHLIGHTS) {
    const on = change(`highlight ${colour}`, {}, { highlight: colour })
    control(`Highlight: ${colour}`, on.requests, { updateTextStyle: { range: on.range, textStyle: { backgroundColor: { color: { rgbColor: HIGHLIGHT_RGB[colour] } } }, fields: 'backgroundColor' } })
  }
  const recoloured = change('highlight changed from yellow to blue', { highlight: 'yellow' }, { highlight: 'blue' })
  check('highlight changed from yellow to blue: one request', same(recoloured.requests, [{ updateTextStyle: { range: recoloured.range, textStyle: { backgroundColor: { color: { rgbColor: HIGHLIGHT_RGB.blue } } }, fields: 'backgroundColor' } }]), show(recoloured.requests))
  const cleared = change('highlight taken off', { highlight: 'green' }, {})
  control('Highlight: none', cleared.requests, { updateTextStyle: { range: cleared.range, textStyle: { backgroundColor: {} }, fields: 'backgroundColor' } })

  const linked = change('link set', {}, { link: 'https://larkspur.example/robotics' })
  control('Link: set', linked.requests, { updateTextStyle: { range: linked.range, textStyle: { link: { url: 'https://larkspur.example/robotics' } }, fields: 'link' } })
  const relinked = change('link changed', { link: 'https://larkspur.example/robotics' }, { link: 'https://larkspur.example/team' })
  control('Link: changed', relinked.requests, { updateTextStyle: { range: relinked.range, textStyle: { link: { url: 'https://larkspur.example/team' } }, fields: 'link' } })
  const unlinked = change('link removed', { link: 'https://larkspur.example/team' }, {})
  control('Link: removed', unlinked.requests, { updateTextStyle: { range: unlinked.range, textStyle: { bold: false, italic: false, underline: false, strikethrough: false, backgroundColor: {} }, fields: TEXT_FIELDS.join(',') } })
  const unlinkedBold = change('link removed from bold text in Georgia', { link: 'https://larkspur.example/team', bold: true, font: 'Georgia' }, { bold: true, font: 'Georgia' })
  check('link removed from bold text in Georgia: the marks that stay are written with it', same(unlinkedBold.requests, [{ updateTextStyle: { range: unlinkedBold.range, textStyle: { bold: true, italic: false, underline: false, strikethrough: false, backgroundColor: {}, weightedFontFamily: { fontFamily: 'Georgia' } }, fields: TEXT_FIELDS.join(',') } }]), show(unlinkedBold.requests))

  for (const font of ESSAY_FONTS) {
    const set = change(`font ${font}`, {}, { font })
    control(`Font: ${font}`, set.requests, { updateTextStyle: { range: set.range, textStyle: { weightedFontFamily: { fontFamily: font } }, fields: 'weightedFontFamily' } })
  }
  const ownFont = change("font back to the essay's own", { font: 'Georgia' }, {})
  control("Font: the essay's own", ownFont.requests, { updateTextStyle: { range: ownFont.range, textStyle: {}, fields: 'weightedFontFamily' } })
  const sized = change('size 14', {}, { size: 14 })
  control('Size', sized.requests, { updateTextStyle: { range: sized.range, textStyle: { fontSize: { magnitude: 14, unit: 'PT' } }, fields: 'fontSize' } })
  const ownSize = change("size back to the essay's own", { size: 14 }, {})
  control("Size: the essay's own", ownSize.requests, { updateTextStyle: { range: ownSize.range, textStyle: {}, fields: 'fontSize' } })

  const all: Marks = { bold: true, italic: true, underline: true, strike: true, highlight: 'pink', link: 'https://larkspur.example/a', font: 'Arial', size: 16 }
  const wiped = change('clear formatting on a phrase with every mark', all, {})
  control('Clear formatting', wiped.requests, { updateTextStyle: { range: wiped.range, textStyle: { bold: false, italic: false, underline: false, strikethrough: false, backgroundColor: {} }, fields: 'bold,italic,underline,strikethrough,backgroundColor,link,weightedFontFamily,fontSize' } })
  const wipedTwo = change('clear formatting on a phrase with two marks', { bold: true, size: 16 }, {})
  check('clear formatting on a phrase with two marks: only those two are named', same(wipedTwo.requests, [{ updateTextStyle: { range: wipedTwo.range, textStyle: { bold: false }, fields: 'bold,fontSize' } }]), show(wipedTwo.requests))

  const two = roundTrip('two marks on overlapping phrases', plain, [P('a', 'Title line'), P('b', [r('We built a '), r('bridge ', { bold: true }), r('of', { bold: true, italic: true }), r(' straw', { italic: true }), r(' and it held.')])])
  check('two marks on overlapping phrases: three text style requests, last first, none on untouched text', kinds(two.requests) === 'updateTextStyle updateTextStyle updateTextStyle' && spanOf(two.requests[2])[0] === rangeOf(two.read, 'b', 'bridge').startIndex && spanOf(two.requests[0])[1] === rangeOf(two.read, 'b', 'straw').endIndex, show(two.requests))

  const across = roundTrip('bold across three whole paragraphs', [P('a', 'One'), P('b', 'Two'), P('c', 'Three')], [P('a', [r('One', { bold: true })]), P('b', [r('Two', { bold: true })]), P('c', [r('Three', { bold: true })])])
  check('bold across three whole paragraphs: a request a paragraph, and no newline is styled', across.requests.length === 3 && across.requests.every((q) => 'updateTextStyle' in q), show(across.requests))
}

// ── Paragraph attributes, each changed and changed back ──────────────────────

{
  const paragraph = (extra: Partial<ParagraphBlock>): Block[] => [P('a', 'Maya Okafor'), P('b', SENTENCE, extra), P('c', 'The end.')]
  const change = (name: string, from: Partial<ParagraphBlock>, to: Partial<ParagraphBlock>): { requests: DocsRequest[]; range: { startIndex: number; endIndex: number } } => {
    const out = roundTrip(name, paragraph(from), paragraph(to))
    return { requests: out.requests, range: wholeOf(out.read, 'b') }
  }
  const pt = (magnitude: number): { magnitude: number; unit: 'PT' } => ({ magnitude, unit: 'PT' })
  const six = 'namedStyleType,alignment,lineSpacing,spaceBelow,indentFirstLine,indentStart'
  const rest = { alignment: 'START', lineSpacing: 150, spaceBelow: pt(0), indentFirstLine: pt(0), indentStart: pt(0) } as const

  const title = change('paragraph made a Title', {}, { style: 'title' })
  control('Paragraph style: Title', title.requests, { updateParagraphStyle: { range: title.range, paragraphStyle: { namedStyleType: 'TITLE', ...rest }, fields: six } })
  const heading = change('a Title made a Heading', { style: 'title' }, { style: 'heading' })
  control('Paragraph style: Heading', heading.requests, { updateParagraphStyle: { range: heading.range, paragraphStyle: { namedStyleType: 'HEADING_1', ...rest }, fields: six } })
  const normal = change('a Heading made Normal text', { style: 'heading' }, {})
  control('Paragraph style: Normal text', normal.requests, { updateParagraphStyle: { range: normal.range, paragraphStyle: { namedStyleType: 'NORMAL_TEXT', ...rest }, fields: six } })

  const aligns: [string, ParagraphBlock['align'], string][] = [['Align: centre', 'center', 'CENTER'], ['Align: right', 'right', 'END'], ['Align: justified', 'justify', 'JUSTIFIED']]
  for (const [row, align, google] of aligns) {
    const out = change(row, {}, { align })
    control(row, out.requests, { updateParagraphStyle: { range: out.range, paragraphStyle: { alignment: google as 'CENTER' }, fields: 'alignment' } })
  }
  const left = change('Align: left', { align: 'justify' }, {})
  control('Align: left', left.requests, { updateParagraphStyle: { range: left.range, paragraphStyle: { alignment: 'START' }, fields: 'alignment' } })

  for (const [spacing, from] of [[1, 1.5], [1.15, 1.5], [1.5, 2], [2, 1.5]] as const) {
    const out = change(`line spacing ${spacing}`, { lineSpacing: from }, { lineSpacing: spacing })
    control(`Line spacing: ${spacing}`, out.requests, { updateParagraphStyle: { range: out.range, paragraphStyle: { lineSpacing: Math.round(spacing * 100) }, fields: 'lineSpacing' } })
  }
  const spaceOn = change('space after a paragraph on', {}, { spaceAfter: true })
  control('Space after paragraph: on', spaceOn.requests, { updateParagraphStyle: { range: spaceOn.range, paragraphStyle: { spaceBelow: pt(SPACE_AFTER_PT) }, fields: 'spaceBelow' } })
  const spaceOff = change('space after a paragraph off', { spaceAfter: true }, {})
  control('Space after paragraph: off', spaceOff.requests, { updateParagraphStyle: { range: spaceOff.range, paragraphStyle: { spaceBelow: pt(0) }, fields: 'spaceBelow' } })

  const more = change('indent more', {}, { indentStart: INDENT_STEP_PT })
  control('Indent more', more.requests, { updateParagraphStyle: { range: more.range, paragraphStyle: { indentStart: pt(INDENT_STEP_PT) }, fields: 'indentStart' } })
  const less = change('indent less', { indentStart: 2 * INDENT_STEP_PT }, { indentStart: INDENT_STEP_PT })
  control('Indent less', less.requests, { updateParagraphStyle: { range: less.range, paragraphStyle: { indentStart: pt(INDENT_STEP_PT) }, fields: 'indentStart' } })
  const tab = change('Tab at the start of a paragraph', {}, { indentFirstLine: INDENT_STEP_PT })
  control('Tab at the start of a paragraph', tab.requests, { updateParagraphStyle: { range: tab.range, paragraphStyle: { indentFirstLine: pt(INDENT_STEP_PT) }, fields: 'indentFirstLine' } })
  const untab = change('first-line indent taken off', { indentFirstLine: INDENT_STEP_PT }, {})
  check('first-line indent taken off: one request', same(untab.requests, [{ updateParagraphStyle: { range: untab.range, paragraphStyle: { indentFirstLine: pt(0) }, fields: 'indentFirstLine' } }]), show(untab.requests))

  const bulleted = change('paragraph made a bulleted list', {}, { list: 'bullet' })
  control('Bulleted list', bulleted.requests, { createParagraphBullets: { range: bulleted.range, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } })
  const numbered = change('paragraph made a numbered list', {}, { list: 'number' })
  control('Numbered list', numbered.requests, { createParagraphBullets: { range: numbered.range, bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN' } })
  const toNumber = change('a bulleted list made numbered', { list: 'bullet' }, { list: 'number' })
  check('a bulleted list made numbered: one createParagraphBullets', same(toNumber.requests, [{ createParagraphBullets: { range: toNumber.range, bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN' } }]), show(toNumber.requests))
  const toBullet = change('a numbered list made bulleted', { list: 'number' }, { list: 'bullet' })
  check('a numbered list made bulleted: one createParagraphBullets', same(toBullet.requests, [{ createParagraphBullets: { range: toBullet.range, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } }]), show(toBullet.requests))
  const unlisted = change('a list removed', { list: 'number' }, {})
  control('List removed', unlisted.requests, { deleteParagraphBullets: { range: unlisted.range } })

  const three = roundTrip('three paragraphs side by side made one numbered list', [P('a', 'One'), P('b', 'Two'), P('c', 'Three'), P('d', 'Four')], [P('a', 'One', { list: 'number' }), P('b', 'Two', { list: 'number' }), P('c', 'Three', { list: 'number' }), P('d', 'Four')])
  check('three paragraphs side by side made one numbered list: one request over the three', same(three.requests, [{ createParagraphBullets: { range: { startIndex: 1, endIndex: find(three.read, 'c').at!.end }, bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN' } }]), show(three.requests))

  const several = change('every attribute of one paragraph at once', {}, { style: 'heading', align: 'center', lineSpacing: 2, spaceAfter: true, indentFirstLine: 36, indentStart: 72, list: 'bullet' })
  check('every attribute of one paragraph at once: the list and then one paragraph style', kinds(several.requests) === 'createParagraphBullets updateParagraphStyle', show(several.requests))
  const selectAll = roundTrip('line spacing changed on every paragraph of a long doc', longDoc(), longDoc().map((b) => ({ ...b, lineSpacing: 2 })))
  check('line spacing changed on every paragraph of a long doc: one request over them all', same(selectAll.requests, [{ updateParagraphStyle: { range: { startIndex: 1, endIndex: find(selectAll.read, 'p23').at!.end }, paragraphStyle: { lineSpacing: 200 }, fields: 'lineSpacing' } }]), show(selectAll.requests))
}

// ── Undo and redo: whatever the difference is ────────────────────────────────

{
  const before = [P('a', 'Maya Okafor'), P('b', SENTENCE)]
  const after = [P('a', 'Maya Okafor'), P('b', [r('We built a '), r('tower', { italic: true }), r(' of straw and it held.')])]
  const did = roundTrip('an edit, before Undo', before, after)
  const undone = roundTrip('Undo: the document is the read again', before, before)
  exercised.add('Undo')
  check('control "Undo": no request of its own, and back at the read there is nothing to send', CONTROL_REQUESTS.find((c) => c.control === 'Undo')?.request === 'any' && undone.requests.length === 0 && did.requests.length > 0)
  const undoSent = roundTrip('Undo after the edit was sent', after, before)
  check('Undo after the edit was sent: the edit written backwards', undoSent.requests.length > 0)
  const redone = roundTrip('Redo: the edit again', before, after)
  exercised.add('Redo')
  check('control "Redo": no request of its own, and the same requests as the edit', CONTROL_REQUESTS.find((c) => c.control === 'Redo')?.request === 'any' && same(redone.requests, did.requests))
}

// ── Splits, joins, paragraphs coming and going ───────────────────────────────

{
  const base = (): Block[] => [P('a', 'Maya Okafor'), P('b', 'We built a bridge. It held.'), P('c', 'The end.')]
  const mid = roundTrip('a paragraph split in the middle', base(), [P('a', 'Maya Okafor'), P('b', 'We built a bridge.'), P('n1', 'It held.'), P('c', 'The end.')])
  const space = rangeOf(mid.read, 'b', ' It held.').startIndex
  check('a paragraph split in the middle: the space goes and one newline is typed', same(mid.requests, [{ deleteContentRange: { range: { startIndex: space, endIndex: space + 1 } } }, { insertText: { location: { index: space }, text: '\n' } }]), show(mid.requests))
  const midKept = roundTrip('a paragraph split in the middle, the space kept', base(), [P('a', 'Maya Okafor'), P('b', 'We built a bridge. '), P('n1', 'It held.'), P('c', 'The end.')])
  check('a paragraph split in the middle, the space kept: one newline typed', same(midKept.requests, [{ insertText: { location: { index: space + 1 }, text: '\n' } }]), show(midKept.requests))
  const atStart = roundTrip('a paragraph split at its start', base(), [P('a', 'Maya Okafor'), P('n1', ''), P('b', 'We built a bridge. It held.'), P('c', 'The end.')])
  check('a paragraph split at its start: one newline typed', kinds(atStart.requests) === 'insertText' && 'insertText' in atStart.requests[0] && atStart.requests[0].insertText.text === '\n', show(atStart.requests))
  const atEnd = roundTrip('a paragraph split at its end', base(), [P('a', 'Maya Okafor'), P('b', 'We built a bridge. It held.'), P('n1', ''), P('c', 'The end.')])
  check('a paragraph split at its end: one newline typed', kinds(atEnd.requests) === 'insertText' && 'insertText' in atEnd.requests[0] && atEnd.requests[0].insertText.text === '\n', show(atEnd.requests))
  const newIdFirst = roundTrip('a paragraph split, the old id on the second half', base(), [P('a', 'Maya Okafor'), P('n1', 'We built a bridge. '), P('b', 'It held.'), P('c', 'The end.')])
  check('a paragraph split, the old id on the second half: one newline typed', same(newIdFirst.requests, [{ insertText: { location: { index: space + 1 }, text: '\n' } }]), show(newIdFirst.requests))
  const splitStyled = roundTrip('a Heading split, the new half Normal text', [P('a', 'Robotics and what came after', { style: 'heading', align: 'center' })], [P('a', 'Robotics', { style: 'heading', align: 'center' }), P('n1', 'and what came after')])
  check('a Heading split, the new half Normal text: the newline, then one paragraph style on the new half', kinds(splitStyled.requests) === 'deleteContentRange insertText updateParagraphStyle', show(splitStyled.requests))

  const joined = roundTrip('two paragraphs joined', base(), [P('a', 'Maya Okafor'), P('b', 'We built a bridge. It held.The end.')])
  const newline = find(joined.read, 'b').at!.end - 1
  control('Deleting', joined.requests, { deleteContentRange: { range: { startIndex: newline, endIndex: newline + 1 } } })
  const joinedThree = roundTrip('three paragraphs joined', base(), [P('a', 'Maya OkaforWe built a bridge. It held.The end.')])
  check('three paragraphs joined: the two newlines and nothing else', kinds(joinedThree.requests) === 'deleteContentRange deleteContentRange' && joinedThree.requests.every((q) => spanOf(q)[1] - spanOf(q)[0] === 1), show(joinedThree.requests))
  const joinedMixed = roundTrip('a Heading and a centred paragraph joined', [P('a', 'Robotics', { style: 'heading' }), P('b', 'It held.', { align: 'center', list: 'bullet' })], [P('a', 'RoboticsIt held.', { style: 'heading' })])
  check('a Heading and a centred paragraph joined: the newline, then the list and the style are written, whichever Google kept', kinds(joinedMixed.requests) === 'deleteContentRange deleteParagraphBullets updateParagraphStyle', show(joinedMixed.requests))
  const joinedSecond = roundTrip('two paragraphs joined, the second one keeping its id and style', [P('a', 'Robotics', { style: 'heading' }), P('b', 'It held.', { align: 'center' })], [P('b', 'RoboticsIt held.', { align: 'center' })])
  check('two paragraphs joined, the second one keeping its id and style: the newline and a paragraph style', kinds(joinedSecond.requests) === 'deleteContentRange updateParagraphStyle', show(joinedSecond.requests))

  const first = roundTrip('a paragraph typed at the start of the doc', base(), [P('n1', 'A new opening.'), ...base()])
  check('a paragraph typed at the start of the doc: its text and a newline at index 1', same(first.requests, [{ insertText: { location: { index: 1 }, text: 'A new opening.\n' } }]), show(first.requests))
  const middle = roundTrip('a paragraph typed in the middle', base(), [base()[0], base()[1], P('n1', 'A new middle.'), base()[2]])
  check('a paragraph typed in the middle: a newline and its text, before the newline of the one above', same(middle.requests, [{ insertText: { location: { index: find(middle.read, 'b').at!.end - 1 }, text: '\nA new middle.' } }]), show(middle.requests))
  const lastOne = roundTrip('a paragraph typed at the end of the doc', base(), [...base(), P('n1', 'A new close.')])
  check('a paragraph typed at the end of the doc: a newline and its text, before the last newline', same(lastOne.requests, [{ insertText: { location: { index: find(lastOne.read, 'c').at!.end - 1 }, text: '\nA new close.' } }]), show(lastOne.requests))
  const twoNew = roundTrip('two paragraphs typed in the middle, one a bold Heading', base(), [base()[0], P('n1', [r('Part two', { bold: true })], { style: 'heading' }), P('n2', 'It began in the gym.'), base()[1], base()[2]])
  check('two paragraphs typed in the middle, one a bold Heading: one insert, then styles on the new text only', kinds(twoNew.requests) === 'insertText updateTextStyle updateParagraphStyle', show(twoNew.requests))

  const cutFirst = roundTrip('the first paragraph deleted', base(), base().slice(1))
  check('the first paragraph deleted: one delete of its text and newline', same(cutFirst.requests, [{ deleteContentRange: { range: wholeOf(cutFirst.read, 'a') } }]), show(cutFirst.requests))
  const cutMiddle = roundTrip('a middle paragraph deleted', base(), [base()[0], base()[2]])
  check('a middle paragraph deleted: one delete of its text and newline', same(cutMiddle.requests, [{ deleteContentRange: { range: wholeOf(cutMiddle.read, 'b') } }]), show(cutMiddle.requests))
  const cutLast = roundTrip('the last paragraph deleted', base(), base().slice(0, 2))
  const c = wholeOf(cutLast.read, 'c')
  check("the last paragraph deleted: the newline before it and its text, never the doc's last newline", same(cutLast.requests, [{ deleteContentRange: { range: { startIndex: c.startIndex - 1, endIndex: c.endIndex - 1 } } }]), show(cutLast.requests))
  const cutStyled = roundTrip('a Heading deleted from above a Normal paragraph', [P('a', 'Robotics', { style: 'heading', list: 'number' }), P('b', 'It held.')], [P('b', 'It held.')])
  check('a Heading deleted from above a Normal paragraph: the delete, then the paragraph left is made sure of', kinds(cutStyled.requests) === 'deleteContentRange deleteParagraphBullets updateParagraphStyle', show(cutStyled.requests))
  const cutTwo = roundTrip('two paragraphs side by side deleted', longDoc(), longDoc().filter((b) => b.id !== 'p9' && b.id !== 'p10'))
  check('two paragraphs side by side deleted: one delete', same(cutTwo.requests, [{ deleteContentRange: { range: { startIndex: find(cutTwo.read, 'p9').at!.start, endIndex: find(cutTwo.read, 'p10').at!.end } } }]), show(cutTwo.requests))

  const emptied = roundTrip('all the text deleted from the only paragraph', [P('a', SENTENCE)], [P('a', '')])
  check('all the text deleted from the only paragraph: one delete, the newline stays', same(emptied.requests, [{ deleteContentRange: { range: { startIndex: 1, endIndex: 1 + SENTENCE.length } } }]), show(emptied.requests))
  const noBlocks = roundTrip('every block gone from the document now', [P('a', 'One'), P('b', 'Two')], [])
  check('every block gone from the document now: one delete that leaves the last newline', same(noBlocks.requests, [{ deleteContentRange: { range: { startIndex: 1, endIndex: 8 } } }]), show(noBlocks.requests))
  const firstWords = roundTrip('the first words typed into an empty doc', [P('a', '')], [P('a', 'My name is Maya.')])
  check('the first words typed into an empty doc: the text, and its marks made sure of', kinds(firstWords.requests) === 'insertText updateTextStyle' && 'updateTextStyle' in firstWords.requests[1] && firstWords.requests[1].updateTextStyle.fields === TEXT_FIELDS.join(','), show(firstWords.requests))
  const replaced = roundTrip('a paragraph replaced by a new block with other text', base(), [base()[0], P('n1', 'Something else entirely.'), base()[2]])
  check('a paragraph replaced by a new block with other text: one delete and one insert', kinds(replaced.requests) === 'deleteContentRange insertText', show(replaced.requests))
}

// ── Locked blocks ────────────────────────────────────────────────────────────

{
  const base = (): Block[] => [P('a', 'Before the table.'), L('t'), P('b', 'After the table.')]
  const touches = (requests: DocsRequest[], read: EssayDoc, id: string): boolean => requests.some((q) => spanOf(q)[0] < find(read, id).at!.end && find(read, id).at!.start < spanOf(q)[1])
  const before = roundTrip('a change right before a locked block', base(), [P('a', 'Before the table, a word.'), L('t'), P('b', 'After the table.')])
  check('a change right before a locked block: typed before the newline that sits before the block', before.requests.length === 1 && spanOf(before.requests[0])[0] < find(before.read, 't').at!.start - 1 && !touches(before.requests, before.read, 't'), show(before.requests))
  const after = roundTrip('a change right after a locked block', base(), [P('a', 'Before the table.'), L('t'), P('b', 'Now after the table.')])
  check('a change right after a locked block: typed at the first index after the block', same(after.requests, [{ insertText: { location: { index: find(after.read, 't').at!.end }, text: 'Now a' } }, { deleteContentRange: { range: { startIndex: find(after.read, 't').at!.end, endIndex: find(after.read, 't').at!.end + 1 } } }].reverse() as DocsRequest[]), show(after.requests))
  const both = roundTrip('changes on both sides of a locked block', base(), [P('a', 'Before it.', { align: 'center' }), L('t'), P('n1', 'New.'), P('b', 'After the table!')])
  check('changes on both sides of a locked block: no range reaches it', both.requests.length >= 4 && !touches(both.requests, both.read, 't'), show(both.requests))
  const joinedOver = roundTrip('the paragraphs on both sides emptied', base(), [P('a', ''), L('t'), P('b', '')])
  check('the paragraphs on both sides emptied: two deletes, the newline before the block stays', kinds(joinedOver.requests) === 'deleteContentRange deleteContentRange' && !touches(joinedOver.requests, joinedOver.read, 't'), show(joinedOver.requests))
  const goneBefore = roundTrip('the only paragraph before a locked block deleted', base(), [L('t'), P('b', 'After the table.')])
  check('the only paragraph before a locked block deleted: its text goes, its newline stays', same(goneBefore.requests, [{ deleteContentRange: { range: rangeOf(goneBefore.read, 'a', 'Before the table.') } }]), show(goneBefore.requests))

  const startLocked = roundTrip('a locked block at the very start', [L('t', 'image'), P('a', 'Caption.'), P('b', 'Text.')], [L('t', 'image'), P('n1', 'New first line.'), P('a', 'A caption.'), P('b', 'Text.')])
  check('a locked block at the very start: everything is typed after it', startLocked.requests.length > 0 && startLocked.requests.every((q) => spanOf(q)[0] >= find(startLocked.read, 't').at!.end), show(startLocked.requests))
  const endLocked = roundTrip('a locked block at the very end', [P('a', 'Text.'), P('b', 'Caption.'), L('t', 'image')], [P('a', 'Text.'), P('b', 'Caption, longer.'), P('n1', 'A last line.'), L('t', 'image')])
  check('a locked block at the very end: everything is typed before the newline that sits before it', endLocked.requests.length > 0 && endLocked.requests.every((q) => spanOf(q)[1] < find(endLocked.read, 't').at!.start), show(endLocked.requests))
  const endGone = roundTrip('the last paragraph before a locked block at the end deleted', [P('a', 'Text.'), P('b', 'Caption.'), L('t', 'image')], [P('a', 'Text.'), L('t', 'image')])
  check('the last paragraph before a locked block at the end deleted: the newline before the block is not the one that goes', same(endGone.requests, [{ deleteContentRange: { range: { startIndex: find(endGone.read, 'b').at!.start - 1, endIndex: find(endGone.read, 'b').at!.end - 1 } } }]), show(endGone.requests))

  const leftOut = roundTrip('the document now leaves a locked block out', base(), [P('a', 'Before the table.'), P('b', 'After the table.')], { expected: base() })
  check('the document now leaves a locked block out: it stays, and there is no request', leftOut.requests.length === 0, show(leftOut.requests))
  const leftOutEdited = roundTrip('a locked block left out, with an edit beside it', base(), [P('a', 'Before the table!'), P('n1', 'A new line.'), P('b', 'After.')], { expected: [P('a', 'Before the table!'), P('n1', 'A new line.'), L('t'), P('b', 'After.')] })
  check('a locked block left out, with an edit beside it: it stays and no range reaches it', leftOutEdited.requests.length > 0 && !touches(leftOutEdited.requests, leftOutEdited.read, 't'), show(leftOutEdited.requests))
  const moved = roundTrip('the document now puts a locked block somewhere else', [P('a', 'One.'), L('t'), P('b', 'Two.'), P('c', 'Three.')], [P('a', 'One.'), P('b', 'Two.'), L('t'), P('c', 'Three.')], { expected: [P('a', 'One.'), P('b', 'Two.'), L('t'), P('c', 'Three.')] })
  check('the document now puts a locked block somewhere else: the block is not moved, the text is', moved.requests.length > 0 && !touches(moved.requests, moved.read, 't'), show(moved.requests))

  const twoLocks = (): Block[] => [P('a', 'One.'), L('t1'), L('t2', 'image'), P('b', 'Two.')]
  const pair = roundTrip('two locked blocks in a row, a change on each side', twoLocks(), [P('a', 'One!'), L('t1'), L('t2', 'image'), P('b', 'Two?')])
  check('two locked blocks in a row, a change on each side: four small requests around them', pair.requests.length === 4 && !touches(pair.requests, pair.read, 't1') && !touches(pair.requests, pair.read, 't2'), show(pair.requests))
  const between = roundTrip('a paragraph typed between two locked blocks that touch', twoLocks(), [P('a', 'One.'), L('t1'), P('n1', 'No room here.'), L('t2', 'image'), P('b', 'Two.')], { expected: [P('a', 'One.'), P('n1', 'No room here.'), L('t1'), L('t2', 'image'), P('b', 'Two.')] })
  check('a paragraph typed between two locked blocks that touch: it goes after the nearest paragraph before them', kinds(between.requests) === 'insertText' && spanOf(between.requests[0])[0] === find(between.read, 'a').at!.end - 1, show(between.requests))
  const beforeAll = roundTrip('a paragraph typed before a locked block that starts the doc', [L('t'), P('a', 'One.')], [P('n1', 'No room here.'), L('t'), P('a', 'One.')], { expected: [L('t'), P('n1', 'No room here.'), P('a', 'One.')] })
  check('a paragraph typed before a locked block that starts the doc: it goes at the start of the first paragraph after', same(beforeAll.requests, [{ insertText: { location: { index: find(beforeAll.read, 'a').at!.start }, text: 'No room here.\n' } }]), show(beforeAll.requests))
  const onlyLocks = roundTrip('a doc of locked blocks only', [L('t1'), L('t2', 'image')], [P('n1', 'Nowhere to type.'), L('t1'), L('t2', 'image')], { expected: [L('t1'), L('t2', 'image')] })
  check('a doc of locked blocks only: no request', onlyLocks.requests.length === 0, show(onlyLocks.requests))
  const middleGone = roundTrip('every paragraph between two locked blocks deleted', [P('a', 'One.'), L('t1'), P('b', 'Two.', { style: 'heading' }), P('c', 'Three.'), L('t2'), P('d', 'Four.')], [P('a', 'One.'), L('t1'), L('t2'), P('d', 'Four.')])
  check('every paragraph between two locked blocks deleted: one empty paragraph is left between them', kinds(middleGone.requests) === 'deleteContentRange updateParagraphStyle' && !touches(middleGone.requests, middleGone.read, 't1') && !touches(middleGone.requests, middleGone.read, 't2'), show(middleGone.requests))
  const renamedLocks = roundTrip('locked blocks under new ids, with an edit', twoLocks(), [P('a', 'One.'), L('x1'), L('x2', 'image'), P('b', 'Two, edited.')], { expected: [P('a', 'One.'), L('t1'), L('t2', 'image'), P('b', 'Two, edited.')] })
  check('locked blocks under new ids, with an edit: taken in order, and only the edit is written', renamedLocks.requests.length === 1, show(renamedLocks.requests))
  const everyKind = roundTrip('every kind of locked block, a change between each', [P('a', 'A.'), L('l1', 'table'), P('b', 'B.'), L('l2', 'image'), P('c', 'C.'), L('l3', 'footnote'), P('d', 'D.'), L('l4', 'break'), P('e', 'E.'), L('l5', 'other'), P('f', 'F.')], [P('a', 'A!'), L('l1', 'table'), P('b', 'B!'), L('l2', 'image'), P('c', 'C!'), L('l3', 'footnote'), P('d', 'D!'), L('l4', 'break'), P('e', 'E!'), L('l5', 'other'), P('f', 'F!')])
  check('every kind of locked block, a change between each: twelve requests, last place first', everyKind.requests.length === 12 && spanOf(everyKind.requests[0])[0] > spanOf(everyKind.requests[11])[0], show(everyKind.requests))
}

// ── Several places at once, and the order ────────────────────────────────────

{
  const read = longDoc()
  const now: Block[] = longDoc().flatMap((b): Block[] => {
    if (b.id === 'p2') return [{ ...b, runs: [r('Paragraph 3. ', { bold: true }), r(blockText(b).slice(13))], align: 'center' }]
    if (b.id === 'p11') return [{ ...b, runs: [{ text: blockText(b).replace('robotics', 'debate') }] }, P('n1', 'A new paragraph in the middle.', { list: 'bullet' })]
    if (b.id === 'p20') return []
    if (b.id === 'p22') return [{ ...b, runs: [{ text: blockText(b).replace(' and nobody breathed until it held', '') }] }]
    return [b]
  })
  const out = roundTrip('changes in four places at once, of mixed kinds', read, now)
  const starts = out.requests.filter((q) => 'insertText' in q || 'deleteContentRange' in q).map((q) => spanOf(q)[0])
  check('changes in four places at once: text is moved from the end of the doc to the start', starts.length >= 4 && starts.every((s, i) => i === 0 || s <= starts[i - 1]), starts.join(','))
  check('changes in four places at once: untouched paragraphs are in no range', ['p0', 'p1', 'p5', 'p15', 'p21', 'p23'].every((id) => out.requests.every((q) => !(spanOf(q)[0] < find(out.read, id).at!.end - 1 && find(out.read, id).at!.start < spanOf(q)[1]))))
  check('changes in four places at once: no request is long enough to be the document', out.requests.every((q) => spanOf(q)[1] - spanOf(q)[0] < 200 && (!('insertText' in q) || q.insertText.text.length < 200)))

  const grown = roundTrip('a long insert early and a style change late', [P('a', 'Short.'), P('b', 'Unchanged.'), P('c', 'Styled later.')], [P('a', `Short. ${'And then a great deal more was typed. '.repeat(6)}`), P('b', 'Unchanged.'), P('c', [r('Styled', { underline: true }), r(' later.')])])
  const typedLength = 'insertText' in grown.requests[0] ? grown.requests[0].insertText.text.length : 0
  const styledAt = rangeOf(grown.read, 'c', 'Styled')
  check('a long insert early and a style change late: the insert, then the style at its index once the text is in', kinds(grown.requests) === 'insertText updateTextStyle' && typedLength > 200 && same([grown.requests[1]], [{ updateTextStyle: { range: { startIndex: styledAt.startIndex + typedLength, endIndex: styledAt.endIndex + typedLength }, textStyle: { underline: true }, fields: 'underline' } }]), show(grown.requests))
  const twoStretches = roundTrip('a long insert before a locked block and a style change after it', [P('a', 'Short.'), L('t'), P('c', 'Styled later.')], [P('a', `Short. ${'And then a great deal more was typed. '.repeat(6)}`), L('t'), P('c', [r('Styled', { underline: true }), r(' later.')])])
  check('a long insert before a locked block and a style change after it: the style first, at its index in the read', kinds(twoStretches.requests) === 'updateTextStyle insertText' && same([twoStretches.requests[0]], [{ updateTextStyle: { range: rangeOf(twoStretches.read, 'c', 'Styled'), textStyle: { underline: true }, fields: 'underline' } }]), show(twoStretches.requests))
  const styleAfterTyping = roundTrip('typing early in a paragraph and a mark later in the same one', [P('a', 'We built a bridge of straw and it held.')], [P('a', [r('We carefully built a bridge of straw and it '), r('held', { bold: true }), r('.')])])
  check('typing early in a paragraph and a mark later in the same one: the typing, then the mark ten characters on', same(styleAfterTyping.requests, [{ insertText: { location: { index: 4 }, text: 'carefully ' } }, { updateTextStyle: { range: { startIndex: rangeOf(styleAfterTyping.read, 'a', 'held').startIndex + 10, endIndex: rangeOf(styleAfterTyping.read, 'a', 'held').endIndex + 10 }, textStyle: { bold: true }, fields: 'bold' } }]), show(styleAfterTyping.requests))
  const markBeforeTyping = roundTrip('a mark early in a paragraph and typing later in the same one', [P('a', 'We built a bridge of straw and it held.')], [P('a', [r('We', { bold: true }), r(' built a bridge of straw and it held twice.')])])
  check('a mark early in a paragraph and typing later in the same one: the typing first, then the mark at its index in the read', kinds(markBeforeTyping.requests) === 'insertText updateTextStyle' && same([markBeforeTyping.requests[1]], [{ updateTextStyle: { range: { startIndex: 1, endIndex: 3 }, textStyle: { bold: true }, fields: 'bold' } }]), show(markBeforeTyping.requests))
}

// ── Large documents ──────────────────────────────────────────────────────────

{
  const restyled = longDoc().map((b): Block => ({ ...b, runs: [r(blockText(b), { font: 'Georgia' })] }))
  const edited = restyled.map((b): Block => (b.type !== 'paragraph' ? b : b.id === 'p0' ? { ...b, runs: [r(blockText(b).replace('gym', 'hall'), { font: 'Georgia' })] } : b.id === 'p23' ? { ...b, runs: [r(blockText(b).replace('straw', 'paper'), { font: 'Georgia' })] } : b))
  const out = roundTrip('the font changed on every paragraph, and a word changed in the first and the last', longDoc(), edited)
  const textMoved = out.requests.filter((q) => 'insertText' in q || 'deleteContentRange' in q)
  check('the font changed on every paragraph, and a word in the first and the last: four small text requests, and no paragraph is retyped', textMoved.length === 4 && textMoved.every((q) => spanOf(q)[1] - spanOf(q)[0] <= 5 && (!('insertText' in q) || q.insertText.text.length <= 5)), show(textMoved))

  // More words than the word-by-word comparison takes on: the changed middle is one place, and still right.
  const many = (salt: string): string => Array.from({ length: 2600 }, (_, i) => `${salt}${i}`).join(' ')
  const huge = roundTrip('a paragraph too long to compare word by word', [P('a', `Start. ${many('w')} End.`)], [P('a', `Start! ${many('v')} End?`)])
  check('a paragraph too long to compare word by word: one delete and one insert, the ends kept', kinds(huge.requests) === 'deleteContentRange insertText' && spanOf(huge.requests[0])[0] === 6, show(huge.requests).slice(0, 200))

  const big = Array.from({ length: 1500 }, (_, i) => P(`q${i}`, `Paragraph ${i}. ${SENTENCE}`))
  const started = Date.now()
  const bigOut = roundTrip('a doc of 1500 paragraphs with one word changed', big, retext(big, 'q700', (t) => t.replace('straw', 'steel')), { rules: RULE_SETS.slice(0, 1) })
  check('a doc of 1500 paragraphs with one word changed: two requests', bigOut.requests.length === 2, `${bigOut.requests.length} requests in ${Date.now() - started} ms`)
}

// ── Moved paragraphs ─────────────────────────────────────────────────────────

{
  const base = (): Block[] => [P('a', 'First paragraph, about the gym.', { align: 'center' }), P('b', [r('Second paragraph, about the '), r('bridge', { bold: true }), r('.')]), P('c', 'Third paragraph, about the fall.'), P('d', 'Fourth paragraph, about the end.', { list: 'number' })]
  const [a, b, c, d] = base()
  const swapped = roundTrip('two paragraphs swapped', base(), [a, c, b, d])
  check('two paragraphs swapped: one is deleted and typed again, the rest are not touched', swapped.requests.length >= 2 && swapped.requests.every((q) => spanOf(q)[0] >= find(swapped.read, 'b').at!.start - 1 && spanOf(q)[1] <= find(swapped.read, 'd').at!.start + 40), show(swapped.requests))
  roundTrip('a paragraph moved to the end', base(), [b, c, d, a])
  roundTrip('the last paragraph moved to the start', base(), [d, a, b, c])
  roundTrip('the paragraphs in the opposite order', base(), [d, c, b, a])
  roundTrip('a paragraph moved and edited', base(), [a, c, { ...(b as ParagraphBlock), runs: [r('Second paragraph, rewritten.')] }, d])
  roundTrip('a paragraph moved across a locked block', [a, b, L('t'), c, d], [a, L('t'), b, c, d])
}

// ── Suggestions and held marks ───────────────────────────────────────────────

{
  const suggestion = { id: 'sug.1', kind: 'insert', who: 'Ms. Adeyemi' } as const
  const withSuggestion = (text: string): Block[] => [P('a', [r('We built a bridge '), r('of straw ', { suggestion }), r(text)])]
  const beside = roundTrip('an edit next to a suggestion that is in the doc', withSuggestion('and it held.'), withSuggestion('and it held twice.'))
  check('an edit next to a suggestion that is in the doc: only the edit, at an index that counts the suggested words', same(beside.requests, [{ insertText: { location: { index: 1 + 'We built a bridge of straw and it held'.length }, text: ' twice' } }]), show(beside.requests))
  const deletion = { id: 'sug.2', kind: 'delete' } as const
  const settledElsewhere = roundTrip('a suggested deletion in the doc, untouched', [P('a', [r('We built '), r('a bridge ', { suggestion: deletion }), r('and it held.')])], [P('a', [r('We built '), r('a bridge ', { suggestion: deletion }), r('and it held.')])])
  check('a suggested deletion in the doc, untouched: no request', settledElsewhere.requests.length === 0)

  const heldIn = { id: 'local.1', kind: 'insert', held: true } as const
  const heldOut = { id: 'local.2', kind: 'delete', held: true } as const
  const plain = (): Block[] => [P('a', 'We built a bridge of straw and it held.')]
  const insertion = roundTrip('a held insertion in the document now', plain(), [P('a', [r('We built a bridge of straw '), r('and paper ', { suggestion: heldIn }), r('and it held.')])])
  check('a held insertion in the document now: no request', insertion.requests.length === 0, show(insertion.requests))
  const held = roundTrip('a held deletion in the document now', plain(), [P('a', [r('We built a bridge '), r('of straw ', { suggestion: heldOut }), r('and it held.')])])
  check('a held deletion in the document now: no request', held.requests.length === 0, show(held.requests))
  const heldBoth = roundTrip('a held insertion, a held deletion and a held paragraph', plain(), [P('a', [r('We built a '), r('bridge', { suggestion: heldOut }), r('tower', { suggestion: heldIn }), r(' of straw and it held.')])])
  check('a held insertion and a held deletion together: no request', heldBoth.requests.length === 0, show(heldBoth.requests))
  const typedBeside = roundTrip('typing next to a held insertion', plain(), [P('a', [r('We built a bridge of straw '), r('and paper ', { suggestion: heldIn }), r('and so it held.')])])
  check('typing next to a held insertion: only the typing, at its index in the doc', same(typedBeside.requests, [{ insertText: { location: { index: rangeOf(typedBeside.read, 'a', 'it held').startIndex }, text: 'so ' } }]), show(typedBeside.requests))
  const typedInDeleted = roundTrip('typing next to a held deletion, and a mark on it', plain(), [P('a', [r('We built a strong bridge '), r('of straw ', { suggestion: heldOut, italic: true }), r('and it held.')])])
  check('typing next to a held deletion, and a mark on it: the typing and the mark, and the words stay', kinds(typedInDeleted.requests) === 'insertText updateTextStyle', show(typedInDeleted.requests))

  const w = writable({ blocks: [P('a', [r('One ', { comments: ['c1'] }), r('two ', { suggestion: heldOut }), r('three ', { suggestion: heldIn }), r('four', { suggestion, note: 'n' }), r('', { bold: true })]), L('t')] })
  check('writable: held insertions go, held deletions and suggestions in the doc stay as text, and no run keeps a suggestion, a comment or a note', isDeepStrictEqual(w.blocks, [P('a', [r('One two four')]), L('t')]), JSON.stringify(w.blocks))
}

// ── Characters that are not one code unit, and Chinese ───────────────────────

{
  const emoji = roundTrip('typing after an emoji', [P('a', 'We won 🚀 today.'), P('b', 'Next line.')], [P('a', 'We won 🚀🚀 today, twice.'), P('b', 'Next line!')])
  check('typing after an emoji: indexes count the emoji as two', emoji.requests.some((q) => 'insertText' in q && q.insertText.text === '🚀' && q.insertText.location.index === 1 + 'We won 🚀'.length) && 1 + 'We won 🚀'.length === 10, show(emoji.requests))
  const swappedEmoji = roundTrip('one emoji changed for another that shares its first half', [P('a', 'Fine 😀 thanks')], [P('a', 'Fine 😁 thanks')])
  check('one emoji changed for another that shares its first half: both halves go and both are typed', same(swappedEmoji.requests, [{ deleteContentRange: { range: { startIndex: 6, endIndex: 8 } } }, { insertText: { location: { index: 6 }, text: '😁' } }]), show(swappedEmoji.requests))
  const emojiTail = roundTrip('one emoji changed for another that shares its second half', [P('a', 'a\u{1F600}b')], [P('a', 'a\u{1F200}b')])
  check('one emoji changed for another that shares its second half: both halves go and both are typed', same(emojiTail.requests, [{ deleteContentRange: { range: { startIndex: 2, endIndex: 4 } } }, { insertText: { location: { index: 2 }, text: '\u{1F200}' } }]), show(emojiTail.requests))
  const emojiGone = roundTrip('an emoji deleted, and a mark after it', [P('a', '🙂🙂 Done')], [P('a', [r('🙂 '), r('Done', { bold: true })])])
  check('an emoji deleted, and a mark after it: a delete of two code units', emojiGone.requests.some((q) => 'deleteContentRange' in q && q.deleteContentRange.range.endIndex - q.deleteContentRange.range.startIndex === 2), show(emojiGone.requests))
  const marked = roundTrip('a mark on an emoji', [P('a', 'Go 🚀 go')], [P('a', [r('Go '), r('🚀', { highlight: 'yellow' }), r(' go')])])
  check('a mark on an emoji: a range of two code units', same(marked.requests, [{ updateTextStyle: { range: { startIndex: 4, endIndex: 6 }, textStyle: { backgroundColor: { color: { rgbColor: HIGHLIGHT_RGB.yellow } } }, fields: 'backgroundColor' } }]), show(marked.requests))

  const chinese = roundTrip('one character changed in a Chinese sentence', [P('a', '我们用稻草搭了一座桥，它撑住了。'), P('b', '第二段。')], [P('a', '我们用稻草搭了一座塔，它撑住了。'), P('b', '第二段。')])
  check('one character changed in a Chinese sentence: one character goes and one is typed', same(chinese.requests, [{ deleteContentRange: { range: { startIndex: 10, endIndex: 11 } } }, { insertText: { location: { index: 10 }, text: '塔' } }]), show(chinese.requests))
  const chineseTwo = roundTrip('two changes far apart in a Chinese sentence', [P('a', '我们用稻草搭了一座桥，所有人都屏住呼吸，它撑住了。')], [P('a', '他们用稻草搭了一座桥，所有人都屏住呼吸，它撑住了！')])
  check('two changes far apart in a Chinese sentence: four one-character requests', chineseTwo.requests.length === 4 && chineseTwo.requests.every((q) => spanOf(q)[1] - spanOf(q)[0] <= 1), show(chineseTwo.requests))
  roundTrip('Chinese, an emoji and English mixed, with marks', [P('a', [r('罗晓雯 '), r('Larkspur Academy', { italic: true }), r(' 🚀 机器人社')])], [P('a', [r('罗晓雯', { bold: true }), r(' Larkspur ', { italic: true }), r('学院 🚀🚀 机器人社团')])])
}

// ── What typed text would inherit ────────────────────────────────────────────

{
  const afterBold = roundTrip('plain text typed right after a bold word', [P('a', [r('It was '), r('heavy', { bold: true }), r('.')])], [P('a', [r('It was '), r('heavy', { bold: true }), r(' and wet.')])])
  check('plain text typed right after a bold word: the insert, then bold taken off what was typed', same(afterBold.requests, [{ insertText: { location: { index: 13 }, text: ' and wet' } }, { updateTextStyle: { range: { startIndex: 13, endIndex: 21 }, textStyle: { bold: false }, fields: 'bold' } }]), show(afterBold.requests))
  const boldAtStart = roundTrip('bold text typed at the start of a plain paragraph', [P('a', 'Title'), P('b', 'it held.')], [P('a', 'Title'), P('b', [r('Somehow ', { bold: true }), r('it held.')])])
  check('bold text typed at the start of a plain paragraph: the insert, then bold put on what was typed', same(boldAtStart.requests, [{ insertText: { location: { index: 7 }, text: 'Somehow ' } }, { updateTextStyle: { range: { startIndex: 7, endIndex: 15 }, textStyle: { bold: true }, fields: 'bold' } }]), show(boldAtStart.requests))
  const inside = roundTrip('text typed inside a bold word', [P('a', [r('It was '), r('heavy', { bold: true, font: 'Georgia' }), r('.')])], [P('a', [r('It was '), r('heaviest', { bold: true, font: 'Georgia' }), r('.')])])
  check('text typed inside a bold word: it inherits the marks, so there is no style request', kinds(inside.requests).replace(/deleteContentRange /, '') === 'insertText', show(inside.requests))
  const plainAtBoldStart = roundTrip('plain text typed at the start of a paragraph that begins bold', [P('a', [r('Heavy', { bold: true }), r(' it was.')])], [P('a', [r('So: '), r('Heavy', { bold: true }), r(' it was.')])])
  check('plain text typed at the start of a paragraph that begins bold: bold is taken off what was typed', kinds(plainAtBoldStart.requests) === 'insertText updateTextStyle', show(plainAtBoldStart.requests))
  const intoEmpty = roundTrip('text typed into an empty paragraph', [P('a', 'Title'), P('b', ''), P('c', 'End')], [P('a', 'Title'), P('b', [r('Fresh ', { italic: true }), r('words')]), P('c', 'End')])
  check('text typed into an empty paragraph: every mark of it is written, whatever the newline carried', kinds(intoEmpty.requests) === 'insertText updateTextStyle updateTextStyle' && intoEmpty.requests.slice(1).every((q) => 'updateTextStyle' in q && q.updateTextStyle.fields === TEXT_FIELDS.join(',')), show(intoEmpty.requests))
  const wholeReplaced = roundTrip('all the text of a styled paragraph replaced', [P('a', [r('Old words', { bold: true, size: 18 })])], [P('a', [r('New text', { bold: true, size: 18 })])])
  check('all the text of a styled paragraph replaced: the text, and its marks made sure of', kinds(wholeReplaced.requests) === 'deleteContentRange insertText updateTextStyle', show(wholeReplaced.requests))
  const linkEnd = roundTrip('a letter typed at the end of a link, inside it', [P('a', [r('See the '), r('site', { link: 'https://larkspur.example' }), r(' now.')])], [P('a', [r('See the '), r('sites', { link: 'https://larkspur.example' }), r(' now.')])])
  check('a letter typed at the end of a link, inside it: the link is written on it, whether or not Google would have', same(linkEnd.requests, [{ insertText: { location: { index: 13 }, text: 's' } }, { updateTextStyle: { range: { startIndex: 13, endIndex: 14 }, textStyle: { link: { url: 'https://larkspur.example' } }, fields: 'link' } }]), show(linkEnd.requests))
  const linkAfter = roundTrip('plain text typed right after a link', [P('a', [r('See the '), r('site', { link: 'https://larkspur.example' })])], [P('a', [r('See the '), r('site', { link: 'https://larkspur.example' }), r(' today')])])
  check('plain text typed right after a link: the link is taken off what was typed', kinds(linkAfter.requests) === 'insertText updateTextStyle' && 'updateTextStyle' in linkAfter.requests[1] && linkAfter.requests[1].updateTextStyle.fields === TEXT_FIELDS.join(','), show(linkAfter.requests))
  const newParagraphAfterBold = roundTrip('a plain paragraph typed after a paragraph that ends bold', [P('a', [r('Ends '), r('bold', { bold: true })], { style: 'heading' })], [P('a', [r('Ends '), r('bold', { bold: true })], { style: 'heading' }), P('n1', 'A plain line.')])
  check('a plain paragraph typed after a Heading that ends bold: the insert, bold off, and the new paragraph made Normal text', kinds(newParagraphAfterBold.requests) === 'insertText updateTextStyle updateParagraphStyle', show(newParagraphAfterBold.requests))
  roundTrip('a new paragraph in three fonts typed between two others', [P('a', 'One', { align: 'right' }), P('b', 'Two')], [P('a', 'One', { align: 'right' }), P('n1', [r('Geo', { font: 'Georgia' }), r('Gar', { font: 'Garamond', size: 20 }), r('Ver', { font: 'Verdana', strike: true })], { lineSpacing: 1 }), P('b', 'Two')])
}

// ── What Google does to typed text and to lists ──────────────────────────────

{
  const dropped = roundTrip('control characters in the document now', [P('a', 'One two')], [P('a', 'One\r two\u0007 three')])
  check('control characters in the document now: they are not typed', same(dropped.requests, [{ insertText: { location: { index: 8 }, text: ' three' } }]), show(dropped.requests))
  const lineBreak = roundTrip('a newline inside one paragraph of the document now', [P('a', 'One two')], [P('a', 'One\ntwo')])
  check("a newline inside one paragraph of the document now: typed as Google's line break, not a new paragraph", same(lineBreak.requests, [{ deleteContentRange: { range: { startIndex: 4, endIndex: 5 } } }, { insertText: { location: { index: 4 }, text: '\u000b' } }]), show(lineBreak.requests))
  const tabbed = roundTrip('paragraphs that start with a tab made a list, and the ones after restyled', [P('a', '\tOne'), P('b', '\t\tTwo'), P('c', 'Three'), P('d', 'Four')], [P('a', '\tOne', { list: 'bullet' }), P('b', '\t\tTwo', { list: 'bullet', align: 'center' }), P('c', 'Three', { align: 'center' }), P('d', 'Four', { lineSpacing: 2 })], {
    expected: [P('a', 'One', { list: 'bullet' }), P('b', 'Two', { list: 'bullet', align: 'center' }), P('c', 'Three', { align: 'center' }), P('d', 'Four', { lineSpacing: 2 })],
    unsettled: true,
  })
  check('paragraphs that start with a tab made a list: the paragraph styles after the list request land on their own paragraphs', kinds(tabbed.requests) === 'createParagraphBullets updateParagraphStyle updateParagraphStyle', show(tabbed.requests))
}

// ── A read that cannot be trusted ────────────────────────────────────────────

{
  const good = asRead([P('a', 'One.'), P('b', 'Two.'), L('t'), P('c', 'Three.')])
  const now: EssayDoc = { blocks: [P('a', 'One!'), P('b', 'Two.'), L('t'), P('c', 'Three.')] }
  const broken = (name: string, change: (blocks: Block[]) => Block[], nowDoc: EssayDoc = now): void => {
    let threw: unknown
    let made: DocsRequest[] | undefined
    try {
      made = writeRequests({ blocks: change(structuredClone(good.blocks)) }, nowDoc)
    } catch (error) {
      threw = error
    }
    check(`${name}: EssayDiffError, and no request`, threw instanceof EssayDiffError && threw.name === 'EssayDiffError' && made === undefined, threw ? String(threw) : show(made ?? []))
  }
  const at = (blocks: Block[], id: string, place: { start: number; end: number } | undefined): Block[] => blocks.map((b) => (b.id === id ? { ...b, at: place } : b))
  broken('a read whose changed paragraph has no place', (blocks) => at(blocks, 'a', undefined))
  broken('a read whose untouched paragraph has no place', (blocks) => at(blocks, 'c', undefined))
  broken('a read whose locked block has no place', (blocks) => at(blocks, 't', undefined))
  broken('a read with no places at all, and nothing changed', (blocks) => blocks.map((b) => ({ ...b, at: undefined })), { blocks: good.blocks })
  broken('a read whose paragraph is longer than its place', (blocks) => at(blocks, 'a', { start: 1, end: 4 }))
  broken('a read whose paragraph is shorter than its place', (blocks) => at(blocks, 'c', { start: 18, end: 40 }))
  broken('a read whose first block starts at index 0', (blocks) => at(blocks, 'a', { start: 0, end: 5 }))
  broken('a read whose place ends before it starts', (blocks) => at(blocks, 't', { start: 11, end: 11 }))
  broken('a read with two blocks in the same place', (blocks) => at(blocks, 'b', { start: 3, end: 8 }))
  broken('a read whose paragraphs are not side by side', (blocks) => at(at(at(blocks, 'b', { start: 9, end: 14 }), 't', { start: 14, end: 21 }), 'c', { start: 21, end: 28 }))
  broken('a read whose place is not a whole number', (blocks) => at(blocks, 'a', { start: 1.5, end: 6.5 }))
  broken('a read whose paragraph holds a newline', (blocks) => blocks.map((b) => (b.id === 'a' && b.type === 'paragraph' ? { ...b, runs: [{ text: 'On\n.' }] } : b)))
  const quietly = (make: () => DocsRequest[]): DocsRequest[] => {
    try {
      return make()
    } catch {
      return []
    }
  }
  const fine = quietly(() => writeRequests(good, now))
  check('the same read with its places right: one small edit', fine.length === 2, show(fine))
  const gapped = asRead([P('a', 'One.'), L('t'), P('c', 'Three.')])
  gapped.blocks = gapped.blocks.map((b) => (b.id === 'a' ? b : { ...b, at: { start: b.at!.start + 5, end: b.at!.end + 5 } }))
  const afterGap = quietly(() => writeRequests(gapped, { blocks: [P('a', 'One.'), L('t'), P('c', 'Three!')] }))
  check('a read with room it does not explain before a locked block: indexes follow the places it gives', same(afterGap.slice(0, 1), [{ deleteContentRange: { range: { startIndex: 23, endIndex: 24 } } }]), show(afterGap))
}

// ── The table of controls ────────────────────────────────────────────────────

{
  const needed = [
    'Undo', 'Redo',
    'Paragraph style: Normal text', 'Paragraph style: Title', 'Paragraph style: Heading',
    'Font: Times New Roman', 'Font: Georgia', 'Font: Garamond', 'Font: Arial', 'Font: Calibri', 'Font: Verdana',
    'Size', 'Bold', 'Italic', 'Underline', 'Strikethrough',
    'Highlight: yellow', 'Highlight: green', 'Highlight: pink', 'Highlight: blue', 'Highlight: none',
    'Link: set', 'Link: changed', 'Link: removed',
    'Align: left', 'Align: centre', 'Align: right', 'Align: justified',
    'Line spacing: 1', 'Line spacing: 1.15', 'Line spacing: 1.5', 'Line spacing: 2',
    'Space after paragraph: on', 'Space after paragraph: off',
    'Bulleted list', 'Numbered list', 'Indent less', 'Indent more', 'Tab at the start of a paragraph', 'Clear formatting',
  ]
  const names = CONTROL_REQUESTS.map((c) => c.control)
  check('the table of controls has every control of the toolbar', needed.every((n) => names.includes(n)), needed.filter((n) => !names.includes(n)).join(', '))
  check('the table of controls names no control twice', new Set(names).size === names.length)
  check('every row of the table of controls was exercised above', names.every((n) => exercised.has(n)), names.filter((n) => !exercised.has(n)).join(', '))
  check('every row names one of the six requests, or none of its own', CONTROL_REQUESTS.every((c) => c.request === 'any' || (EDIT_REQUEST_NAMES as readonly string[]).includes(c.request)))
}

// ── Random documents and random edits ────────────────────────────────────────

type Cell = { c: string; m: Marks }
const cellsOf = (b: ParagraphBlock): Cell[] => b.runs.flatMap(({ text, ...m }) => Array.from(text).map((c) => ({ c, m })))
function runsOf(cells: Cell[]): Run[] {
  const out: Run[] = []
  let marks: Marks | undefined
  for (const cell of cells) {
    const last = out.at(-1)
    if (last && marks && isDeepStrictEqual(marks, cell.m)) last.text += cell.c
    else {
      out.push({ text: cell.c, ...cell.m })
      marks = cell.m
    }
  }
  return out
}

const WORDS = ['river', 'lantern', 'quiet', 'robotics', 'Larkspur', 'we', 'built', 'a', 'bridge', 'of', 'straw', 'and', 'it', 'held', "don't", 'café', '我们', '学校', '河', '桥', '🙂', '🚀', '𝒳', 'x', '3', ',', '.']

function randomCase(seed: number): { read: EssayDoc; now: EssayDoc; paragraphsOnly: boolean; steps: string[] } {
  const rnd = mulberry(seed)
  const int = (n: number): number => Math.floor(rnd() * n)
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]
  const chance = (p: number): boolean => rnd() < p
  const words = (most: number): string => Array.from({ length: 1 + int(most) }, () => pick(WORDS)).join(chance(0.8) ? ' ' : '')
  const marks = (): Marks => ({
    ...(chance(0.2) ? { bold: true } : {}),
    ...(chance(0.15) ? { italic: true } : {}),
    ...(chance(0.1) ? { underline: true } : {}),
    ...(chance(0.1) ? { strike: true } : {}),
    ...(chance(0.12) ? { highlight: pick(HIGHLIGHTS) } : {}),
    ...(chance(0.1) ? { link: pick(['https://larkspur.example/a', 'https://larkspur.example/b']) } : {}),
    ...(chance(0.12) ? { font: pick(ESSAY_FONTS) } : {}),
    ...(chance(0.12) ? { size: pick([10, 11, 14, 18]) } : {}),
  })
  const attributes = (): Partial<ParagraphBlock> => ({
    ...(chance(0.2) ? { style: pick(['normal', 'title', 'heading'] as const) } : {}),
    ...(chance(0.2) ? { align: pick(['left', 'center', 'right', 'justify'] as const) } : {}),
    ...(chance(0.2) ? { lineSpacing: pick([1, 1.15, 1.5, 2]) } : {}),
    ...(chance(0.15) ? { spaceAfter: true } : {}),
    ...(chance(0.15) ? { indentFirstLine: pick([0, 36]) } : {}),
    ...(chance(0.15) ? { indentStart: pick([0, 36, 72]) } : {}),
    ...(chance(0.2) ? { list: pick(['bullet', 'number'] as const) } : {}),
  })
  let fresh = 0
  const paragraph = (id: string): ParagraphBlock => P(id, Array.from({ length: int(4) }, () => r(words(5), { ...marks(), ...(chance(0.08) ? { suggestion: { id: 'sug.doc', kind: pick(['insert', 'delete'] as const) } } : {}), ...(chance(0.08) ? { comments: ['c1'] } : {}) })), attributes())

  const read = asRead(Array.from({ length: 1 + int(7) }, (_, i): Block => (chance(0.2) ? L(`k${i}`, pick(['table', 'image', 'footnote', 'break', 'other'] as const)) : paragraph(`b${i}`))))
  let blocks: Block[] = structuredClone(read.blocks)
  const steps: string[] = []
  let shuffled = false
  const paragraphsAt = (): number[] => blocks.flatMap((b, i) => (b.type === 'paragraph' ? [i] : []))

  for (let step = 1 + int(4); step > 0; step--) {
    const at = paragraphsAt()
    if (at.length === 0) break
    const i = pick(at)
    const block = blocks[i] as ParagraphBlock
    const cells = cellsOf(block)
    const put = (next: Cell[], extra: Partial<ParagraphBlock> = {}): void => {
      blocks[i] = { ...block, ...extra, runs: runsOf(next) }
    }
    const from = int(cells.length + 1)
    const to = from + int(cells.length - from + 1)
    const kind = int(14)
    steps.push(`${kind}@${i}`)
    if (kind <= 2) {
      const m = chance(0.5) ? (cells[from - 1]?.m ?? cells[from]?.m ?? {}) : marks()
      put([...cells.slice(0, from), ...Array.from(words(3) + (chance(0.3) ? ' ' : '')).map((c) => ({ c, m })), ...cells.slice(from)])
    } else if (kind === 3) put([...cells.slice(0, from), ...cells.slice(to)])
    else if (kind === 4) {
      const m = marks()
      put(cells.map((cell, n) => (n >= from && n < to ? { c: cell.c, m: chance(0.5) ? { ...cell.m, ...m } : m } : cell)))
    } else if (kind === 5) {
      const half: ParagraphBlock = { ...block, id: `n${fresh++}`, at: undefined, ...(chance(0.3) ? attributes() : {}) }
      const oldFirst = chance(0.7)
      blocks.splice(i, 1, { ...(oldFirst ? block : half), runs: runsOf(cells.slice(0, from)) }, { ...(oldFirst ? half : block), runs: runsOf(cells.slice(from)) })
    } else if (kind === 6) {
      const next = blocks[i + 1]
      if (next?.type !== 'paragraph') continue
      shuffled = true
      blocks.splice(i, 2, { ...(chance(0.7) ? block : next), runs: runsOf([...cells, ...cellsOf(next)]) })
    } else if (kind === 7) put(cells, attributes())
    else if (kind === 8) put(cells, { list: pick([undefined, 'bullet', 'number'] as const) })
    else if (kind === 9) blocks.splice(chance(0.5) ? i : i + 1, 0, paragraph(`n${fresh++}`))
    else if (kind === 10) {
      shuffled = true
      blocks.splice(i, 1)
    } else if (kind === 11) {
      shuffled = true
      const j = pick(at)
      ;[blocks[i], blocks[j]] = [blocks[j], blocks[i]]
    } else if (kind === 12) put([])
    else {
      // A held insertion, a held deletion, or both: Platinum's own, never written.
      const heldIn = Array.from('held words ').map((c) => ({ c, m: { suggestion: { id: 'local.in', kind: 'insert' as const, held: true } } }))
      const struck = cells.map((cell, n) => (n >= from && n < to && !cell.m.suggestion ? { c: cell.c, m: { ...cell.m, suggestion: { id: 'local.out', kind: 'delete' as const, held: true } } } : cell))
      put(chance(0.5) ? [...struck.slice(0, from), ...heldIn, ...struck.slice(from)] : struck)
    }
  }
  let paragraphsOnly = false
  const locks = blocks.flatMap((b, i) => (b.type === 'locked' ? [i] : []))
  if (!shuffled && locks.length > 0 && chance(0.2)) {
    blocks = blocks.filter((_, i) => i !== locks[int(locks.length)])
    paragraphsOnly = true
    steps.push('lock left out')
  }
  if (chance(0.3)) blocks = blocks.map((b) => ({ ...b, at: undefined }))
  return { read, now: { blocks }, paragraphsOnly, steps }
}

{
  const only = process.env.SEED ? Number(process.env.SEED) : undefined
  const RUNS = 600
  const failures: string[] = []
  let requestsMade = 0
  let withRequests = 0
  for (let n = 0; n < (only === undefined ? RUNS : 1); n++) {
    const seed = only ?? 20261205 + n
    const made = randomCase(seed)
    const joins = ['first', 'last', 'remnant', 'any'] as const
    const rules: Rules[] = [
      { join: joins[n % 4], newline: n % 2 ? 'styled' : 'plain', linkInherits: n % 3 !== 0, namedResets: n % 5 < 2, unlinkRestyles: n % 7 < 3, seed },
      { join: joins[(n + 1) % 4], newline: n % 2 ? 'plain' : 'styled', linkInherits: n % 3 === 0, namedResets: n % 5 >= 2, unlinkRestyles: n % 7 >= 3, seed: seed + 1 },
    ]
    let bad: string[]
    try {
      const before = structuredClone(made)
      const requests = writeRequests(made.read, made.now)
      requestsMade += requests.length
      if (requests.length > 0) withRequests++
      bad = problems(made.read, made.now, requests, { paragraphsOnly: made.paragraphsOnly, rules })
      if (!isDeepStrictEqual(before, made)) bad.push('the inputs were changed')
      if (only !== undefined) console.log(JSON.stringify({ read: made.read, now: made.now, requests }, null, 1))
    } catch (error) {
      bad = [`threw: ${(error as Error).stack ?? String(error)}`]
    }
    if (bad.length > 0) failures.push(`SEED=${seed} steps ${made.steps.join(' ')}: ${bad[0]}`)
  }
  check(`${only === undefined ? RUNS : 1} random documents and edits: the doc becomes the document now, locked blocks are never touched, the order holds`, failures.length === 0, `${failures.length} failed. ${failures.slice(0, 5).join(' || ')}`)
  if (only === undefined) check('the random documents made real work', withRequests > RUNS / 2 && requestsMade > RUNS, `${withRequests} of ${RUNS} made requests, ${requestsMade} in all`)
}

console.log(`\n${count - failed} of ${count} checks passed`)
if (failed > 0) process.exit(1)
