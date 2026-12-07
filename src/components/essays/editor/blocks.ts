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
export function insertAfterTr(state: EditorState, blockId: string, blocks: readonly PmNode[]): Transaction | undefined {
  if (blocks.length === 0) return undefined
  const tr = state.tr
  const at = blockPos(state.doc, blockId)
  const last = state.doc.lastChild
  const empty = state.doc.childCount === 1 && last?.type.name === 'paragraph' && last.content.size === 0
  let from: number
  if (at) {
    from = at.pos + at.node.nodeSize
    tr.insert(from, blocks)
  } else if (empty) {
    from = 0
    tr.replaceWith(0, state.doc.content.size, blocks)
  } else {
    from = state.doc.content.size
    tr.insert(from, blocks)
  }
  const size = blocks.reduce((n, b) => n + b.nodeSize, 0)
  // The end of the last block inserted: inside it, before its closing token.
  tr.setSelection(TextSelection.create(tr.doc, from + size - 1))
  return tr.scrollIntoView()
}
