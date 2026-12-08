// The edge between the editor library and the rest of Platinum: its document
// to and from the plain `EssayDoc`. Nothing outside this folder sees a
// ProseMirror node.
//
// A line break inside a paragraph is U+000B in a Google Doc and "\n" in the
// editor's text; a story named on the plan page is a run whose link reads
// `story:<id>`.

import type { JSONContent } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { ESSAY_DEFAULTS, sameMarks, type Block, type EssayDoc, type ParagraphBlock, type Run } from '../../../../shared/essayWorkspace'

const STORY = 'story:'
const SOFT_BREAK = '\u000b'

function marksOf(run: Run): JSONContent['marks'] {
  const marks: NonNullable<JSONContent['marks']> = []
  if (run.bold) marks.push({ type: 'bold' })
  if (run.italic) marks.push({ type: 'italic' })
  if (run.underline) marks.push({ type: 'underline' })
  if (run.strike) marks.push({ type: 'strike' })
  if (run.highlight) marks.push({ type: 'highlight', attrs: { color: run.highlight } })
  if (run.font || run.size) marks.push({ type: 'textStyle', attrs: { font: run.font ?? null, size: run.size ?? null } })
  if (run.link?.startsWith(STORY)) marks.push({ type: 'story', attrs: { id: run.link.slice(STORY.length) } })
  else if (run.link) marks.push({ type: 'link', attrs: { href: run.link } })
  if (run.comments?.length) marks.push({ type: 'comment', attrs: { ids: [...run.comments] } })
  if (run.suggestion) marks.push({ type: 'suggestion', attrs: { id: run.suggestion.id, kind: run.suggestion.kind, who: run.suggestion.who ?? null, at: run.suggestion.at ?? null, held: run.suggestion.held ?? false } })
  return marks.length ? marks : undefined
}

/** An `EssayDoc` as the editor's content. An empty document is one empty paragraph: the editor always has somewhere to type. */
export function toEditor(doc: EssayDoc, newId: () => string): JSONContent {
  const content: JSONContent[] = doc.blocks.map((b) => {
    if (b.type === 'locked') return { type: 'locked', attrs: { id: b.id, what: b.what } }
    const inline: JSONContent[] = []
    for (const r of b.runs) {
      if (!r.text) continue
      inline.push({ type: 'text', text: r.text.replaceAll(SOFT_BREAK, '\n'), marks: marksOf(r) })
    }
    return {
      type: 'paragraph',
      attrs: { id: b.id, style: b.style, align: b.align, lineSpacing: b.lineSpacing, spaceAfter: b.spaceAfter, indentFirstLine: b.indentFirstLine, indentStart: b.indentStart, list: b.list ?? null, noteSource: b.noteSource ?? null, lit: b.lit === true },
      content: inline.length ? inline : undefined,
    }
  })
  if (content.length === 0) content.push({ type: 'paragraph', attrs: { id: newId(), lineSpacing: ESSAY_DEFAULTS.lineSpacing } })
  return { type: 'doc', content }
}

function runOf(node: PmNode): Run {
  const run: Run = { text: (node.text ?? '').replaceAll('\n', SOFT_BREAK) }
  for (const mark of node.marks) {
    const a = mark.attrs
    switch (mark.type.name) {
      case 'bold':
        run.bold = true
        break
      case 'italic':
        run.italic = true
        break
      case 'underline':
        run.underline = true
        break
      case 'strike':
        run.strike = true
        break
      case 'highlight':
        run.highlight = a.color
        break
      case 'textStyle':
        if (a.font) run.font = a.font
        if (a.size) run.size = a.size
        break
      case 'link':
        if (a.href) run.link = a.href
        break
      case 'story':
        if (a.id) run.link = `${STORY}${a.id}`
        break
      case 'comment':
        if ((a.ids as string[]).length) run.comments = [...(a.ids as string[])]
        break
      case 'suggestion':
        run.suggestion = { id: a.id, kind: a.kind, ...(a.who ? { who: a.who } : {}), ...(a.at ? { at: a.at } : {}), ...(a.held ? { held: true } : {}) }
        break
    }
  }
  return run
}

/** One paragraph of the editor as a block. Runs that differ only in text are joined. */
export function blockOf(node: PmNode): Block {
  const a = node.attrs
  if (node.type.name === 'locked') return { type: 'locked', id: a.id, what: a.what }
  const runs: Run[] = []
  node.forEach((child) => {
    if (!child.isText || !child.text) return
    const run = runOf(child)
    const last = runs.at(-1)
    if (last && sameMarks(last, run)) last.text += run.text
    else runs.push(run)
  })
  const block: ParagraphBlock = {
    type: 'paragraph',
    id: a.id,
    style: a.style,
    align: a.align,
    lineSpacing: a.lineSpacing,
    spaceAfter: Boolean(a.spaceAfter),
    indentFirstLine: a.indentFirstLine ?? 0,
    indentStart: a.indentStart ?? 0,
    runs,
  }
  if (a.list) block.list = a.list
  if (a.noteSource) block.noteSource = a.noteSource
  if (a.lit) block.lit = true
  return block
}

/** The editor's document as an `EssayDoc`. It carries no `at` and no revision: those belong to a read. */
export function fromEditor(doc: PmNode): EssayDoc {
  const blocks: Block[] = []
  doc.forEach((node) => blocks.push(blockOf(node)))
  return { blocks }
}

/** A story named in the text: the run's link. */
export const storyLink = (id: string): string => `${STORY}${id}`
export const storyOfLink = (link: string | undefined): string | undefined => (link?.startsWith(STORY) ? link.slice(STORY.length) : undefined)
