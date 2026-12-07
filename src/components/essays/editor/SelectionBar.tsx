// The selection bar: selecting words shows a small bar just above them with
// Bold, Italic, Underline, Highlight, Link and `Comment`. In Suggesting only
// `Comment`, since a suggestion is made of words. It never takes focus from
// the editor: a press on it keeps the selection where it is. One of the three
// things allowed a shadow (the float surface menus use).
//
// On a counselor's plan page `She lit up` sits beside Highlight (a mark on the
// paragraphs, not a colour) and `Dig deeper` follows `Link a story`: one
// question for the counselor to ask the student about the selected line.

import { AtSign, Highlighter, Link, LoaderCircle, MessageCircle, Shovel, Sparkles } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { KEYS, ToolButton, keepFocus } from './Toolbar'
import type { Box, EditorHandle, EditorNow } from './types'

/** The bar's height: 28px buttons and 4px around them. */
const BAR_HEIGHT = 36
/** Between the bar and the words, and the least between the bar and the window's edge. */
const GAP = 8
const LAST = 'text-caption inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2 font-medium text-ink-soft hover:bg-surface-2'
/** A new control on a phone: at least 44px under a coarse pointer. */
const COARSE = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/**
 * Where the bar goes: centred over the selection, 8px above it, kept inside
 * the window; under the words when there is no room above them.
 */
export function placeBar(sel: Box, width: number, view: { width: number; height: number }): { top: number; left: number } {
  const above = sel.top - GAP - BAR_HEIGHT
  const top = above >= GAP ? above : Math.min(sel.bottom + GAP, view.height - BAR_HEIGHT - GAP)
  const centre = (sel.left + sel.right) / 2
  const left = Math.max(GAP, Math.min(centre - width / 2, view.width - width - GAP))
  return { top: Math.round(top), left: Math.round(left) }
}

export function SelectionBar({
  now,
  handle,
  onComment,
  onLink,
  onStory,
  dig,
  lit,
}: {
  now: EditorNow
  handle: EditorHandle
  /** Absent on a story: there is nothing to comment on. */ onComment?: () => void
  onLink: () => void
  /** The plan page: `Link a story` takes Comment's place. */ onStory?: (at: Box) => void
  /** A counselor's plan page only: `Dig deeper` after `Link a story`. `busy` while its question is on its way; `disabled` while another assistant answer is. */
  dig?: { busy: boolean; disabled?: boolean; onPress: () => void }
  /** A counselor's plan page only: `She lit up` beside Highlight. The title names the student, with no pronoun guess. */
  lit?: { studentFirstName: string }
}) {
  const ref = useRef<HTMLDivElement>(null)
  const shown = now.selection !== undefined && now.editable
  // The bar's width before it is measured: five buttons, Comment and the padding.
  const [width, setWidth] = useState(now.canFormat ? 252 : 104)
  useLayoutEffect(() => {
    if (ref.current) setWidth(ref.current.offsetWidth)
  }, [now.canFormat, shown])

  const sel = now.selection
  if (!sel || !now.editable) return null
  const view = typeof window === 'undefined' ? { width: 1440, height: 900 } : { width: window.innerWidth, height: window.innerHeight }
  const at = placeBar(sel, width, view)

  return (
    <div ref={ref} role="toolbar" aria-label="Selected words" data-selection-bar className="float fixed z-40 flex items-center p-1" style={{ top: at.top, left: at.left }}>
      {now.canFormat && (
        <>
          <ToolButton name="Bold" keys={KEYS.bold} pressed={now.bold} onPress={() => handle.toggle('bold')}>
            <span aria-hidden className="text-label font-bold">B</span>
          </ToolButton>
          <ToolButton name="Italic" keys={KEYS.italic} pressed={now.italic} onPress={() => handle.toggle('italic')}>
            <span aria-hidden className="text-label font-paper italic">I</span>
          </ToolButton>
          <ToolButton name="Underline" keys={KEYS.underline} pressed={now.underline} onPress={() => handle.toggle('underline')}>
            <span aria-hidden className="text-label underline">U</span>
          </ToolButton>
          {/* A menu would take the editor's focus: here Highlight marks the words yellow, or takes the highlight off. */}
          <ToolButton name="Highlight" pressed={now.highlight !== undefined} onPress={() => handle.setHighlight(now.highlight ? undefined : 'yellow')}>
            <Highlighter size={16} strokeWidth={1.75} aria-hidden />
          </ToolButton>
          {lit && (
            <ToolButton name="She lit up" title={`${lit.studentFirstName} lit up here`} pressed={now.lit === true} onPress={() => handle.toggleLit()} className={COARSE}>
              <Sparkles size={16} strokeWidth={1.75} aria-hidden />
            </ToolButton>
          )}
          <ToolButton name="Link" keys={KEYS.link} pressed={now.link !== undefined} onPress={onLink}>
            <Link size={16} strokeWidth={1.75} aria-hidden />
          </ToolButton>
          {(onStory || onComment) && <span aria-hidden className="mx-1 h-4.5 w-px shrink-0 bg-line" />}
        </>
      )}
      {onStory ? (
        <button type="button" data-tool="Link a story" onMouseDown={keepFocus} onClick={() => onStory(sel)} className={LAST}>
          <AtSign size={16} strokeWidth={1.75} aria-hidden />
          <span>Link a story</span>
        </button>
      ) : (
        onComment && (
          <button type="button" data-tool="Comment" title={`Comment (${KEYS.comment})`} onMouseDown={keepFocus} onClick={onComment} className={LAST}>
            <MessageCircle size={16} strokeWidth={1.75} aria-hidden />
            <span>Comment</span>
          </button>
        )
      )}
      {dig && (
        <button
          type="button"
          data-tool="Dig deeper"
          title="Dig deeper"
          aria-disabled={dig.busy || dig.disabled || undefined}
          aria-busy={dig.busy || undefined}
          onMouseDown={keepFocus}
          onClick={dig.busy || dig.disabled ? undefined : dig.onPress}
          className={`${LAST} ${COARSE} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
        >
          {dig.busy ? <LoaderCircle size={14} strokeWidth={1.75} className="motion-spin motion-busy shrink-0" aria-hidden /> : <Shovel size={16} strokeWidth={1.75} aria-hidden />}
          {/* Under 640px the bar keeps one row: the word is read out, not drawn. */}
          <span className="max-sm:sr-only">Dig deeper</span>
        </button>
      )}
    </div>
  )
}
