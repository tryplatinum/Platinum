// The paper Platinum's editor is drawn on. An essay is laid out at Google's
// text width and scaled by Zoom; a story and the plan page are a 680px column
// in the letter type. The toolbar, the prompt line and the cards are drawn
// around this by their own components.
//
// At a zoom wider than the column (125%, 150%) the paper is centred in the
// space left, not in the column: it reaches out of the column by the same on
// both sides. Where the space is narrower than the paper, it starts at the
// space's left edge and the writing area scrolls sideways.
//
// At Fit the paper fills its column: 680px where there is room, and the
// column's own width where it is narrower (a 1024px window with the rail open),
// so Fit never cuts the paper off. Its scale is set as `--essay-zoom` too, so
// the margin counts can stay 13px whatever the zoom.

import type { Editor } from '@tiptap/core'
import { EditorContent } from '@tiptap/react'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import './editor.css'
import type { ToolbarGroups, Zoom } from './types'
import { zoomScale } from './useEssayEditor'

/** The widest the paper is drawn at Fit: the 680px column. */
const FIT_WIDTH = 680
/** Google's 6.5 inch text width, the paper's width before it is scaled. */
const TEXT_WIDTH = 624

/** The paper's scale: at Fit, the column's width (never more than 680px) over Google's text width. */
export const fitScale = (zoom: Zoom, room: number | undefined): number => (zoom === 'fit' && room !== undefined && room > 0 && room < FIT_WIDTH ? room / TEXT_WIDTH : zoomScale(zoom))

/**
 * How far left the paper moves to be centred in the space left, measured. 0 when it fits its column.
 * And the room the column has for the paper (its width inside its padding), for Fit.
 */
function useCentred(groups: ToolbarGroups, zoom: Zoom, ready: boolean) {
  const box = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)
  const [room, setRoom] = useState<number | undefined>(undefined)
  useLayoutEffect(() => {
    const el = box.current
    const column = el?.parentElement
    const sheet = paper.current
    if (!el || !column || !sheet || groups !== 'essay' || typeof ResizeObserver === 'undefined') return setShift(0)
    // The space is the nearest positioned ancestor (the writing area); offsets ignore any transform on the column.
    const space = column.offsetParent instanceof HTMLElement ? column.offsetParent : undefined
    const measure = () => {
      const pad = getComputedStyle(column)
      setRoom(Math.floor(column.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)))
      if (!space) return setShift(0)
      let left = 0
      for (let at: HTMLElement | null = column; at && at !== space; at = at.offsetParent as HTMLElement | null) left += at.offsetLeft
      const width = sheet.getBoundingClientRect().width
      if (width <= column.clientWidth) return setShift(0)
      setShift(Math.max(0, Math.round(left - Math.max(0, (space.clientWidth - width) / 2))))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(space ?? column)
    if (space) watch.observe(column)
    watch.observe(sheet)
    return () => watch.disconnect()
  }, [groups, zoom, ready])
  return { box, paper, shift, room }
}

/** `defaults`: what a run with no font or size of its own is drawn in (a Google Doc's own normal text). */
export function EssaySurface({ editor, groups, zoom = 'fit', label, defaults }: { editor: Editor | null; groups: ToolbarGroups; zoom?: Zoom; label: string; defaults?: { font: string; size: number } }) {
  const { box, paper, shift, room } = useCentred(groups, zoom, editor !== null)
  if (!editor) return null
  const scale = fitScale(zoom, room)
  return (
    <div ref={box} data-paper-shift={shift || undefined} style={shift ? { marginLeft: -shift } : undefined}>
      <div ref={paper} className={groups === 'page' ? 'essay-paper text-letter' : 'essay-paper'} data-groups={groups} style={groups === 'essay' ? ({ zoom: scale, '--essay-zoom': String(scale), ...(defaults ? { fontFamily: `'${defaults.font.replace(/[^A-Za-z0-9 -]/g, '')}', serif`, fontSize: `${defaults.size}pt` } : {}) } as CSSProperties) : undefined}>
        <EditorContent editor={editor} aria-label={label} />
      </div>
    </div>
  )
}
