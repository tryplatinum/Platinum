// The header's `Linked` button: a link icon with the number of links, and the
// 280px list it opens under itself, grouped ("Uses", "Starting point for",
// "Used in"), with `Link a story or an essay` at the bottom. Layout only: the
// links and what a press on one does come in as props.

import { Link, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { linkCount, type LinkGroup, type LinkTarget } from '../../../../shared/essayWorkspace'

export interface LinkedButtonProps {
  links: LinkGroup[]
  onOpenLink: (target: LinkTarget) => void
  /** Absent: not offered (a student). */
  onAddLink?: () => void
  /** What the list belongs to, for its name and hover text. Default `essay`. */
  what?: 'essay' | 'story'
  /** Given: a row whose link a person can remove (it has a `linkId`) shows a remove button on hover or focus. */
  onRemoveLink?: (target: LinkTarget) => void
}

/** "What this essay is linked to", "What this story is linked to". */
export const linkedName = (what: 'essay' | 'story' = 'essay') => `What this ${what} is linked to`

/** The row's remove button: quiet, 24px, seen only while the pointer or the focus is in the row (always on a touch screen). */
const REMOVE = 'flex size-6 shrink-0 items-center justify-center rounded-control text-muted opacity-0 hover:bg-surface-2 hover:text-heading focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:opacity-100'

const ITEM = '[data-linked-item]'

/**
 * Linked and More, as the reference draws them: no fill, quiet text (the reference's #3d4b5f; `muted` is the nearest token), 32px, 10px each side, and the
 * reference's 6px between the icon and the count. ui.tsx has no such variant.
 */
export const HEADER_BUTTON = 'text-caption control-sm inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 font-medium text-muted hover:bg-surface-2 hover:text-heading'

/** Linked: quiet like More while its list is closed, links or none; the hover fill stays while the list is open. */
const LINKED_BUTTON = `${HEADER_BUTTON} aria-expanded:bg-surface-2 aria-expanded:text-heading`

export function LinkedButton({ links, onOpenLink, onAddLink, what = 'essay', onRemoveLink }: LinkedButtonProps) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const count = linkCount(links)

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  // A press anywhere outside closes the list and gives focus back to the button.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', away, true)
    box.current?.querySelector<HTMLElement>(ITEM)?.focus()
    return () => document.removeEventListener('pointerdown', away, true)
  }, [open])

  return (
    <span
      ref={box}
      className="relative inline-flex shrink-0"
      onBlur={(e) => {
        // Tabbing out of the list closes it, as leaving any popover does.
        if (open && e.relatedTarget instanceof Node && !box.current?.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className={LINKED_BUTTON}
        title={linkedName(what)}
        aria-label={`Linked, ${count}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        <Link size={16} strokeWidth={1.75} aria-hidden />
        <span className="nums">{count}</span>
      </button>
      {open && (
        <LinkedList
          id={id}
          links={links}
          what={what}
          onRemoveLink={onRemoveLink}
          onOpenLink={(target) => {
            close(false)
            onOpenLink(target)
          }}
          onAddLink={
            onAddLink &&
            (() => {
              close(false)
              onAddLink()
            })
          }
          onEscape={() => close(true)}
          className="absolute right-0 top-full z-50 mt-1.5"
        />
      )}
    </span>
  )
}

/**
 * The list itself, exported so the offline checks can read it without a
 * browser to open it in.
 */
export function LinkedList({ id, links, onOpenLink, onAddLink, what = 'essay', onRemoveLink, onEscape, className }: LinkedButtonProps & { id?: string; onEscape?: () => void; className?: string }) {
  const groups = links.filter((g) => g.items.length > 0)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onEscape?.()
      return
    }
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>(ITEM)]
    const here = all.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (here + 1) % all.length : e.key === 'ArrowUp' ? (here - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : undefined
    if (next === undefined || all.length === 0) return
    e.preventDefault()
    all[next]?.focus()
  }

  return (
    // The float surface is the one Menu uses: this, menus and the peek are the only things with a shadow.
    // The reference's .card: a 1px line, 10px corners (no radius token holds 10) and 10px 12px inside.
    <div id={id} role="dialog" aria-label={linkedName(what)} data-linked-list className={`float w-70 rounded-[10px] border border-line whitespace-normal px-3 py-2.5 ${className ?? ''}`} onKeyDown={onKeyDown}>
      {groups.length === 0 && <p className="text-caption text-muted">Nothing linked yet</p>}
      {groups.map((g, gi) => (
        <div key={g.name} role="group" aria-label={g.name} className={gi > 0 ? 'mt-2' : undefined}>
          <div className="text-caption text-muted">{g.name}</div>
          <ul>
            {g.items.map((item) => (
              <li key={`${item.kind}:${item.id}`} className={onRemoveLink && item.linkId ? 'group flex min-h-7 items-center gap-2' : 'flex min-h-7 items-center gap-2'}>
                <button type="button" data-linked-item className="min-w-0 truncate text-left text-sm text-accent hover:underline" onClick={() => onOpenLink(item)}>
                  {item.title}
                </button>
                {item.note && <span className="text-caption ml-auto shrink-0 text-muted">{item.note}</span>}
                {onRemoveLink && item.linkId && (
                  <button type="button" data-linked-remove aria-label={`Remove link to ${item.title}`} title={`Remove link to ${item.title}`} className={item.note ? `-mr-1 ${REMOVE}` : `-mr-1 ml-auto ${REMOVE}`} onClick={() => onRemoveLink(item)}>
                    <X size={16} strokeWidth={1.75} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {onAddLink && (
        <div className="mt-2 border-t border-line pt-2">
          <button type="button" data-linked-item className="text-left text-sm text-accent hover:underline" onClick={onAddLink}>
            Link a story or an essay
          </button>
        </div>
      )}
    </div>
  )
}
