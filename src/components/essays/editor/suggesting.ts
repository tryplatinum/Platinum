// Suggesting. In this mode typing does not change the essay: added words
// become an insertion mark and removed words keep their place under a
// deletion mark. Every mark made here is `held`: it is Platinum's own until it
// is written to the doc as a real Google suggestion (a counselor's when they
// send a review, a student's a few seconds later through their own connection).
//
// How it works: the person's transaction is let through, then answered by one
// more that turns it into marks. When the change only added words, or only
// removed words that were the person's own held insertion, the added range is
// simply marked. When it removed words of the essay, the change is undone and
// redone as marks. A suggestion is made of words: it never splits or joins
// paragraphs and never changes a style, so those are undone and nothing else
// happens.

import { Extension } from '@tiptap/core'
import type { Mark, MarkType, Node as PmNode, Schema } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { FROM_DOC, FROM_SUGGESTING } from './schema'

export type EditorMode = 'editing' | 'suggesting'

export interface SuggestingOptions {
  /** Read on every change, so the mode can change without rebuilding the editor. */
  mode: () => EditorMode
  /** The signed-in person's display name, kept on the mark. */
  who: () => string | undefined
  now: () => string
  newId: () => string
}

export const suggestingKey = new PluginKey('essaySuggesting')

const markOf = (node: PmNode | null | undefined, type: MarkType): Mark | undefined => node?.marks.find((m) => m.type === type)
const isMine = (mark: Mark | undefined, kind?: 'insert' | 'delete'): boolean => !!mark && mark.attrs.held === true && (!kind || mark.attrs.kind === kind)

/** True when every character in [from, to) is the person's own held insertion (or the range is empty) and it stays inside one paragraph. */
function onlyMyInsertions(doc: PmNode, from: number, to: number, type: MarkType): boolean {
  if (from === to) return true
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  if (!$from.sameParent($to) || !$from.parent.isTextblock) return false
  let ok = true
  doc.nodesBetween(from, to, (node) => {
    if (node.isText && !isMine(markOf(node, type), 'insert')) ok = false
  })
  return ok
}

/** The id to give new marks at `pos`: the held suggestion it touches, so a replacement is one suggestion and typing on is the same one. */
function idAt(doc: PmNode, pos: number, type: MarkType, newId: () => string): string {
  const $pos = doc.resolve(pos)
  for (const node of [$pos.nodeBefore, $pos.nodeAfter]) {
    const mark = markOf(node, type)
    if (isMine(mark)) return mark!.attrs.id
  }
  return newId()
}

function inlineSlice(step: ReplaceStep): boolean {
  let inline = true
  step.slice.content.forEach((node) => {
    if (!node.isInline) inline = false
  })
  return inline && step.slice.openStart === 0 && step.slice.openEnd === 0
}

/** Marks the words in [from, to) as a held deletion; the person's own held insertions there are really removed. Returns the transaction's mapping applied. */
function strike(tr: Transaction, from: number, to: number, type: MarkType, attrs: Record<string, unknown>): void {
  const mine: { from: number; to: number }[] = []
  const theirs: { from: number; to: number }[] = []
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return
    const start = Math.max(from, pos)
    const end = Math.min(to, pos + node.nodeSize)
    const mark = markOf(node, type)
    if (isMine(mark, 'insert')) mine.push({ from: start, to: end })
    // Words already under a suggestion (someone's insertion in the doc, or a deletion) are left as they are.
    else if (!mark) theirs.push({ from: start, to: end })
  })
  for (const r of theirs) tr.addMark(r.from, r.to, type.create(attrs))
  for (const r of mine.reverse()) tr.delete(r.from, r.to)
}

function answer(tr: Transaction, old: EditorState, state: EditorState, schema: Schema, options: SuggestingOptions): Transaction | null {
  const type = schema.marks.suggestion
  const steps = tr.steps
  const stamp = (id: string, kind: 'insert' | 'delete') => ({ id, kind, who: options.who() ?? null, at: options.now(), held: true })

  // One step that only adds words, or swaps the person's own held insertion for other words: mark what was added.
  if (steps.length === 1 && steps[0] instanceof ReplaceStep) {
    const step = steps[0]
    if (inlineSlice(step) && onlyMyInsertions(old.doc, step.from, step.to, type)) {
      if (step.slice.size === 0) return null
      const out = state.tr
      const id = idAt(old.doc, step.from === step.to ? step.from : step.to, type, options.newId)
      out.addMark(step.from, step.from + step.slice.size, type.create(stamp(id, 'insert')))
      return out.setMeta(FROM_SUGGESTING, true)
    }
  }

  // Anything else is undone, then redone as marks where it was a change of words.
  const out = state.tr
  for (let i = steps.length - 1; i >= 0; i--) out.step(steps[i].invert(tr.docs[i]))
  out.setMeta(FROM_SUGGESTING, true)
  const words = steps.length === 1 && steps[0] instanceof ReplaceStep ? (steps[0] as ReplaceStep) : undefined
  if (!words) return out.setSelection(Selection.fromJSON(out.doc, old.selection.toJSON()))

  // `out.doc` is the old doc again, so the step's own positions are true in it.
  const { from, to } = words
  const text = words.slice.content.textBetween(0, words.slice.content.size, ' ')
  const before = out.steps.length
  const id = idAt(out.doc, from, type, options.newId)
  if (to > from) strike(out, from, to, type, stamp(id, 'delete'))
  const after = out.mapping.slice(before)
  const end = after.map(to, -1)
  if (text) {
    const $end = out.doc.resolve(end)
    if ($end.parent.isTextblock) {
      const carried = $end.marks().filter((m) => m.type !== type && m.type.name !== 'comment')
      out.insert(end, schema.text(text, [...carried, type.create(stamp(id, 'insert'))]))
      return out.setSelection(TextSelection.create(out.doc, end + text.length))
    }
    return out
  }
  // Words removed: the caret goes to the side the key came from.
  const backward = old.selection.empty ? old.selection.head >= to : true
  const caret = backward ? after.map(from, -1) : end
  const $caret = out.doc.resolve(Math.min(caret, out.doc.content.size))
  return out.setSelection(TextSelection.near($caret, backward ? -1 : 1))
}

export const Suggesting = Extension.create<SuggestingOptions>({
  name: 'essaySuggesting',
  addOptions() {
    return { mode: () => 'editing', who: () => undefined, now: () => new Date().toISOString(), newId: () => `held_${Math.random().toString(36).slice(2, 12)}` }
  },
  addProseMirrorPlugins() {
    const options = this.options
    const schema = this.editor.schema
    return [
      new Plugin({
        key: suggestingKey,
        appendTransaction: (transactions, old, state) => {
          if (options.mode() !== 'suggesting') return null
          const typed = transactions.filter((t) => t.docChanged && !t.getMeta(FROM_DOC) && !t.getMeta(FROM_SUGGESTING) && !t.getMeta('history$') && !t.getMeta('appendedTransaction'))
          // More than one change of the person's at once cannot be told apart safely: only the last is answered.
          if (typed.length !== 1 || transactions.at(-1) !== typed[0]) return null
          return answer(typed[0], old, state, schema, options)
        },
      }),
    ]
  },
})

// ── What is held, read back out of the document ──────────────────────────────

export interface HeldSuggestion {
  id: string
  /** The words it would remove. Empty: a plain insertion. */
  quote: string
  /** The words it would put there. Empty: a plain removal. */
  replacement: string
  /** Up to 40 characters before it, in the same paragraph, to find the place again. */
  before: string
  /** After the place, for an insertion with no quote. */
  after: string
  blockId: string
}

/** Every held suggestion in the editor's document, in order: one per id. */
export function heldSuggestions(doc: PmNode): HeldSuggestion[] {
  const out = new Map<string, HeldSuggestion>()
  doc.forEach((block) => {
    if (!block.isTextblock) return
    let clean = ''
    const seen: HeldSuggestion[] = []
    block.forEach((node) => {
      if (!node.isText || !node.text) return
      const mark = node.marks.find((m) => m.type.name === 'suggestion')
      if (mark && isMine(mark)) {
        let item = out.get(mark.attrs.id)
        if (!item) {
          item = { id: mark.attrs.id, quote: '', replacement: '', before: clean.slice(-40), after: '', blockId: block.attrs.id }
          out.set(item.id, item)
          seen.push(item)
        }
        if (mark.attrs.kind === 'delete') item.quote += node.text
        else item.replacement += node.text
        if (mark.attrs.kind === 'delete') clean += node.text
        return
      }
      // What follows, for the suggestions that have just ended.
      for (const item of seen) if (item.after.length < 40) item.after = (item.after + node.text).slice(0, 40)
      if (!mark || mark.attrs.kind === 'delete') clean += node.text
    })
  })
  return [...out.values()]
}

/** Takes one held suggestion (or all) off the document: its added words go and its struck words are plain again. */
export function dropHeld(state: EditorState, ids?: readonly string[]): Transaction | null {
  const type = state.schema.marks.suggestion
  const gone: { from: number; to: number }[] = []
  const tr = state.tr
  state.doc.descendants((node, pos) => {
    if (!node.isText) return
    const mark = markOf(node, type)
    if (!isMine(mark) || (ids && !ids.includes(mark!.attrs.id))) return
    if (mark!.attrs.kind === 'insert') gone.push({ from: pos, to: pos + node.nodeSize })
    else tr.removeMark(pos, pos + node.nodeSize, type)
  })
  for (const r of gone.reverse()) tr.delete(r.from, r.to)
  return tr.docChanged ? tr.setMeta(FROM_SUGGESTING, true) : null
}
