// What Platinum's editor can hold, and nothing else: paragraphs with the three
// paragraph styles, the text marks of the toolbar, a comment anchor, a
// suggestion, and a locked block for anything in the doc the editor does not
// handle. A list is a property of a paragraph, as it is in a Google Doc.
//
// The editor library (Tiptap's MIT core, on ProseMirror) stops at this folder:
// everything else reads and writes the plain `EssayDoc` of
// shared/essayWorkspace.ts, through convert.ts.

import { Extension, Mark, Node } from '@tiptap/core'
import Bold from '@tiptap/extension-bold'
import Document from '@tiptap/extension-document'
import Italic from '@tiptap/extension-italic'
import Strike from '@tiptap/extension-strike'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ALIGNMENTS, ESSAY_DEFAULTS, ESSAY_FONTS, HIGHLIGHTS, PARAGRAPH_STYLES, SPACE_AFTER_PT } from '../../../../shared/essayWorkspace'
import { safeHref } from './paste'

/** A transaction that came from the doc (a read, a merge) and not from the person's hands. */
export const FROM_DOC = 'essayFromDoc'
/** A transaction the suggesting plugin made itself. */
export const FROM_SUGGESTING = 'essayFromSuggesting'

export const newBlockId = (): string => `b_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback)

/** Google draws line spacing 1 at about 1.15 times the type's size. */
const LINE = 1.15

export const EssayParagraph = Node.create({
  name: 'paragraph',
  priority: 1000,
  group: 'block',
  content: 'inline*',

  addAttributes() {
    const quiet = { rendered: false }
    return {
      // A pasted paragraph never brings an id: the id plugin gives it one.
      id: { default: null, ...quiet, parseHTML: () => null },
      style: { default: 'normal', ...quiet, parseHTML: (el: HTMLElement) => oneOf(PARAGRAPH_STYLES, el.getAttribute('data-style'), 'normal') },
      align: { default: 'left', ...quiet, parseHTML: () => 'left' },
      lineSpacing: { default: ESSAY_DEFAULTS.lineSpacing, ...quiet, parseHTML: () => ESSAY_DEFAULTS.lineSpacing },
      spaceAfter: { default: false, ...quiet, parseHTML: () => false },
      indentFirstLine: { default: 0, ...quiet, parseHTML: () => 0 },
      indentStart: { default: 0, ...quiet, parseHTML: () => 0 },
      list: { default: null, ...quiet, parseHTML: (el: HTMLElement) => (el.getAttribute('data-list') === 'bullet' ? 'bullet' : el.getAttribute('data-list') === 'number' ? 'number' : null) },
      noteSource: { default: null, ...quiet, parseHTML: () => null },
      // `She lit up`: never an HTML attribute, so no paste brings it in, and a new paragraph split off one is not marked.
      lit: { default: false, ...quiet, keepOnSplit: false, parseHTML: () => false },
    }
  },

  parseHTML() {
    return [{ tag: 'p' }]
  },

  renderHTML({ node }) {
    const a = node.attrs
    const style = [
      a.align !== 'left' ? `text-align:${a.align === 'justify' ? 'justify' : a.align}` : '',
      `line-height:${(Number(a.lineSpacing) || ESSAY_DEFAULTS.lineSpacing) * LINE}`,
      a.spaceAfter ? `margin-bottom:${SPACE_AFTER_PT}pt` : '',
      a.indentFirstLine ? `text-indent:${a.indentFirstLine}pt` : '',
      a.indentStart ? `margin-left:${a.indentStart}pt` : '',
    ]
      .filter(Boolean)
      .join(';')
    return [
      'p',
      {
        'data-id': a.id ?? undefined,
        'data-style': a.style !== 'normal' ? a.style : undefined,
        'data-list': a.list ?? undefined,
        'data-note': a.noteSource ?? undefined,
        style,
      },
      0,
    ]
  },

  addKeyboardShortcuts() {
    return {
      // A line break inside a paragraph, as Shift+Enter makes in Google Docs.
      'Shift-Enter': () => this.editor.commands.insertContent('\n'),
    }
  },
})

/** Anything in the doc the editor does not handle. It is shown, never changed, never removed. */
export const LOCKED_TEXT = 'Edit this part in Google Docs'
export const Locked = Node.create({
  name: 'locked',
  group: 'block',
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return { id: { default: null, rendered: false }, what: { default: 'other', rendered: false } }
  },
  // Nothing pasted becomes a locked block.
  parseHTML() {
    return []
  },
  renderHTML({ node }) {
    return ['div', { 'data-locked': node.attrs.what, 'data-id': node.attrs.id ?? undefined, contenteditable: 'false', class: 'essay-locked' }, LOCKED_TEXT]
  },
})

export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return { color: { default: 'yellow', parseHTML: (el: HTMLElement) => oneOf(HIGHLIGHTS, el.getAttribute('data-color'), 'yellow'), renderHTML: (a: { color: string }) => ({ 'data-color': a.color }) } }
  },
  parseHTML() {
    return [{ tag: 'mark[data-color]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', HTMLAttributes, 0]
  },
})

/** A font and a size on some words. Absent: the essay's own. Never taken from a paste. */
export const TextStyle = Mark.create({
  name: 'textStyle',
  addAttributes() {
    return { font: { default: null, rendered: false }, size: { default: null, rendered: false } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ mark }) {
    const font = (ESSAY_FONTS as readonly string[]).includes(mark.attrs.font) ? `font-family:'${mark.attrs.font}',serif` : mark.attrs.font ? `font-family:'${String(mark.attrs.font).replace(/[^A-Za-z0-9 -]/g, '')}'` : ''
    const size = Number(mark.attrs.size) > 0 ? `font-size:${Number(mark.attrs.size)}pt` : ''
    return ['span', { style: [font, size].filter(Boolean).join(';') }, 0]
  },
})

export const Link = Mark.create({
  name: 'link',
  inclusive: false,
  addAttributes() {
    return { href: { default: '', rendered: false } }
  },
  parseHTML() {
    return [
      {
        tag: 'a[href]',
        getAttrs: (el: HTMLElement) => {
          const href = safeHref(el.getAttribute('href'))
          return href ? { href } : false
        },
      },
    ]
  },
  renderHTML({ mark }) {
    return ['a', { href: safeHref(mark.attrs.href) ?? '#', rel: 'noopener noreferrer nofollow', target: '_blank', class: 'essay-link' }, 0]
  },
})

/** A story named in the text of the plan page: a link to it, opened in the peek. */
export const StoryLink = Mark.create({
  name: 'story',
  inclusive: false,
  addAttributes() {
    return { id: { default: '', rendered: false } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ mark }) {
    return ['a', { 'data-story': mark.attrs.id, role: 'link', tabindex: '0', class: 'essay-story-link' }, 0]
  },
})

/** The words a comment is about. One mark holds every comment on those words. */
export const CommentAnchor = Mark.create({
  name: 'comment',
  inclusive: false,
  addAttributes() {
    return { ids: { default: [], rendered: false } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ mark }) {
    return ['span', { 'data-comments': (mark.attrs.ids as string[]).join(' '), class: 'essay-comment' }, 0]
  },
})

/** A suggested insertion or deletion: one held in Platinum, or one read from the doc. */
export const Suggestion = Mark.create({
  name: 'suggestion',
  inclusive: false,
  addAttributes() {
    const quiet = { rendered: false }
    return { id: { default: '', ...quiet }, kind: { default: 'insert', ...quiet }, who: { default: null, ...quiet }, at: { default: null, ...quiet }, held: { default: false, ...quiet } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ mark }) {
    return [mark.attrs.kind === 'delete' ? 'del' : 'ins', { 'data-suggestion': mark.attrs.id, 'data-held': mark.attrs.held ? 'true' : undefined, class: 'essay-suggestion' }, 0]
  },
})

/** Every paragraph and locked block has an id of its own. A split leaves the id with the first half. */
const Ids = Extension.create({
  name: 'essayIds',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('essayIds'),
        appendTransaction: (transactions, _old, state) => {
          if (!transactions.some((t) => t.docChanged)) return null
          const seen = new Set<string>()
          const fix: number[] = []
          state.doc.forEach((node, pos) => {
            const id = node.attrs.id as string | null
            if (!id || seen.has(id)) fix.push(pos)
            else seen.add(id)
          })
          if (fix.length === 0) return null
          const tr = state.tr
          for (const pos of fix) tr.setNodeAttribute(pos, 'id', newBlockId())
          return tr.setMeta('addToHistory', false).setMeta(FROM_SUGGESTING, true)
        },
      }),
    ]
  },
})

const lockedCount = (doc: PmNode): number => {
  let n = 0
  doc.forEach((node) => {
    if (node.type.name === 'locked') n++
  })
  return n
}

/** A person's edit never removes a locked block. Only a read of the doc may. */
const KeepLocked = Extension.create({
  name: 'essayKeepLocked',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('essayKeepLocked'),
        filterTransaction: (tr, state) => !tr.docChanged || tr.getMeta(FROM_DOC) === true || lockedCount(tr.doc) >= lockedCount(state.doc),
      }),
    ]
  },
})

/**
 * In a Google Doc every run says its own font and size, so what a person types
 * must say it too: otherwise the doc would hand back the type it worked out
 * for the new words and the editor would see a change nobody made. Words that
 * arrive with no font or size of their own (typed in an empty paragraph, or
 * pasted) take the essay's own type. Words typed beside others already carry
 * their neighbours' type and are left alone.
 */
const OwnType = Extension.create<{ own: () => { font: string; size: number } | undefined }>({
  name: 'essayOwnType',
  addOptions() {
    return { own: () => undefined }
  },
  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin({
        key: new PluginKey('essayOwnType'),
        appendTransaction: (transactions, old, state) => {
          const own = options.own()
          if (!own || !transactions.some((t) => t.docChanged && !t.getMeta(FROM_DOC) && !t.getMeta('history$'))) return null
          const start = old.doc.content.findDiffStart(state.doc.content)
          const ends = start === null ? null : old.doc.content.findDiffEnd(state.doc.content)
          if (start === null || !ends) return null
          const to = Math.min(state.doc.content.size, Math.max(ends.b, start))
          const type = state.schema.marks.textStyle
          const tr = state.tr
          state.doc.nodesBetween(Math.min(start, to), to, (node, pos) => {
            if (!node.isText || type.isInSet(node.marks)) return
            tr.addMark(Math.max(pos, start), Math.min(pos + node.nodeSize, to), type.create({ font: own.font, size: own.size }))
          })
          return tr.docChanged ? tr.setMeta(FROM_SUGGESTING, true) : null
        },
      }),
    ]
  },
})

/** Draws `She lit up` on a counselor's plan page: a class on each marked paragraph, never part of the document. */
const LitLines = Extension.create<{ draw: () => boolean }>({
  name: 'essayLitLines',
  addOptions() {
    return { draw: () => false }
  },
  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin({
        key: new PluginKey('essayLitLines'),
        props: {
          decorations: (state) => {
            if (!options.draw()) return null
            const marks: Decoration[] = []
            state.doc.forEach((node, pos) => {
              if (node.type.name === 'paragraph' && node.attrs.lit) marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'essay-lit' }))
            })
            return marks.length ? DecorationSet.create(state.doc, marks) : null
          },
        },
      }),
    ]
  },
})

/** `Threads in this page`: the paragraphs of the pressed thread, tinted. A view decoration only: never in the document, never saved, and gone with any edit. */
export const threadTintKey = new PluginKey<ReadonlySet<string>>('essayThreadTint')
export const threadTintPlugin = () =>
  new Plugin<ReadonlySet<string>>({
    key: threadTintKey,
    state: {
      init: () => new Set<string>(),
      apply: (tr, had) => {
        const set = tr.getMeta(threadTintKey) as ReadonlySet<string> | undefined
        if (set) return set
        return tr.docChanged && had.size ? new Set<string>() : had
      },
    },
    props: {
      decorations: (state) => {
        const ids = threadTintKey.getState(state)
        if (!ids?.size) return null
        const marks: Decoration[] = []
        state.doc.forEach((node, pos) => {
          if (node.type.name === 'paragraph' && ids.has(node.attrs.id as string)) marks.push(Decoration.node(pos, pos + node.nodeSize, { class: 'essay-thread' }))
        })
        return DecorationSet.create(state.doc, marks)
      },
    },
  })
const ThreadTint = Extension.create({
  name: 'essayThreadTint',
  addProseMirrorPlugins() {
    return [threadTintPlugin()]
  },
})

/**
 * Where a note's caption is drawn: over the first note of a run, a run being
 * notes one after another with the same source. A view decoration
 * (`data-note-head`), never part of the document.
 */
export function noteHeads(doc: PmNode): number[] {
  const heads: number[] = []
  let before: PmNode | null = null
  doc.forEach((node, pos) => {
    const from = node.type.name === 'paragraph' ? (node.attrs.noteSource as string | null) : null
    const prior = before && before.type.name === 'paragraph' ? (before.attrs.noteSource as string | null) : null
    if (from && from !== prior) heads.push(pos)
    before = node
  })
  return heads
}
export const noteHeadsPlugin = () =>
  new Plugin({
    key: new PluginKey('essayNoteHeads'),
    props: {
      decorations: (state) => {
        const heads = noteHeads(state.doc)
        if (!heads.length) return null
        return DecorationSet.create(
          state.doc,
          heads.map((pos) => Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { 'data-note-head': '' })),
        )
      },
    },
  })
const NoteHeads = Extension.create({
  name: 'essayNoteHeads',
  addProseMirrorPlugins() {
    return [noteHeadsPlugin()]
  },
})

export interface SchemaOptions {
  placeholder?: string
  /** The type unmarked new words take, read on every change. Undefined: they stay unmarked (an essay kept in Platinum). */
  own?: () => { font: string; size: number } | undefined
  /** Draw the counselor's `She lit up` marks (a counselor's plan page only). */
  lit?: () => boolean
}

/** The pieces every one of Platinum's editors is made of. */
export function essayExtensions(options: SchemaOptions = {}) {
  return [
    Document,
    EssayParagraph,
    Locked,
    Text,
    Bold,
    Italic,
    Underline,
    Strike.extend({
      addKeyboardShortcuts() {
        return { 'Mod-Shift-x': () => this.editor.commands.toggleStrike() }
      },
    }),
    Highlight,
    TextStyle,
    Link,
    StoryLink,
    CommentAnchor,
    Suggestion,
    UndoRedo.configure({ depth: 200, newGroupDelay: 500 }),
    Ids,
    KeepLocked,
    ...(options.own ? [OwnType.configure({ own: options.own })] : []),
    ...(options.lit ? [LitLines.configure({ draw: options.lit })] : []),
    ThreadTint,
    NoteHeads,
    ...(options.placeholder ? [Placeholder.configure({ placeholder: options.placeholder, showOnlyWhenEditable: false })] : []),
  ]
}

export { ALIGNMENTS }
