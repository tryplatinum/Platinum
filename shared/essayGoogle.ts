// A Google Doc, as the Docs API returns it, turned into the editor's document.
// A pure function: no network and no editor library, so the server, the
// offline checks and the preview all read a doc the same way.
//
// What it keeps for every paragraph is where it sat in the doc (`at`), because
// every write is made from those indexes. The read must be made with
// suggestions inline: Google says only that view has the indexes a write uses.
//
// What the editor does not handle is not guessed at. A table, a table of
// contents, a section break in the middle, and any paragraph holding something
// that is not text (an image, a footnote mark, a page break, a chip) becomes a
// locked block: shown as "Edit this part in Google Docs" and never inside a
// write. A text style the editor has no control for (a colour, small caps,
// superscript) is simply not read, and since a write names only the fields
// that changed, it is never written over either.

import { HIGHLIGHT_RGB, HIGHLIGHTS, sameMarks, type Block, type DocThread, type EssayDoc, type LockedBlock, type ParagraphBlock, type Run } from './essayWorkspace.js'

type Json = Record<string, unknown>
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** The doc's answer is not a document this code can place. Nothing is shown rather than shown wrong. */
export class EssayGoogleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EssayGoogleError'
  }
}

/** What Google draws when a doc says nothing else. */
const GOOGLE_DEFAULTS = { font: 'Arial', size: 11 } as const

function highlightOf(style: Json): Run['highlight'] {
  const rgb = obj(obj(obj(style.backgroundColor)?.color)?.rgbColor)
  if (!rgb) return undefined
  const [r, g, b] = [num(rgb.red) ?? 0, num(rgb.green) ?? 0, num(rgb.blue) ?? 0]
  // Only the four colours the toolbar makes. Any other background is someone's own and is left alone.
  return HIGHLIGHTS.find((name) => {
    const c = HIGHLIGHT_RGB[name]
    return Math.abs(c.red - r) < 0.02 && Math.abs(c.green - g) < 0.02 && Math.abs(c.blue - b) < 0.02
  })
}

function runOf(content: string, style: Json): Run {
  const run: Run = { text: content }
  if (style.bold === true) run.bold = true
  if (style.italic === true) run.italic = true
  if (style.underline === true) run.underline = true
  if (style.strikethrough === true) run.strike = true
  const highlight = highlightOf(style)
  if (highlight) run.highlight = highlight
  const url = text(obj(style.link)?.url)
  if (url) run.link = url.slice(0, 2000)
  const font = text(obj(style.weightedFontFamily)?.fontFamily)
  if (font) run.font = font.slice(0, 80)
  const size = obj(style.fontSize)
  if (size && num(size.magnitude) && (size.unit === 'PT' || size.unit === undefined)) run.size = num(size.magnitude)
  return run
}

interface Piece {
  start: number
  end: number
  run: Run
}

const NAMED: Record<string, ParagraphBlock['style']> = { NORMAL_TEXT: 'normal', TITLE: 'title', SUBTITLE: 'heading', HEADING_1: 'heading', HEADING_2: 'heading', HEADING_3: 'heading', HEADING_4: 'heading', HEADING_5: 'heading', HEADING_6: 'heading' }
const ALIGN: Record<string, ParagraphBlock['align']> = { START: 'left', CENTER: 'center', END: 'right', JUSTIFIED: 'justify' }
const pt = (v: unknown): number => {
  const d = obj(v)
  return d && (d.unit === 'PT' || d.unit === undefined) ? Math.max(0, num(d.magnitude) ?? 0) : 0
}

const WHAT: Record<string, LockedBlock['what']> = { inlineObjectElement: 'image', footnoteReference: 'footnote', pageBreak: 'break', columnBreak: 'break', horizontalRule: 'other' }

interface Read {
  /** Is this list numbered. */
  numbered: (listId: string) => boolean
  suggestion: (id: string) => { who?: string; at?: string }
  newId: () => string
}

function paragraphOf(el: Json, paragraph: Json, read: Read): { block: Block; pieces: Piece[] } {
  const start = num(el.startIndex)
  const end = num(el.endIndex)
  if (start === undefined || end === undefined || end <= start) throw new EssayGoogleError('A paragraph of the doc has no place.')
  const id = read.newId()
  const pieces: Piece[] = []
  let unhandled: LockedBlock['what'] | undefined
  let at = start
  const elements = list(paragraph.elements)
  elements.forEach((raw, n) => {
    const e = obj(raw) ?? {}
    const a = num(e.startIndex) ?? at
    const b = num(e.endIndex)
    const textRun = obj(e.textRun)
    if (!textRun || b === undefined) {
      unhandled ??= WHAT[Object.keys(e).find((k) => k !== 'startIndex' && k !== 'endIndex') ?? ''] ?? 'other'
      at = b ?? at
      return
    }
    let content = text(textRun.content) ?? ''
    // The paragraph's own newline is the end of the block, not text in it.
    if (n === elements.length - 1 && content.endsWith('\n')) content = content.slice(0, -1)
    if (a + (text(textRun.content) ?? '').length !== b) throw new EssayGoogleError('A run of the doc does not fill its place.')
    at = b
    if (!content) return
    const run = runOf(content, obj(textRun.textStyle) ?? {})
    const ins = text(list(textRun.suggestedInsertionIds)[0])
    const del = text(list(textRun.suggestedDeletionIds)[0])
    // Words someone suggested and someone else suggested removing are still only a suggestion: not in the essay.
    if (ins) run.suggestion = { id: ins, kind: 'insert', ...read.suggestion(ins) }
    else if (del) run.suggestion = { id: del, kind: 'delete', ...read.suggestion(del) }
    pieces.push({ start: a, end: a + content.length, run })
  })
  if (unhandled) return { block: { type: 'locked', id, what: unhandled, at: { start, end } }, pieces: [] }

  const style = obj(paragraph.paragraphStyle) ?? {}
  const bullet = obj(paragraph.bullet)
  const spacing = num(style.lineSpacing)
  const block: ParagraphBlock = {
    type: 'paragraph',
    id,
    style: NAMED[text(style.namedStyleType) ?? 'NORMAL_TEXT'] ?? 'normal',
    align: ALIGN[text(style.alignment) ?? 'START'] ?? 'left',
    // Unset is Google's own single spacing.
    lineSpacing: spacing && spacing >= 50 && spacing <= 400 ? spacing / 100 : 1,
    spaceAfter: pt(style.spaceBelow) > 0,
    // A list item's indents are the list's own, set by Google when the list is made: they are not the person's.
    indentFirstLine: bullet ? 0 : Math.min(720, pt(style.indentFirstLine)),
    indentStart: bullet ? 0 : Math.min(720, pt(style.indentStart)),
    runs: [],
    at: { start, end },
  }
  const listId = text(bullet?.listId)
  if (bullet) block.list = listId && read.numbered(listId) ? 'number' : 'bullet'
  return { block, pieces }
}

/** The pieces of one paragraph as runs, cut where a comment's anchor starts and ends. */
function runsOf(pieces: Piece[], anchors: { id: string; start: number; end: number }[]): Run[] {
  const runs: Run[] = []
  for (const piece of pieces) {
    const cuts = new Set<number>([piece.start, piece.end])
    for (const a of anchors) {
      if (a.start > piece.start && a.start < piece.end) cuts.add(a.start)
      if (a.end > piece.start && a.end < piece.end) cuts.add(a.end)
    }
    const at = [...cuts].sort((x, y) => x - y)
    for (let i = 0; i + 1 < at.length; i++) {
      const on = anchors.filter((a) => a.start < at[i + 1] && a.end > at[i]).map((a) => a.id)
      const run: Run = { ...piece.run, text: piece.run.text.slice(at[i] - piece.start, at[i + 1] - piece.start) }
      if (on.length) run.comments = on.slice(0, 50)
      const last = runs.at(-1)
      if (last && sameMarks(last, run)) last.text += run.text
      else runs.push(run)
    }
  }
  return runs
}

interface Author {
  name?: string
  user?: string
  isReader?: boolean
}
function authorOf(post: Json | undefined): Author {
  const a = obj(post?.author)
  const out: Author = {}
  const name = text(a?.displayName)
  if (name) out.name = name.slice(0, 120)
  const user = text(a?.user)
  if (user) out.user = user.slice(0, 200)
  if (a?.me === true) out.isReader = true
  return out
}

export interface GoogleRead {
  doc: EssayDoc
  title: string
  /** Every comment and every suggestion in the doc, open or settled. */
  threads: DocThread[]
  /** Suggestions Google reports as settled, so one that is gone can be told accepted from rejected without guessing. */
  settled: { googleId: string; state: 'accepted' | 'rejected' }[]
}

/**
 * The answer of documents.get (tabs included, suggestions inline, comments
 * included) as the editor's document and the doc's threads. Only the first
 * tab is the essay.
 */
export function docFromGoogle(answer: unknown, newId: () => string): GoogleRead {
  const document = obj(answer)
  if (!document) throw new EssayGoogleError('Google did not return a document.')
  const tab = obj(obj(list(document.tabs)[0])?.documentTab) ?? document
  const content = list(obj(tab.body)?.content)
  if (content.length === 0) throw new EssayGoogleError('The doc has no body.')

  const lists = obj(tab.lists) ?? {}
  const numbered = (listId: string): boolean => {
    const level = obj(list(obj(obj(lists[listId])?.listProperties)?.nestingLevels)[0])
    const glyph = text(level?.glyphType)
    return !!glyph && glyph !== 'NONE' && glyph !== 'GLYPH_TYPE_UNSPECIFIED'
  }
  const suggestionThreads = new Map<string, Json>()
  for (const raw of list(document.suggestions)) {
    const s = obj(raw)
    const id = text(s?.suggestionId)
    if (s && id) suggestionThreads.set(id, s)
  }
  const suggestion = (id: string) => {
    const head = obj(suggestionThreads.get(id)?.headPost)
    const author = authorOf(head)
    const at = text(head?.createTime)
    return { ...(author.name ? { who: author.name } : {}), ...(at ? { at: at.slice(0, 40) } : {}) }
  }

  // Where each open comment sits now.
  const anchorRanges = obj(tab.commentAnchors) ?? {}
  const comments = list(document.comments).map(obj).filter((c): c is Json => !!c && !!text(c.commentId))
  const anchors: { id: string; start: number; end: number }[] = []
  for (const c of comments) {
    if (c.status === 'RESOLVED') continue
    for (const raw of list(obj(anchorRanges[text(c.anchorId) ?? ''])?.ranges)) {
      const r = obj(raw)
      const start = num(r?.startIndex)
      const end = num(r?.endIndex)
      if (start !== undefined && end !== undefined && end > start) anchors.push({ id: text(c.commentId)!, start, end })
    }
  }

  const blocks: Block[] = []
  const quoteOf = new Map<string, { quote: string; before: string }>()
  const noteQuote = (id: string, part: string, before: string) => {
    const was = quoteOf.get(id)
    quoteOf.set(id, was ? { quote: was.quote + part, before: was.before } : { quote: part, before })
  }
  content.forEach((raw, n) => {
    const el = obj(raw) ?? {}
    const start = num(el.startIndex) ?? 0
    const end = num(el.endIndex)
    const paragraph = obj(el.paragraph)
    if (paragraph) {
      const { block, pieces } = paragraphOf(el, paragraph, { numbered, suggestion, newId })
      if (block.type === 'paragraph') {
        block.runs = runsOf(pieces, anchors)
        // What each thread is about, in the essay's own words, and a few words before it.
        let clean = ''
        for (const r of block.runs) {
          const before = clean.slice(-40)
          for (const id of r.comments ?? []) noteQuote(`c:${id}`, r.text, before)
          if (r.suggestion) noteQuote(`${r.suggestion.kind}:${r.suggestion.id}`, r.text, before)
          if (r.suggestion?.kind !== 'insert') clean += r.text
        }
      }
      blocks.push(block)
      return
    }
    if (end === undefined) throw new EssayGoogleError('A part of the doc has no place.')
    // The section break every doc starts with is not something to show.
    if (obj(el.sectionBreak) && n === 0) return
    blocks.push({ type: 'locked', id: newId(), what: obj(el.table) ? 'table' : obj(el.sectionBreak) ? 'break' : 'other', at: { start, end } })
  })
  if (!blocks.some((b) => b.type === 'paragraph')) throw new EssayGoogleError('The doc has no paragraph.')

  const threads: DocThread[] = []
  const repliesOf = (thread: Json): DocThread['replies'] =>
    list(thread.replies)
      .map(obj)
      .filter((p): p is Json => !!p && p.deleted !== true && !!text(p.content)?.trim())
      .map((p) => {
        const a = authorOf(p)
        return { ...(a.name ? { authorName: a.name } : {}), ...(a.user ? { authorUser: a.user } : {}), ...(a.isReader ? { authorIsReader: true } : {}), body: text(p.content)!.slice(0, 2000), at: text(p.createTime) ?? '' }
      })
  const headOf = (thread: Json) => {
    const head = obj(thread.headPost)
    const a = authorOf(head)
    const createdAt = text(head?.createTime)
    return { ...(a.name ? { authorName: a.name } : {}), ...(a.user ? { authorUser: a.user } : {}), ...(a.isReader ? { authorIsReader: true } : {}), ...(createdAt ? { createdAt } : {}) }
  }
  for (const c of comments) {
    const id = text(c.commentId)!
    const placed = quoteOf.get(`c:${id}`)
    threads.push({
      googleId: id,
      kind: 'comment',
      ...headOf(c),
      quote: (placed?.quote ?? text(c.plainTextQuote) ?? '').slice(0, 2000),
      before: placed?.before ?? '',
      comment: (text(obj(c.headPost)?.content) ?? '').slice(0, 2000),
      resolved: c.status === 'RESOLVED',
      replies: repliesOf(c),
    })
  }
  const settled: GoogleRead['settled'] = []
  for (const [id, s] of suggestionThreads) {
    if (s.status === 'ACCEPTED' || s.status === 'REJECTED') {
      settled.push({ googleId: id, state: s.status === 'ACCEPTED' ? 'accepted' : 'rejected' })
      continue
    }
    const gone = quoteOf.get(`delete:${id}`)
    const come = quoteOf.get(`insert:${id}`)
    if (!gone && !come) continue
    threads.push({ googleId: id, kind: 'suggestion', ...headOf(s), quote: (gone?.quote ?? '').slice(0, 2000), before: (gone ?? come)!.before, replacement: (come?.quote ?? '').slice(0, 2000), resolved: false, replies: repliesOf(s) })
  }

  const normal = list(obj(tab.namedStyles)?.styles)
    .map(obj)
    .find((s) => s?.namedStyleType === 'NORMAL_TEXT')
  const normalText = obj(normal?.textStyle) ?? {}
  const defaults = { font: (text(obj(normalText.weightedFontFamily)?.fontFamily) ?? GOOGLE_DEFAULTS.font).slice(0, 80), size: num(obj(normalText.fontSize)?.magnitude) ?? GOOGLE_DEFAULTS.size }

  const revision = text(document.revisionId)
  return { doc: { blocks, ...(revision ? { revision: revision.slice(0, 400) } : {}), defaults }, title: text(document.title) ?? '', threads, settled }
}
