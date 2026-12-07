// The list of the student's stories offered at the caret, after `@` or from
// `Link a story`: 240px wide, 32px rows, six in view and then it scrolls, in
// the menu's look (files/browser/Menu). It opens under the caret and above it
// when there is no room below. Arrow keys move, Enter picks, Escape and a
// press elsewhere close it, and focus goes back to where it was. Layout only.
// On a counselor's plan page with words selected, the first row keeps those
// words as a new story: it asks for a title here, then the caller makes it.

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { cx, inputBase } from '../../ui'
import { STORY_TITLE_MAX } from '../../../../shared/essayWorkspace'
import type { StoryPickerProps } from './contract'

const GAP = 4
const EDGE = 8
/** The title field: the link picker's own (LinkPicker.tsx). */
const FIELD = `${inputBase.replace(/^control /, 'control-sm ')} w-full`
const ROW = 'text-label flex min-h-8 cursor-pointer items-center rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11'
export const KEEP_ROW = 'Keep these words as a new story'

export function StoryPicker({ at, stories, onPick, onClose, keep }: StoryPickerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null))
  const [active, setActive] = useState(0)
  /** The title being asked for, once the keep row was chosen. */
  const [title, setTitle] = useState<string>()
  const [keeping, setKeeping] = useState(false)
  const [problem, setProblem] = useState<string>()
  const id = useId()
  const optionId = (i: number) => `${id}-option-${i}`
  // The keep row comes first; the stories after it.
  const first = keep ? 1 : 0
  const rows = stories.length + first
  const save = async () => {
    const named = title?.trim()
    if (!keep || keeping || !named) return
    setKeeping(true)
    setProblem(undefined)
    const said = await keep.onKeep(named)
    setKeeping(false)
    if (said) setProblem(said)
  }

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
    if (e.key === 'Escape' || (e.key === 'Tab' && title === undefined)) {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (title !== undefined) {
      if (e.key === 'Enter') {
        e.preventDefault()
        void save()
      }
      return
    }
    if (rows === 0) return
    const last = rows - 1
    const next = e.key === 'ArrowDown' ? (active + 1) % rows : e.key === 'ArrowUp' ? (active - 1 + rows) % rows : e.key === 'Home' ? 0 : e.key === 'End' ? last : undefined
    if (next !== undefined) {
      e.preventDefault()
      setActive(next)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      choose(Math.min(active, last))
    }
  }
  const choose = (i: number) => {
    if (keep && i === 0) return setTitle(keep.title)
    const story = stories[i - first]
    if (story) onPick(story)
  }

  const list = (
    <div
      ref={ref}
      role="listbox"
      aria-label="Link a story"
      tabIndex={-1}
      aria-activedescendant={title === undefined && rows > 0 ? optionId(Math.min(active, rows - 1)) : undefined}
      data-story-picker
      // Six 32px rows and the menu's 8px inside: 208px, then it scrolls.
      className="float motion-menu fixed z-[60] max-h-52 w-60 overflow-y-auto overscroll-contain p-2 focus:outline-none"
      style={{ left: at.left, top: at.bottom + GAP }}
      onKeyDown={onKeyDown}
    >
      {title !== undefined ? (
        <div data-keep-story className="flex flex-col gap-1">
          <input
            type="text"
            aria-label="Title of the new story"
            autoFocus
            value={title}
            disabled={keeping}
            maxLength={STORY_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            className={FIELD}
          />
          {problem && (
            <p role="alert" className="text-caption px-1 text-warn">
              {problem}
            </p>
          )}
        </div>
      ) : (
        <>
          {keep && (
            // Its words wrap rather than cut off in the 240px list.
            <div id={optionId(0)} role="option" aria-selected={active === 0} data-keep-option className={cx(ROW, 'py-1.5', active === 0 && 'bg-surface-2')} onPointerMove={() => active !== 0 && setActive(0)} onClick={() => choose(0)}>
              <span className="min-w-0">{KEEP_ROW}</span>
            </div>
          )}
          {stories.length === 0 && !keep ? (
            <div role="option" aria-selected={false} aria-disabled className="text-label flex min-h-8 items-center px-3 font-normal text-muted">
              No stories yet
            </div>
          ) : (
            stories.map((story, s) => {
              const i = s + first
              return (
                <div key={story.id} id={optionId(i)} role="option" aria-selected={i === active} data-story-option className={cx(ROW, i === active && 'bg-surface-2')} onPointerMove={() => i !== active && setActive(i)} onClick={() => onPick(story)}>
                  <span className="min-w-0 truncate">{story.title}</span>
                </div>
              )
            })
          )}
        </>
      )}
    </div>
  )
  // Rendered in place where there is no document: the offline checks read it so.
  return typeof document === 'undefined' ? list : createPortal(list, document.body)
}
