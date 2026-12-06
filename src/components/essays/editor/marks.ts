// What the editor draws over the text without changing it: the `Check` marks,
// the words past the limit, each paragraph's count in the margin, the sentence
// being read aloud, what a search found, and the brief edge on a paragraph
// someone else just changed. All of it is decoration: none of it is in the
// document, so none of it can reach the Google Doc.

import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface TextRange {
  /** Offsets into the clean text. */
  start: number
  end: number
}

export interface Drawn {
  /** `Check` marks, each with its one-line reason. */
  check: (TextRange & { reason: string; kind: string })[]
  /** The clean-text offset the limit is passed at. Absent: not over. */
  overFrom?: number
  /** Show every paragraph's count, not only the hovered one's. */
  countsAlways: boolean
  unit: 'words' | 'characters'
  reading?: TextRange
  /** Document positions, not clean-text offsets: what a search found, and which is current. */
  found: { from: number; to: number }[]
  foundAt?: number
  /** Block ids someone else just changed, and who. */
  incoming: Record<string, string>
}

export const NOTHING_DRAWN: Drawn = { check: [], countsAlways: false, unit: 'words', found: [], incoming: {} }

export const drawnKey = new PluginKey<Drawn>('essayDrawn')

interface Segment {
  /** Where this text node starts in the clean text and in the document. */
  offset: number
  pos: number
  length: number
}

export interface CleanIndex {
  /** The essay's clean text: open insertions left out, open deletions still in, one paragraph a line. */
  text: string
  /** A clean-text offset as a document position. */
  toPos: (offset: number) => number
  /** A document position as a clean-text offset (the nearest one at or after it). */
  toOffset: (pos: number) => number
}

const inserted = (node: PmNode): boolean => node.marks.some((m) => m.type.name === 'suggestion' && m.attrs.kind === 'insert')

/** The clean text of the editor's document, with the way back to positions. The same text `cleanText` gives for the converted document. */
export function cleanIndex(doc: PmNode): CleanIndex {
  const segments: Segment[] = []
  let text = ''
  let first = true
  doc.forEach((block, blockPos) => {
    if (!block.isTextblock) return
    if (!first) text += '\n'
    first = false
    block.forEach((node, inner) => {
      if (!node.isText || !node.text || inserted(node)) return
      segments.push({ offset: text.length, pos: blockPos + 1 + inner, length: node.text.length })
      text += node.text
    })
    // An empty paragraph, or the end of one: a place the offset after its last character maps to.
    segments.push({ offset: text.length, pos: blockPos + 1 + block.content.size, length: 0 })
  })
  const trimmed = text.replace(/\n+$/, '')
  const toPos = (offset: number): number => {
    let best = segments[0]
    for (const s of segments) {
      if (s.offset > offset) break
      best = s
      if (offset < s.offset + s.length) break
    }
    return best ? best.pos + Math.min(Math.max(0, offset - best.offset), best.length) : 1
  }
  const toOffset = (pos: number): number => {
    let last = 0
    for (const s of segments) {
      if (pos < s.pos) return Math.min(last, trimmed.length)
      if (pos <= s.pos + s.length) return Math.min(s.offset + (pos - s.pos), trimmed.length)
      last = s.offset + s.length
    }
    return trimmed.length
  }
  return { text: trimmed, toPos, toOffset }
}

/** Words as the essay counts them: runs of anything but white space. */
export const countWords = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length
/** Characters as an application box counts them: every character, line breaks as one. */
export const countCharacters = (text: string): number => Array.from(text).length
export const countIn = (text: string, unit: 'words' | 'characters'): number => (unit === 'words' ? countWords(text) : countCharacters(text))

/** The clean-text offset where the essay passes its limit, or undefined when it does not. */
export function overOffset(text: string, unit: 'words' | 'characters', max: number | undefined): number | undefined {
  if (!max || max <= 0) return undefined
  if (unit === 'characters') {
    const chars = Array.from(text)
    return chars.length > max ? chars.slice(0, max).join('').length : undefined
  }
  const word = /\S+/g
  let n = 0
  for (let m = word.exec(text); m; m = word.exec(text)) {
    n++
    if (n > max) return m.index
  }
  return undefined
}

function decorations(doc: PmNode, drawn: Drawn): DecorationSet {
  const out: Decoration[] = []
  const index = cleanIndex(doc)
  const range = (r: TextRange, attrs: Record<string, string>) => {
    // A range that crosses paragraphs is drawn paragraph by paragraph: inline decorations skip what is not text.
    const from = index.toPos(r.start)
    const to = index.toPos(r.end)
    if (to > from) out.push(Decoration.inline(from, to, attrs))
  }
  for (const m of drawn.check) range(m, { class: `essay-check essay-check-${m.kind}`, title: m.reason })
  if (drawn.overFrom !== undefined) range({ start: drawn.overFrom, end: index.text.length }, { class: 'essay-over' })
  if (drawn.reading) range(drawn.reading, { class: 'essay-reading' })
  drawn.found.forEach((f, i) => {
    if (f.to > f.from && f.to <= doc.content.size) out.push(Decoration.inline(f.from, f.to, { class: i === drawn.foundAt ? 'essay-found essay-found-current' : 'essay-found' }))
  })
  doc.forEach((block, pos) => {
    if (!block.isTextblock) return
    let clean = ''
    block.forEach((node) => {
      if (node.isText && node.text && !inserted(node)) clean += node.text
    })
    const n = countIn(clean, drawn.unit)
    const attrs: Record<string, string> = {}
    if (n > 0) attrs['data-count'] = String(n)
    if (drawn.countsAlways) attrs['data-count-always'] = 'true'
    const who = drawn.incoming[block.attrs.id as string]
    if (who !== undefined) {
      attrs['data-incoming'] = who
      attrs.class = 'essay-incoming'
    }
    if (Object.keys(attrs).length) out.push(Decoration.node(pos, pos + block.nodeSize, attrs))
  })
  return DecorationSet.create(doc, out)
}

/** Holds what is drawn; set with `tr.setMeta(drawnKey, partial)`. Search results follow the text as it changes. */
export const DrawnMarks = Extension.create({
  name: 'essayDrawn',
  addProseMirrorPlugins() {
    let cache: { doc: PmNode; drawn: Drawn; set: DecorationSet } | undefined
    return [
      new Plugin<Drawn>({
        key: drawnKey,
        state: {
          init: () => NOTHING_DRAWN,
          apply: (tr, value) => {
            const patch = tr.getMeta(drawnKey) as Partial<Drawn> | undefined
            let next = patch ? { ...value, ...patch } : value
            if (tr.docChanged && next.found.length && !patch?.found) next = { ...next, found: next.found.map((f) => ({ from: tr.mapping.map(f.from, 1), to: tr.mapping.map(f.to, -1) })).filter((f) => f.to > f.from) }
            return next
          },
        },
        props: {
          decorations(state) {
            const drawn = drawnKey.getState(state) ?? NOTHING_DRAWN
            if (!cache || cache.doc !== state.doc || cache.drawn !== drawn) cache = { doc: state.doc, drawn, set: decorations(state.doc, drawn) }
            return cache.set
          },
        },
      }),
    ]
  },
})

/** Every place `query` is found in the document's text, case ignored. Positions, in order. */
export function findAll(doc: PmNode, query: string): { from: number; to: number }[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  const out: { from: number; to: number }[] = []
  doc.forEach((block, blockPos) => {
    if (!block.isTextblock) return
    // Positions inside a text block are one per character, so the text's own offsets are positions.
    const text = block.textBetween(0, block.content.size, undefined, '￼').toLowerCase()
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) out.push({ from: blockPos + 1 + at, to: blockPos + 1 + at + needle.length })
  })
  return out
}
