// The list of the student's stories offered at the caret, after `@` or from
// `Link a story`: 240px wide, 32px rows, six in view and then it scrolls, in
// the menu's look (files/browser/Menu). It opens under the caret and above it
// when there is no room below. Arrow keys move, Enter picks, Escape and a
// press elsewhere close it, and focus goes back to where it was. Layout only.

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../ui'
import type { StoryPickerProps } from './contract'

const GAP = 4
const EDGE = 8

export function StoryPicker({ at, stories, onPick, onClose }: StoryPickerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null))
  const [active, setActive] = useState(0)
  const id = useId()
  const optionId = (i: number) => `${id}-option-${i}`

  // Under the caret, or above it when the window has no room below; kept inside the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const below = at.bottom + GAP
    const top = below + height > window.innerHeight - EDGE && at.top - GAP - height >= EDGE ? at.top - GAP - height : below
    el.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`
    el.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - width - EDGE))}px`
    el.focus()
  }, [at])

  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    // The list scrolls on its own; anything else scrolling moves the caret away from it.
    const gone = (e: Event) => !(e.target instanceof Node && ref.current?.contains(e.target)) && onClose()
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('resize', gone)
    window.addEventListener('scroll', gone, true)
    const from = opener.current
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('resize', gone)
      window.removeEventListener('scroll', gone, true)
      // Back to the editor, unless picking moved the focus somewhere on purpose.
      queueMicrotask(() => (!document.activeElement || document.activeElement === document.body) && from?.isConnected && from.focus())
    }
  }, [onClose])

  // The active row stays in view as the keys move it.
  useEffect(() => {
    document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [id, active])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (stories.length === 0) return
    const last = stories.length - 1
    const next = e.key === 'ArrowDown' ? (active + 1) % stories.length : e.key === 'ArrowUp' ? (active - 1 + stories.length) % stories.length : e.key === 'Home' ? 0 : e.key === 'End' ? last : undefined
    if (next !== undefined) {
      e.preventDefault()
      setActive(next)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const story = stories[Math.min(active, last)]
      if (story) onPick(story)
    }
  }

  const list = (
    <div
      ref={ref}
      role="listbox"
      aria-label="Link a story"
      tabIndex={-1}
      aria-activedescendant={stories.length > 0 ? optionId(Math.min(active, stories.length - 1)) : undefined}
      data-story-picker
      // Six 32px rows and the menu's 8px inside: 208px, then it scrolls.
      className="float motion-menu fixed z-[60] max-h-52 w-60 overflow-y-auto overscroll-contain p-2 focus:outline-none"
      style={{ left: at.left, top: at.bottom + GAP }}
      onKeyDown={onKeyDown}
    >
      {stories.length === 0 ? (
        <div role="option" aria-selected={false} aria-disabled className="text-label flex min-h-8 items-center px-3 font-normal text-muted">
          No stories yet
        </div>
      ) : (
        stories.map((story, i) => (
          <div
            key={story.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            data-story-option
            className={cx('text-label flex min-h-8 cursor-pointer items-center rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11', i === active && 'bg-surface-2')}
            onPointerMove={() => i !== active && setActive(i)}
            onClick={() => onPick(story)}
          >
            <span className="min-w-0 truncate">{story.title}</span>
          </div>
        ))
      )}
    </div>
  )
  // Rendered in place where there is no document: the offline checks read it so.
  return typeof document === 'undefined' ? list : createPortal(list, document.body)
}
