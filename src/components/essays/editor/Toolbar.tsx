// The essay editor's toolbar: one 40px row on a faint background, two zones.
// Left, what changes the text, in the spec's groups divided by hairlines:
//   1 Undo, Redo · 2 paragraph style · 3 font and size · 4 Bold, Italic,
//   Underline · 5 Highlight, Link, then `More formatting` · 6 Align, Line
//   spacing · 7 lists and indent · 8 Clear formatting.
// Right, what belongs to an essay: `Comment`, `Check`, the mode menu, and
// after a hairline the word tracker. The plan page and a story show groups
// 1, 4, 5 and 7 only.
//
// It holds no editor state: it draws `EditorNow` and calls `EditorHandle`.
// No button takes the editor's focus on a press (mouse down is prevented),
// so the selection stays where it was. A menu does take focus, for the
// keyboard, and gives it back to the editor when a choice is made.

import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Ellipsis,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  LineHeight,
  Link,
  List,
  ListChecks,
  ListOrdered,
  MessageCircle,
  Minus,
  Plus,
  Redo2,
  RemoveFormatting,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { ESSAY_FONTS, HIGHLIGHTS, LINE_SPACINGS } from '../../../../shared/essayWorkspace'
import { checkSummary } from '../../../lib/essayCheck'
import { Menu, opensMenu, under, type MenuItem } from '../../files/browser/Menu'
import { cx } from '../../ui'
import type { Alignment, EditorHandle, EditorMode, EditorNow, HighlightColor, ParagraphStyle, ToolbarGroups } from './types'
import { WordTracker } from './WordTracker'

// ── Names, keys and words ────────────────────────────────────────────────────

export const STYLE_LABEL: Record<ParagraphStyle, string> = { normal: 'Normal text', title: 'Title', heading: 'Heading' }
export const ALIGN_LABEL: Record<Alignment, string> = { left: 'Left', center: 'Centre', right: 'Right', justify: 'Justified' }
const ALIGN_ICON: Record<Alignment, LucideIcon> = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }
export const HIGHLIGHT_LABEL: Record<HighlightColor, string> = { yellow: 'Yellow', green: 'Green', pink: 'Pink', blue: 'Blue' }
export const MODE_LABEL: Record<EditorMode, string> = { editing: 'Editing', suggesting: 'Suggesting' }
export const MODE_HINT: Record<EditorMode, string> = { editing: 'Your changes go into the essay.', suggesting: 'Your changes are proposals to accept or reject.' }
/** Editing is the good colour ("in the draft"), Suggesting the accent. */
export const MODE_DOT: Record<EditorMode, string> = { editing: 'bg-good', suggesting: 'bg-accent' }

/** Each button's name and keys, as its hover text shows them: "Bold (⌘B)". */
export const KEYS = {
  undo: '⌘Z',
  redo: '⇧⌘Z',
  bold: '⌘B',
  italic: '⌘I',
  underline: '⌘U',
  strike: '⇧⌘X',
  link: '⌘K',
  bullet: '⇧⌘8',
  number: '⇧⌘7',
  outdent: '⌘[',
  indent: '⌘]',
  clear: '⇧⌘\\',
  comment: '⌥⌘M',
} as const
const named = (name: string, keys?: string) => (keys ? `${name} (${keys})` : name)
/** The longer hover texts, in the reference's words. */
const MORE_TITLE = 'More formatting: strikethrough, paragraph style, align, line spacing, lists, indent, clear formatting'
const CHECK_TITLE = 'Mark repeated words, long sentences and crutch words'
const MODE_TITLE = 'Editing changes the essay. Suggesting proposes changes.'

const DEFAULT_FONT = 'Times New Roman'
const DEFAULT_SIZE = 12
const MIN_SIZE = 1
const MAX_SIZE = 400

// ── Folding ──────────────────────────────────────────────────────────────────
//
// The row folds by what is really in it (see `fit` in EssayToolbar). These
// widths are the first guess before the row is measured, measured in the
// browser at 13px Inter, with the reference's 2px between every control:
//   row padding 12 + 12 · a hairline 1 + 5 + 5 (7px clear each side with the 2px gaps) · a tool button 28
//   group 2  the paragraph style menu, 104 ("Normal text" and its chevron, 6px each side)
//   group 3  the font menu sized to its name ("Times New Roman", 6px each side) 145 + 4 + size box (24 + 24 + 24 + 2) 74
//   right zone: Comment, Check, the mode menu, a hairline, the tracker (bar 44 + 8 + "169 / 650 words" 103)
// What the row needs at each level:
//   0  everything                                          1379
//   1  groups 2, 6, 7 and 8 into More                      1011
//   2  group 5 into More too                                951
//   3  the tracker drops its bar                            899
//   4  `Comment` and `Check` drop their words               779
//   5  the mode menu drops its word (measured only)         702
//   6  the font's name narrows to 48px (measured only)      635
// Groups 1, 3 and 4, the right zone and the count never fold; below 635 the row cannot hold them.
// At 1440px the middle is 1052 with the rail open and 1332 with it folded: level 1 either way.
export const FIT_ALL = 1379
export const FIT_FOLDED = 1011
export const FIT_NO_GROUP_5 = 951
export const FIT_NO_BAR = 899

/**
 * 0: all in the row · 1: groups 2, 6–8 in More · 2: group 5 too · 3: the tracker without its bar · 4: Comment and Check without words.
 * Only a measured row goes further: 5: the mode button keeps its dot and chevron, its word still read out · 6: the font's name narrows, cut with an ellipsis.
 */
export type FoldLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6
export function foldLevel(width: number): FoldLevel {
  if (width >= FIT_ALL) return 0
  if (width >= FIT_FOLDED) return 1
  if (width >= FIT_NO_GROUP_5) return 2
  if (width >= FIT_NO_BAR) return 3
  return 4
}

// ── The menus' items ─────────────────────────────────────────────────────────

const Swatch = ({ color }: { color?: HighlightColor }) => (
  <span aria-hidden className={cx('inline-block h-4 w-4 rounded-xs', !color && 'border border-line-strong')} style={color ? { background: `var(--essay-mark-${color})` } : undefined} />
)

/** Every choice is followed by the editor taking focus back. */
const then = (handle: EditorHandle, act: () => void) => () => {
  act()
  handle.focus()
}

export function styleItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return (Object.keys(STYLE_LABEL) as ParagraphStyle[]).map((s) => ({ label: STYLE_LABEL[s], current: now.style === s, onChoose: then(handle, () => handle.setStyle(s)) }))
}
export function fontItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return ESSAY_FONTS.map((f) => ({ label: f, current: (now.font ?? DEFAULT_FONT) === f, onChoose: then(handle, () => handle.setFont(f)) }))
}
export function highlightItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return [
    ...HIGHLIGHTS.map((c) => ({ label: HIGHLIGHT_LABEL[c], icon: <Swatch color={c} />, current: now.highlight === c, onChoose: then(handle, () => handle.setHighlight(c)) })),
    { label: 'None', icon: <Swatch />, current: false, onChoose: then(handle, () => handle.setHighlight(undefined)) },
  ]
}
export function alignItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return (Object.keys(ALIGN_LABEL) as Alignment[]).map((a) => {
    const Icon = ALIGN_ICON[a]
    return { label: ALIGN_LABEL[a], icon: <Icon size={16} strokeWidth={1.75} />, current: now.align === a, onChoose: then(handle, () => handle.setAlign(a)) }
  })
}
export function spacingItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return [
    ...LINE_SPACINGS.map((s) => ({ label: String(s), current: now.lineSpacing === s, onChoose: then(handle, () => handle.setLineSpacing(s)) })),
    { label: 'Space after paragraph', current: now.spaceAfter, divide: true, onChoose: then(handle, () => handle.setSpaceAfter(!now.spaceAfter)) },
  ]
}
export function modeItems(now: EditorNow, handle: EditorHandle): MenuItem[] {
  return (['editing', 'suggesting'] as const).map((m) => ({ label: MODE_LABEL[m], hint: MODE_HINT[m], current: now.mode === m, onChoose: then(handle, () => handle.setMode(m)) }))
}

/**
 * `More formatting`: Strikethrough always, then each folded group in the
 * spec's order (2, 5, 6, 7, 8), a line between groups.
 */
export function moreItems(now: EditorNow, handle: EditorHandle, level: FoldLevel, onLink: () => void): MenuItem[] {
  const off = !now.canFormat || !now.editable
  const groups: MenuItem[][] = [[{ label: named('Strikethrough', KEYS.strike), current: now.strike, onChoose: then(handle, () => handle.toggle('strike')) }]]
  if (level >= 1) groups.push(styleItems(now, handle))
  if (level >= 2)
    groups.push([
      ...HIGHLIGHTS.map((c) => ({ label: `${HIGHLIGHT_LABEL[c]} highlight`, icon: <Swatch color={c} />, current: now.highlight === c, onChoose: then(handle, () => handle.setHighlight(c)) })),
      { label: 'No highlight', icon: <Swatch />, onChoose: then(handle, () => handle.setHighlight(undefined)) },
      { label: named('Link', KEYS.link), onChoose: onLink },
    ])
  if (level >= 1) {
    groups.push(alignItems(now, handle).map((i) => ({ ...i, label: `Align ${i.label.toLowerCase()}` })))
    groups.push([
      ...LINE_SPACINGS.map((s) => ({ label: `Line spacing ${s}`, current: now.lineSpacing === s, onChoose: then(handle, () => handle.setLineSpacing(s)) })),
      { label: 'Space after paragraph', current: now.spaceAfter, onChoose: then(handle, () => handle.setSpaceAfter(!now.spaceAfter)) },
    ])
    groups.push([
      { label: named('Bulleted list', KEYS.bullet), current: now.list === 'bullet', onChoose: then(handle, () => handle.toggleList('bullet')) },
      { label: named('Numbered list', KEYS.number), current: now.list === 'number', onChoose: then(handle, () => handle.toggleList('number')) },
      { label: named('Indent less', KEYS.outdent), onChoose: then(handle, () => handle.indent(-1)) },
      { label: named('Indent more', KEYS.indent), onChoose: then(handle, () => handle.indent(1)) },
    ])
    groups.push([{ label: named('Clear formatting', KEYS.clear), onChoose: then(handle, () => handle.clearFormatting()) }])
  }
  return groups.flatMap((g, gi) => g.map((item, i) => ({ ...item, disabled: off, divide: gi > 0 && i === 0 })))
}

// ── Pieces ───────────────────────────────────────────────────────────────────

/** Keeps the editor's focus and selection: a toolbar press never moves focus. */
export const keepFocus = (e: MouseEvent) => e.preventDefault()

const TOOL = 'inline-flex h-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-heading aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent'
/** The size stepper's − and +: 24 by 26 inside its 28px box, as the reference's. */
const STEP = TOOL.replace('h-7', 'h-6.5')
const WORDED = 'text-caption inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2 font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent'

/** A 28px square button: an icon (or B, I, U), its name and keys on hover. */
export function ToolButton({ name, keys, title, pressed, disabled, onPress, children, menu, className }: { name: string; keys?: string; /** Longer hover text, in place of the name and keys. */ title?: string; pressed?: boolean; disabled?: boolean; onPress?: () => void; children: ReactNode; /** Opens a menu in place of a press. */ menu?: (el: HTMLElement) => void; /** Added to the button's own classes (a new control's 44px under a coarse pointer). */ className?: string }) {
  const press = menu ? opensMenu(menu) : { onMouseDown: keepFocus, onClick: onPress }
  return (
    <button type="button" data-tool={name} title={title ?? named(name, keys)} aria-label={name} aria-pressed={pressed} disabled={disabled} className={cx(TOOL, 'w-7', className)} {...press}>
      {children}
    </button>
  )
}

const Icon = ({ of: I }: { of: LucideIcon }) => <I size={16} strokeWidth={1.75} aria-hidden />
const Chevron = () => <ChevronDown size={12} strokeWidth={2} aria-hidden className="shrink-0 text-muted" />
const Hairline = () => <span aria-hidden data-hairline className="mx-[5px] h-4.5 w-px shrink-0 bg-line" />

/** The size, as "− 12 +" with the number editable: applied on Enter or when it loses focus. */
function SizeBox({ size, disabled, handle }: { size: number; disabled: boolean; handle: EditorHandle }) {
  const [draft, setDraft] = useState<string | null>(null)
  const apply = (value: number) => {
    const next = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, value)))
    if (next !== size) handle.setSize(next)
  }
  const commit = () => {
    if (draft === null) return
    const value = Number(draft)
    setDraft(null)
    if (draft.trim() && Number.isFinite(value)) apply(value)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
      handle.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setDraft(null)
      handle.focus()
    }
  }
  return (
    <span data-size className={cx('ml-1 inline-flex h-7 shrink-0 items-center rounded-md border border-line-strong', disabled && 'opacity-45')}>
      <button type="button" title="Smaller" aria-label="Smaller" disabled={disabled || size <= MIN_SIZE} onMouseDown={keepFocus} onClick={() => apply(size - 1)} className={cx(STEP, 'w-6 disabled:opacity-100')}>
        <Minus size={12} strokeWidth={2} aria-hidden />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Font size"
        title="Font size"
        disabled={disabled}
        value={draft ?? String(size)}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ''))}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="text-caption nums h-6.5 w-6 bg-transparent text-center text-ink focus:outline-none disabled:cursor-not-allowed max-lg:text-[13px]!"
      />
      <button type="button" title="Larger" aria-label="Larger" disabled={disabled || size >= MAX_SIZE} onMouseDown={keepFocus} onClick={() => apply(size + 1)} className={cx(STEP, 'w-6 disabled:opacity-100')}>
        <Plus size={12} strokeWidth={2} aria-hidden />
      </button>
    </span>
  )
}

// ── The toolbar ──────────────────────────────────────────────────────────────

export interface EssayToolbarProps {
  now: EditorNow
  handle: EditorHandle
  groups: ToolbarGroups
  /** Only the first guess at the room there is, before the row is measured. */
  railOpen: boolean
  onComment: () => void
  onLink: () => void
  side: 'counselor' | 'student'
}

type Open = { label: string; items: MenuItem[]; at: { x: number; y: number; right?: number } }

export function EssayToolbar({ now, handle, groups, railOpen, onComment, onLink, side }: EssayToolbarProps) {
  const row = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<Open | null>(null)
  // One function for the menu's whole life: the menu re-arms its listeners whenever it changes.
  const close = useCallback(() => setOpen(null), [])
  const page = groups === 'page'

  // Folding goes by what is really in the row, not by a sum: whenever the row's width or what it
  // holds changes, it starts from the widest level its width allows and folds one level at a time
  // while anything is cut off. All of it happens before the browser paints. The thresholds above are
  // only the first guess, and the answer where nothing can be measured.
  const [width, setWidth] = useState<number | undefined>(undefined)
  const holds = `${width}|${now.mode}|${now.check?.total ?? ''}|${String(now.count).length}|${now.selected === undefined ? '' : String(now.selected).length}|${now.limit.max ?? ''}|${now.font ?? ''}`
  const [fit, setFit] = useState<{ holds: string; level: FoldLevel }>({ holds, level: railOpen ? 1 : 0 })
  const level: FoldLevel = page ? 0 : fit.holds === holds ? fit.level : width === undefined ? fit.level : 0
  if (!page && fit.holds !== holds && width !== undefined) setFit({ holds, level: 0 })
  useLayoutEffect(() => {
    const el = row.current
    if (!el || page) return
    if (el.scrollWidth > el.clientWidth && level < 6) setFit({ holds, level: (level + 1) as FoldLevel })
    // After every draw of a new level or new contents: each step folds one level more, and level 6 ends it.
  }, [page, level, holds])
  useLayoutEffect(() => {
    const el = row.current
    if (!el || page || typeof ResizeObserver === 'undefined') return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [page])

  const off = !now.editable
  const noFormat = off || !now.canFormat
  // A menu opens under its button with the items it has now; a choice gives focus back to the editor.
  const menu = (label: string, items: () => MenuItem[]) => (el: HTMLElement) => setOpen({ label, items: items(), at: under(el) })
  const style = now.style ?? 'normal'
  const AlignIcon = ALIGN_ICON[now.align ?? 'left']
  const words = level < 4
  const modeWord = level < 5

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Left and right move between the toolbar's controls; inside the size box they move the caret.
    if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.target instanceof HTMLInputElement) return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')]
    const here = all.indexOf(document.activeElement as HTMLElement)
    if (here < 0) return
    e.preventDefault()
    all[(here + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]?.focus()
  }

  const group1 = (
    <span data-group="1" className="inline-flex shrink-0 gap-0.5">
      <ToolButton name="Undo" keys={KEYS.undo} disabled={off || !now.canUndo} onPress={() => handle.undo()}>
        <Icon of={Undo2} />
      </ToolButton>
      <ToolButton name="Redo" keys={KEYS.redo} disabled={off || !now.canRedo} onPress={() => handle.redo()}>
        <Icon of={Redo2} />
      </ToolButton>
    </span>
  )
  const group2 = (
    <span data-group="2" className="inline-flex shrink-0 gap-0.5">
      <button type="button" data-tool="Paragraph style" title="Paragraph style" aria-label={`Paragraph style: ${STYLE_LABEL[style]}`} disabled={noFormat} className={cx(WORDED.replace('px-2', 'px-1.5'), 'w-26 justify-between font-normal text-ink')} {...opensMenu(menu('Paragraph style', () => styleItems(now, handle)))}>
        <span className="truncate">{STYLE_LABEL[style]}</span>
        <Chevron />
      </button>
    </span>
  )
  const font = now.font ?? DEFAULT_FONT
  const group3 = (
    <span data-group="3" className="inline-flex shrink-0 items-center gap-0.5">
      <button type="button" data-tool="Font" title={level >= 6 ? `Font: ${font}` : 'Font'} aria-label={`Font: ${font}`} disabled={noFormat} className={cx(WORDED.replace('px-2', 'px-1.5'), 'font-normal text-ink')} {...opensMenu(menu('Font', () => fontItems(now, handle)))}>
        <span className={cx('truncate', level >= 6 && 'max-w-12')}>{font}</span>
        <Chevron />
      </button>
      <SizeBox size={now.size ?? DEFAULT_SIZE} disabled={noFormat} handle={handle} />
    </span>
  )
  const group4 = (
    <span data-group="4" className="inline-flex shrink-0 gap-0.5">
      <ToolButton name="Bold" keys={KEYS.bold} pressed={now.bold} disabled={noFormat} onPress={() => handle.toggle('bold')}>
        <span aria-hidden className="text-label font-bold">B</span>
      </ToolButton>
      <ToolButton name="Italic" keys={KEYS.italic} pressed={now.italic} disabled={noFormat} onPress={() => handle.toggle('italic')}>
        <span aria-hidden className="text-label font-paper italic">I</span>
      </ToolButton>
      <ToolButton name="Underline" keys={KEYS.underline} pressed={now.underline} disabled={noFormat} onPress={() => handle.toggle('underline')}>
        <span aria-hidden className="text-label underline">U</span>
      </ToolButton>
    </span>
  )
  const group5 = (
    <>
      <ToolButton name="Highlight" pressed={now.highlight !== undefined} disabled={noFormat} menu={menu('Highlight', () => highlightItems(now, handle))}>
        <Icon of={Highlighter} />
      </ToolButton>
      <ToolButton name="Link" keys={KEYS.link} pressed={now.link !== undefined} disabled={noFormat} onPress={onLink}>
        <Icon of={Link} />
      </ToolButton>
    </>
  )
  const more = (
    <ToolButton name="More formatting" title={MORE_TITLE} disabled={noFormat} menu={menu('More formatting', () => moreItems(now, handle, level, onLink))}>
      <Icon of={Ellipsis} />
    </ToolButton>
  )
  const group6 = (
    <span data-group="6" className="inline-flex shrink-0 gap-0.5">
      <ToolButton name="Align" disabled={noFormat} menu={menu('Align', () => alignItems(now, handle))}>
        <Icon of={AlignIcon} />
      </ToolButton>
      <ToolButton name="Line spacing" disabled={noFormat} menu={menu('Line spacing', () => spacingItems(now, handle))}>
        <Icon of={LineHeight} />
      </ToolButton>
    </span>
  )
  const group7 = (
    <span data-group="7" className="inline-flex shrink-0 gap-0.5">
      <ToolButton name="Bulleted list" keys={KEYS.bullet} pressed={now.list === 'bullet'} disabled={noFormat} onPress={() => handle.toggleList('bullet')}>
        <Icon of={List} />
      </ToolButton>
      <ToolButton name="Numbered list" keys={KEYS.number} pressed={now.list === 'number'} disabled={noFormat} onPress={() => handle.toggleList('number')}>
        <Icon of={ListOrdered} />
      </ToolButton>
      <ToolButton name="Indent less" keys={KEYS.outdent} disabled={noFormat} onPress={() => handle.indent(-1)}>
        <Icon of={IndentDecrease} />
      </ToolButton>
      <ToolButton name="Indent more" keys={KEYS.indent} disabled={noFormat} onPress={() => handle.indent(1)}>
        <Icon of={IndentIncrease} />
      </ToolButton>
    </span>
  )
  const group8 = (
    <span data-group="8" className="inline-flex shrink-0 gap-0.5">
      <ToolButton name="Clear formatting" keys={KEYS.clear} disabled={noFormat} onPress={() => handle.clearFormatting()}>
        <Icon of={RemoveFormatting} />
      </ToolButton>
    </span>
  )

  const checkOn = now.check !== undefined
  // The hover text stays the reference's while Check is on; the tally is read out as its description.
  const checkTally = now.check ? checkSummary(now.check) || undefined : undefined

  return (
    <div
      ref={row}
      role="toolbar"
      aria-label="Formatting"
      data-toolbar={groups}
      data-side={side}
      data-fold={level}
      onKeyDown={onKeyDown}
      className="flex h-10 shrink-0 items-center overflow-hidden whitespace-nowrap gap-0.5 border-b border-line bg-canvas px-3"
    >
      {group1}
      {page ? (
        <>
          <Hairline />
          {group4}
          <Hairline />
          <span data-group="5" className="inline-flex shrink-0 gap-0.5">
            {group5}
          </span>
          <Hairline />
          {group7}
        </>
      ) : (
        <>
          {level === 0 && (
            <>
              <Hairline />
              {group2}
            </>
          )}
          <Hairline />
          {group3}
          <Hairline />
          {group4}
          <Hairline />
          <span data-group="5" className="inline-flex shrink-0 gap-0.5">
            {level < 2 && group5}
            {more}
          </span>
          {level === 0 && (
            <>
              <Hairline />
              {group6}
              <Hairline />
              {group7}
              <Hairline />
              {group8}
            </>
          )}
          <span aria-hidden className="ml-1 min-w-0 flex-1" />
          <span data-zone="right" className="inline-flex shrink-0 items-center gap-0.5">
            <button type="button" data-tool="Comment" title={named('Comment', KEYS.comment)} aria-label={words ? undefined : 'Comment'} disabled={off || !now.selection} onMouseDown={keepFocus} onClick={onComment} className={cx(WORDED, 'text-muted', !words && 'w-7 justify-center px-0')}>
              <Icon of={MessageCircle} />
              {words && <span>Comment</span>}
            </button>
            <button type="button" data-tool="Check" title={CHECK_TITLE} aria-label={words ? undefined : now.check ? `Check, ${now.check.total}` : 'Check'} aria-description={checkTally} aria-pressed={checkOn} disabled={off} onMouseDown={keepFocus} onClick={() => handle.setCheck(!checkOn)} className={cx(WORDED, 'text-muted aria-pressed:bg-accent-soft aria-pressed:text-accent', !words && !checkOn && 'w-7 justify-center px-0')}>
              <Icon of={ListChecks} />
              {words && <span>Check</span>}
              {now.check && <span className="nums font-normal text-muted">{now.check.total}</span>}
            </button>
            <button type="button" data-tool="Mode" title={MODE_TITLE} aria-label={modeWord ? undefined : `Mode: ${MODE_LABEL[now.mode]}`} disabled={off} className={cx(WORDED, 'ml-1 border border-line-strong bg-surface text-heading')} {...opensMenu(menu('Mode', () => modeItems(now, handle)))}>
              <span aria-hidden data-mode-dot={now.mode} className={cx('inline-block h-2 w-2 shrink-0 rounded-full', MODE_DOT[now.mode])} />
              {modeWord && <span>{MODE_LABEL[now.mode]}</span>}
              <Chevron />
            </button>
            <Hairline />
            <WordTracker now={now} compact={level >= 3} />
          </span>
        </>
      )}
      {open && <Menu label={open.label} items={open.items} at={open.at} onClose={close} />}
    </div>
  )
}
