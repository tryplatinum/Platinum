// Quick find, on Today only. It looks through what is already loaded
// (lib/quickFind.ts): students, parents, open tasks, meetings and file names.
// Results are a grouped list under the field. Arrow keys move, Enter opens,
// Escape closes, and "/" puts the cursor in the field from anywhere on the page.

import { Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { quickFind } from '../../lib/quickFind'
import { useData } from '../../store/store'
import { cx, inputBase } from '../ui'

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'))

export function QuickFind({ className }: { className?: string }) {
  const data = useData()
  const navigate = useNavigate()
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const groups = useMemo(() => quickFind(data, query), [data, query])
  const flat = groups.flatMap((g) => g.results)
  const shown = open && query.trim() !== ''
  const at = Math.min(active, Math.max(0, flat.length - 1))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return
      e.preventDefault()
      field.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The row the keys are on stays in view.
  useEffect(() => {
    if (shown) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' })
  }, [at, shown, id])

  const go = (to: string) => {
    setOpen(false)
    setQuery('')
    navigate(to)
  }

  let n = -1
  return (
    <div className={cx('relative', className)}>
      <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={field}
        type="search"
        role="combobox"
        aria-label="Find a student, parent, task, meeting or file"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-activedescendant={shown && flat.length > 0 ? `${id}-${at}` : undefined}
        aria-autocomplete="list"
        aria-keyshortcuts="/"
        autoComplete="off"
        placeholder="Find a student, task or file"
        className={cx(inputBase, 'w-full pl-10 pr-10')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (flat.length === 0) return
            e.preventDefault()
            setOpen(true)
            setActive((at + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length)
          } else if (e.key === 'Enter') {
            if (shown && flat[at]) {
              e.preventDefault()
              go(flat[at].to)
            }
          } else if (e.key === 'Escape' && shown) {
            // Escape closes the list first; the browser's own Escape then clears the field.
            e.preventDefault()
            setOpen(false)
          }
        }}
      />
      {!query && (
        <kbd aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-line-strong px-1.5 font-sans text-xs font-semibold text-muted">
          /
        </kbd>
      )}
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label="Found"
        hidden={!shown}
        // Pressing a result must not take focus from the field before the press lands.
        onMouseDown={(e) => e.preventDefault()}
        className="motion-fade absolute inset-x-0 top-full z-30 mt-1 max-h-[min(28rem,60dvh)] overflow-y-auto overscroll-contain rounded-card border border-line bg-surface py-1 text-left shadow-float"
      >
        {shown && flat.length === 0 && <p className="px-3 py-3 text-sm text-muted">Nothing matches “{query.trim()}”. It looks at students, parents, open tasks, meetings and file names.</p>}
        {shown &&
          groups.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              <p aria-hidden className="flex justify-between px-3 pb-1 pt-2 text-xs font-semibold text-muted">
                <span>{g.name}</span>
                {g.total > g.results.length && (
                  <span className="nums font-medium">
                    {g.results.length} of {g.total}
                  </span>
                )}
              </p>
              {g.results.map((r) => {
                n++
                const i = n
                return (
                  <div key={r.key} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseMove={() => setActive(i)} onClick={() => go(r.to)} className={cx('flex min-h-11 cursor-pointer flex-col justify-center px-3 py-1.5', i === at && 'bg-accent-soft')}>
                    <span className="truncate text-sm font-semibold text-heading">{r.label}</span>
                    <span className="truncate text-xs text-muted">{r.sub}</span>
                  </div>
                )
              })}
            </div>
          ))}
      </div>
      <p role="status" className="sr-only">
        {shown ? (flat.length === 0 ? 'Nothing found' : `${flat.length} found`) : ''}
      </p>
    </div>
  )
}
