// Finding a paragraph by its block id and putting blocks after it: what the
// plan page's `Dig deeper` needs, kept apart from the hook so the checks can
// run it on an editor state with no browser.

import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { cleanText } from '../../../../shared/essayWorkspace'
import { blockOf } from './convert'

/** The paragraph that holds the start of the selection: its id and clean text. */
export function selectedBlockIn(state: EditorState): { id: string; text: string } | undefined {
  const block = state.selection.$from.parent
  if (block.type.name !== 'paragraph' || !block.attrs.id) return undefined
  return { id: block.attrs.id as string, text: cleanText({ blocks: [blockOf(block)] }) }
}

/** Where the top-level block with this id starts, if it is still there. */
export function blockPos(doc: PmNode, id: string): { pos: number; node: PmNode } | undefined {
  let found: { pos: number; node: PmNode } | undefined
  doc.forEach((node, pos) => {
    if (!found && node.attrs.id === id) found = { pos, node }
  })
  return found
}

/**
 * Puts the blocks right after the paragraph with that id, or at the end of
 * the page when it is gone (an empty page's one empty paragraph is replaced,
 * as `append` does), and places the caret at the end of the last one.
 */
export function insertAfterTr(state: EditorState, blockId: string, blocks: readonly PmNode[], options: { replaceEmpty?: boolean; caret?: number } = {}): Transaction | undefined {
  if (blocks.length === 0) return undefined
  const tr = state.tr
  const at = blockPos(state.doc, blockId)
  const last = state.doc.lastChild
  const empty = state.doc.childCount === 1 && last?.type.name === 'paragraph' && last.content.size === 0
  let from: number
  if (at && options.replaceEmpty && at.node.type.name === 'paragraph' && at.node.content.size === 0) {
    // The `/` menu's paragraph, emptied: the blocks take its place.
    from = at.pos
    tr.replaceWith(at.pos, at.pos + at.node.nodeSize, blocks)
  } else if (at) {
    from = at.pos + at.node.nodeSize
    tr.insert(from, blocks)
  } else if (empty) {
    from = 0
    tr.replaceWith(0, state.doc.content.size, blocks)
  } else {
    from = state.doc.content.size
    tr.insert(from, blocks)
  }
  // The end of the last block inserted (or of the one `caret` names): inside it, before its closing token.
  const upTo = Math.min(Math.max(options.caret ?? blocks.length - 1, 0), blocks.length - 1)
  const size = blocks.slice(0, upTo + 1).reduce((n, b) => n + b.nodeSize, 0)
  tr.setSelection(TextSelection.create(tr.doc, from + size - 1))
  return tr.scrollIntoView()
}

/** `/` typed as the first character of an empty paragraph, with nothing selected: that paragraph's id, for the menu. Anywhere else it is a slash. */
export function slashOpensIn(state: EditorState, from: number, to: number, text: string): string | undefined {
  if (text !== '/' || from !== to) return undefined
  const block = state.doc.resolve(from).parent
  return block.type.name === 'paragraph' && block.content.size === 0 && block.attrs.id ? (block.attrs.id as string) : undefined
}

/** The paragraph a `/` menu was opened in, while its text still starts with `/` and the caret is in it: what was typed after the `/`. */
export function slashQuery(state: EditorState, blockId: string): string | undefined {
  const { selection } = state
  if (!selection.empty || selection.$from.parent.attrs.id !== blockId) return undefined
  const text = selection.$from.parent.textContent
  return text.startsWith('/') && !text.includes('\n') ? text.slice(1) : undefined
}

/** The clean text of the nearest paragraph above this one that has words, a note left out. */
export function wordsAbove(doc: PmNode, blockId: string): string | undefined {
  const above: PmNode[] = []
  let found = false
  doc.forEach((node) => {
    if (found) return
    if (node.attrs.id === blockId) found = true
    else above.push(node)
  })
  for (const node of above.reverse()) {
    if (node.type.name !== 'paragraph' || node.attrs.noteSource) continue
    const text = cleanText({ blocks: [blockOf(node)] }).trim()
    if (text) return text
  }
  return undefined
}
