// The frame of the essay workspace's peek: a story or an essay opened on a
// 480px page that slides over the right side while the page behind stays
// usable. A 48px top row with the caption ("Story", "Essay"), `Open` (the quiet
// small button) and `Close` (the outlined one), then a body that scrolls,
// padded 24px 28px as the reference. The frame, the slide and the focus
// and Esc handling are the student peek's (components/Peek.tsx). Layout only:
// what is in it and what Open and Close do come in as props. Under 1024px
// there is no peek; not rendering it there is the caller's job.

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { QUIET_SM, UNFILLED_SM } from './PlanPage'

export interface DocPeekFrameProps {
  kind: 'story' | 'essay'
  /** `Open`: the document's own page. */
  onOpenPage: () => void
  /** The close button and Esc. */
  onClose: () => void
  /** The peek is on its way out: it slides away and cannot be used (Peek.tsx's `leaving`). */
  leaving?: boolean
  children: ReactNode
}

export function DocPeekFrame({ kind, onOpenPage, onClose, leaving = false, children }: DocPeekFrameProps) {
  const box = useRef<HTMLElement>(null)
  const opener = useRef<Element | null>(null)
  const captionId = useId()

  // Focus moves in when the peek opens, and back to what opened it when it closes.
  useEffect(() => {
    // Once: in development React runs this twice, and the second time focus is already here.
    if (!box.current?.contains(document.activeElement)) opener.current = document.activeElement
    box.current?.focus({ preventScroll: true })
    return () => {
      const from = opener.current
      queueMicrotask(() => {
        if (from instanceof HTMLElement && from.isConnected && (!document.activeElement || document.activeElement === document.body)) from.focus({ preventScroll: true })
      })
    }
  }, [])

  // Esc anywhere closes, unless a menu, a dialog or a field took the key first. In a field the first Esc leaves the field, as in the student peek.
  useEffect(() => {
    if (leaving) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (document.querySelector('dialog[open], [data-command-bar], [role="menu"]')) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return target.blur()
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [leaving, onClose])

  return (
    <aside
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-labelledby={captionId}
      data-doc-peek={kind}
      data-leaving={leaving}
      inert={leaving}
      // The student peek's floating page and slide, with the reference's 1px line on its left.
      className="float-page motion-peek fixed bottom-3 right-3 top-3 z-30 flex w-[480px] flex-col border-l border-line"
      // Focus is put here for the keyboard and the screen reader; the frame itself is not operated, so no ring.
      style={{ outline: 'none' }}
    >
      <div data-doc-peek-top className="flex h-12 shrink-0 items-center gap-2 border-b border-line pl-5 pr-4">
        <span id={captionId} className="text-caption text-muted">
          {kind === 'story' ? 'Story' : 'Essay'}
        </span>
        <span className="flex-1" />
        <button type="button" className={QUIET_SM} onClick={onOpenPage}>
          Open
        </button>
        <button type="button" className={UNFILLED_SM} onClick={onClose}>
          Close
        </button>
      </div>
      <div data-doc-peek-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-7 py-6">
        {children}
      </div>
    </aside>
  )
}
