// The contents of one place in the drive: folders first, then files, as a list
// with sortable columns or as a grid of cards.
//
// One click selects a file. Double-click or Enter opens it. A checkbox, shown on
// hover and focus, selects several; Shift extends, and Ctrl or Cmd with A selects
// everything in the place. Each file has a "More" menu, which a right-click also
// opens. Files can be dragged onto a folder. Everything a drag, a double-click
// or a right-click does is also in the menu or the toolbar.

import { ArrowDown, ArrowUp, File, FileImage, FileSpreadsheet, FileText, Folder, Link2, Lock, MoreVertical, StickyNote } from 'lucide-react'
import { useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatBytes, MIME } from '../../../../shared/files'
import { formatDate } from '../../../lib/dates'
import { fullName } from '../../../lib/derive'
import { fileKind, fileTitle, folderOf, isNewFile, isSorting, isStoredFile, isWaiting, needsCheck, uploadedBy, type FileSortKey } from '../../../lib/files'
import { useData, useStore } from '../../../store/store'
import type { ID, StudentDocument } from '../../../types'
import { Portrait } from '../../Portrait'
import { Button, Pill, Thinking, cx } from '../../ui'

/** What a drag of files from the list carries: the ids, as JSON. */
export const DRAG_TYPE = 'application/x-platinum-files'

export const draggedIds = (e: DragEvent): ID[] | undefined => {
  if (!e.dataTransfer.types.includes(DRAG_TYPE)) return undefined
  try {
    // A drag can come from another page that names the same type: only a list of ids is taken.
    const value: unknown = JSON.parse(e.dataTransfer.getData(DRAG_TYPE))
    return Array.isArray(value) ? value.filter((id): id is ID => typeof id === 'string').slice(0, 500) : []
  } catch {
    return []
  }
}

/** A folder, or a student shown as one, in the main pane. */
export interface FolderEntry {
  id: string
  name: string
  /** Where opening it goes. */
  to: string
  count: number
  kind: 'student' | 'folder'
  /** "2 to file", on a student. */
  note?: string
  /** Only the firm's owner can open what is in it. */
  locked?: boolean
  archived?: boolean
  /** Files dragged from the list can be dropped on it. */
  takesFiles?: boolean
}

export function KindIcon({ doc, size = 16 }: { doc: StudentDocument; size?: number }) {
  const Icon = !isStoredFile(doc) ? (doc.url ? Link2 : StickyNote) : doc.mimeType === MIME.pdf ? FileText : doc.mimeType === MIME.xlsx ? FileSpreadsheet : doc.mimeType === MIME.jpeg || doc.mimeType === MIME.png || doc.mimeType === MIME.heic ? FileImage : File
  return <Icon size={size} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
}

export interface EntriesProps {
  folders: FolderEntry[]
  files: StudentDocument[]
  view: 'list' | 'grid'
  /** A flat place (Recent, search results): each file says whose it is and where. */
  flat: boolean
  sort: { key: FileSortKey; descending: boolean }
  onSort: (key: FileSortKey) => void
  selected: ReadonlySet<ID>
  onSelect: (ids: ID[], anchor?: ID) => void
  onOpen: (doc: StudentDocument) => void
  /** Opens the "More" menu for a file, under the button or at the pointer. */
  onMenu: (doc: StudentDocument, at: { x: number; y: number; right?: number }) => void
  /** Files (by id) dropped on a folder. */
  onDropOnFolder: (folderId: string, ids: ID[]) => void
  /** Files from the desktop dropped on a folder. */
  onUploadToFolder: (folderId: string, files: File[]) => void
  onConfirmPlace: (doc: StudentDocument) => void
  onMove: (doc: StudentDocument) => void
  goneFromDrive: (doc: StudentDocument) => boolean
  /** In the selection toolbar's place when nothing is selected: the column headers (list view). */
  toolbar?: ReactNode
  /** Folders are shown as students here. */
  label: string
  /** A short list under its own heading ("To file", "Just added"): the column names are said once, by the main list, so here they are kept for a screen reader only. */
  plain?: boolean
}

// Which columns show is decided by the width of the list itself, not of the window: the rail and the details
// panel take room beside it. A column that does not fit is folded into the line under the name.
const COLUMNS: { key: FileSortKey; label: string; flatOnly?: boolean; className?: string; column?: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'student', label: 'Student', flatOnly: true, className: 'hidden @min-[52rem]:table-cell', column: 'hidden @min-[52rem]:table-column' },
  { key: 'folder', label: 'Folder', flatOnly: true, className: 'hidden @min-[52rem]:table-cell', column: 'hidden @min-[52rem]:table-column' },
  { key: 'addedBy', label: 'Added by', className: 'hidden @2xl:table-cell', column: 'hidden @2xl:table-column' },
  { key: 'date', label: 'Date added', className: 'hidden @md:table-cell', column: 'hidden @md:table-column' },
  { key: 'size', label: 'Size', className: 'hidden @2xl:table-cell', column: 'hidden @2xl:table-column' },
]

export function FileEntries(props: EntriesProps) {
  const { folders, files, view, flat, sort, onSort, selected, onSelect, onOpen, onMenu, onDropOnFolder, onUploadToFolder, toolbar, label } = props
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const anchor = useRef<ID | undefined>(undefined)
  const shifted = useRef(false)
  const [over, setOver] = useState<string>()
  // A file that cannot be acted on yet (the AI is still sorting it) is shown but not selected.
  const pickable = files.filter((d) => !isSorting(d))
  const ids = pickable.map((d) => d.id)

  const range = (to: ID): ID[] => {
    const from = anchor.current && ids.includes(anchor.current) ? anchor.current : to
    const [a, b] = [ids.indexOf(from), ids.indexOf(to)].sort((x, y) => x - y)
    return ids.slice(a, b + 1)
  }
  const pick = (doc: StudentDocument, how: 'only' | 'toggle' | 'range') => {
    if (isSorting(doc)) return
    if (how === 'range') return onSelect(range(doc.id))
    anchor.current = doc.id
    if (how === 'toggle') return onSelect(selected.has(doc.id) ? [...selected].filter((id) => id !== doc.id) : [...selected, doc.id])
    onSelect([doc.id])
  }
  const onClick = (e: MouseEvent, doc: StudentDocument) => {
    if ((e.target as HTMLElement).closest('button, a, input, label')) return
    pick(doc, e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'only')
  }
  const onDouble = (e: MouseEvent, doc: StudentDocument) => {
    if ((e.target as HTMLElement).closest('button, a, input, label')) return
    onOpen(doc)
  }
  const onKeys = (e: KeyboardEvent<HTMLElement>, doc: StudentDocument) => {
    if (e.target !== e.currentTarget) return
    const rows = [...(e.currentTarget.closest('[data-entries]')?.querySelectorAll<HTMLElement>('[data-file]') ?? [])]
    const at = rows.indexOf(e.currentTarget)
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (step && (view === 'grid' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const next = rows[at + step]
      if (!next) return
      e.preventDefault()
      next.focus()
      if (e.shiftKey) onSelect(range(next.dataset.file!))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      onOpen(doc)
    } else if (e.key === ' ') {
      e.preventDefault()
      pick(doc, 'toggle')
    } else if ((e.key === 'a' || e.key === 'A') && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      onSelect(ids)
    } else if (e.key === 'Escape' && selected.size > 0) {
      e.preventDefault()
      onSelect([])
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      const box = e.currentTarget.getBoundingClientRect()
      onMenu(doc, { x: box.left + 24, y: box.top + box.height / 2 })
    }
  }
  const onContext = (e: MouseEvent, doc: StudentDocument) => {
    if (isSorting(doc)) return
    e.preventDefault()
    if (!selected.has(doc.id)) pick(doc, 'only')
    onMenu(doc, { x: e.clientX, y: e.clientY })
  }
  const onDragStart = (e: DragEvent, doc: StudentDocument) => {
    const moving = selected.has(doc.id) ? [...selected] : [doc.id]
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(moving))
    e.dataTransfer.setData('text/plain', fileTitle(doc))
    e.dataTransfer.effectAllowed = 'move'
  }
  /** Makes a folder take files dragged from the list, or files dragged in from the desktop. */
  const dropOn = (folder: FolderEntry) =>
    folder.takesFiles
      ? {
          onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE) && !e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_TYPE) ? 'move' : 'copy'
            setOver(folder.id)
          },
          onDragLeave: () => setOver((id) => (id === folder.id ? undefined : id)),
          onDrop: (e: DragEvent) => {
            const moved = draggedIds(e)
            if (!moved && !e.dataTransfer.files.length) return
            e.preventDefault()
            e.stopPropagation()
            setOver(undefined)
            if (moved) onDropOnFolder(folder.id, moved)
            else onUploadToFolder(folder.id, [...e.dataTransfer.files])
          },
        }
      : {}

  const tags = (doc: StudentDocument) => (
    <>
      {isNewFile(doc) && !needsCheck(doc) && <Pill tone="accent">New</Pill>}
      {needsCheck(doc) && <Pill tone="warn">Check this</Pill>}
      {isWaiting(doc) && <Pill tone="warn">To file</Pill>}
      {props.goneFromDrive(doc) && <Pill>No longer in Drive</Pill>}
    </>
  )
  const who = (doc: StudentDocument) => {
    const student = data.students.find((s) => s.id === doc.studentId)
    return doc.uploadedByKind === 'student_link' ? 'Student link' : uploadedBy(doc, student, me)
  }
  const studentOf = (doc: StudentDocument) => data.students.find((s) => s.id === doc.studentId)
  const folderName = (doc: StudentDocument) => (isWaiting(doc) ? 'Not filed yet' : (folderOf(data, doc)?.name ?? ''))
  const checkbox = (doc: StudentDocument, title: string) => (
    // The box is small; the label around it is the 44px target, and takes no more room than the box.
    <label className="-m-3 flex size-10 shrink-0 cursor-pointer items-center justify-center pointer-coarse:size-11">
      <input
        type="checkbox"
        className={cx(// Always there, muted until ticked: nothing on a row is reachable only by hover.
          'size-5 shrink-0 accent-[var(--color-accent)] focus-visible:opacity-100 group-hover:opacity-100', selected.has(doc.id) ? 'opacity-100' : 'opacity-60')}
        aria-label={`Select ${title}`}
        checked={selected.has(doc.id)}
        // A click with Shift held extends the range. The change that follows that same click is then not a toggle.
        onClick={(e) => {
          shifted.current = e.shiftKey
          if (e.shiftKey) pick(doc, 'range')
        }}
        onChange={() => {
          if (shifted.current) shifted.current = false
          else pick(doc, 'toggle')
        }}
      />
    </label>
  )
  const more = (doc: StudentDocument, title: string) => (
    <button type="button" className="control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:w-11" aria-label={`More actions for ${title}`} title="More actions" aria-haspopup="menu" onClick={(e) => onMenu(doc, under(e.currentTarget))}>
      <MoreVertical size={16} strokeWidth={1.75} aria-hidden />
    </button>
  )
  /** A file filed without a person choosing: the two answers, on the file itself. */
  const checkActions = (doc: StudentDocument) =>
    needsCheck(doc) && (
      <span className="mt-1 flex flex-wrap gap-2">
        <Button onClick={() => props.onConfirmPlace(doc)}>It is in the right place</Button>
        <Button variant="text" onClick={() => props.onMove(doc)}>
          Move to
        </Button>
      </span>
    )

  if (folders.length === 0 && files.length === 0) return null

  // ── Grid ──
  if (view === 'grid') {
    return (
      <div data-entries className="flex flex-col">
        {toolbar}
        {folders.length > 0 && (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-6 gap-y-1 pb-4" aria-label={label}>
            {folders.map((f) => (
              <li key={f.id}>
                <Link
                  to={f.to}
                  {...dropOn(f)}
                  className={cx('row flex min-h-14 items-center gap-3 rounded-control', over === f.id && 'bg-accent-soft outline-2 outline-accent')}
                >
                  {f.kind === 'student' ? <Portrait name={f.name} id={f.id} size={28} /> : <Folder size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="text-row block truncate">{f.name}</span>
                    <span className="nums text-caption block text-muted">
                      {f.count} {f.count === 1 ? 'file' : 'files'}
                      {f.note && ` · ${f.note}`}
                    </span>
                  </span>
                  {f.locked && <Lock size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-label="Only the firm’s owner can open files in this folder" />}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3 border-t border-line pt-4" aria-label="Files">
            {files.map((doc) => {
              const title = fileTitle(doc)
              const on = selected.has(doc.id)
              return (
                <li key={doc.id}>
                  <div
                    data-file={doc.id}
                    tabIndex={0}
                    role="group"
                    aria-label={`${title}${on ? ', selected' : ''}`}
                    draggable={!isSorting(doc)}
                    onDragStart={(e) => onDragStart(e, doc)}
                    onClick={(e) => onClick(e, doc)}
                    onDoubleClick={(e) => onDouble(e, doc)}
                    onKeyDown={(e) => onKeys(e, doc)}
                    onContextMenu={(e) => onContext(e, doc)}
                    className={cx('group relative flex h-full cursor-default flex-col gap-2 rounded-control p-3 text-left', on ? 'bg-accent-soft shadow-[inset_2px_0_0_var(--color-primary)]' : 'hover:bg-surface-2')}
                  >
                    <div className="flex items-start justify-between">
                      {isSorting(doc) ? <span className="size-5" /> : checkbox(doc, title)}
                      {!isSorting(doc) && <span className="-mr-2 -mt-2">{more(doc, title)}</span>}
                    </div>
                    <div className="flex justify-center py-2">
                      <KindIcon doc={doc} size={48} />
                    </div>
                    <p className="text-row line-clamp-2 break-words">{title}</p>
                    <p className="nums text-caption text-muted">
                      {fileKind(doc)} · {formatDate(doc.addedOn)}
                      {flat && studentOf(doc) && ` · ${fullName(studentOf(doc)!)}`}
                    </p>
                    {isSorting(doc) ? <Thinking inline label="Sorting…" /> : <span className="flex flex-wrap gap-1 empty:hidden">{tags(doc)}</span>}
                    {checkActions(doc)}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  // ── List ──
  const columns = COLUMNS.filter((c) => flat || !c.flatOnly)
  const studentsOnly = files.length === 0 && folders.every((f) => f.kind === 'student')
  return (
    <div data-entries className="@container">
      {toolbar}
      <table role="grid" aria-multiselectable="true" className="text-body w-full table-fixed border-collapse text-left" aria-label={label}>
        <colgroup>
          <col />
          {columns.slice(1).map((c) => (
            <col key={c.key} className={cx(c.column, { student: 'w-32', folder: 'w-40', addedBy: 'w-28', date: 'w-28', size: 'w-20', name: '' }[c.key])} />
          ))}
          <col className="w-12" />
        </colgroup>
        {!toolbar && (
          <thead className={props.plain ? 'sr-only' : undefined}>
            {studentsOnly ? (
              // A list of students is not a list of files: two headings, each over what it names.
              <tr className="text-caption border-b border-line text-muted">
                <th scope="col" colSpan={columns.length} className="h-10 p-0 pl-10 font-normal">
                  Student
                </th>
                <th scope="col" className="h-10 p-0 text-right font-normal">
                  Files
                </th>
              </tr>
            ) : (
            <tr className="text-caption border-b border-line text-muted">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx('p-0 font-normal', c.className)} aria-sort={sort.key === c.key ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" className={cx('flex min-h-10 w-full items-center gap-1 whitespace-nowrap text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11 hover:text-heading', c.key === 'name' ? 'pl-[4.25rem]' : 'px-3')} onClick={() => onSort(c.key)}>
                    {c.label}
                    {sort.key === c.key && (sort.descending ? <ArrowDown size={12} strokeWidth={2} aria-hidden /> : <ArrowUp size={12} strokeWidth={2} aria-hidden />)}
                  </button>
                </th>
              ))}
              <th scope="col" className="p-0">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
            )}
          </thead>
        )}
        <tbody>
          {folders.map((f) => (
            <tr key={f.id} {...dropOn(f)} className={cx('border-b border-line', over === f.id && 'bg-accent-soft outline-2 -outline-offset-2 outline-accent')}>
              <td colSpan={columns.length + 1} className="p-0">
                <Link to={f.to} data-folder={f.kind} className="row flex min-h-12 items-center gap-3">
                  {f.kind === 'student' ? <Portrait name={f.name} id={f.id} size={28} /> : <Folder size={16} strokeWidth={1.75} className="ml-10 shrink-0 text-muted" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="text-row">{f.name}</span>
                    {f.archived && <span className="text-caption ml-2 text-muted">Archived</span>}
                  </span>
                  {f.note && <Pill tone="warn">{f.note}</Pill>}
                  {f.locked && (
                    <span title="Only an owner can open these files" className="inline-flex text-muted">
                      <Lock size={16} strokeWidth={1.75} aria-hidden />
                      <span className="sr-only">Only an owner can open these files</span>
                    </span>
                  )}
                  <span className="nums text-caption w-16 shrink-0 text-right text-muted">
                    {f.count} {f.count === 1 ? 'file' : 'files'}
                  </span>
                </Link>
              </td>
            </tr>
          ))}
          {files.map((doc) => {
            const title = fileTitle(doc)
            const on = selected.has(doc.id)
            const student = studentOf(doc)
            return (
              <tr
                key={doc.id}
                data-file={doc.id}
                tabIndex={0}
                aria-selected={on}
                draggable={!isSorting(doc)}
                onDragStart={(e) => onDragStart(e, doc)}
                onClick={(e) => onClick(e, doc)}
                onDoubleClick={(e) => onDouble(e, doc)}
                onKeyDown={(e) => onKeys(e, doc)}
                onContextMenu={(e) => onContext(e, doc)}
                className={cx('group cursor-default border-b border-line', on ? 'bg-accent-soft shadow-[inset_2px_0_0_var(--color-primary)]' : 'hover:bg-surface-2')}
              >
                <td className="h-12 py-2 pl-2 pr-3">
                  <div className="flex items-start gap-3">
                    <span className="flex min-h-7 w-5 shrink-0 items-center">{isSorting(doc) ? null : checkbox(doc, title)}</span>
                    <span className="flex min-h-7 w-4 items-center">
                      <KindIcon doc={doc} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-row min-w-0 break-words">{title}</span>
                        {isSorting(doc) ? <Thinking inline label="Sorting…" /> : tags(doc)}
                      </div>
                      {/* On a narrow screen the other columns are folded into one line under the name. */}
                      <p className="nums text-caption text-muted @2xl:hidden">
                        {[flat && student ? fullName(student) : '', flat ? folderName(doc) : '', who(doc), formatDate(doc.addedOn), doc.sizeBytes !== undefined ? formatBytes(doc.sizeBytes) : ''].filter(Boolean).join(' · ')}
                      </p>
                      {flat && (
                        <p className="hidden text-caption text-muted @2xl:block @min-[52rem]:hidden">{[student ? fullName(student) : 'No student yet', folderName(doc)].filter(Boolean).join(' · ')}</p>
                      )}
                      {!isStoredFile(doc) && <p className="text-caption text-muted">{doc.url ? 'A link: nothing is stored' : 'Name only, no file stored'}</p>}
                      {checkActions(doc)}
                    </div>
                  </div>
                </td>
                {flat && (
                  <td className="hidden truncate px-3 py-2 align-top text-caption @min-[52rem]:table-cell">
                    {student ? (
                      <Link to={`/app/students/${student.id}?tab=documents`} className="tap-link text-accent hover:underline">
                        {fullName(student)}
                      </Link>
                    ) : (
                      <span className="text-muted">No student yet</span>
                    )}
                  </td>
                )}
                {flat && <td className="hidden truncate px-3 py-2 align-top text-caption text-muted @min-[52rem]:table-cell">{folderName(doc)}</td>}
                <td className="hidden truncate px-3 py-2 align-top text-caption text-muted @2xl:table-cell">{who(doc)}</td>
                <td className="nums hidden px-3 py-2 align-top text-caption text-muted @md:table-cell">{formatDate(doc.addedOn)}</td>
                <td className="nums hidden px-3 py-2 align-top text-caption text-muted @2xl:table-cell">{doc.sizeBytes !== undefined ? formatBytes(doc.sizeBytes) : ''}</td>
                <td className="p-0 align-top">{!isSorting(doc) && more(doc, title)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function under(el: Element): { x: number; y: number; right: number } {
  const box = el.getBoundingClientRect()
  return { x: box.left, y: box.bottom + 4, right: box.right }
}
