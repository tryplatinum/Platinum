// What `Link a story or an essay` opens: a field that finds as the person
// types, then the student's stories and essays in two groups. Built like the
// story picker (StoryPicker.tsx): the menu's float surface, 280px wide, 32px
// rows, about eight rows in view and then it scrolls, under the button and
// above it when there is no room below. Arrow keys move, Enter picks, Escape,
// Tab and a press elsewhere close it, and focus goes back to where it was.
// Layout only: the lists and what a pick does come in as props.

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { cx, inputBase } from '../../ui'
import type { StoryPickerProps } from './contract'

const GAP = 4
const EDGE = 8

export interface LinkPickerStory {
  id: string
  title: string
}
export interface LinkPickerEssay {
  id: string
  name: string
  /** A caption after the name: "Halden · Drafting". */
  note?: string
}

export interface LinkPickerProps {
  /**
   * Where to open, in the window: the box of what opened it, as the story picker takes (a DOMRect fits), or a point as
   * the menu takes (`under(el)` fits; `right` lines the picker's right edge up with it).
   */
  at: StoryPickerProps['at'] | { x: number; y: number; right?: number }
  stories: LinkPickerStory[]
  essays: LinkPickerEssay[]
  onPick: (target: { kind: 'story' | 'essay'; id: string }) => void
  onClose: () => void
}

/** The stories and essays whose title, name or note holds what was typed, ignoring case; everything when nothing was typed. */
export function filterTargets(query: string, stories: LinkPickerStory[], essays: LinkPickerEssay[]): { stories: LinkPickerStory[]; essays: LinkPickerEssay[] } {
  const q = query.trim().toLocaleLowerCase()
  if (!q) return { stories, essays }
  const has = (...parts: (string | undefined)[]) => parts.some((p) => p?.toLocaleLowerCase().includes(q))
  return { stories: stories.filter((s) => has(s.title)), essays: essays.filter((e) => has(e.name, e.note)) }
}

/** The anchor as a box: a point is a box with no height, so the picker opens under it and, with no room, above it. */
const anchor = (at: LinkPickerProps['at'], width: number): { top: number; left: number; bottom: number } => ('top' in at ? at : { top: at.y, bottom: at.y, left: at.right !== undefined ? at.right - width : at.x })

/** A small field: the app's input at 32px. */
const FIELD = `${inputBase.replace(/^control /, 'control-sm ')} w-full`

export function LinkPicker({ at, stories, essays, onPick, onClose }: LinkPickerProps) {
  const ref = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null))
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const id = useId()
  const listId = `${id}-list`
  const optionId = (i: number) => `${id}-option-${i}`

  const found = filterTargets(query, stories, essays)
  const rows = [...found.stories.map((s) => ({ kind: 'story' as const, id: s.id, title: s.title, note: undefined as string | undefined })), ...found.essays.map((e) => ({ kind: 'essay' as const, id: e.id, title: e.name, note: e.note }))]
  const current = Math.min(active, rows.length - 1)
  const nothing = stories.length === 0 && essays.length === 0

  // Under what opened it, or above when the window has no room below; kept inside the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const box = anchor(at, width)
    const below = box.bottom + GAP
    const top = below + height > window.innerHeight - EDGE && box.top - GAP - height >= EDGE ? box.top - GAP - height : below
    el.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`
    el.style.left = `${Math.max(EDGE, Math.min(box.left, window.innerWidth - width - EDGE))}px`
    field.current?.focus()
  }, [at])

  useEffect(() => {
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    // The list scrolls on its own; anything else scrolling moves the button away from it.
    const gone = (e: Event) => !(e.target instanceof Node && ref.current?.contains(e.target)) && onClose()
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('resize', gone)
    window.addEventListener('scroll', gone, true)
    const from = opener.current
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('resize', gone)
      window.removeEventListener('scroll', gone, true)
      // Back to what opened it, unless picking moved the focus somewhere on purpose.
      queueMicrotask(() => (!document.activeElement || document.activeElement === document.body) && from?.isConnected && from.focus())
    }
  }, [onClose])

  // The active row stays in view as the keys move it.
  useEffect(() => {
    document.getElementById(`${id}-option-${current}`)?.scrollIntoView({ block: 'nearest' })
  }, [id, current])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (rows.length === 0) return
    const last = rows.length - 1
    const next = e.key === 'ArrowDown' ? (current + 1) % rows.length : e.key === 'ArrowUp' ? (current - 1 + rows.length) % rows.length : undefined
    if (next !== undefined) {
      e.preventDefault()
      setActive(next)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const row = rows[Math.min(current, last)]
      if (row) onPick({ kind: row.kind, id: row.id })
    }
  }

  const option = (row: (typeof rows)[number], i: number) => (
    <div
      key={`${row.kind}:${row.id}`}
      id={optionId(i)}
      role="option"
      aria-selected={i === current}
      data-link-option={row.kind}
      className={cx('text-label flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-3 text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11', i === current && 'bg-surface-2')}
      onPointerMove={() => i !== current && setActive(i)}
      onClick={() => onPick({ kind: row.kind, id: row.id })}
    >
      <span className="min-w-0 truncate">{row.title}</span>
      {row.note && <span className="text-caption ml-auto shrink-0 font-normal text-muted">{row.note}</span>}
    </div>
  )
  const group = (name: 'Stories' | 'Essays', from: number, to: number) =>
    to > from && (
      <div role="group" aria-labelledby={`${id}-${name}`} data-link-group={name}>
        <div id={`${id}-${name}`} role="presentation" className="text-caption px-3 pb-1 pt-2 text-muted">
          {name}
        </div>
        {rows.slice(from, to).map((row, k) => option(row, from + k))}
      </div>
    )
  const line = (words: string) => (
    <div role="option" aria-selected={false} aria-disabled className="text-label flex min-h-8 items-center px-3 font-normal text-muted">
      {words}
    </div>
  )

  // Before it is measured: the 280px width stands in for its own.
  const start = anchor(at, 280)
  const box = (
    <div
      ref={ref}
      data-link-picker
      // The menu's float, 280px wide, the menu's 8px inside.
      className="float motion-menu fixed z-[60] flex w-70 flex-col gap-1 p-2"
      style={{ left: start.left, top: start.bottom + GAP }}
      onKeyDown={onKeyDown}
    >
      <input
        ref={field}
        type="text"
        role="combobox"
        aria-label="Find a story or an essay"
        placeholder="Find a story or an essay"
        aria-expanded
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={rows.length > 0 ? optionId(current) : undefined}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
        }}
        className={FIELD}
      />
      {/* Eight 32px rows: 256px, then it scrolls. */}
      <div id={listId} role="listbox" aria-label="Stories and essays" className="max-h-64 overflow-y-auto overscroll-contain">
        {nothing ? line('Nothing to link yet') : rows.length === 0 ? line('No match') : (
              <>
                {group('Stories', 0, found.stories.length)}
                {group('Essays', found.stories.length, rows.length)}
              </>
            )}
      </div>
    </div>
  )
  // Rendered in place where there is no document: the offline checks read it so.
  return typeof document === 'undefined' ? box : createPortal(box, document.body)
}
