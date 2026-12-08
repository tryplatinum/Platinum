// What Platinum's editor shows to the controls around it (the toolbar, the
// selection bar, the cards) and what they may ask of it. The controls hold no
// editor state of their own: they draw `EditorNow` and call `EditorHandle`.

import type { ALIGNMENTS, EssayDoc, EssayLimit, HIGHLIGHTS, LINE_SPACINGS, PARAGRAPH_STYLES } from '../../../../shared/essayWorkspace'
import type { CheckCounts } from '../../../lib/essayCheck'
import type { EditorMode } from './suggesting'

export type { EditorMode }
export type ParagraphStyle = (typeof PARAGRAPH_STYLES)[number]
export type Alignment = (typeof ALIGNMENTS)[number]
export type LineSpacing = (typeof LINE_SPACINGS)[number]
export type HighlightColor = (typeof HIGHLIGHTS)[number]
export type Zoom = 'fit' | 100 | 125 | 150
export type ListKind = 'bullet' | 'number'
export type TextToggle = 'bold' | 'italic' | 'underline' | 'strike'

/** A box on the screen, in viewport pixels: where a bar or a card is placed. */
export interface Box {
  top: number
  left: number
  right: number
  bottom: number
}

/** The editor as it is now. A new object whenever anything in it changes. */
export interface EditorNow {
  mode: EditorMode
  /** False when the essay is read only (no connection, a comparison, a version). */
  editable: boolean
  /** False in Suggesting: a suggestion is made of words, so the format controls are off. */
  canFormat: boolean
  canUndo: boolean
  canRedo: boolean
  /** Of the paragraphs the selection touches. Undefined: they differ. */
  style?: ParagraphStyle
  align?: Alignment
  lineSpacing?: number
  spaceAfter: boolean
  list?: ListKind
  /** Every paragraph the selection touches carries the counselor's `She lit up` mark. */
  lit?: boolean
  /** Of the selected words. Undefined: the essay's own (Times New Roman 12), or they differ. */
  font?: string
  size?: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  highlight?: HighlightColor
  link?: string
  /** The count in the essay's unit, and both counts for the tracker's hover text. */
  count: number
  words: number
  characters: number
  /** The selected words' count in the essay's unit, when words are selected. */
  selected?: number
  limit: EssayLimit
  /** Present while `Check` is on. */
  check?: CheckCounts
  /** Words are selected: where, for the selection bar. */
  selection?: Box
  /** The comment or suggestion the caret is in, or that was pressed: where, for its card. */
  open?: { kind: 'comment' | 'suggestion'; ids: string[]; box: Box }
  /** Search: how many were found and which is current (from 0). */
  found?: { total: number; at: number }
  /** Read aloud: playing, paused or off. */
  reading: 'off' | 'playing' | 'paused'
  zoom: Zoom
}

export interface EditorHandle {
  focus: () => void
  undo: () => void
  redo: () => void
  setStyle: (style: ParagraphStyle) => void
  setFont: (font: string) => void
  setSize: (size: number) => void
  toggle: (what: TextToggle) => void
  /** Undefined takes the highlight off. */
  setHighlight: (color: HighlightColor | undefined) => void
  /** Undefined takes the link off. An address that is not https, http or mailto is refused: false. */
  setLink: (href: string | undefined) => boolean
  /** Links a story in the text of the plan page: on the selected words, or as the story's title at the caret. */
  linkStory: (story: { id: string; title: string }) => void
  setAlign: (align: Alignment) => void
  setLineSpacing: (spacing: number) => void
  setSpaceAfter: (on: boolean) => void
  /** Makes the paragraphs a list of that kind, or plain paragraphs again when they already are. */
  toggleList: (kind: ListKind) => void
  indent: (by: 1 | -1) => void
  clearFormatting: () => void
  setMode: (mode: EditorMode) => void
  setZoom: (zoom: Zoom) => void
  setCheck: (on: boolean) => void
  /** The selected words, for a new comment: what they are and a few words before them. Undefined with nothing selected. */
  selectedQuote: () => { quote: string; before: string } | undefined
  /** Anchors a comment with this id on the selected words. False with nothing selected. */
  anchorComment: (id: string) => boolean
  /** Takes a comment's anchor off (its words stay). */
  dropComment: (id: string) => void
  /** Takes one held suggestion back out: its added words go, its struck words are plain again. */
  dropSuggestion: (id: string) => void
  /** Scrolls to a comment or a suggestion and opens its card. False when it is not in the text. */
  show: (kind: 'comment' | 'suggestion', id: string) => boolean
  closeCard: () => void
  find: (query: string) => void
  findNext: (by: 1 | -1) => void
  replace: (text: string) => void
  replaceAll: (text: string) => void
  /** Reads the essay with the browser's own voice. Calling it again pauses and resumes. */
  readAloud: () => void
  stopReading: () => void
  /** The essay as clean text, and its count: for `Copy for the application`. */
  cleanText: () => { text: string; count: number }
  getDoc: () => EssayDoc
  /** Puts a document in the editor as a read of the doc, not as the person's typing: no undo step, the caret kept. */
  setDoc: (doc: EssayDoc, incoming?: Record<string, string>) => void
  /** Adds paragraphs at the end (a note block on the plan page). */
  append: (doc: EssayDoc) => void
  /** The paragraph that holds the start of the selection: its id and clean text. Undefined when the editor is not editable. */
  selectedBlock: () => { id: string; text: string } | undefined
  /** `She lit up`: marks every paragraph the selection touches, or takes the mark off when all of them have it. Nothing when the editor is not editable. */
  toggleLit: () => void
  /** The `/` menu's choice: what was typed for it goes, the menu closes, and the paragraph's id is answered with the clean text of the nearest paragraph above it that has words (notes left out). */
  slashTake: () => { blockId: string; above?: string } | undefined
  /** Puts the blocks in place of the paragraph with that id while it is still empty, else after it (at the end when it is gone), and the caret at the end of block `caret` (the last when absent). */
  insertAt: (blockId: string, doc: EssayDoc, caret?: number) => void
  /** Tints the paragraphs with these ids (`Threads in this page`); nothing or an empty list takes the tint off. Never part of the document; any edit takes it off. */
  tint: (blockIds?: readonly string[]) => void
  /** Puts the blocks after the paragraph with that id and the caret in the last one; at the end, as `append`, when the id is gone. Nothing when the editor is not editable. */
  insertAfter: (blockId: string, doc: EssayDoc) => void
}

/** The toolbar groups of the spec, by number. The plan page and a story show 1, 4, 5 and 7. */
export type ToolbarGroups = 'essay' | 'page'
