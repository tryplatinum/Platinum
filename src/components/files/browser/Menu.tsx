// A small menu: a list of actions that opens from a button ("More", "New") or
// at the pointer on a right-click. Arrow keys move, Enter and Space choose,
// Escape and a click elsewhere close it and give focus back to what opened it.
// With `search`, a field at the top narrows the items by their words as typed.

import { Check } from 'lucide-react'
import { menuClosed, rememberMenuOpener } from '../../../lib/menuOpener'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { safeHref } from '../../../../shared/safeUrl'
import { cx, inputClass } from '../../ui'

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

export function Menu({ items: all, at, label, onClose, header, search }: { items: MenuItem[]; /** Where to open: under a button's box, or at a point. `bottom` opens it upward from that line. */ at: { x: number; y: number; right?: number; bottom?: number }; label: string; onClose: () => void; /** Lines above the items that cannot be chosen: whose menu it is. */ header?: ReactNode; /** A field at the top that narrows the items as typed: its name, said to a screen reader. */ search?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const opener = useRef(document.activeElement as HTMLElement | null)
  const [typed, setTyped] = useState('')
  const wanted = typed.trim().toLowerCase()
  const items = search && wanted ? all.filter((item) => item.label.toLowerCase().includes(wanted)) : all

  // Kept on screen, whatever opened it and wherever.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const left = at.right !== undefined ? at.right - width : at.x
    el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.bottom !== undefined ? at.bottom - height : at.y, window.innerHeight - height - 8))}px`
    if (search) el.querySelector<HTMLElement>('input')?.focus()
    else (el.querySelector<HTMLElement>('[role="menuitem"][aria-current="true"]') ?? el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])'))?.focus()
  }, [at, search])

  useEffect(() => {
    if (ref.current) rememberMenuOpener(ref.current, opener.current)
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
      menuClosed(from)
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
      className="float motion-menu fixed z-[60] max-h-[calc(100dvh-1rem)] min-w-52 max-w-[min(20rem,calc(100vw-1rem))] overflow-y-auto overscroll-contain p-2"
      style={{ left: at.x, top: at.y }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
          return
        }
        // In the search field Home and End move along what is typed.
        const field = e.target instanceof HTMLInputElement
        const to = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' && !field ? 'first' : e.key === 'End' && !field ? 'last' : undefined
        if (to === undefined) return
        e.preventDefault()
        move(to)
      }}
    >
      {header && <div className="text-caption px-3 pb-2 pt-1 text-muted">{header}</div>}
      {search && (
        <div className="px-1 pb-2">
          <input type="search" aria-label={search} placeholder="Search" className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
      )}
      {items.map((item, i) => {
        const body = (
          <>
            {item.icon && <span className="shrink-0 text-muted">{item.icon}</span>}
            <span className="min-w-0 flex-1">
              <span className="block">{item.label}</span>
              {item.hint && <span className="text-caption block text-muted">{item.hint}</span>}
            </span>
            {item.current && <Check size={16} strokeWidth={2} className="shrink-0 text-accent" aria-hidden />}
          </>
        )
        const look = cx('text-label flex min-h-9 w-full items-center gap-3 rounded-control px-3 py-1 text-left focus:bg-surface-2 focus:outline-none pointer-coarse:min-h-11 pointer-coarse:min-w-11', item.disabled ? 'cursor-not-allowed text-muted' : item.danger ? 'text-bad hover:bg-surface-2' : 'text-ink hover:bg-surface-2')
        const rule = item.divide && i > 0 ? <div key={`rule:${i}`} role="separator" className="mx-3 my-1 h-px bg-line" /> : null
        // A link in a menu goes only where a saved address may go; anything else is not a link.
        const href = item.href ? safeHref(item.href) : undefined
        const row = href && !item.disabled ? (
          <a key={`${i}:${item.label}`} role="menuitem" tabIndex={-1} href={href} target={href.startsWith('mailto:') ? undefined : '_blank'} rel="noopener noreferrer" className={look} onClick={onClose}>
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
        return rule ? [rule, row] : row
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

/** Where a menu opens above the button that was pressed: for a button at the bottom of the window. */
export const above = (el: Element): { x: number; y: number; bottom: number } => {
  const box = el.getBoundingClientRect()
  return { x: box.left, y: box.top, bottom: box.top - 4 }
}

/**
 * What a button needs to open a menu the moment the mouse goes down, and from
 * the keyboard on Enter or Space: `<button {...opensMenu(open)}>`.
 */
export const opensMenu = (open: (el: HTMLElement) => void) => ({
  'aria-haspopup': 'menu' as const,
  onMouseDown: (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus()
    open(e.currentTarget)
  },
  // A press from the keyboard arrives as a click with no mouse behind it.
  onClick: (e: MouseEvent<HTMLElement>) => e.detail === 0 && open(e.currentTarget),
})
