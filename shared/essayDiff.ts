// The difference between a Google Doc as it was last read and the editor's
// document now, as the smallest ordered list of Docs API batchUpdate requests.
// A pure function: no network, no database, no editor library. It is checked
// offline in scripts/test-essay-diff.ts against a model of a Google Doc.
//
// The rules it keeps:
//   * only characters and styles that differ are written. Changed text is
//     compared word by word, so two changed words in one paragraph are two
//     small deletes and two small inserts, and the words between them, with
//     whatever is anchored on them in the doc, are never retyped;
//   * a block the person did not touch makes no request, and nothing changed
//     at all makes none;
//   * a locked block (a table, an image, a footnote, a break) is never inside
//     a request's range, never deleted and never moved, whatever `now` says
//     about it. The newline just before one, and the last newline of the doc,
//     are never deleted either;
//   * held marks are Platinum's own and are never written. A suggestion that
//     is in the doc counts as text in the doc (its characters have indexes),
//     but a suggestion, a comment anchor and a note are never something to
//     write: see `writable`;
//   * requests run from the end of the doc to the start: see "The order";
//   * only the six edit requests are ever made. Never a whole-document
//     replace;
//   * a read that does not say where every block sits, or says something that
//     cannot be, makes no request at all: `EssayDiffError`.
//
// How it works. The read's locked blocks cut the doc into stretches of
// paragraphs. Blocks are matched by id; a paragraph that is in both with the
// same text is never retyped, and what lies between two such paragraphs is
// compared as text. That gives a list of places where characters go and come
// (`Hunk`). This file then works out what Google will have made of them (what
// the typed text inherited, which paragraph's style a split or a join left
// behind) and adds a style request only where that differs from `now`.
//
// The order. Places are written last first, and about one place the order is
// delete, insert, text style, bullets, paragraph style. So an insert or a
// delete always sits before, in the doc, everything an earlier request named,
// and never moves text an earlier request counted on. A style request is
// written right after the last place at or before its own start, when the text
// from there to the end of the doc is already final and nothing before it has
// been touched; its indexes are worked out for that moment.
//
// What it assumes about Google, each in one place below:
//   * indexes count UTF-16 code units and the body starts at index 1;
//   * typed text takes the text style of the character before it in the same
//     paragraph, or at the start of a paragraph the character after it
//     (`inherited`);
//   * what text typed into an empty paragraph takes is not relied on: the
//     paragraph's newline has a style of its own that a read does not carry,
//     so all eight marks of that text are written;
//   * whether typed text next to a link becomes part of the link is not
//     relied on: the link of typed text is written when either answer would
//     be wrong (`textChange`);
//   * taking a link off may restyle the text to match the text before it,
//     except for the styles set in the same request, so all eight marks are
//     written with it (`textChange`). Setting a link may underline and colour
//     the text; that is left as Google does it;
//   * a paragraph split by a typed newline leaves both halves with the
//     paragraph style and the list of the one that was split;
//   * when a delete joins paragraphs, the one left has the paragraph style
//     and the list of one of them. This file does not rely on which: it
//     writes a paragraph style wherever any answer would be wrong (`families`);
//   * setting a paragraph's named style may reset its other attributes, so
//     all six are written with it (`paragraphChange`);
//   * making a paragraph a list removes the tabs at its start and so moves
//     the text after them. Those tabs are counted when a later request is
//     placed (`tabsGone`). The doc is then those tabs short of `now`, which
//     the next read brings in;
//   * typed text loses the control characters Google drops, so `now` is
//     compared without them, and a newline inside one paragraph of `now` is
//     the line break Google keeps inside a paragraph (`typeable`).
//
// Moved paragraphs. The longest run of blocks still in their old order is
// kept in place; a paragraph moved out of that order is deleted where it was
// and typed again where it is now, with its styles. A locked block always
// stays where it is.

import { ESSAY_DEFAULTS, ESSAY_FONTS, HIGHLIGHT_RGB, INDENT_STEP_PT, SPACE_AFTER_PT, sameMarks, withoutHeld, type Block, type DocsParagraphStyle, type DocsRequest, type DocsTextStyle, type EssayDoc, type ParagraphBlock, type Run, type WriteRequests } from './essayWorkspace.js'

/** The read does not say where a block sits, or says something that cannot be. Nothing is written rather than written in the wrong place. */
export class EssayDiffError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EssayDiffError'
  }
}

/** The six requests a person's own editing may become, and the only ones this file makes. */
export const EDIT_REQUEST_NAMES = ['insertText', 'deleteContentRange', 'updateTextStyle', 'updateParagraphStyle', 'createParagraphBullets', 'deleteParagraphBullets'] as const
export type EditRequestName = (typeof EDIT_REQUEST_NAMES)[number]

/** The text style mask's names, in the order they are written. */
export const TEXT_STYLE_FIELDS = ['bold', 'italic', 'underline', 'strikethrough', 'backgroundColor', 'link', 'weightedFontFamily', 'fontSize'] as const
/** The paragraph style mask's names, in the order they are written. */
export const PARAGRAPH_STYLE_FIELDS = ['namedStyleType', 'alignment', 'lineSpacing', 'spaceBelow', 'indentFirstLine', 'indentStart'] as const

export const NAMED_STYLE = { normal: 'NORMAL_TEXT', title: 'TITLE', heading: 'HEADING_1' } as const satisfies Record<ParagraphBlock['style'], NonNullable<DocsParagraphStyle['namedStyleType']>>
export const ALIGNMENT = { left: 'START', center: 'CENTER', right: 'END', justify: 'JUSTIFIED' } as const satisfies Record<ParagraphBlock['align'], NonNullable<DocsParagraphStyle['alignment']>>
export const BULLET_PRESET = { bullet: 'BULLET_DISC_CIRCLE_SQUARE', number: 'NUMBERED_DECIMAL_ALPHA_ROMAN' } as const
/** Line spacing as Google counts it: a percentage of normal. */
export const lineSpacingPercent = (lineSpacing: number): number => Math.round(lineSpacing * 100)

// ── Every control, and the request it makes ──────────────────────────────────
// One table, so the editor's toolbar, this file and the test agree. Each row
// is checked in scripts/test-essay-diff.ts by making that one change and
// reading the request that comes out.

export interface ControlRequest {
  control: string
  /** `any`: the control has no request of its own. What it sends is whatever the difference is. */
  request: EditRequestName | 'any'
  /** The mask the request names, when it has one. */
  fields?: string
  note?: string
}

const ALL_PARAGRAPH_FIELDS = PARAGRAPH_STYLE_FIELDS.join(',')

export const CONTROL_REQUESTS: readonly ControlRequest[] = [
  { control: 'Undo', request: 'any', note: 'No request of its own: the difference between the read and the document after the undo, like any other edit.' },
  { control: 'Redo', request: 'any', note: 'No request of its own: the difference between the read and the document after the redo.' },
  { control: 'Typing', request: 'insertText', note: 'Only the characters typed, at their own index. A new paragraph is a newline typed with its text.' },
  { control: 'Deleting', request: 'deleteContentRange', note: 'Only the characters removed. Joining two paragraphs is the one newline between them.' },
  { control: 'Paragraph style: Normal text', request: 'updateParagraphStyle', fields: ALL_PARAGRAPH_FIELDS, note: 'namedStyleType: NORMAL_TEXT. The other five attributes are written with it, as they are, because Google may reset them to the named style.' },
  { control: 'Paragraph style: Title', request: 'updateParagraphStyle', fields: ALL_PARAGRAPH_FIELDS, note: 'namedStyleType: TITLE, and the other five as they are.' },
  { control: 'Paragraph style: Heading', request: 'updateParagraphStyle', fields: ALL_PARAGRAPH_FIELDS, note: 'namedStyleType: HEADING_1, and the other five as they are.' },
  ...ESSAY_FONTS.map((font): ControlRequest => ({ control: `Font: ${font}`, request: 'updateTextStyle', fields: 'weightedFontFamily', note: `weightedFontFamily: { fontFamily: '${font}' }.` })),
  { control: "Font: the essay's own", request: 'updateTextStyle', fields: 'weightedFontFamily', note: `The field in the mask and absent in the style (${ESSAY_DEFAULTS.font} in a new essay).` },
  { control: 'Size', request: 'updateTextStyle', fields: 'fontSize', note: 'fontSize in points.' },
  { control: "Size: the essay's own", request: 'updateTextStyle', fields: 'fontSize', note: `The field in the mask and absent in the style (${ESSAY_DEFAULTS.size} in a new essay).` },
  { control: 'Bold', request: 'updateTextStyle', fields: 'bold', note: 'bold: true, or false to take it off.' },
  { control: 'Italic', request: 'updateTextStyle', fields: 'italic', note: 'italic: true or false.' },
  { control: 'Underline', request: 'updateTextStyle', fields: 'underline', note: 'underline: true or false.' },
  { control: 'Strikethrough', request: 'updateTextStyle', fields: 'strikethrough', note: 'strikethrough: true or false.' },
  { control: 'Highlight: yellow', request: 'updateTextStyle', fields: 'backgroundColor', note: 'backgroundColor is HIGHLIGHT_RGB.yellow.' },
  { control: 'Highlight: green', request: 'updateTextStyle', fields: 'backgroundColor', note: 'backgroundColor is HIGHLIGHT_RGB.green.' },
  { control: 'Highlight: pink', request: 'updateTextStyle', fields: 'backgroundColor', note: 'backgroundColor is HIGHLIGHT_RGB.pink.' },
  { control: 'Highlight: blue', request: 'updateTextStyle', fields: 'backgroundColor', note: 'backgroundColor is HIGHLIGHT_RGB.blue.' },
  { control: 'Highlight: none', request: 'updateTextStyle', fields: 'backgroundColor', note: 'backgroundColor is {} with the field in the mask.' },
  { control: 'Link: set', request: 'updateTextStyle', fields: 'link', note: 'link: { url }.' },
  { control: 'Link: changed', request: 'updateTextStyle', fields: 'link', note: 'link: { url }, the new address.' },
  { control: 'Link: removed', request: 'updateTextStyle', fields: TEXT_STYLE_FIELDS.join(','), note: 'link in the mask and absent in the style. The other seven marks are written with it, as they are, because Google may restyle text when its link goes.' },
  { control: 'Align: left', request: 'updateParagraphStyle', fields: 'alignment', note: 'alignment: START.' },
  { control: 'Align: centre', request: 'updateParagraphStyle', fields: 'alignment', note: 'alignment: CENTER.' },
  { control: 'Align: right', request: 'updateParagraphStyle', fields: 'alignment', note: 'alignment: END.' },
  { control: 'Align: justified', request: 'updateParagraphStyle', fields: 'alignment', note: 'alignment: JUSTIFIED.' },
  { control: 'Line spacing: 1', request: 'updateParagraphStyle', fields: 'lineSpacing', note: 'lineSpacing: 100.' },
  { control: 'Line spacing: 1.15', request: 'updateParagraphStyle', fields: 'lineSpacing', note: 'lineSpacing: 115.' },
  { control: 'Line spacing: 1.5', request: 'updateParagraphStyle', fields: 'lineSpacing', note: 'lineSpacing: 150.' },
  { control: 'Line spacing: 2', request: 'updateParagraphStyle', fields: 'lineSpacing', note: 'lineSpacing: 200.' },
  { control: 'Space after paragraph: on', request: 'updateParagraphStyle', fields: 'spaceBelow', note: `spaceBelow: ${SPACE_AFTER_PT} pt.` },
  { control: 'Space after paragraph: off', request: 'updateParagraphStyle', fields: 'spaceBelow', note: 'spaceBelow: 0 pt.' },
  { control: 'Bulleted list', request: 'createParagraphBullets', note: 'bulletPreset: BULLET_DISC_CIRCLE_SQUARE, one request over the paragraphs side by side.' },
  { control: 'Numbered list', request: 'createParagraphBullets', note: 'bulletPreset: NUMBERED_DECIMAL_ALPHA_ROMAN. A bulleted list made numbered is this same request.' },
  { control: 'List removed', request: 'deleteParagraphBullets', note: 'Pressing the list control again on a list.' },
  { control: 'Indent more', request: 'updateParagraphStyle', fields: 'indentStart', note: `indentStart in points, ${INDENT_STEP_PT} more.` },
  { control: 'Indent less', request: 'updateParagraphStyle', fields: 'indentStart', note: `indentStart in points, ${INDENT_STEP_PT} less, never under 0.` },
  { control: 'Tab at the start of a paragraph', request: 'updateParagraphStyle', fields: 'indentFirstLine', note: `indentFirstLine: ${INDENT_STEP_PT} pt. No tab character is typed.` },
  { control: 'Clear formatting', request: 'updateTextStyle', fields: TEXT_STYLE_FIELDS.join(','), note: 'Only the marks the characters had are named: all eight when all eight were set. The on/off marks become false, the rest are in the mask and absent in the style.' },
]

// ── What of a document is content to write ───────────────────────────────────

/**
 * The document as this file compares it: held marks taken off (`withoutHeld`),
 * and then the suggestion, comment and note fields dropped from every run,
 * because none of them is ever written from here. A run that carried a
 * suggestion already in the doc stays as text: its characters are in the doc
 * and have indexes. Runs that end up alike are joined.
 */
export function writable(doc: EssayDoc): EssayDoc {
  return {
    ...doc,
    blocks: withoutHeld(doc).blocks.map((b) => {
      if (b.type !== 'paragraph') return b
      const runs: Run[] = []
      for (const r of b.runs) {
        if (!r.text) continue
        const next: Run = { text: r.text }
        if (r.bold) next.bold = true
        if (r.italic) next.italic = true
        if (r.underline) next.underline = true
        if (r.strike) next.strike = true
        if (r.highlight) next.highlight = r.highlight
        if (r.link) next.link = r.link
        if (r.font) next.font = r.font
        if (r.size) next.size = r.size
        const last = runs.at(-1)
        if (last && sameMarks(last, next)) runs[runs.length - 1] = { ...last, text: last.text + next.text }
        else runs.push(next)
      }
      return { ...b, runs }
    }),
  }
}

/** The control characters Google drops from typed text. Tab, the newline and the line break inside a paragraph (U+000B) are kept. */
const isDropped = (code: number): boolean => code <= 0x08 || (code >= 0x0c && code <= 0x1f) || (code >= 0xe000 && code <= 0xf8ff)

/**
 * The editor's document as Google would keep it once typed. A newline inside
 * one paragraph becomes Google's line break inside a paragraph, and the
 * characters Google drops are left out, so every index worked out from this
 * text is the index the doc will have.
 */
function typeable(doc: EssayDoc): EssayDoc {
  const fix = (text: string): string => {
    let out = ''
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      if (code === 0x0a) out += '\u000b'
      else if (!isDropped(code)) out += text[i]
    }
    return out
  }
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      if (b.type !== 'paragraph' || b.runs.every((r) => fix(r.text) === r.text)) return b
      return { ...b, runs: b.runs.map((r) => ({ ...r, text: fix(r.text) })) }
    }),
  }
}

// ── Text style ───────────────────────────────────────────────────────────────

/** The marks of one run, as one shared object for all its characters. */
interface Marks {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  highlight: Run['highlight']
  link: string | undefined
  font: string | undefined
  size: number | undefined
}
const PLAIN: Marks = { bold: false, italic: false, underline: false, strike: false, highlight: undefined, link: undefined, font: undefined, size: undefined }
const marksOf = (r: Run): Marks => ({ bold: r.bold ?? false, italic: r.italic ?? false, underline: r.underline ?? false, strike: r.strike ?? false, highlight: r.highlight, link: r.link, font: r.font, size: r.size })

interface TextChange {
  key: string
  fields: string
  textStyle: DocsTextStyle
}

/**
 * The request that turns `has` into `wants`: only the fields that differ are
 * in the mask. An on/off mark is written true or false, never left out, so
 * off is off even under a Title. A highlight, a link, a font or a size that
 * goes is the field in the mask and absent (or empty) in the style.
 *
 * `has` absent: what the characters have is not known, and all eight fields
 * are written. `typed`: the characters were just typed and `has` is what they
 * are taken to have inherited; a link is then written whenever inheriting it
 * or not inheriting it would leave the wrong one. Taking a link off names all
 * eight too, because Google may restyle the text when a link goes.
 */
function textChange(has: Marks | undefined, wants: Marks, typed: boolean): TextChange | undefined {
  const fields: string[] = []
  const textStyle: DocsTextStyle = {}
  const onOff = (field: 'bold' | 'italic' | 'underline' | 'strikethrough', was: boolean | undefined, on: boolean): void => {
    if (was === on) return
    fields.push(field)
    textStyle[field] = on
  }
  onOff('bold', has?.bold, wants.bold)
  onOff('italic', has?.italic, wants.italic)
  onOff('underline', has?.underline, wants.underline)
  onOff('strikethrough', has?.strike, wants.strike)
  if (!has || has.highlight !== wants.highlight) {
    fields.push('backgroundColor')
    textStyle.backgroundColor = wants.highlight ? { color: { rgbColor: { ...HIGHLIGHT_RGB[wants.highlight] } } } : {}
  }
  if (!has || has.link !== wants.link || (typed && has.link !== undefined)) {
    fields.push('link')
    if (wants.link) textStyle.link = { url: wants.link }
  }
  if (!has || has.font !== wants.font) {
    fields.push('weightedFontFamily')
    if (wants.font) textStyle.weightedFontFamily = { fontFamily: wants.font }
  }
  if (!has || has.size !== wants.size) {
    fields.push('fontSize')
    if (wants.size) textStyle.fontSize = { magnitude: wants.size, unit: 'PT' }
  }
  if (fields.length === 0) return undefined
  // A link that goes may take the other marks with it, so they are all written.
  if (has && fields.includes('link') && !wants.link) return textChange(undefined, wants, typed)
  return { key: `${fields.join(',')}|${JSON.stringify(textStyle)}`, fields: fields.join(','), textStyle }
}

// ── Paragraph style ──────────────────────────────────────────────────────────

/** A paragraph's attributes as Google holds them, so two values that are the same to Google never make a request. */
const paragraphValues = (b: ParagraphBlock): Record<(typeof PARAGRAPH_STYLE_FIELDS)[number], string | number> => ({
  namedStyleType: NAMED_STYLE[b.style],
  alignment: ALIGNMENT[b.align],
  lineSpacing: lineSpacingPercent(b.lineSpacing),
  spaceBelow: b.spaceAfter ? SPACE_AFTER_PT : 0,
  indentFirstLine: b.indentFirstLine,
  indentStart: b.indentStart,
})

interface ParagraphChange {
  key: string
  fields: string
  paragraphStyle: DocsParagraphStyle
}

/**
 * The request that makes a paragraph `wants`, given the paragraphs whose style
 * it may have been left with. A field is named when any of them differs. When
 * the named style is one of them all six are named, because Google applies a
 * named style first and may reset the others to it.
 */
function paragraphChange(may: readonly ParagraphBlock[], wants: ParagraphBlock): ParagraphChange | undefined {
  const target = paragraphValues(wants)
  const had = may.map(paragraphValues)
  let fields = PARAGRAPH_STYLE_FIELDS.filter((f) => had.some((h) => h[f] !== target[f]))
  if (fields.length === 0) return undefined
  if (fields.includes('namedStyleType')) fields = [...PARAGRAPH_STYLE_FIELDS]
  const paragraphStyle: DocsParagraphStyle = {}
  for (const f of fields) {
    if (f === 'namedStyleType') paragraphStyle.namedStyleType = NAMED_STYLE[wants.style]
    else if (f === 'alignment') paragraphStyle.alignment = ALIGNMENT[wants.align]
    else if (f === 'lineSpacing') paragraphStyle.lineSpacing = lineSpacingPercent(wants.lineSpacing)
    else if (f === 'spaceBelow') paragraphStyle.spaceBelow = { magnitude: wants.spaceAfter ? SPACE_AFTER_PT : 0, unit: 'PT' }
    else if (f === 'indentFirstLine') paragraphStyle.indentFirstLine = { magnitude: wants.indentFirstLine, unit: 'PT' }
    else paragraphStyle.indentStart = { magnitude: wants.indentStart, unit: 'PT' }
  }
  return { key: `${fields.join(',')}|${JSON.stringify(paragraphStyle)}`, fields: fields.join(','), paragraphStyle }
}

// ── A stretch of paragraphs, laid flat ───────────────────────────────────────

/** Paragraphs as the doc holds them: each one's text and then its newline, one entry of `marks` a UTF-16 code unit. */
interface Flat {
  text: string
  marks: Marks[]
  /** For each paragraph, the offset just past its newline. */
  ends: number[]
  blocks: ParagraphBlock[]
}

function flat(blocks: ParagraphBlock[]): Flat {
  let text = ''
  const marks: Marks[] = []
  const ends: number[] = []
  for (const b of blocks) {
    for (const r of b.runs) {
      const m = marksOf(r)
      text += r.text
      for (let i = 0; i < r.text.length; i++) marks.push(m)
    }
    text += '\n'
    marks.push(PLAIN)
    ends.push(text.length)
  }
  return { text, marks, ends, blocks }
}

/** The offset paragraph `i` starts at; for one past the last, the end of the text. */
const startOf = (f: Flat, i: number): number => (i === 0 ? 0 : f.ends[i - 1])

/** Which paragraph the code unit at `offset` is in. */
function paragraphAt(ends: readonly number[], offset: number): number {
  let low = 0
  let high = ends.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (ends[mid] > offset) high = mid
    else low = mid + 1
  }
  return low
}

const textOf = (b: ParagraphBlock): string => b.runs.map((r) => r.text).join('')
const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff

// ── Where characters go and come ─────────────────────────────────────────────

/** One place in a stretch: the code units from `from` to `to` of the read's text go, and `text` is typed there. */
interface Hunk {
  from: number
  to: number
  text: string
}

const WORD = /^[A-Za-z0-9À-ɏ'’]$/

/** Text as the pieces it is compared by: a word in Latin letters, or any other single character (a space, a newline, a Chinese character, an emoji). Never half of a surrogate pair. */
function pieces(text: string): string[] {
  const out: string[] = []
  let word = ''
  for (const ch of text) {
    if (WORD.test(ch)) {
      word += ch
      continue
    }
    if (word) out.push(word)
    word = ''
    out.push(ch)
  }
  if (word) out.push(word)
  return out
}

/** Past this many cells the word-by-word comparison is not made, and the changed middle is one place. */
const COMPARE_CELLS_MAX = 4_000_000

/**
 * The places where `a` differs from `b`, first to last, in `a`'s offsets.
 * Pieces are compared for the longest run they share; a short stretch that is
 * the same but sits between two larger changes is written with them (someone
 * who retypes a sentence did not keep its spaces); then each place is trimmed
 * to the characters that differ.
 */
function textHunks(a: string, b: string): Hunk[] {
  if (a === b) return []
  const A = pieces(a)
  const B = pieces(b)
  let head = 0
  while (head < A.length && head < B.length && A[head] === B[head]) head++
  let tail = 0
  while (tail < A.length - head && tail < B.length - head && A[A.length - 1 - tail] === B[B.length - 1 - tail]) tail++
  const n = A.length - head - tail
  const m = B.length - head - tail

  // Pairs of pieces that stay, as [index in A, index in B].
  const kept: [number, number][] = []
  if (n > 0 && m > 0 && n * m <= COMPARE_CELLS_MAX) {
    const width = m + 1
    const longest = new Uint16Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        longest[i * width + j] = A[head + i] === B[head + j] ? longest[(i + 1) * width + j + 1] + 1 : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (A[head + i] === B[head + j]) kept.push([head + i++, head + j++])
      else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++
      else j++
    }
  }

  const offsets = (list: string[]): number[] => {
    const at = [0]
    for (const p of list) at.push(at[at.length - 1] + p.length)
    return at
  }
  const atA = offsets(A)
  const atB = offsets(B)
  const raw: { a0: number; a1: number; b0: number; b1: number }[] = []
  let i = head
  let j = head
  for (const [ki, kj] of [...kept, [A.length - tail, B.length - tail] as [number, number]]) {
    if (ki > i || kj > j) raw.push({ a0: atA[i], a1: atA[ki], b0: atB[j], b1: atB[kj] })
    i = ki + 1
    j = kj + 1
  }

  const merged: typeof raw = []
  for (const next of raw) {
    const last = merged.at(-1)
    const same = last ? next.a0 - last.a1 : 0
    if (last && same <= Math.max(last.a1 - last.a0, last.b1 - last.b0) && same <= Math.max(next.a1 - next.a0, next.b1 - next.b0)) {
      last.a1 = next.a1
      last.b1 = next.b1
    } else merged.push({ ...next })
  }

  const out: Hunk[] = []
  for (const h of merged) {
    const most = Math.min(h.a1 - h.a0, h.b1 - h.b0)
    let start = 0
    while (start < most && a.charCodeAt(h.a0 + start) === b.charCodeAt(h.b0 + start)) start++
    if (start > 0 && isHigh(a.charCodeAt(h.a0 + start - 1))) start--
    let end = 0
    while (end < most - start && a.charCodeAt(h.a1 - 1 - end) === b.charCodeAt(h.b1 - 1 - end)) end++
    if (end > 0 && isLow(a.charCodeAt(h.a1 - end))) end--
    const hunk = { from: h.a0 + start, to: h.a1 - end, text: b.slice(h.b0 + start, h.b1 - end) }
    if (hunk.to > hunk.from || hunk.text) out.push(hunk)
  }
  return out
}

// ── Matching blocks ──────────────────────────────────────────────────────────

/** Everything of a paragraph that this file would write, as one string: two paragraphs with the same one need no request. */
function signature(b: ParagraphBlock): string {
  return JSON.stringify([paragraphValues(b), b.list ?? '', b.runs.map((r) => [r.text, marksOf(r)])])
}

/**
 * Which of `now`'s blocks are blocks of the read, still in the read's order.
 * Every locked block that can be kept is kept first (it is never moved), and
 * then as many paragraphs as possible. The answer maps an index in `now` to
 * an index in `read`.
 */
function keptInOrder(read: readonly Block[], now: readonly Block[]): Map<number, number> {
  const where = new Map<string, number>()
  read.forEach((b, i) => {
    if (!where.has(b.id)) where.set(b.id, i)
  })
  // A locked block cannot be made in the editor, so one in `now` is one of
  // the read's. When `now` knows none of them by id and has as many, they are
  // taken in order.
  const lockedIn = (blocks: readonly Block[]): number[] => blocks.flatMap((b, i) => (b.type === 'locked' ? [i] : []))
  const byOrder = new Map<number, number>()
  const readLocked = lockedIn(read)
  const nowLocked = lockedIn(now)
  if (nowLocked.length === readLocked.length && nowLocked.every((ni) => !where.has(now[ni].id))) nowLocked.forEach((ni, k) => byOrder.set(ni, readLocked[k]))
  const items: { ni: number; ri: number; weight: number }[] = []
  now.forEach((b, ni) => {
    const ri = where.get(b.id) ?? byOrder.get(ni)
    if (ri !== undefined && read[ri].type === b.type) items.push({ ni, ri, weight: b.type === 'locked' ? read.length + 1 : 1 })
  })
  const kept = new Map<number, number>()
  if (items.every((item, i) => i === 0 || items[i - 1].ri < item.ri)) {
    for (const item of items) kept.set(item.ni, item.ri)
    return kept
  }
  // Something moved: the heaviest run of blocks still in increasing order.
  const best = items.map((item) => item.weight)
  const from = items.map(() => -1)
  for (let i = 0; i < items.length; i++) {
    for (let j = 0; j < i; j++) {
      if (items[j].ri < items[i].ri && best[j] + items[i].weight > best[i]) {
        best[i] = best[j] + items[i].weight
        from[i] = j
      }
    }
  }
  let at = -1
  for (let i = 0; i < items.length; i++) if (at < 0 || best[i] > best[at]) at = i
  for (; at >= 0; at = from[at]) kept.set(items[at].ni, items[at].ri)
  return kept
}

/** The read paragraphs between two locked blocks, and what `now` has there. `was` is the index in `read` of the paragraph a `now` block is. */
interface Stretch {
  read: { block: ParagraphBlock; index: number }[]
  now: { block: ParagraphBlock; was?: number }[]
}

function stretches(read: readonly Block[], now: readonly Block[]): Stretch[] {
  const kept = keptInOrder(read, now)
  const all: Stretch[] = [{ read: [], now: [] }]
  const stretchOf = new Map<number, number>()
  read.forEach((block, index) => {
    if (block.type === 'paragraph') all[all.length - 1].read.push({ block, index })
    else all.push({ read: [], now: [] })
    stretchOf.set(index, all.length - 1)
  })
  // A paragraph of the read stays in its own stretch. A new one goes after
  // the last kept block before it in `now`: so a locked block `now` left out
  // or put elsewhere changes nothing about where the read's own blocks are.
  let current = 0
  now.forEach((block, ni) => {
    const ri = kept.get(ni)
    if (ri !== undefined) current = stretchOf.get(ri) ?? current
    if (block.type === 'paragraph') all[current].now.push({ block, was: ri })
  })
  // A stretch with no paragraph in the read (two locked blocks side by side)
  // has nowhere to type. What `now` put there goes to the end of the nearest
  // stretch before it that has one, or else the start of the first after it.
  // A doc with no paragraph at all has nowhere, and nothing is written.
  let lastWithText: Stretch | undefined
  let waiting: Stretch['now'] = []
  for (const s of all) {
    if (s.read.length === 0) {
      if (lastWithText) lastWithText.now.push(...s.now)
      else waiting.push(...s.now)
      s.now = []
      continue
    }
    if (waiting.length > 0) {
      s.now.unshift(...waiting)
      waiting = []
    }
    lastWithText = s
  }
  return all
}

/**
 * Every block of the read must say where it sits, and the places must be
 * possible: at index 1 or later, one after the other, a paragraph as long as
 * its text and one newline, and paragraphs with no locked block between them
 * side by side. Anything else and no index worked out from it can be trusted.
 */
function assertPlaced(read: readonly Block[]): void {
  let before: Block | undefined
  for (const b of read) {
    const at = b.at
    if (!at) throw new EssayDiffError('A block of the read has no place in the doc.')
    if (!Number.isInteger(at.start) || !Number.isInteger(at.end) || at.start < 1 || at.end <= at.start) throw new EssayDiffError('A block of the read has a place that cannot be.')
    if (b.type === 'paragraph') {
      const text = textOf(b)
      if (text.includes('\n')) throw new EssayDiffError('A paragraph of the read holds a newline.')
      if (at.end - at.start !== text.length + 1) throw new EssayDiffError('A block of the read is not as long as its place in the doc.')
    }
    if (before?.at) {
      if (at.start < before.at.end) throw new EssayDiffError('Two blocks of the read are in the same place in the doc.')
      if (b.type === 'paragraph' && before.type === 'paragraph' && at.start !== before.at.end) throw new EssayDiffError('Two paragraphs of the read are not side by side in the doc.')
    }
    before = b
  }
}

// ── One stretch, written ─────────────────────────────────────────────────────

/** The places where the stretch's text changes, first to last, none touching the next. The stretch's last newline is never in one. */
function stretchHunks(was: Flat, will: Flat, still: readonly [number, number][]): Hunk[] {
  const found: Hunk[] = []
  const edges: [number, number][] = [[-1, -1], ...still, [was.blocks.length, will.blocks.length]]
  for (let e = 1; e < edges.length; e++) {
    const [i0, j0] = edges[e - 1]
    const [i1, j1] = edges[e]
    const goneFrom = startOf(was, i0 + 1)
    const goneTo = startOf(was, i1)
    const comeFrom = startOf(will, j0 + 1)
    const comeTo = startOf(will, j1)
    const gone = goneTo > goneFrom
    const come = comeTo > comeFrom
    if (gone && come) {
      // Text against text. Both end with a paragraph's newline, and that one
      // is left out of the comparison: it is never deleted.
      for (const h of textHunks(was.text.slice(goneFrom, goneTo - 1), will.text.slice(comeFrom, comeTo - 1))) found.push({ from: goneFrom + h.from, to: goneFrom + h.to, text: h.text })
    } else if (come) {
      // New paragraphs. After a paragraph: a newline and the text, typed
      // before that paragraph's own newline, as a person pressing Enter at
      // its end would. At the start of a stretch there is no paragraph
      // before, so the text and a newline go at the start of the one after.
      const text = will.text.slice(comeFrom, comeTo)
      if (i0 >= 0) found.push({ from: goneFrom - 1, to: goneFrom - 1, text: `\n${text.slice(0, -1)}` })
      else found.push({ from: 0, to: 0, text })
    } else if (gone) {
      // Paragraphs deleted. With a paragraph after: each one's text and its
      // own newline. At the end of a stretch that newline has to stay, so it
      // is the newline before and the text.
      if (i1 < was.blocks.length) found.push({ from: goneFrom, to: goneTo, text: '' })
      else found.push({ from: goneFrom - 1, to: goneTo - 1, text: '' })
    }
  }
  // Two places that touch are one place.
  const out: Hunk[] = []
  for (const h of found) {
    const last = out.at(-1)
    if (last && h.from <= last.to) {
      last.to = Math.max(last.to, h.to)
      last.text += h.text
    } else out.push({ ...h })
  }
  return out
}

/** A style request before its indexes are final: a span of the stretch's text as it will be, and the request for the indexes it is given. */
interface Styled {
  from: number
  to: number
  make: (range: { startIndex: number; endIndex: number }) => DocsRequest
}

/** The requests for one stretch, last place first. */
function stretchRequests(stretch: Stretch): DocsRequest[] {
  const read = stretch.read
  if (read.length === 0) return []
  // Every paragraph gone: the last newline of a stretch cannot be deleted, so
  // what is left is the last paragraph, empty.
  const now: Stretch['now'] = stretch.now.length > 0 ? stretch.now : [{ block: { ...read[read.length - 1].block, runs: [] }, was: read[read.length - 1].index }]

  // The paragraphs that are in both with the same text, as pairs of
  // positions: none of their characters is ever retyped, whatever happened
  // to their styles or to the paragraphs around them. When every paragraph
  // is in both and is alike in everything, there is nothing to write.
  const position = new Map(read.map((r, i) => [r.index, i]))
  const still: [number, number][] = []
  let alike = 0
  now.forEach((n, j) => {
    const i = n.was === undefined ? undefined : position.get(n.was)
    if (i === undefined) return
    if (textOf(read[i].block) === textOf(n.block)) still.push([i, j])
    if (signature(read[i].block) === signature(n.block)) alike++
  })
  if (alike === read.length && alike === now.length) return []

  const was = flat(read.map((r) => r.block))
  const will = flat(now.map((n) => n.block))
  const at = read[0].block.at?.start
  if (at === undefined) throw new EssayDiffError('A change has no place in the doc.')
  const hunks = stretchHunks(was, will, still)

  // Where each code unit of the text as it will be comes from: an offset in
  // the read's text, or, typed at place k, -(k + 1). `grown[k]` is how much
  // longer the text before place k will be than it was.
  const source = new Int32Array(will.text.length)
  const grown: number[] = []
  const parts: string[] = []
  let w = 0
  let t = 0
  const keep = (to: number): void => {
    parts.push(was.text.slice(w, to))
    for (; w < to; w++) source[t++] = w
  }
  hunks.forEach((h, k) => {
    keep(h.from)
    grown.push(t - h.from)
    parts.push(h.text)
    for (let i = 0; i < h.text.length; i++) source[t++] = -(k + 1)
    w = h.to
  })
  keep(was.text.length)
  // The places must make exactly the text `now` has. If they ever did not,
  // every index after them would be wrong, so nothing is written.
  if (parts.join('') !== will.text) throw new EssayDiffError('The difference does not make the text of the document now.')

  // What the text typed at each place inherits: the character before it in
  // its paragraph, or at the start of a paragraph the character after it.
  // Both are characters of the read no request has touched yet. In an empty
  // paragraph there is neither, and what it inherits is not known.
  const inherited = hunks.map((h): Marks | undefined => {
    if (h.from > 0 && was.text[h.from - 1] !== '\n') return was.marks[h.from - 1]
    return was.text[h.to] !== '\n' ? was.marks[h.to] : undefined
  })

  // Text style: one request for each unbroken run of characters that needs
  // the same change. A range never takes in a newline.
  const texts: Styled[] = []
  {
    let open: { from: number; to: number; change: TextChange } | undefined
    let lastHas: Marks | undefined
    let lastWants: Marks | undefined
    let lastTyped: boolean | undefined
    let lastChange: TextChange | undefined
    const close = (): void => {
      if (!open) return
      const { change } = open
      texts.push({ from: open.from, to: open.to, make: (range) => ({ updateTextStyle: { range, textStyle: change.textStyle, fields: change.fields } }) })
      open = undefined
    }
    for (let i = 0; i < will.text.length; i++) {
      if (will.text[i] === '\n') {
        close()
        continue
      }
      const typed = source[i] < 0
      const has = typed ? inherited[-source[i] - 1] : was.marks[source[i]]
      const wants = will.marks[i]
      if (has !== lastHas || wants !== lastWants || typed !== lastTyped) {
        lastChange = textChange(has, wants, typed)
        lastHas = has
        lastWants = wants
        lastTyped = typed
      }
      if (open && lastChange && open.change.key === lastChange.key) open.to = i + 1
      else {
        close()
        if (lastChange) open = { from: i, to: i + 1, change: lastChange }
      }
    }
    close()
  }

  // The read paragraphs whose style and list each paragraph may be left
  // with (`families`). A place that deletes a newline joins the paragraph it
  // starts in with every one up to the paragraph it ends in, and which of
  // them Google keeps the style of is not something to rely on. A newline
  // typed at a place splits that same paragraph, and both halves have its
  // style. So every paragraph a place reaches is one family, and families
  // that share a paragraph are one.
  const lowest = was.blocks.map((_, p) => p)
  for (const h of hunks) {
    const first = lowest[paragraphAt(was.ends, h.from)]
    for (let p = first; p <= paragraphAt(was.ends, h.to); p++) lowest[p] = first
  }
  const families = (p: number): ParagraphBlock[] => was.blocks.filter((_, q) => lowest[q] === lowest[p])

  const lists: (Styled & { list: ParagraphBlock['list'] })[] = []
  const paragraphs: (Styled & { key: string })[] = []
  will.blocks.forEach((block, j) => {
    const from = startOf(will, j)
    const to = will.ends[j]
    const newline = source[to - 1]
    const may = families(paragraphAt(was.ends, newline >= 0 ? newline : hunks[-newline - 1].from))
    if (may.some((m) => m.list !== block.list)) {
      // Paragraphs side by side that become the same kind of list are one
      // request, so a numbered list is one list and counts 1, 2, 3.
      const open = lists.at(-1)
      if (open?.to === from && open.list === block.list) open.to = to
      else {
        const list = block.list
        lists.push({ from, to, list, make: (range) => (list ? { createParagraphBullets: { range, bulletPreset: BULLET_PRESET[list] } } : { deleteParagraphBullets: { range } }) })
      }
    }
    const change = paragraphChange(may, block)
    if (change) {
      const open = paragraphs.at(-1)
      if (open?.to === from && open.key === change.key) open.to = to
      else paragraphs.push({ from, to, key: change.key, make: (range) => ({ updateParagraphStyle: { range, paragraphStyle: change.paragraphStyle, fields: change.fields } }) })
    }
  })

  // Written out, last place first. A style request belongs to the last place
  // at or before its start: by then the text from there on is final, and the
  // text before that place is still as the read has it, so an index is the
  // offset in the text as it will be, less what the places before will add.
  const firstTyped = hunks.map((h, k) => h.from + grown[k])
  const byPlace = <T extends Styled>(all: T[]): T[][] => {
    const places: T[][] = hunks.map(() => [])
    places.push([])
    let k = 0
    for (const s of all) {
      while (k < hunks.length && firstTyped[k] <= s.from) k++
      places[k].unshift(s)
    }
    return places
  }
  const textsAt = byPlace(texts)
  const listsAt = byPlace(lists)
  const paragraphsAt = byPlace(paragraphs)
  // Making a list takes the tabs off the start of its paragraphs, which
  // moves everything after them. Only a paragraph style can be written after
  // a list request and reach past it, so only it counts the tabs gone.
  const tabsGone: number[] = []
  const out: DocsRequest[] = []
  for (let place = hunks.length; place >= 0; place--) {
    const less = place > 0 ? grown[place - 1] : 0
    if (place > 0) {
      const h = hunks[place - 1]
      if (h.to > h.from) out.push({ deleteContentRange: { range: { startIndex: at + h.from, endIndex: at + h.to } } })
      if (h.text) out.push({ insertText: { location: { index: at + h.from }, text: h.text } })
    }
    for (const s of textsAt[place]) out.push(s.make({ startIndex: at + s.from - less, endIndex: at + s.to - less }))
    for (const s of listsAt[place]) {
      out.push(s.make({ startIndex: at + s.from - less, endIndex: at + s.to - less }))
      if (!s.list) continue
      for (let p = s.from; p < s.to; p = will.ends[paragraphAt(will.ends, p)]) {
        for (let i = p; will.text[i] === '\t'; i++) tabsGone.push(i)
      }
    }
    for (const s of paragraphsAt[place]) {
      const gone = (offset: number): number => tabsGone.filter((tab) => tab < offset).length
      out.push(s.make({ startIndex: at + s.from - less - gone(s.from), endIndex: at + s.to - less - gone(s.to) }))
    }
  }
  return out
}

/**
 * The difference between the doc as last read and the editor now, as the
 * smallest ordered list of write requests. See the top of this file for the
 * rules, and `WriteRequests` in shared/essayWorkspace.ts for the contract.
 */
export const writeRequests: WriteRequests = (read, now) => {
  const was = writable(read).blocks
  assertPlaced(was)
  const all = stretches(was, writable(typeable(now)).blocks)
  const out: DocsRequest[] = []
  for (let i = all.length - 1; i >= 0; i--) out.push(...stretchRequests(all[i]))
  return out
}
