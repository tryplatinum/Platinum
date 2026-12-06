// The command bar: one way to find anything and start anything, on ⌘K (Ctrl+K)
// or "/" from any counselor page and from the sidebar's Search row. It searches
// the data already loaded (lib/quickFind.ts: students, parents, tasks, meetings, files), essays by name and the open student's stories, goes to any page, runs the five New
// actions, and hands what was typed to the assistant without sending it. It is
// an addition: every page keeps its own buttons.

import { Activity, BookOpen, CalendarDays, CircleCheck, FolderOpen, Inbox, PenLine, LayoutTemplate, Paperclip, Plus, Search, Send, Settings, Sun, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { activeStudents, fullName } from '../lib/derive'
import { quickFind } from '../lib/quickFind'
import { readStories } from '../services/stories'
import { useData } from '../store/store'
import { NEW_ACTIONS, runNew } from './actions'
import { openAssistant } from './agent/AgentPanel'
import { Spark } from './Logo'
import { MOD_KEY, useGo } from './motion'
import { usePeek } from './Peek'
import { Portrait } from './Portrait'
import { cx } from './ui'

const OPEN_EVENT = 'platinum:command-bar'

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'))

/** Opens the bar from a button (the sidebar's Search row, the phone's search icon). */
export const openCommandBar = () => window.dispatchEvent(new Event(OPEN_EVENT))

interface Row {
  key: string
  title: string
  caption?: string
  lead: ReactNode
  shortcut?: string
  run: () => void
}
interface Group {
  name: string
  rows: Row[]
}

const PAGES: { label: string; to: string; icon: LucideIcon }[] = [
  { label: 'Today', to: '/app/today', icon: Sun },
  { label: 'Inbox', to: '/app', icon: Inbox },
  { label: 'Students', to: '/app/students', icon: Users },
  { label: 'Meetings', to: '/app/meetings', icon: CalendarDays },
  { label: 'Messages', to: '/app/messages', icon: Send },
  { label: 'Essays', to: '/app/essays', icon: PenLine },
  { label: 'Documents', to: '/app/documents', icon: FolderOpen },
  { label: 'Templates', to: '/app/templates', icon: LayoutTemplate },
  { label: 'Activity', to: '/app/activity', icon: Activity },
  { label: 'Settings', to: '/app/settings', icon: Settings },
]

const icon = (Icon: LucideIcon) => <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
const FOUND_ICON: Record<string, LucideIcon> = { Parents: Users, Tasks: CircleCheck, Meetings: CalendarDays, Files: Paperclip }

export function CommandBar() {
  const [open, setOpen] = useState(false)
  const opener = useRef<Element | null>(null)
  useEffect(() => {
    const show = () => {
      // Not over a window that is already open: that window has the keyboard.
      if (document.querySelector('dialog[open]')) return
      opener.current = document.activeElement
      setOpen(true)
    }
    const onKey = (e: KeyboardEvent) => {
      // "/" opens the bar from any page, as the sidebar's Search row does, unless something is being typed.
      if (e.key === '/' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        if (document.querySelector('dialog[open], [data-command-bar]')) return
        e.preventDefault()
        show()
        return
      }
      if (e.repeat || e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      setOpen((was) => {
        if (was) return false
        if (document.querySelector('dialog[open]')) return false
        opener.current = document.activeElement
        return true
      })
    }
    window.addEventListener(OPEN_EVENT, show)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(OPEN_EVENT, show)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  if (!open) return null
  return (
    <Bar
      onClose={(keep) => {
        setOpen(false)
        // Focus goes back to where it was, unless what was chosen put it somewhere on purpose.
        const from = opener.current
        if (!keep) queueMicrotask(() => from instanceof HTMLElement && from.isConnected && from.focus())
      }}
    />
  )
}

function Bar({ onClose }: { onClose: (keepFocus?: boolean) => void }) {
  const data = useData()
  const go = useGo()
  const peek = usePeek()
  const { pathname } = useLocation()
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  // The student whose pages the bar was opened on: their essays come first, and their stories can be found.
  const openStudent = /^\/app\/students\/([^/]+)/.exec(pathname)?.[1]
  const [stories, setStories] = useState<{ id: string; title: string }[]>([])
  useEffect(() => {
    if (!openStudent) return
    let live = true
    void readStories(openStudent).then((all) => live && setStories(all.filter((s) => s.status === 'kept').map((s) => ({ id: s.id, title: s.title }))))
    return () => {
      live = false
    }
  }, [openStudent])

  const groups = useMemo<Group[]>(() => {
    const text = query.trim()
    const lower = text.toLowerCase()
    const pages: Row[] = PAGES.map((p) => ({ key: `go:${p.to}`, title: p.label, lead: icon(p.icon), run: () => go(p.to) }))
    const actions: Row[] = NEW_ACTIONS.map((a) => ({ key: `new:${a.key}`, title: a.label, lead: icon(a.key === 'student' ? Plus : a.icon), run: () => runNew(a.key) }))
    if (!text)
      return [
        { name: 'Go to', rows: pages },
        { name: 'New', rows: actions },
      ]
    const students = new Map(activeStudents(data).map((s) => [s.id, s]))
    const onStudents = pathname === '/app/students'
    const found: Group[] = quickFind(data, text).map((g) => ({
        name: g.name,
        rows: g.results.map((r) => {
          const student = g.name === 'Students' ? students.get(r.key.slice(2)) : undefined
          return {
            key: r.key,
            title: r.label,
            caption: r.sub,
            lead: student ? <Portrait name={fullName(student)} id={student.id} size={24} /> : icon(FOUND_ICON[g.name] ?? Search),
            // On Students the list stays and the student opens beside it.
            run: () => (student && onStudents ? peek.open(student.id) : go(r.to)),
          }
        }),
      }))
    // Essays by name, the open student's first; stories of the open student.
    const essays: Row[] = data.documents
      .filter((d) => d.kind === 'essay' && d.studentId && students.has(d.studentId) && d.name.toLowerCase().includes(lower))
      .sort((x, y) => Number(y.studentId === openStudent) - Number(x.studentId === openStudent) || x.name.localeCompare(y.name))
      .slice(0, 6)
      .map((d) => ({ key: `essay:${d.id}`, title: d.name, caption: [fullName(students.get(d.studentId!)!), d.target].filter(Boolean).join(' · '), lead: icon(PenLine), run: () => go(`/app/students/${d.studentId}/essays/${d.id}`) }))
    const told: Row[] = stories
      .filter((x) => x.title.toLowerCase().includes(lower))
      .slice(0, 6)
      .map((x) => ({ key: `story:${x.id}`, title: x.title, caption: openStudent && students.get(openStudent) ? fullName(students.get(openStudent)!) : undefined, lead: icon(BookOpen), run: () => go(`/app/students/${openStudent}/stories/${x.id}`) }))
    const matching = [...actions, ...pages].filter((r) => r.title.toLowerCase().includes(lower))
    return [
      ...found,
      ...(essays.length > 0 ? [{ name: 'Essays', rows: essays }] : []),
      ...(told.length > 0 ? [{ name: 'Stories', rows: told }] : []),
      ...(matching.length > 0 ? [{ name: 'Actions', rows: matching }] : []),
      { name: 'Assistant', rows: [{ key: 'ask', title: `Ask the assistant: ${text}`, lead: <Spark size={16} />, shortcut: `${MOD_KEY}J`, run: () => openAssistant(text) }] },
    ]
  }, [query, data, pathname, stories]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = groups.flatMap((g) => g.rows)
  const current = Math.min(at, rows.length - 1)
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, query])

  const choose = (row: Row | undefined) => {
    if (!row) return
    onClose(true)
    row.run()
  }

  return (
    <div className="fixed inset-0 z-[65]" data-command-bar>
      <div aria-hidden className="motion-fade absolute inset-0 bg-[var(--backdrop)]" onClick={() => onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find or do anything"
        className="float motion-rise absolute inset-0 flex flex-col overflow-hidden rounded-none lg:inset-auto lg:left-1/2 lg:top-[18vh] lg:w-[640px] lg:max-w-[calc(100vw-2rem)] lg:-translate-x-1/2 lg:rounded-modal"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            onClose()
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (rows.length > 0) setAt((current + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            choose(rows[current])
          } else if (e.key === 'Tab') {
            // The bar holds the keyboard until it is closed.
            e.preventDefault()
          }
        }}
      >
        <div className="relative flex h-14 shrink-0 items-center border-b border-line">
          <Search size={16} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-5 text-muted" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={rows[current] ? `${id}-${current}` : undefined}
            aria-autocomplete="list"
            aria-label="Find or do anything"
            placeholder="Find or do anything"
            autoComplete="off"
            spellCheck={false}
            className="h-full w-full border-0 bg-transparent pl-12 pr-5 text-[17px] text-ink placeholder:text-faint focus:outline-none"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setAt(0)
            }}
          />
          <button type="button" className="text-label mr-3 min-h-11 shrink-0 px-2 text-accent lg:hidden" onClick={() => onClose()}>
            Close
          </button>
        </div>
        <div ref={list} id={`${id}-list`} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 lg:max-h-[392px] lg:flex-none">
          {groups.map((g) => {
            const start = rows.indexOf(g.rows[0])
            return (
              <div key={g.name} role="group" aria-label={g.name}>
                <div aria-hidden className="text-caption px-3 pb-1 pt-2 text-muted">
                  {g.name}
                </div>
                {g.rows.map((r, i) => {
                  const index = start + i
                  return (
                    <div
                      key={r.key}
                      id={`${id}-${index}`}
                      role="option"
                      aria-selected={index === current}
                      className={cx('flex h-11 cursor-pointer items-center gap-3 rounded-control px-3', index === current && 'bg-surface-2')}
                      onMouseMove={() => index !== current && setAt(index)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(r)}
                    >
                      <span className="flex w-6 shrink-0 justify-center">{r.lead}</span>
                      <span className="text-label min-w-0 truncate text-heading">{r.title}</span>
                      {r.caption && <span className="text-caption min-w-0 flex-1 truncate text-muted">{r.caption}</span>}
                      {r.shortcut && <span className="text-caption ml-auto shrink-0 text-muted">{r.shortcut}</span>}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
