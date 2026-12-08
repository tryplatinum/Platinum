// Platinum's editor, as one hook: the editor itself, what it shows to the
// controls around it (`EditorNow`) and what they may ask of it
// (`EditorHandle`). An essay, a story's text and the plan page all use it; the
// toolbar, the selection bar and the cards hold no editor state of their own.
//
// The hook knows nothing about where the essay is kept. It is given a
// document and tells its caller when the person changed it (`onChange`); a
// read of the Google Doc comes back in through `handle.setDoc`, which is not
// the person's typing and so makes no undo step and no `onChange`.

import { Extension, type Editor } from '@tiptap/core'
import type { Mark, MarkType, Node as PmNode } from '@tiptap/pm/model'
import { Slice, Fragment } from '@tiptap/pm/model'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { useEditor } from '@tiptap/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ESSAY_DEFAULTS, INDENT_STEP_PT, type EssayDoc, type EssayLimit } from '../../../../shared/essayWorkspace'
import { checkCounts, essayCheck, sentences, type CheckCounts } from '../../../lib/essayCheck'
import { blockPos, insertAfterTr, selectedBlockIn, slashOpensIn, slashQuery, wordsAbove } from './blocks'
import { blockOf, fromEditor, toEditor } from './convert'
import { DrawnMarks, cleanIndex, countCharacters, countIn, countWords, drawnKey, findAll, overOffset, type Drawn } from './marks'
import { cleanPastedHtml, safeHref } from './paste'
import { FROM_DOC, essayExtensions, newBlockId, threadTintKey } from './schema'
import { Suggesting, dropHeld, type EditorMode } from './suggesting'
import type { Box, EditorHandle, EditorNow, HighlightColor, ListKind, ParagraphStyle, ToolbarGroups, Zoom } from './types'

export interface EssayEditorOptions {
  /** The document the editor opens on. A later one comes in through `handle.setDoc`. */
  doc: EssayDoc
  /** `essay`: the doc's own font and size, every control. `page`: a story or the plan page. */
  groups: ToolbarGroups
  editable: boolean
  /** The mode it opens in: a counselor in a student's essay opens in Suggesting. */
  mode?: EditorMode
  limit?: EssayLimit
  /** The signed-in person's display name, kept on a suggestion. */
  who?: string
  placeholder?: string
  /** The essay is a Google Doc: every run says its own font and size, and new words take the essay's own. */
  explicitType?: boolean
  /** The person changed the document. Never called for a read of the doc. */
  onChange?: (doc: EssayDoc) => void
  /** The paragraph the caret is in: a merge never replaces it under the caret. */
  onCaret?: (blockId: string | undefined) => void
  /** A story named in the text was pressed. */
  onStory?: (id: string) => void
  /** Cmd+K, Cmd+Alt+M and Cmd+F: the controls around the editor open their own boxes. */
  onLinkKey?: () => void
  onCommentKey?: () => void
  onFindKey?: () => void
  /** `@` was typed on the plan page: the caller offers the student's stories. */
  onAt?: (at: Box) => void
  /** A counselor's plan page: draw the `She lit up` marks. */
  drawLit?: boolean
  /** A counselor's plan page: `/` typed as the first character of an empty paragraph opens a menu there. Called with where and what was typed after the `/`, and with nothing when it closes. */
  onSlash?: (open: { at: Box; query: string } | undefined) => void
  /** While that menu is open: an arrow key or Enter, for the menu. True when the menu used it; otherwise the editor does. */
  onSlashKey?: (key: 'ArrowDown' | 'ArrowUp' | 'Enter') => boolean
}

const FIT = 680 / 624
/** The scale of the page for a zoom: `Fit` makes Google's 6.5 inch text width fill the 680px column. */
export const zoomScale = (zoom: Zoom): number => (zoom === 'fit' ? FIT : zoom / 100)

const NO_LIMIT: EssayLimit = { unit: 'words' }

const paragraphsIn = (state: EditorState): { node: PmNode; pos: number }[] => {
  const out: { node: PmNode; pos: number }[] = []
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type.name === 'paragraph') out.push({ node, pos })
    return false
  })
  return out
}

/** One value when every paragraph agrees, undefined when they differ. */
const shared = <T,>(values: T[]): T | undefined => (values.length > 0 && values.every((v) => v === values[0]) ? values[0] : undefined)

function boxOf(editor: Editor, from: number, to: number): Box | undefined {
  try {
    const a = editor.view.coordsAtPos(from)
    const b = editor.view.coordsAtPos(to, -1)
    return { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) }
  } catch {
    return undefined
  }
}

interface Card {
  kind: 'comment' | 'suggestion'
  ids: string[]
  from: number
  to: number
}

/** The comment or suggestion at a position: a suggestion first, since its card settles the words themselves. */
function cardAt(state: EditorState, pos: number): Card | undefined {
  const $pos = state.doc.resolve(Math.min(Math.max(pos, 0), state.doc.content.size))
  for (const node of [$pos.nodeAfter, $pos.nodeBefore]) {
    if (!node?.isText) continue
    const suggestion = node.marks.find((m) => m.type.name === 'suggestion')
    const comment = node.marks.find((m) => m.type.name === 'comment')
    const mark = suggestion ?? comment
    if (!mark) continue
    const [from, to] = extent(state.doc, pos, mark)
    return suggestion ? { kind: 'suggestion', ids: [suggestion.attrs.id as string], from, to } : { kind: 'comment', ids: [...(comment!.attrs.ids as string[])], from, to }
  }
  return undefined
}

/** How far the same mark runs on both sides of a position, inside its paragraph. */
function extent(doc: PmNode, pos: number, mark: Mark): [number, number] {
  const $pos = doc.resolve(pos)
  const start = $pos.start()
  let from = pos
  let to = pos
  $pos.parent.forEach((node, offset) => {
    const a = start + offset
    const b = a + node.nodeSize
    if (!node.isText || !mark.isInSet(node.marks)) return
    if (b >= from && a <= to) {
      from = Math.min(from, a)
      to = Math.max(to, b)
    }
  })
  return [from, to]
}

/** Where a comment or a suggestion with this id sits, if it is in the text. */
function findMark(doc: PmNode, kind: 'comment' | 'suggestion', id: string): { from: number; to: number } | undefined {
  let from: number | undefined
  let to = 0
  doc.descendants((node, pos) => {
    if (!node.isText) return
    const mark = node.marks.find((m) => m.type.name === kind)
    const has = kind === 'comment' ? (mark?.attrs.ids as string[] | undefined)?.includes(id) : mark?.attrs.id === id
    if (!has) return
    from ??= pos
    to = pos + node.nodeSize
  })
  return from === undefined ? undefined : { from, to }
}

function read(editor: Editor, extra: { mode: EditorMode; limit: EssayLimit; check: CheckCounts | undefined; card: Card | undefined; reading: EditorNow['reading']; zoom: Zoom }): EditorNow {
  const { state } = editor
  const { from, to, empty, $from } = state.selection
  const blocks = paragraphsIn(state).map((p) => p.node.attrs)
  const marks: readonly Mark[] = empty ? (state.storedMarks ?? $from.marks()) : []
  const fonts: (string | undefined)[] = []
  const sizes: (number | undefined)[] = []
  const highlights: (string | undefined)[] = []
  const links: (string | undefined)[] = []
  const collect = (set: readonly Mark[]) => {
    const style = set.find((m) => m.type.name === 'textStyle')
    fonts.push((style?.attrs.font as string | null) ?? undefined)
    sizes.push((style?.attrs.size as number | null) ?? undefined)
    highlights.push(set.find((m) => m.type.name === 'highlight')?.attrs.color as string | undefined)
    links.push(set.find((m) => m.type.name === 'link')?.attrs.href as string | undefined)
  }
  if (empty) collect(marks)
  else
    state.doc.nodesBetween(from, to, (node) => {
      if (node.isText) collect(node.marks)
    })
  const index = cleanIndex(state.doc)
  const unit = extra.limit.unit
  const selectedText = empty ? '' : index.text.slice(index.toOffset(from), index.toOffset(to))
  const drawn = drawnKey.getState(state)
  const editable = editor.isEditable
  const card = extra.card
  const cardBox = card ? boxOf(editor, card.from, card.to) : undefined
  return {
    mode: extra.mode,
    editable,
    canFormat: editable && extra.mode === 'editing',
    canUndo: editable && editor.can().undo(),
    canRedo: editable && editor.can().redo(),
    style: shared(blocks.map((a) => a.style as ParagraphStyle)),
    align: shared(blocks.map((a) => a.align as EditorNow['align'])),
    lineSpacing: shared(blocks.map((a) => a.lineSpacing as number)),
    spaceAfter: blocks.length > 0 && blocks.every((a) => a.spaceAfter === true),
    list: shared(blocks.map((a) => (a.list as ListKind | null) ?? undefined)),
    lit: blocks.length > 0 && blocks.every((a) => a.lit === true),
    font: shared(fonts),
    size: shared(sizes),
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    strike: editor.isActive('strike'),
    highlight: shared(highlights) as HighlightColor | undefined,
    link: shared(links),
    count: countIn(index.text, unit),
    words: countWords(index.text),
    characters: countCharacters(index.text),
    selected: selectedText.trim() ? countIn(selectedText, unit) : undefined,
    limit: extra.limit,
    check: extra.check,
    selection: empty ? undefined : boxOf(editor, from, to),
    open: card && cardBox ? { kind: card.kind, ids: card.ids, box: cardBox } : undefined,
    found: drawn && drawn.found.length ? { total: drawn.found.length, at: drawn.foundAt ?? 0 } : undefined,
    reading: extra.reading,
    zoom: extra.zoom,
  }
}

const EMPTY_NOW: EditorNow = { mode: 'editing', editable: false, canFormat: false, canUndo: false, canRedo: false, spaceAfter: false, bold: false, italic: false, underline: false, strike: false, count: 0, words: 0, characters: 0, limit: NO_LIMIT, reading: 'off', zoom: 'fit' }

export function useEssayEditor(options: EssayEditorOptions): { editor: Editor | null; now: EditorNow; handle: EditorHandle } {
  // Read through refs, so the editor is made once and still sees the latest of each.
  const opts = useRef(options)
  opts.current = options
  const [mode, setModeState] = useState<EditorMode>(options.mode ?? 'editing')
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [checkOn, setCheckOn] = useState(false)
  const checkRef = useRef(checkOn)
  checkRef.current = checkOn
  const [reading, setReading] = useState<EditorNow['reading']>('off')
  const readingRef = useRef(reading)
  readingRef.current = reading
  const card = useRef<Card | undefined>(undefined)
  const counts = useRef<CheckCounts | undefined>(undefined)
  const [now, setNow] = useState<EditorNow>(EMPTY_NOW)
  const limit = options.limit ?? NO_LIMIT
  const limitKey = `${limit.unit}:${limit.max ?? ''}`
  const handleRef = useRef<EditorHandle | undefined>(undefined)
  /** The paragraph the `/` menu was opened in, while it is open. */
  const slash = useRef<string | undefined>(undefined)
  const closeSlash = () => {
    if (slash.current === undefined) return
    slash.current = undefined
    opts.current.onSlash?.(undefined)
  }

  const extensions = useMemo(
    () => [
      ...essayExtensions({ placeholder: options.placeholder, own: () => (opts.current.explicitType ? { font: ESSAY_DEFAULTS.font, size: ESSAY_DEFAULTS.size } : undefined), lit: () => opts.current.drawLit === true }),
      Suggesting.configure({ mode: () => modeRef.current, who: () => opts.current.who }),
      DrawnMarks,
      Extension.create({
        name: 'essayKeys',
        addKeyboardShortcuts() {
          const formatting = () => modeRef.current === 'editing'
          return {
            'Mod-k': () => (opts.current.onLinkKey?.(), true),
            'Mod-Alt-m': () => (opts.current.onCommentKey?.(), true),
            'Mod-f': () => (opts.current.onFindKey ? (opts.current.onFindKey(), true) : false),
            'Mod-Shift-7': () => (handleRef.current?.toggleList('number'), true),
            'Mod-Shift-8': () => (handleRef.current?.toggleList('bullet'), true),
            'Mod-Shift-\\': () => (handleRef.current?.clearFormatting(), true),
            // Tab at the start of a paragraph indents its first line; in a list it moves the item in.
            Tab: ({ editor }) => {
              if (!formatting()) return true
              const { $from, empty } = editor.state.selection
              const block = $from.parent
              if (block.type.name !== 'paragraph') return true
              if (block.attrs.list) return (handleRef.current?.indent(1), true)
              if (empty && $from.parentOffset === 0) return editor.commands.command(({ tr }) => (tr.setNodeAttribute($from.before(), 'indentFirstLine', INDENT_STEP_PT), true))
              return editor.commands.insertContent('\t')
            },
            'Shift-Tab': ({ editor }) => {
              if (!formatting()) return true
              const { $from } = editor.state.selection
              const block = $from.parent
              if (block.type.name === 'paragraph' && !block.attrs.list && block.attrs.indentFirstLine > 0 && block.attrs.indentStart === 0) return editor.commands.command(({ tr }) => (tr.setNodeAttribute($from.before(), 'indentFirstLine', 0), true))
              return (handleRef.current?.indent(-1), true)
            },
            // Enter on an empty list item ends the list; after a title or a heading the next paragraph is normal text.
            Enter: ({ editor }) => {
              if (!formatting()) return false
              const { $from, empty } = editor.state.selection
              const block = $from.parent
              if (!empty || block.type.name !== 'paragraph') return false
              if (block.attrs.list && block.content.size === 0) return editor.commands.command(({ tr }) => (tr.setNodeAttribute($from.before(), 'list', null), true))
              if (block.attrs.style !== 'normal' && $from.parentOffset === block.content.size)
                return editor
                  .chain()
                  .splitBlock()
                  .command(({ tr }) => (tr.setNodeAttribute(tr.selection.$from.before(), 'style', 'normal'), true))
                  .run()
              return false
            },
            // Backspace at the start of a list item or an indented paragraph takes that off first.
            Backspace: ({ editor }) => {
              if (!formatting()) return false
              const { $from, empty } = editor.state.selection
              const block = $from.parent
              if (!empty || $from.parentOffset !== 0 || block.type.name !== 'paragraph') return false
              const off = block.attrs.list ? 'list' : block.attrs.indentFirstLine > 0 ? 'indentFirstLine' : block.attrs.indentStart > 0 ? 'indentStart' : undefined
              if (!off) return false
              return editor.commands.command(({ tr }) => (tr.setNodeAttribute($from.before(), off, off === 'list' ? null : 0), true))
            },
          }
        },
      }),
    ],
    // The editor is made once for a page; a different placeholder means a different page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const editor = useEditor({
    extensions,
    content: toEditor(options.doc, newBlockId),
    editable: options.editable,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: 'essay-text', spellcheck: 'true', role: 'textbox', 'aria-multiline': 'true' },
      transformPastedHTML: (html) => cleanPastedHtml(html),
      // A suggestion is made of words: in Suggesting a paste comes in as words in the paragraph it lands in.
      transformPasted: (slice, view) => {
        if (modeRef.current !== 'suggesting') return slice
        const text = slice.content.textBetween(0, slice.content.size, ' ')
        return text ? new Slice(Fragment.from(view.state.schema.text(text)), 0, 0) : Slice.empty
      },
      handleClick: (view, pos, event) => {
        const target = event.target as HTMLElement | null
        const story = target?.closest<HTMLElement>('[data-story]')?.dataset.story
        if (story) {
          opts.current.onStory?.(story)
          return true
        }
        // A link in the text opens with Cmd or Ctrl held; a plain click puts the caret in it.
        const link = target?.closest<HTMLAnchorElement>('a.essay-link')
        if (link) {
          event.preventDefault()
          const href = safeHref(link.getAttribute('href'))
          if (href && (event.metaKey || event.ctrlKey)) window.open(href, '_blank', 'noopener,noreferrer')
        }
        void view
        void pos
        return false
      },
      handleKeyDown: (_view, event) => {
        if (slash.current !== undefined) {
          if (event.key === 'Escape') {
            closeSlash()
            return true
          }
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter') && opts.current.onSlashKey?.(event.key)) return true
        }
        if (event.key === ' ' && readingRef.current !== 'off') {
          handleRef.current?.readAloud()
          return true
        }
        if (event.key === 'Escape' && card.current) {
          handleRef.current?.closeCard()
          return true
        }
        return false
      },
      handleTextInput: (view, from, to, text) => {
        // `/` as the first character of an empty paragraph opens the menu; anywhere else it is a slash.
        const opens = opts.current.onSlash ? slashOpensIn(view.state, from, to, text) : undefined
        if (opens) slash.current = opens
        if (text === '@' && opts.current.onAt) {
          const at = view.coordsAtPos(from)
          opts.current.onAt({ top: at.top, bottom: at.bottom, left: at.left, right: at.right })
        }
        return false
      },
    },
  })

  /** What is drawn over the text and depends on the text: the Check marks, the words past the limit, the counts. */
  const redraw = useCallback(
    (ed: Editor) => {
      const index = cleanIndex(ed.state.doc)
      const marks = checkRef.current ? essayCheck(index.text) : []
      counts.current = checkRef.current ? checkCounts(marks) : undefined
      const lim = opts.current.limit ?? NO_LIMIT
      const overFrom = overOffset(index.text, lim.unit, lim.max)
      const was = drawnKey.getState(ed.state)
      const check = marks.map((m) => ({ start: m.start, end: m.end, reason: m.reason, kind: m.kind }))
      const same = was && was.overFrom === overFrom && was.unit === lim.unit && was.countsAlways === (overFrom !== undefined) && JSON.stringify(was.check) === JSON.stringify(check)
      if (same) return
      const patch: Partial<Drawn> = { check, overFrom, countsAlways: overFrom !== undefined, unit: lim.unit }
      ed.view.dispatch(ed.state.tr.setMeta(drawnKey, patch).setMeta('addToHistory', false))
    },
    [],
  )

  const refresh = useCallback(
    (ed: Editor) => {
      setNow(read(ed, { mode: modeRef.current, limit: opts.current.limit ?? NO_LIMIT, check: counts.current, card: card.current, reading: readingRef.current, zoom }))
    },
    [zoom],
  )

  useEffect(() => {
    if (!editor) return
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean; selectionSet: boolean; getMeta: (key: string) => unknown } }) => {
      if (transaction.docChanged) redraw(editor)
      if (slash.current !== undefined && (transaction.selectionSet || transaction.docChanged)) {
        const query = slashQuery(editor.state, slash.current)
        if (query === undefined) closeSlash()
        else {
          const box = boxOf(editor, editor.state.selection.$from.start(), editor.state.selection.$from.start())
          if (box) opts.current.onSlash?.({ at: box, query })
        }
      }
      if (transaction.selectionSet || transaction.docChanged) {
        const { selection } = editor.state
        // A card follows the caret; one opened by `show` stays until the caret moves.
        card.current = selection.empty ? cardAt(editor.state, selection.from) : undefined
        const block = selection.$from.parent
        opts.current.onCaret?.(block.type.name === 'paragraph' ? (block.attrs.id as string) : undefined)
      }
      refresh(editor)
    }
    const onUpdate = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      if (transaction.getMeta(FROM_DOC) === true) return
      opts.current.onChange?.(fromEditor(editor.state.doc))
    }
    const onMove = () => refresh(editor)
    const onBlur = () => {
      closeSlash()
      refresh(editor)
    }
    editor.on('transaction', onTransaction)
    editor.on('update', onUpdate)
    editor.on('focus', onMove)
    editor.on('blur', onBlur)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    redraw(editor)
    refresh(editor)
    return () => {
      editor.off('transaction', onTransaction)
      editor.off('update', onUpdate)
      editor.off('focus', onMove)
      editor.off('blur', onBlur)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [editor, redraw, refresh])

  useEffect(() => {
    if (!editor) return
    if (editor.isEditable !== options.editable) editor.setEditable(options.editable)
    redraw(editor)
    refresh(editor)
  }, [editor, options.editable, limitKey, checkOn, mode, reading, zoom, redraw, refresh])

  // Read aloud: the browser's own voice, a sentence at a time, the sentence being read lightly marked.
  const speech = useRef<{ stop: () => void } | undefined>(undefined)
  const stopReading = useCallback(() => {
    speech.current?.stop()
    speech.current = undefined
    setReading('off')
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(drawnKey, { reading: undefined }).setMeta('addToHistory', false))
  }, [editor])
  useEffect(() => () => speech.current?.stop(), [])

  const handle = useMemo<EditorHandle>(() => {
    const ed = () => (editor && !editor.isDestroyed ? editor : undefined)
    const formatting = () => modeRef.current === 'editing' && !!ed()?.isEditable
    const setBlocks = (patch: (attrs: Record<string, unknown>) => Record<string, unknown> | undefined) => {
      const e = ed()
      if (!e || !formatting()) return
      const tr = e.state.tr
      for (const { node, pos } of paragraphsIn(e.state)) {
        const next = patch(node.attrs)
        if (next) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...next })
      }
      if (tr.docChanged) e.view.dispatch(tr)
      e.view.focus()
    }
    const restyle = (patch: { font?: string | null; size?: number | null }) => {
      const e = ed()
      if (!e || !formatting()) return
      const type = e.state.schema.marks.textStyle
      const { from, to, empty, $from } = e.state.selection
      const merged = (set: readonly Mark[]) => {
        const next = { font: null, size: null, ...(type.isInSet(set)?.attrs ?? {}), ...patch }
        return next.font || next.size ? type.create(next) : undefined
      }
      const tr = e.state.tr
      if (empty) {
        const set = e.state.storedMarks ?? $from.marks()
        const mark = merged(set)
        const rest = type.removeFromSet(set)
        tr.setStoredMarks(mark ? mark.addToSet(rest) : rest)
      } else {
        e.state.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText) return
          const a = Math.max(from, pos)
          const b = Math.min(to, pos + node.nodeSize)
          const mark = merged(node.marks)
          tr.removeMark(a, b, type)
          if (mark) tr.addMark(a, b, mark)
        })
      }
      e.view.dispatch(tr)
      e.view.focus()
    }
    const setMark = (type: MarkType, attrs: Record<string, unknown> | undefined) => {
      const e = ed()
      if (!e || !formatting()) return
      const chain = e.chain().focus()
      if (attrs) chain.setMark(type, attrs).run()
      else chain.unsetMark(type, { extendEmptyMarkRange: true }).run()
    }
    const setFound = (found: { from: number; to: number }[], at: number | undefined) => {
      const e = ed()
      if (!e) return
      const tr = e.state.tr.setMeta(drawnKey, { found, foundAt: at }).setMeta('addToHistory', false)
      const current = at === undefined ? undefined : found[at]
      if (current) tr.setSelection(TextSelection.create(tr.doc, current.from, current.to)).scrollIntoView()
      e.view.dispatch(tr)
    }
    let query = ''

    return {
      focus: () => ed()?.commands.focus(),
      undo: () => ed()?.chain().focus().undo().run(),
      redo: () => ed()?.chain().focus().redo().run(),
      setStyle: (style) => setBlocks(() => ({ style })),
      setFont: (font) => restyle(opts.current.explicitType ? { font } : { font: font === ESSAY_DEFAULTS.font ? null : font }),
      setSize: (size) => {
        const next = Math.min(96, Math.max(6, Math.round(size * 2) / 2))
        restyle(opts.current.explicitType ? { size: next } : { size: next === ESSAY_DEFAULTS.size ? null : next })
      },
      toggle: (what) => {
        if (formatting()) ed()?.chain().focus().toggleMark(what).run()
      },
      setHighlight: (color) => {
        const e = ed()
        if (e) setMark(e.schema.marks.highlight, color ? { color } : undefined)
      },
      setLink: (href) => {
        const e = ed()
        if (!e) return false
        if (href === undefined) {
          setMark(e.schema.marks.link, undefined)
          return true
        }
        const safe = safeHref(/^[a-z][a-z0-9+.-]*:/i.test(href.trim()) ? href.trim() : `https://${href.trim()}`)
        if (!safe || !formatting()) return false
        if (e.state.selection.empty) e.chain().focus().insertContent({ type: 'text', text: safe, marks: [{ type: 'link', attrs: { href: safe } }] }).run()
        else setMark(e.schema.marks.link, { href: safe })
        return true
      },
      linkStory: (story) => {
        const e = ed()
        if (!e || !e.isEditable) return
        const { from, empty, $from } = e.state.selection
        const mark = { type: 'story', attrs: { id: story.id } }
        if (!empty) {
          e.chain().focus().setMark('story', { id: story.id }).run()
          return
        }
        // The `@` that asked for the list is replaced by the story's name.
        const typedAt = $from.parentOffset > 0 && $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset) === '@'
        e.chain()
          .focus()
          .insertContentAt({ from: typedAt ? from - 1 : from, to: from }, [{ type: 'text', text: story.title, marks: [mark] }, { type: 'text', text: ' ' }])
          .run()
      },
      setAlign: (align) => setBlocks(() => ({ align })),
      setLineSpacing: (lineSpacing) => setBlocks(() => ({ lineSpacing })),
      setSpaceAfter: (spaceAfter) => setBlocks(() => ({ spaceAfter })),
      toggleList: (kind) => {
        const e = ed()
        if (!e) return
        const all = paragraphsIn(e.state).every((p) => p.node.attrs.list === kind)
        setBlocks(() => ({ list: all ? null : kind }))
      },
      indent: (by) => setBlocks((a) => ({ indentStart: Math.min(360, Math.max(0, (Number(a.indentStart) || 0) + by * INDENT_STEP_PT)) })),
      clearFormatting: () => {
        const e = ed()
        if (!e || !formatting()) return
        const chain = e.chain().focus()
        for (const name of ['bold', 'italic', 'underline', 'strike', 'highlight', 'textStyle']) chain.unsetMark(name, { extendEmptyMarkRange: false })
        chain.run()
        // In a Google Doc cleared words are the essay's own type, said outright.
        if (opts.current.explicitType) restyle({ font: ESSAY_DEFAULTS.font, size: ESSAY_DEFAULTS.size })
      },
      setMode: (next) => setModeState(next),
      setZoom: (next) => setZoom(next),
      setCheck: (on) => setCheckOn(on),
      selectedQuote: () => {
        const e = ed()
        if (!e || e.state.selection.empty) return undefined
        const index = cleanIndex(e.state.doc)
        const start = index.toOffset(e.state.selection.from)
        const end = index.toOffset(e.state.selection.to)
        const quote = index.text.slice(start, end)
        if (!quote.trim()) return undefined
        const line = index.text.lastIndexOf('\n', start - 1) + 1
        return { quote, before: index.text.slice(Math.max(line, start - 40), start) }
      },
      anchorComment: (id) => {
        const e = ed()
        if (!e || e.state.selection.empty) return false
        const type = e.state.schema.marks.comment
        const { from, to } = e.state.selection
        const tr = e.state.tr
        e.state.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText) return
          const a = Math.max(from, pos)
          const b = Math.min(to, pos + node.nodeSize)
          const ids = [...((type.isInSet(node.marks)?.attrs.ids as string[] | undefined) ?? [])]
          if (!ids.includes(id)) ids.push(id)
          tr.removeMark(a, b, type).addMark(a, b, type.create({ ids }))
        })
        // An anchor is not a change of the essay's words: it makes no undo step.
        e.view.dispatch(tr.setMeta('addToHistory', false).setMeta(FROM_DOC, true))
        return true
      },
      dropComment: (id) => {
        const e = ed()
        if (!e) return
        const type = e.state.schema.marks.comment
        const tr = e.state.tr
        e.state.doc.descendants((node, pos) => {
          const mark = node.isText ? type.isInSet(node.marks) : undefined
          if (!mark || !(mark.attrs.ids as string[]).includes(id)) return
          const ids = (mark.attrs.ids as string[]).filter((i) => i !== id)
          tr.removeMark(pos, pos + node.nodeSize, type)
          if (ids.length) tr.addMark(pos, pos + node.nodeSize, type.create({ ids }))
        })
        if (card.current?.kind === 'comment') card.current = undefined
        e.view.dispatch(tr.setMeta('addToHistory', false).setMeta(FROM_DOC, true))
      },
      dropSuggestion: (id) => {
        const e = ed()
        const tr = e ? dropHeld(e.state, [id]) : null
        if (e && tr) e.view.dispatch(tr)
      },
      show: (kind, id) => {
        const e = ed()
        const at = e ? findMark(e.state.doc, kind, id) : undefined
        if (!e || !at) return false
        e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, at.from)).scrollIntoView())
        card.current = { kind, ids: [id], ...at }
        refresh(e)
        return true
      },
      closeCard: () => {
        card.current = undefined
        const e = ed()
        if (e) refresh(e)
      },
      find: (text) => {
        const e = ed()
        if (!e) return
        query = text
        const found = findAll(e.state.doc, text)
        const after = found.findIndex((f) => f.from >= e.state.selection.from)
        setFound(found, found.length ? (after >= 0 ? after : 0) : undefined)
      },
      findNext: (by) => {
        const e = ed()
        const drawn = e ? drawnKey.getState(e.state) : undefined
        if (!e || !drawn?.found.length) return
        setFound(drawn.found, ((drawn.foundAt ?? 0) + by + drawn.found.length) % drawn.found.length)
      },
      replace: (text) => {
        const e = ed()
        const drawn = e ? drawnKey.getState(e.state) : undefined
        const current = drawn?.foundAt === undefined ? undefined : drawn.found[drawn.foundAt]
        if (!e || !e.isEditable || !current) return
        e.view.dispatch(text ? e.state.tr.insertText(text, current.from, current.to) : e.state.tr.delete(current.from, current.to))
        const found = findAll(e.state.doc, query)
        const next = found.findIndex((f) => f.from >= current.from + text.length)
        setFound(found, found.length ? (next >= 0 ? next : 0) : undefined)
      },
      replaceAll: (text) => {
        const e = ed()
        if (!e || !e.isEditable || !query) return
        // One at a time from the end, so every change is a change of words Suggesting can hold.
        for (const f of findAll(e.state.doc, query).reverse()) e.view.dispatch(text ? e.state.tr.insertText(text, f.from, f.to) : e.state.tr.delete(f.from, f.to))
        setFound([], undefined)
      },
      readAloud: () => {
        const e = ed()
        const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
        if (!e || !synth) return
        if (readingRef.current === 'playing') {
          synth.pause()
          setReading('paused')
          return
        }
        if (readingRef.current === 'paused') {
          synth.resume()
          setReading('playing')
          return
        }
        const index = cleanIndex(e.state.doc)
        const from = e.state.selection.empty ? 0 : index.toOffset(e.state.selection.from)
        const parts = sentences(index.text).filter((s) => s.end > from)
        if (!parts.length) return
        let stopped = false
        let i = 0
        const next = () => {
          const live = ed()
          if (stopped || !live || i >= parts.length) {
            if (!stopped) stopReading()
            return
          }
          const part = parts[i++]
          const said = new SpeechSynthesisUtterance(index.text.slice(part.start, part.end))
          said.onend = next
          said.onerror = () => {
            if (!stopped) stopReading()
          }
          live.view.dispatch(live.state.tr.setMeta(drawnKey, { reading: { start: part.start, end: part.end } }).setMeta('addToHistory', false))
          synth.speak(said)
        }
        speech.current = {
          stop: () => {
            stopped = true
            synth.cancel()
          },
        }
        synth.cancel()
        setReading('playing')
        next()
      },
      stopReading,
      cleanText: () => {
        const e = ed()
        const text = e ? cleanIndex(e.state.doc).text : ''
        return { text, count: countIn(text, (opts.current.limit ?? NO_LIMIT).unit) }
      },
      getDoc: () => {
        const e = ed()
        return e ? fromEditor(e.state.doc) : { blocks: [] }
      },
      setDoc: (doc, incoming) => {
        const e = ed()
        if (!e) return
        const next = e.schema.nodeFromJSON(toEditor(doc, newBlockId))
        const was = e.state.doc
        const start = was.content.findDiffStart(next.content)
        const tr = e.state.tr
        if (start !== null) {
          // Only the part that differs is replaced, so the caret and the selection keep their place around it.
          let { a, b } = was.content.findDiffEnd(next.content)!
          const overlap = start - Math.min(a, b)
          if (overlap > 0) {
            a += overlap
            b += overlap
          }
          tr.replace(start, a, next.slice(start, b))
        }
        if (incoming) tr.setMeta(drawnKey, { incoming })
        if (!tr.docChanged && !incoming) return
        e.view.dispatch(tr.setMeta(FROM_DOC, true).setMeta('addToHistory', false))
        if (incoming && Object.keys(incoming).length)
          window.setTimeout(() => {
            const live = ed()
            if (live) live.view.dispatch(live.state.tr.setMeta(drawnKey, { incoming: {} }).setMeta('addToHistory', false))
          }, 2400)
      },
      append: (doc) => {
        const e = ed()
        if (!e || !e.isEditable) return
        const blocks = toEditor(doc, newBlockId).content ?? []
        const last = e.state.doc.lastChild
        // An empty page's one empty paragraph is replaced, not left above the note.
        const empty = e.state.doc.childCount === 1 && last?.content.size === 0
        e.chain()
          .insertContentAt(empty ? { from: 0, to: e.state.doc.content.size } : e.state.doc.content.size, blocks)
          .run()
      },
      toggleLit: () => {
        const e = ed()
        if (!e || !e.isEditable) return
        const touched = paragraphsIn(e.state)
        if (!touched.length) return
        const on = !touched.every((p) => p.node.attrs.lit === true)
        const tr = e.state.tr
        for (const { node, pos } of touched) tr.setNodeMarkup(pos, undefined, { ...node.attrs, lit: on })
        e.view.dispatch(tr)
        e.view.focus()
      },
      tint: (blockIds) => {
        const e = ed()
        if (e) e.view.dispatch(e.state.tr.setMeta(threadTintKey, new Set(blockIds ?? [])).setMeta('addToHistory', false))
      },
      slashTake: () => {
        const e = ed()
        const id = slash.current
        const at = e && id !== undefined ? blockPos(e.state.doc, id) : undefined
        closeSlash()
        if (!e || !e.isEditable || !id || !at) return undefined
        // What was typed for the menu goes: the paragraph is empty again, and the caret stays in it.
        if (at.node.content.size) {
          const tr = e.state.tr.delete(at.pos + 1, at.pos + 1 + at.node.content.size)
          e.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at.pos + 1)))
        }
        const above = wordsAbove(e.state.doc, id)
        return { blockId: id, ...(above ? { above } : {}) }
      },
      insertAt: (blockId, doc, caret) => {
        const e = ed()
        if (!e || !e.isEditable) return
        const json = toEditor(doc, newBlockId).content ?? []
        const tr = insertAfterTr(e.state, blockId, json.map((b) => e.schema.nodeFromJSON(b)), { replaceEmpty: true, caret })
        if (!tr) return
        e.view.dispatch(tr)
        e.view.focus()
      },
      selectedBlock: () => {
        const e = ed()
        return e && e.isEditable ? selectedBlockIn(e.state) : undefined
      },
      insertAfter: (blockId, doc) => {
        const e = ed()
        if (!e || !e.isEditable) return
        const json = toEditor(doc, newBlockId).content ?? []
        const tr = insertAfterTr(e.state, blockId, json.map((b) => e.schema.nodeFromJSON(b)))
        if (!tr) return
        e.view.dispatch(tr)
        e.view.focus()
      },
    }
  }, [editor, refresh, stopReading])
  handleRef.current = handle

  return { editor, now, handle }
}

/** One paragraph of the editor's document, for a caller that follows the caret. */
export { blockOf }
