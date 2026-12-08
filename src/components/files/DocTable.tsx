// The pieces of the documents table, shared by a student's Documents tab and
// the sidebar Documents page: the table itself (Name, Lives in, Shared,
// Updated, actions), a folder's header row, an entry's row, and an Unsorted
// row. Layout only: what each does is the screen's (useEntryActions).
//
// Columns fold into the line under the name when the table is narrow, as the
// old file list did: decided by the table's own width (a container query), not
// the window's.

import { BookOpen, ChevronDown, ChevronRight, Eye, File as FileIcon, FileImage, FileSpreadsheet, FileText, Folder, FolderOpen, Link2, Lock, MoreHorizontal, PenLine, Plus, Receipt, Sparkles, StickyNote, X } from 'lucide-react'
import { useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { MIME } from '../../../shared/files'
import { formatDate } from '../../lib/dates'
import { livesInLabel, type DocEntry, type FolderGroup } from '../../lib/docEntries'
import { Button, Pill, Thinking, cx } from '../ui'
import { DRAG_TYPE, draggedIds } from './browser/FileEntries'

/** The icon for an entry: accent for essays and stories, muted for the rest. */
export function EntryIcon({ entry }: { entry: DocEntry }) {
  const mime = entry.doc?.mimeType
  const Icon =
    entry.kind === 'essay'
      ? PenLine
      : entry.kind === 'story'
        ? BookOpen
        : entry.kind === 'invoice'
          ? Receipt
          : entry.kind === 'google'
            ? mime === 'application/vnd.google-apps.spreadsheet'
              ? FileSpreadsheet
              : FileText
            : entry.kind === 'link'
              ? entry.doc?.url
                ? Link2
                : StickyNote
              : mime === MIME.pdf
                ? FileText
                : mime === MIME.xlsx
                  ? FileSpreadsheet
                  : mime === MIME.jpeg || mime === MIME.png || mime === MIME.heic
                    ? FileImage
                    : FileIcon
  return <Icon size={16} strokeWidth={1.75} className={cx('shrink-0', entry.kind === 'essay' || entry.kind === 'story' ? 'text-accent' : 'text-muted')} aria-hidden />
}

const day = (iso: string) => (iso ? formatDate(iso.slice(0, 10)) : '')

/** The table: a caption for a screen reader, the column heads, or the selection toolbar in their place. */
export function DocTable({ caption, toolbar, sharedHead = 'Shared', children }: { caption: string; /** Replaces the column heads while anything is selected. */ toolbar?: ReactNode; /** "Who can see" in My files and Firm files: a wider column. */ sharedHead?: string; children: ReactNode }) {
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col />
        {/* A column that does not fit is folded into the line under the name: it takes no width at all. */}
        <col className="w-0 @2xl:w-40" />
        <col className={sharedHead === 'Shared' ? 'w-0 @xl:w-28' : 'w-0 @xl:w-40'} />
        <col className="w-0 @md:w-24" />
        <col className="w-10 pointer-coarse:w-11" />
      </colgroup>
      <thead>
        {toolbar ? (
          <tr className="border-b border-line">
            <th colSpan={5} className="p-0 font-normal">
              {toolbar}
            </th>
          </tr>
        ) : (
          <tr className="text-caption border-b border-line text-muted">
            <th scope="col" className="h-10 p-0 pl-9 font-normal">
              Name
            </th>
            <th scope="col" className="hidden h-10 px-3 font-normal @2xl:table-cell">
              Lives in
            </th>
            <th scope="col" className="hidden h-10 px-3 font-normal @xl:table-cell">
              {sharedHead}
            </th>
            <th scope="col" className="hidden h-10 px-3 font-normal @md:table-cell">
              Updated
            </th>
            <th scope="col" className="p-0">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        )}
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

/** "3 selected" and what can be done to them, in the column heads' place. */
export function SelectionBar({ count, busy, canMove, canDownload, canDelete, onClear, onMove, onDownload, onDelete }: { count: number; busy?: boolean; canMove: boolean; canDownload: boolean; canDelete: boolean; onClear: () => void; onMove: () => void; onDownload: () => void; onDelete: () => void }) {
  return (
    <div role="toolbar" aria-label="Selected documents" className="flex min-h-10 flex-wrap items-center gap-2 py-1">
      <button type="button" className="control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:w-11" aria-label="Clear the selection" title="Clear the selection" onClick={onClear}>
        <X size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <span className="nums text-label text-heading" role="status">
        {count} selected
      </span>
      <span className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <Button disabled={busy || !canMove} onClick={onMove}>
          Move to
        </Button>
        <Button disabled={busy || !canDownload} onClick={onDownload}>
          Download
        </Button>
        <Button variant="danger" disabled={busy || !canDelete} onClick={onDelete}>
          Delete
        </Button>
      </span>
    </div>
  )
}

/** Makes something take entries dragged from the list (by key) and files dragged in from the desktop. */
export function useDropTarget(on?: { entries?: (keys: string[]) => void; files?: (files: File[]) => void }) {
  const [over, setOver] = useState(false)
  if (!on) return { over: false, handlers: {} }
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        const inside = e.dataTransfer.types.includes(DRAG_TYPE)
        if (!(inside && on.entries) && !(e.dataTransfer.types.includes('Files') && on.files)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = inside ? 'move' : 'copy'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        const keys = draggedIds(e)
        if (!keys && !e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        if (keys) on.entries?.(keys)
        else on.files?.([...e.dataTransfer.files])
      },
    },
  }
}

/**
 * A folder's header row: chevron, folder, name, lock, count. An empty folder is
 * muted, says "Empty" and has no chevron, and still takes a drop. "Add" shows
 * on hover or focus. A folder only an owner may open says "Owner only" and does not open.
 */
export function FolderRow({ group, shown, narrowed, open, onToggle, onAdd, onDropEntries, onDropFiles, label }: {
  group: FolderGroup
  /** How many of its entries match the search or filter. */
  shown: number
  narrowed: boolean
  open: boolean
  onToggle: () => void
  onAdd?: (el: HTMLElement) => void
  onDropEntries?: (keys: string[]) => void
  onDropFiles?: (files: File[]) => void
  /** The name to show, when not the folder's own. */
  label?: string
}) {
  const { folder } = group
  const empty = shown === 0
  const takes = !folder.computed && !folder.locked && !folder.archived
  const drop = useDropTarget(takes ? { entries: onDropEntries, files: onDropFiles } : undefined)
  const isOpen = open && !empty && !folder.locked
  const Chevron = isOpen ? ChevronDown : ChevronRight
  const Dir = isOpen ? FolderOpen : Folder
  const count = folder.locked ? 'Owner only' : empty ? (narrowed ? 'No match' : 'Empty') : String(shown)
  return (
    <tr className={cx('border-b border-line', drop.over && 'bg-accent-soft')} {...drop.handlers}>
      <td colSpan={5} className="p-0">
        <div className="group flex min-h-11 items-center gap-2">
          <button type="button" aria-expanded={isOpen} disabled={empty || folder.locked} className="row flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" onClick={onToggle}>
            <Chevron size={16} strokeWidth={1.75} className={cx('shrink-0', empty || folder.locked ? 'text-transparent' : 'text-muted')} aria-hidden />
            <Dir size={16} strokeWidth={1.75} className={cx('shrink-0', empty ? 'text-faint' : 'text-muted')} aria-hidden />
            <span className={cx('text-label min-w-0 truncate', empty ? 'text-muted' : 'text-heading')}>{label ?? folder.name}</span>
            {folder.sensitivity !== 'standard' && (
              <span title="Only an owner can open these files" className="inline-flex shrink-0 text-muted">
                <Lock size={14} strokeWidth={1.75} aria-hidden />
                <span className="sr-only">Owner only</span>
              </span>
            )}
            <span className="nums text-caption shrink-0 text-muted">{count}</span>
          </button>
          {onAdd && takes && (
            <button type="button" aria-label={`Add to ${label ?? folder.name}`} className="text-caption control mr-1 hidden shrink-0 items-center gap-1 rounded-control px-2 text-accent hover:bg-surface-2 focus-visible:inline-flex group-hover:inline-flex group-focus-within:inline-flex pointer-coarse:inline-flex" onClick={(e) => onAdd(e.currentTarget)}>
              <Plus size={14} strokeWidth={1.75} aria-hidden />
              Add
            </button>
          )}
        </div>
      </td>
    </tr>
  )
}

/**
 * One entry: icon, title, "New", the line under it, then Lives in, Shared,
 * Updated and the actions. Clicking the row opens it; Shift and Ctrl or Cmd
 * select. Enter opens, Space selects, the context-menu key opens the menu.
 */
export function EntryRow({ entry, firstName, place, sharedText, selected, flash, onPick, onOpen, onMenu, dragKeys }: {
  entry: DocEntry
  /** The student's first name, for the Shared column. */
  firstName?: string
  /** In a flat list: whose it is and its folder, on the line under the name. */
  place?: string
  /** The Shared column's words when they are not the student's name: "Only you", "Everyone at the firm". */
  sharedText?: string
  selected: boolean
  /** Marked for a moment: the row a link pointed to. */
  flash?: boolean
  onPick: (how: 'only' | 'toggle' | 'range') => void
  onOpen: () => void
  onMenu: (at: { x: number; y: number; right?: number }) => void
  /** What a drag of this row carries: it and the rest of the selection. Absent: not draggable. */
  dragKeys?: () => string[]
}) {
  const sharedWords = sharedText ?? (entry.shared ? (firstName ?? 'Shared') : '')
  const onClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, label')) return
    if (e.shiftKey) return onPick('range')
    if (e.metaKey || e.ctrlKey) return onPick('toggle')
    onOpen()
  }
  const onKeys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return
    const rows = [...(e.currentTarget.closest('table')?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])]
    const at = rows.indexOf(e.currentTarget)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)]
      if (!next) return
      e.preventDefault()
      next.focus()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      onOpen()
    } else if (e.key === ' ') {
      e.preventDefault()
      onPick('toggle')
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const box = e.currentTarget.getBoundingClientRect()
      onMenu({ x: box.left + 24, y: box.top + box.height / 2 })
    }
  }
  return (
    <tr
      data-entry={entry.key}
      tabIndex={0}
      aria-selected={selected}
      draggable={Boolean(dragKeys)}
      onDragStart={(e) => {
        if (!dragKeys) return
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragKeys()))
        e.dataTransfer.setData('text/plain', entry.title)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={onClick}
      onKeyDown={onKeys}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu({ x: e.clientX, y: e.clientY })
      }}
      className={cx('group cursor-pointer border-b border-line outline-none hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:shadow-[inset_2px_0_0_var(--color-accent)]', (selected || flash) && 'bg-accent-soft hover:bg-accent-soft')}
    >
      <td className={'relative h-12 py-2 pl-9 pr-3 pointer-coarse:h-14'}>
        <input
          type="checkbox"
          aria-label={`Select ${entry.title}`}
          checked={selected}
          onChange={() => onPick('toggle')}
          onClick={(e) => e.shiftKey && (e.preventDefault(), onPick('range'))}
          className={cx('absolute left-2 top-1/2 size-4 -translate-y-1/2 opacity-0 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:hidden', selected && 'opacity-100')}
        />
        <div className="flex items-center gap-3">
          <EntryIcon entry={entry} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="text-row min-w-0 break-words">{entry.title}</span>
              {entry.isNew && <Pill tone="accent">New</Pill>}
            </div>
            <p className="nums text-caption text-muted">
              {[entry.what, place].filter(Boolean).join(' · ')}
              {(entry.livesNote?.tone === 'warn' || livesInLabel(entry) !== entry.what) && (
                <span className="@2xl:hidden">
                  {' · '}
                  <span className={entry.livesNote?.tone === 'warn' ? 'text-warn' : undefined}>{entry.livesNote?.tone === 'warn' ? entry.livesNote.text : livesInLabel(entry)}</span>
                </span>
              )}
              {sharedWords && <span className="@xl:hidden"> · {sharedText ?? 'Shared'}</span>}
              {entry.updatedAt && <span className="@md:hidden"> · {day(entry.updatedAt)}</span>}
            </p>
          </div>
        </div>
      </td>
      <td className="hidden px-3 py-2 text-caption @2xl:table-cell">
        <span className="text-heading">{livesInLabel(entry)}</span>
        {entry.livesNote && <span className={cx('block', entry.livesNote.tone === 'warn' ? 'text-warn' : 'text-muted')}>{entry.livesNote.text}</span>}
      </td>
      <td className="hidden px-3 py-2 text-caption text-muted @xl:table-cell">
        {sharedWords &&
          (sharedText ? (
            sharedText
          ) : (
            <span className="inline-flex items-center gap-1" title={`${firstName ?? 'The student'} can see this`}>
              <Eye size={14} strokeWidth={1.75} aria-hidden />
              {firstName}
            </span>
          ))}
      </td>
      <td className="nums hidden px-3 py-2 text-caption text-muted @md:table-cell">{day(entry.updatedAt)}</td>
      <td className="p-0">
        <button
          type="button"
          aria-label={`Actions for ${entry.title}`}
          aria-haspopup="menu"
          className="control flex w-10 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:w-11"
          onClick={(ev) => {
            ev.stopPropagation()
            const box = ev.currentTarget.getBoundingClientRect()
            onMenu({ x: box.left, y: box.bottom + 4, right: box.right })
          }}
        >
          <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </td>
    </tr>
  )
}

/**
 * One Unsorted row: icon, name, one line from the assistant, then the action.
 * `choose` is drawn under the row when "Choose a folder" (or "Choose a student") was pressed.
 */
export function UnsortedRow({ entry, line, primary, onPrimary, chooseLabel = 'Choose a folder', onChoose, choosing, busy, onOpen }: {
  entry: DocEntry
  line: ReactNode
  /** "Accept", "Keep in Test scores", "Choose a student". */
  primary?: string
  onPrimary?: () => void
  chooseLabel?: string
  onChoose?: () => void
  /** The filing fields, inline, when choosing. */
  choosing?: ReactNode
  busy?: boolean
  onOpen?: () => void
}) {
  const sorting = entry.unsorted === 'sorting'
  const name = entry.unsorted === 'needs_folder' ? (entry.doc?.originalFilename ?? entry.title) : entry.title
  return (
    <li data-entry={entry.key} className="border-b border-line">
      <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-2">
        <EntryIcon entry={entry} />
        <div className="min-w-0 flex-1 basis-56">
          {onOpen ? (
            <button type="button" className="text-row min-w-0 break-words text-left hover:underline" onClick={onOpen}>
              {name}
            </button>
          ) : (
            <span className="text-row break-words">{name}</span>
          )}
          {sorting ? (
            <p className="text-caption text-muted">
              <Thinking inline label="Sorting…" />
            </p>
          ) : (
            <p className="text-caption text-muted">
              <Sparkles size={12} strokeWidth={1.75} className="mr-1 inline align-[-1px] text-accent" aria-hidden />
              {line}
            </p>
          )}
        </div>
        {!sorting && primary && (
          <Button busy={busy} onClick={onPrimary}>
            {primary}
          </Button>
        )}
        {!sorting && onChoose && (
          <Button variant="text" aria-expanded={Boolean(choosing)} onClick={onChoose}>
            {chooseLabel}
          </Button>
        )}
      </div>
      {choosing && <div className="motion-rise pb-4 pl-7">{choosing}</div>}
    </li>
  )
}
