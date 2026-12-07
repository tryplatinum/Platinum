// The plan page's `/` menu: typed as the first character of an empty
// paragraph, it opens at the caret on the float surface the story picker
// uses, with its rows and its size. The focus stays in the page: the arrow
// keys and Enter reach the menu through the editor, Escape closes it, and
// what is typed after the `/` filters it. Layout only: the groups, the
// active row and what a pick does come in as props.

import { useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../ui'
import type { SlashMenuProps } from './contract'

const GAP = 4
const EDGE = 8

export function SlashMenu({ at, groups, active, onPick, onActive }: SlashMenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  const optionId = (item: string) => `${id}-${item}`

  // Under the caret, or above it when the window has no room below; kept inside the window, as the story picker is.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const below = at.bottom + GAP
    const top = below + height > window.innerHeight - EDGE && at.top - GAP - height >= EDGE ? at.top - GAP - height : below
    el.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`
    el.style.left = `${Math.max(EDGE, Math.min(at.left, window.innerWidth - width - EDGE))}px`
    if (active) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
  })

  const menu = (
    <div
      ref={ref}
      role="listbox"
      aria-label="Add to the page"
      aria-activedescendant={active ? optionId(active) : undefined}
      data-slash-menu
      // The story picker's surface and size: 240px, 32px rows, then it scrolls.
      className="float motion-menu fixed z-[60] max-h-52 w-60 overflow-y-auto overscroll-contain p-2 focus:outline-none"
      style={{ left: at.left, top: at.bottom + GAP }}
      // A press on the menu keeps the caret in the page.
      onMouseDown={(e) => e.preventDefault()}
    >
      {groups.map((g, gi) => (
        <div key={g.name} role="group" aria-label={g.name} className={gi > 0 ? 'mt-2' : undefined}>
          <div className="text-caption px-3 text-muted">{g.name}</div>
          {g.items.map((item) => (
            <div
              key={item.id}
              id={optionId(item.id)}
              role="option"
              aria-selected={item.id === active}
              data-slash-option={item.id}
              className={cx('text-label flex min-h-8 cursor-pointer items-center rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11', item.note && 'flex-wrap py-1.5', item.id === active && 'bg-surface-2')}
              onPointerMove={() => item.id !== active && onActive(item.id)}
              onClick={() => onPick(item.id)}
            >
              <span className="min-w-0 truncate">{item.label}</span>
              {/* Why the row cannot be picked yet, on a line of its own under the label. */}
              {item.note && <span className="text-caption basis-full text-muted">{item.note}</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
  // Rendered in place where there is no document: the offline checks read it so.
  return typeof document === 'undefined' ? menu : createPortal(menu, document.body)
}
