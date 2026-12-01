// A small menu: a list of actions that opens from a button ("More", "New") or
// at the pointer on a right-click. Arrow keys move, Enter and Space choose,
// Escape and a click elsewhere close it and give focus back to what opened it.

import { Check } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../ui'

export interface MenuItem {
  label: string
  /** A second, quieter line: why it is off, or what it will do. */
  hint?: string
  icon?: ReactNode
  onChoose?: () => void
  /** A link out, opened in a new tab, in place of an action. */
  href?: string
  disabled?: boolean
  /** The choice in force, in a menu that picks one of several: it is marked. */
  current?: boolean
  danger?: boolean
  /** A line above this item. */
  divide?: boolean
}

export function Menu({ items, at, label, onClose }: { items: MenuItem[]; /** Where to open: under a button's box, or at a point. */ at: { x: number; y: number; right?: number }; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef(document.activeElement as HTMLElement | null)

  // Kept on screen, whatever opened it and wherever.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const left = at.right !== undefined ? at.right - width : at.x
    el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - height - 8))}px`
    ;(el.querySelector<HTMLElement>('[role="menuitem"][aria-current="true"]') ?? el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])'))?.focus()
  }, [at])

  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    // The menu's own list can scroll when it is long.
    const gone = (e: Event) => !(e.target instanceof Node && ref.current?.contains(e.target)) && onClose()
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('resize', gone)
    window.addEventListener('scroll', gone, true)
    const from = opener.current
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('resize', gone)
      window.removeEventListener('scroll', gone, true)
      // Focus goes back to what opened the menu, unless choosing an item moved it somewhere on purpose.
      queueMicrotask(() => (!document.activeElement || document.activeElement === document.body) && from?.isConnected && from.focus())
    }
  }, [onClose])

  const move = (by: number | 'first' | 'last') => {
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])]
    const here = all.indexOf(document.activeElement as HTMLElement)
    const next = by === 'first' ? 0 : by === 'last' ? all.length - 1 : (here + by + all.length) % all.length
    all[next]?.focus()
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className="motion-fade fixed z-50 max-h-[calc(100dvh-1rem)] min-w-52 max-w-[min(20rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-control border border-line-strong bg-surface py-1 shadow-float"
      style={{ left: at.x, top: at.y }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
          return
        }
        const to = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : undefined
        if (to === undefined) return
        e.preventDefault()
        move(to)
      }}
    >
      {items.map((item, i) => {
        const body = (
          <>
            {item.icon && <span className="shrink-0 text-muted">{item.icon}</span>}
            <span className="min-w-0 flex-1">
              <span className="block">{item.label}</span>
              {item.hint && <span className="block text-xs font-normal text-muted">{item.hint}</span>}
            </span>
            {item.current && <Check size={16} strokeWidth={2} className="shrink-0 text-accent" aria-hidden />}
          </>
        )
        const look = cx('flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left text-sm font-medium focus:bg-accent-soft focus:outline-none', item.divide && 'mt-1 border-t border-line pt-2', item.disabled ? 'cursor-not-allowed text-muted' : item.danger ? 'text-bad hover:bg-bad-tint' : 'text-ink hover:bg-surface-2')
        return item.href && !item.disabled ? (
          <a key={`${i}:${item.label}`} role="menuitem" tabIndex={-1} href={item.href} target="_blank" rel="noreferrer" className={look} onClick={onClose}>
            {body}
          </a>
        ) : (
          <button
            key={`${i}:${item.label}`}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-current={item.current || undefined}
            aria-disabled={item.disabled || undefined}
            className={look}
            onClick={() => {
              if (item.disabled) return
              onClose()
              item.onChoose?.()
            }}
          >
            {body}
          </button>
        )
      })}
    </div>,
    document.body,
  )
}

/** Where a menu opens under the button that was pressed: its right edge lined up with the button's. */
export const under = (el: Element): { x: number; y: number; right: number } => {
  const box = el.getBoundingClientRect()
  return { x: box.left, y: box.bottom + 4, right: box.right }
}
