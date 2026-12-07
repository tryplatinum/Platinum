// The file browser: Documents laid out like a drive. The firm-wide screen starts
// at the top; a student's Documents tab starts inside that student.
//
// The shape is fixed by the data. The top level is students. Each student holds
// the firm's folders (documentTypes, in the firm's order). Each folder holds
// files. Folders are the firm's and are edited in Settings: there are no nested
// folders and no per-student folders.
//
// Places, all in the address so a link opens the same thing:
//   (nothing)            All students            ?student=<id>            inside a student
//   ?student=&folder=    inside a folder         ?folder=<id>             that folder across every student
//   ?place=tofile        uploads waiting for a person, and files to check
//   ?place=recent        filed files, newest first
//   ?place=drive         files copied from Google Drive
//   ?q=<words>           search results
//
// Every action is the file row's own (ops.ts): the store's fileDocument,
// renameFile, deleteFile and openFile. Nothing here talks to storage.

import { ArrowLeft, ChevronRight, LayoutGrid, List, PanelRight, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { activeStudents, fullName } from '../../../lib/derive'
import { canAcceptSuggestion, driveFiles, fileTitle, filesToFile, folderById, folderOf, isSorting, isStoredFile, isWaiting, listableFiles, recentFiles, searchFiles, sortFiles, studentFiles, studentFolders, type FileSortKey } from '../../../lib/files'
import { safeHref } from '../../../../shared/safeUrl'
import { useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student, StudentDocument } from '../../../types'
import { DriveFolders, goneFromDrive, useLinkedFolders } from '../../google/DriveFolders'
import { MotionList, useRoomFor } from '../../motion'
import { Button, Empty, Field, Modal, ModalFooter, RuledHeading, ScrollRow, cx, inputClass, searchClass, useConfirm, useToast } from '../../ui'
import { FilingRow } from '../FilingRow'
import { addFiles } from '../Tray'
import { FileDetails } from './DetailsPanel'
import { DRAG_TYPE, FileEntries, draggedIds, type FolderEntry } from './FileEntries'
import { Menu, type MenuItem } from './Menu'
import { MoveDialog } from './MoveDialog'
import { useNewMenu, type NewContext } from './NewMenu'
import { PreviewWindow } from './PreviewWindow'
import { confirmPlace, downloadFile, moveToFolder, reasonOf, remove, rename } from './ops'

type Place = 'all' | 'student' | 'folder' | 'folderAll' | 'tofile' | 'recent' | 'drive' | 'search'

const ICON_BUTTON = 'control flex w-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:w-11'

const VIEW_KEY = 'platinum.documents.view'
const savedView = (): 'list' | 'grid' => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

/** A place with nothing in it, or a line about the folder: a ruled row, never a loose line. */
const EMPTY_ROW = 'text-caption flex min-h-10 items-center border-b border-line text-muted'

/** The room the details panel needs beside the list. Narrower, it opens as a sheet. */
const ROOM_FOR_DETAILS = 980

export function FileBrowser({ student: fixed, header }: { /** A student's Documents tab: the browser starts, and stays, inside this student. */ student?: Student; /** The page's header, given the browser's buttons and its search: Documents puts Upload at the top right of the page. */ header?: (parts: { actions: ReactNode; toolbar: ReactNode }) => ReactNode }) {
  const data = useData()
  const toast = useToast()
  const confirm = useConfirm()
  const { refreshFiles, fileDocument } = useStore.getState()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const [params, setParams] = useSearchParams()
  const frame = useRef<HTMLDivElement>(null)
  const roomy = useRoomFor(frame, ROOM_FOR_DETAILS)

  // ── Where we are ──
  const studentId = fixed?.id ?? params.get('student') ?? ''
  const student = fixed ?? (studentId ? data.students.find((s) => s.id === studentId) : undefined)
  const folderId = params.get('folder') ?? ''
  const folder = folderId ? folderById(data, folderId) : undefined
  // What is typed in the search box decides what is shown, at once. The address follows it, so a search can be linked to.
  const [typed, setTyped] = useState(() => params.get('q') ?? '')
  const query = typed
  const wanted = params.get('place')
  const place: Place = query.trim() ? 'search' : wanted === 'tofile' || wanted === 'recent' || wanted === 'drive' ? wanted : student && folder ? 'folder' : student ? 'student' : folder ? 'folderAll' : 'all'
  /** The student the lists are narrowed to: always inside a student's tab, and inside a student on the firm-wide screen. */
  const scope = fixed?.id ?? (place === 'student' || place === 'folder' ? student?.id : undefined)

  /** An address inside the browser. On a student's tab the tab itself is kept. */
  const address = useCallback(
    (next: { student?: string; folder?: string; place?: string; q?: string }) => {
      const out = new URLSearchParams()
      const tab = params.get('tab')
      if (tab) out.set('tab', tab)
      if (!fixed && next.student) out.set('student', next.student)
      for (const key of ['folder', 'place', 'q'] as const) if (next[key]) out.set(key, next[key])
      const text = out.toString()
      return text ? `?${text}` : fixed ? '?tab=documents' : '?'
    },
    [params, fixed],
  )
  const top = fixed ? address({}) : '/app/documents'

  // ── View, sort, selection ──
  const [view, setView] = useState<'list' | 'grid'>(savedView)
  const chooseView = (next: 'list' | 'grid') => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Not remembered: private browsing, or storage is off.
    }
  }
  const [details, setDetails] = useState(false)
  const [sort, setSort] = useState<{ key: FileSortKey; descending: boolean }>({ key: 'date', descending: true })
  const [selected, setSelected] = useState<ReadonlySet<ID>>(new Set())
  const where = `${place}:${scope ?? ''}:${folderId}:${query}`
  useEffect(() => setSelected(new Set()), [where])
  // The box follows the address only when the address changes by itself (a link, Back). The addresses this box
  // put there itself arrive a moment later, one keystroke behind, and must not take a letter back out.
  const sent = useRef<string[]>([])
  const inAddress = params.get('q') ?? ''
  useEffect(() => {
    const mine = sent.current.indexOf(inAddress)
    if (mine >= 0) sent.current = sent.current.slice(mine + 1)
    else if (inAddress !== typed) setTyped(inAddress)
  }, [inAddress]) // eslint-disable-line react-hooks/exhaustive-deps
  const search = (words: string) => {
    setTyped(words)
    sent.current.push(words.trim() ? words : '')
    const next = new URLSearchParams(params)
    if (words.trim()) next.set('q', words)
    else next.delete('q')
    setParams(next, { replace: true })
  }

  // ── Google Drive: linked folders show inside a student, and say which Drive files have gone ──
  const google = useGoogleStatus()
  const linked = useLinkedFolders(student?.id ?? '', Boolean(google?.available && student && (place === 'student' || place === 'folder' || fixed)))
  const gone = useMemo(() => goneFromDrive(linked.folders), [linked.folders])
  const isGone = useCallback((d: StudentDocument) => Boolean(d.driveFileId && gone.has(d.driveFileId)), [gone])

  // A student's upload shows as "Sorting…" until the AI has filed it: look again every few seconds while one is.
  const sorting = data.documents.filter(isSorting).length
  useEffect(() => {
    if (sorting === 0) return
    const timer = setInterval(() => void refreshFiles(), 4000)
    return () => clearInterval(timer)
  }, [sorting]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── What this place holds ──
  const toFile = filesToFile(data, scope ?? fixed?.id)
  const inStudent = student && (place === 'student' || place === 'folder') ? studentFolders(data, student.id) : undefined
  const [showEmpty, setShowEmpty] = useState(false)
  const { folders, files, flat } = useMemo((): { folders: FolderEntry[]; files: StudentDocument[]; flat: boolean } => {
    switch (place) {
      case 'all':
        return {
          flat: false,
          files: [],
          folders: activeStudents(data).map((s) => {
            const waiting = filesToFile(data, s.id)
            const count = waiting.waiting.length + waiting.check.length
            return { id: s.id, name: fullName(s), to: address({ student: s.id }), count: studentFiles(data, s.id).length, kind: 'student' as const, note: count ? `${count} to file` : undefined }
          }),
        }
      case 'student':
        return {
          flat: false,
          files: inStudent?.loose ?? [],
          folders: (inStudent?.folders ?? [])
            .filter((g) => showEmpty || g.docs.length > 0)
            .map((g) => ({ id: g.folder.id, name: g.folder.name, to: address({ student: student!.id, folder: g.folder.id }), count: g.docs.length, kind: 'folder' as const, locked: g.folder.sensitivity !== 'standard', archived: Boolean(g.folder.archivedAt), takesFiles: !g.folder.archivedAt })),
        }
      case 'folder':
        return { flat: false, folders: [], files: inStudent?.folders.find((g) => g.folder.id === folderId)?.docs ?? [] }
      case 'folderAll':
        return { flat: true, folders: [], files: listableFiles(data).filter((d) => d.studentId && !isWaiting(d) && !isSorting(d) && folderOf(data, d)?.id === folderId) }
      case 'recent':
        return { flat: !fixed, folders: [], files: recentFiles(data, scope) }
      case 'drive':
        return { flat: !fixed, folders: [], files: driveFiles(data, scope) }
      case 'search':
        return { flat: true, folders: [], files: searchFiles(data, query, fixed?.id) }
      default:
        return { flat: false, folders: [], files: [] }
    }
  }, [place, data, address, inStudent, showEmpty, student, folderId, fixed, scope, query])
  // Recent and search results come newest first; a column header changes that.
  const [sorted, setSorted] = useState(false)
  useEffect(() => setSorted(false), [where])
  const shown = useMemo(() => (sorted || place === 'folder' || place === 'folderAll' || place === 'student' ? sortFiles(data, files, sort.key, sort.descending, me) : files), [sorted, place, data, files, sort, me])
  const onSort = (key: FileSortKey) => {
    setSorted(true)
    setSort((s) => ({ key, descending: s.key === key ? !s.descending : key === 'date' || key === 'size' }))
  }
  const byId = (id: ID) => data.documents.find((d) => d.id === id)
  const chosen = [...selected].flatMap((id) => byId(id) ?? [])
  // A file that left (filed elsewhere, deleted by a colleague) is no longer selected.
  useEffect(() => {
    if ([...selected].some((id) => !data.documents.some((d) => d.id === id))) setSelected(new Set([...selected].filter((id) => data.documents.some((d) => d.id === id))))
  }, [data.documents, selected])

  // ── Doing things ──
  const [problem, setProblem] = useState<string>()
  const [menu, setMenu] = useState<{ doc: StudentDocument; at: { x: number; y: number; right?: number } }>()
  const [moving, setMoving] = useState<StudentDocument[]>()
  const [renaming, setRenaming] = useState<{ doc: StudentDocument; title: string }>()
  const [preview, setPreview] = useState<{ ids: ID[]; open: ID }>()
  const [busy, setBusy] = useState(false)

  /** Does the same thing to each file, one by one through its own store action. Failures are listed by name. */
  const each = async (docs: StudentDocument[], work: (doc: StudentDocument) => Promise<unknown>, done: (count: number) => string) => {
    setBusy(true)
    setProblem(undefined)
    const failed: string[] = []
    let last: unknown
    for (const doc of docs) {
      try {
        last = await work(doc)
      } catch (e) {
        failed.push(`“${fileTitle(doc)}”: ${reasonOf(e)}`)
      }
    }
    setBusy(false)
    const ok = docs.length - failed.length
    if (failed.length) setProblem(`${ok > 0 ? `${done(ok)} ` : ''}${failed.length === 1 ? 'One could not be done' : `${failed.length} could not be done`}: ${failed.join(' ')}`)
    else toast(docs.length === 1 && typeof last === 'string' ? last : done(ok))
  }
  const moveTo = (docs: StudentDocument[], typeId: ID) => {
    const name = folderById(data, typeId)?.name ?? 'the folder'
    // A file already there is left alone.
    const todo = docs.filter((d) => isWaiting(d) || folderOf(data, d)?.id !== typeId || d.typeId !== typeId)
    if (todo.length === 0) return toast(docs.length === 1 ? `It is already in ${name}.` : `They are already in ${name}.`)
    void each(todo, (doc) => moveToFolder(doc, typeId), (n) => `Moved ${n} ${n === 1 ? 'file' : 'files'} to ${name}.`)
  }
  const deleteThese = async (docs: StudentDocument[]) => {
    if (docs.length === 0) return
    const stored = docs.filter(isStoredFile).length
    const one = docs.length === 1 ? docs[0] : undefined
    const yes = await confirm(
      one
        ? isStoredFile(one)
          ? { title: 'Delete file', body: `Delete “${fileTitle(one)}”? The file is removed for good.`, action: 'Delete file' }
          : { title: 'Remove from the list', body: `Remove “${fileTitle(one)}”?`, action: 'Remove' }
        : { title: `Delete ${docs.length} files`, body: `Delete these ${docs.length}? ${stored === docs.length ? 'The files are removed for good.' : `${stored} stored ${stored === 1 ? 'file is' : 'files are'} removed for good; the rest are links or names, taken off the list.`}`, action: `Delete ${docs.length}` },
    )
    if (!yes) return
    await each(docs, remove, (n) => `Deleted ${n} ${n === 1 ? 'file' : 'files'}.`)
  }
  const downloadThese = (docs: StudentDocument[]) => void each(docs, downloadFile, (n) => `Downloading ${n} ${n === 1 ? 'file' : 'files'}.`)
  const open = (doc: StudentDocument, list: StudentDocument[] = shown) => {
    // A link opens in a new tab, as it always did. Everything else opens here.
    if (!isStoredFile(doc) && doc.url) {
      const href = safeHref(doc.url)
      if (href) window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    const ids = list.filter((d) => !isSorting(d)).map((d) => d.id)
    setPreview({ ids: ids.includes(doc.id) ? ids : [doc.id], open: doc.id })
  }

  const menuItems = (doc: StudentDocument): MenuItem[] => {
    // A menu opened on one of several selected files acts on all of them.
    const many = selected.has(doc.id) && selected.size > 1 ? chosen : undefined
    if (many)
      return [
        { label: `Move ${many.length} to`, onChoose: () => setMoving(many) },
        { label: `Download ${many.length}`, onChoose: () => downloadThese(many) },
        { label: `Delete ${many.length}`, danger: true, divide: true, onChoose: () => void deleteThese(many) },
      ]
    const stored = isStoredFile(doc)
    return [
      { label: 'Open', onChoose: () => open(doc) },
      { label: 'Rename', onChoose: () => setRenaming({ doc, title: fileTitle(doc) }) },
      ...(isWaiting(doc) ? [] : [{ label: 'Move to', onChoose: () => setMoving([doc]) }]),
      { label: 'Download', disabled: !stored, hint: stored ? undefined : 'Nothing is stored for this one', onChoose: () => downloadThese([doc]) },
      ...(doc.source === 'google_drive' && doc.driveUrl ? [{ label: 'Open in Drive', href: doc.driveUrl }] : []),
      { label: 'Details', onChoose: () => (setSelected(new Set([doc.id])), setDetails(true)) },
      { label: stored ? 'Delete' : 'Remove from the list', danger: true, divide: true, onChoose: () => void deleteThese([doc]) },
    ]
  }

  // ── Files dropped from the desktop: an upload, for the student and folder we are in ──
  const here: NewContext = { studentId: scope ?? fixed?.id, folderId: place === 'folder' ? folderId : undefined }
  const newMenu = useNewMenu({ student, onLinked: linked.linked })
  const [dropping, setDropping] = useState(false)
  const paneDrop = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(DRAG_TYPE)) return
      e.preventDefault()
      setDropping(true)
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false),
    onDrop: (e: DragEvent) => {
      setDropping(false)
      if (!e.dataTransfer.files.length || e.dataTransfer.types.includes(DRAG_TYPE)) return
      e.preventDefault()
      addFiles([...e.dataTransfer.files], here)
    },
  }

  // ── The rail ──
  const fresh = recentFiles(data, fixed?.id).filter((d) => !d.openedAt && d.fileStatus === 'filed').length
  const toFileCount = filesToFile(data, fixed?.id)
  const places: { key: Place; label: string; to: string; count?: number; hint?: string }[] = [
    { key: 'tofile', label: 'To file', to: address({ place: 'tofile' }), count: toFileCount.waiting.length + toFileCount.check.length, hint: 'to file' },
    { key: 'recent', label: 'Recent', to: address({ place: 'recent' }), count: fresh, hint: 'new' },
    fixed ? { key: 'student', label: 'Folders', to: top } : { key: 'all', label: 'All students', to: top },
    { key: 'drive', label: 'From Google Drive', to: address({ place: 'drive' }), count: driveFiles(data, fixed?.id).length },
  ]
  const current: Place = place === 'folder' || place === 'student' ? (fixed ? 'student' : 'all') : place === 'folderAll' ? 'all' : place
  const reconnect = google?.available && google.connected && google.reconnect

  // ── The breadcrumb ──
  const crumbs: { label: string; to?: string; drop?: 'student' | { folder: ID } }[] =
    place === 'search'
      ? [{ label: 'Search results' }]
      : [
          ...(fixed ? [] : [{ label: 'Documents', to: top }]),
          ...(place === 'tofile' ? [{ label: 'To file' }] : place === 'recent' ? [{ label: 'Recent' }] : place === 'drive' ? [{ label: 'From Google Drive' }] : []),
          ...(place === 'folderAll' && folder ? [{ label: `${folder.name}, every student` }] : []),
          ...((place === 'student' || place === 'folder') && student ? [{ label: fixed ? 'Folders' : fullName(student), to: place === 'folder' ? address({ student: student.id }) : undefined, drop: 'student' as const }] : []),
          ...(place === 'folder' && folder ? [{ label: folder.name, drop: { folder: folder.id } }] : []),
        ]
  const [overCrumb, setOverCrumb] = useState<number>()
  const crumbDrop = (i: number, target: NonNullable<(typeof crumbs)[number]['drop']>) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE) && !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      setOverCrumb(i)
    },
    onDragLeave: () => setOverCrumb(undefined),
    onDrop: (e: DragEvent) => {
      const ids = draggedIds(e)
      if (!ids && !e.dataTransfer.files.length) return
      e.preventDefault()
      e.stopPropagation()
      setOverCrumb(undefined)
      setDropping(false)
      if (!ids) return addFiles([...e.dataTransfer.files], { studentId: student?.id, folderId: target === 'student' ? undefined : target.folder })
      const docs = ids.flatMap((id) => byId(id) ?? [])
      // Onto a folder: moved there. Onto the student: there is no folder to move to yet, so the counselor is asked which.
      if (target === 'student') setMoving(docs)
      else moveTo(docs, target.folder)
    },
  })

  // ── To file: what is waiting, with "Yes to all suggestions" ──
  const acceptable = toFile.waiting.filter((d) => canAcceptSuggestion(data, d))
  const yesToAll = () =>
    void each(acceptable, (doc) => fileDocument(doc.id, { typeId: doc.aiSuggestion!.typeId, title: doc.aiSuggestion!.title, studentId: doc.studentId }), (n) => `Filed ${n} ${n === 1 ? 'file' : 'files'} where the AI suggested.`)
  const toFileList = [...toFile.waiting, ...toFile.check]
  const waitingRows = (docs: StudentDocument[], lock: boolean) => (
    <MotionList itemClassName="border-b border-line pb-4 pt-4 first:pt-0">
      {docs.map((d) => (
        <FilingRow key={d.id} doc={d} lockStudent={lock && Boolean(d.studentId)} onOpen={() => open(d, toFileList)} />
      ))}
    </MotionList>
  )
  const entries = (list: StudentDocument[], dirs: FolderEntry[], asFlat: boolean, label: string, withToolbar = true, plain = false) => (
    <FileEntries
      plain={plain}
      folders={dirs}
      files={list}
      view={view}
      flat={asFlat}
      sort={sort}
      onSort={onSort}
      selected={selected}
      onSelect={(ids) => setSelected(new Set(ids))}
      onOpen={(doc) => open(doc, list)}
      onMenu={(doc, at) => setMenu({ doc, at })}
      onDropOnFolder={(id, ids) => moveTo(ids.flatMap((x) => byId(x) ?? []), id)}
      onUploadToFolder={(id, dropped) => (setDropping(false), addFiles(dropped, { studentId: student?.id, folderId: id }))}
      onConfirmPlace={(doc) => {
        const at = folderOf(data, doc)
        if (at) void each([doc], (d) => confirmPlace(d, at.id), () => `Kept in ${at.name}.`)
      }}
      onMove={(doc) => setMoving([doc])}
      goneFromDrive={isGone}
      label={label}
      toolbar={
        withToolbar && selected.size > 0 && list.some((d) => selected.has(d.id)) ? (
          <div role="toolbar" aria-label="Selected files" className="flex min-h-10 flex-wrap items-center gap-2 border-b border-line">
            <button type="button" className={ICON_BUTTON} aria-label="Clear the selection" title="Clear the selection" onClick={() => setSelected(new Set())}>
              <X size={16} strokeWidth={1.75} aria-hidden />
            </button>
            <span className="nums text-label text-heading" role="status">
              {selected.size} selected
            </span>
            <span className="flex flex-1 flex-wrap items-center justify-end gap-2">
              {chosen.length === 1 && <Button onClick={() => open(chosen[0], list)}>Open</Button>}
              <Button disabled={busy || chosen.every(isWaiting)} onClick={() => setMoving(chosen.filter((d) => !isWaiting(d)))}>
                Move to
              </Button>
              <Button disabled={busy || !chosen.some(isStoredFile)} onClick={() => downloadThese(chosen.filter(isStoredFile))}>
                Download
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void deleteThese(chosen)}>
                Delete
              </Button>
            </span>
          </div>
        ) : undefined
      }
    />
  )

  const mine = student && (place === 'student' || place === 'folder') ? filesToFile(data, student.id) : undefined
  const justAdded = student && place === 'student' ? studentFiles(data, student.id).filter(isSorting) : []
  const nothing = folders.length === 0 && shown.length === 0
  const one = chosen.length === 1 ? chosen[0] : undefined
  const previewList = preview ? preview.ids.flatMap((id) => byId(id) ?? []) : []

  const searchBox = (
    <label className="relative min-w-0 flex-1 basis-64">
      <span className="sr-only">Search files</span>
      <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" className={searchClass} placeholder="Search" aria-label={fixed ? `Search ${fixed.firstName}’s files` : 'Search files, students and folders'} value={typed} onChange={(e) => search(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && typed && (e.preventDefault(), search(''))} />
    </label>
  )
  // One row: the hint, the view switches, Details, then Upload last at the right.
  const controls = (
    <>
      <span className="text-caption mr-1 hidden text-muted lg:inline">Drop files to upload.</span>
      <div role="radiogroup" aria-label="View" className="flex">
        <button type="button" role="radio" aria-checked={view === 'list'} aria-label="List" title="List" className={cx(ICON_BUTTON, view === 'list' && 'bg-surface-2 text-heading')} onClick={() => chooseView('list')}>
          <List size={16} strokeWidth={1.75} aria-hidden />
        </button>
        <button type="button" role="radio" aria-checked={view === 'grid'} aria-label="Grid" title="Grid" className={cx(ICON_BUTTON, view === 'grid' && 'bg-surface-2 text-heading')} onClick={() => chooseView('grid')}>
          <LayoutGrid size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      <button type="button" aria-pressed={details} aria-label="Details" title="Details" onClick={() => setDetails(!details)} className={cx(ICON_BUTTON, details && 'bg-surface-2 text-heading')}>
        <PanelRight size={16} strokeWidth={1.75} aria-hidden />
      </button>
      <Button variant={header ? 'primary' : 'quiet'} aria-expanded={newMenu.open} onClick={(e) => newMenu.openAt(e.currentTarget, here, { writing: false })}>
        New
      </Button>
      {newMenu.node}
    </>
  )

  return (
    <div ref={frame} {...paneDrop} className={cx('flex flex-col gap-6 rounded-control', dropping && 'outline-2 outline-dashed outline-offset-8 outline-accent')}>
      {/* ── Top bar ── */}
      {header ? (
        // The page's own header: Upload is its one filled button, the view switches sit left of it, the search is the toolbar on the header's line.
        header({ actions: controls, toolbar: <div className="flex pb-4">{searchBox}</div> })
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {searchBox}
          {controls}
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        {/* ── Places: a column at laptop width, a row on a phone ── */}
        <nav aria-label="Places" className="flex shrink-0 flex-col gap-4 lg:w-[220px]">
          <ScrollRow as="ul" watch={`${current}:${places.length}`} className="gap-x-4 lg:flex-col lg:overflow-visible">
            {places.map((p) => (
              <li key={p.key} className="shrink-0">
                <Link to={p.to} aria-current={current === p.key ? 'page' : undefined} data-selected={current === p.key} className={cx('row text-label flex h-10 pointer-coarse:h-11 items-center gap-2 whitespace-nowrap max-lg:px-3 max-lg:before:inset-0', current === p.key ? 'text-heading' : 'text-muted hover:text-heading')}>
                  <span className="flex-1">{p.label}</span>
                  {p.count ? (
                    <span className="nums text-caption text-muted" aria-label={`${p.count} ${p.hint ?? 'files'}`}>
                      {p.count}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ScrollRow>
          {reconnect && (
            <p role="status" className="text-caption text-warn">
              Reconnect Google in{' '}
              <Link to="/app/settings?section=connectors" className="underline">
                Settings
              </Link>{' '}
              to add from Drive.
            </p>
          )}
        </nav>

        {/* ── Main pane ── */}
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <nav aria-label="Where you are" className="text-label flex min-h-10 flex-wrap items-center gap-1">
            {place === 'search' && (
              <Button variant="text" onClick={() => search('')}>
                <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
                Clear the search
              </Button>
            )}
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={16} strokeWidth={1.75} className="text-faint" aria-hidden />}
                {c.to ? (
                  <Link to={c.to} {...(c.drop ? crumbDrop(i, c.drop) : {})} className={cx('flex min-h-8 items-center rounded-control px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-accent hover:underline', overCrumb === i && 'bg-accent-soft outline-2 outline-accent')}>
                    {c.label}
                  </Link>
                ) : (
                  <span {...(c.drop ? crumbDrop(i, c.drop) : {})} aria-current="page" className={cx('flex min-h-8 items-center rounded-control px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-heading', overCrumb === i && 'bg-accent-soft outline-2 outline-accent')}>
                    {c.label}
                    {place === 'search' && <span className="nums text-caption ml-2 text-muted">{shown.length}</span>}
                  </span>
                )}
              </span>
            ))}
          </nav>

          {problem && (
            <p role="alert" className="text-body flex items-start justify-between gap-3 text-bad">
              <span className="min-w-0 flex-1">{problem}</span>
              <Button variant="text" onClick={() => setProblem(undefined)}>
                Dismiss
              </Button>
            </p>
          )}

          {/* Inside a student: their linked Drive folders, what is waiting for them, and what they just added. */}
          {student && (place === 'student' || (fixed && place === 'folder')) && <DriveFolders student={student} linked={linked} onLink={() => document.querySelector<HTMLElement>('[data-new-link-folder]')?.click()} />}
          {mine && place === 'student' && mine.waiting.length + mine.check.length > 0 && (
            <section>
              <SectionHead title="To file" count={mine.waiting.length + mine.check.length} />
              {waitingRows(mine.waiting, true)}
              {mine.check.length > 0 && entries(mine.check, [], false, 'Files to check', false, true)}
            </section>
          )}
          {justAdded.length > 0 && (
            <section>
              <SectionHead title={`Just added by ${student!.firstName}`} count={justAdded.length} />
              {entries(justAdded, [], false, 'Files being sorted', false, true)}
            </section>
          )}

          {place === 'tofile' ? (
            <>
              <section>
                <SectionHead
                  title="Waiting for you"
                  count={toFile.waiting.length}
                  action={
                    acceptable.length > 1 && (
                      <Button variant="text" busy={busy} onClick={yesToAll}>
                        Yes to all suggestions · {acceptable.length}
                      </Button>
                    )
                  }
                />
                {toFile.waiting.length === 0 && <p className={EMPTY_ROW}>Nothing is waiting.</p>}
                {waitingRows(toFile.waiting, Boolean(fixed))}
              </section>
              <section>
                <SectionHead title="Check these" count={toFile.check.length} hint="Filed without a person choosing the folder. Move each one, or say it is in the right place." />
                {toFile.check.length === 0 ? <p className={EMPTY_ROW}>Nothing to check.</p> : entries(toFile.check, [], !fixed, 'Files to check')}
              </section>
            </>
          ) : (
            <section>
              {place === 'recent' && <SectionHead title="Recent" count={shown.length} hint="Filed files, newest first. “New” marks one nobody has opened." />}
              {place === 'drive' && <SectionHead title="From Google Drive" count={shown.length} hint="Copies of files chosen in Drive. Nothing in Drive is changed." />}
              {place === 'folder' && folder && (folder.archivedAt || folder.sensitivity !== 'standard') && (
                <p className={EMPTY_ROW}>{[folder.archivedAt && 'Archived: it takes no new files.', folder.sensitivity !== 'standard' && 'Only an owner can open these files.'].filter(Boolean).join(' ')}</p>
              )}
              {nothing ? (
                <PlaceEmpty place={place} student={student} folderName={folder?.name} lockedOut={Boolean(folder && folder.sensitivity !== 'standard' && !owner)} query={query} hasFolders={data.documentTypes.length > 0} />
              ) : (
                entries(shown, folders, flat, place === 'all' ? 'Students' : place === 'student' ? `${student?.firstName ?? 'The student'}’s folders and files` : 'Files')
              )}
              {place === 'student' && inStudent && inStudent.folders.some((g) => g.docs.length === 0) && (
                <div className="mt-2">
                  <Button variant="text" aria-pressed={showEmpty} onClick={() => setShowEmpty(!showEmpty)}>
                    {showEmpty ? 'Hide empty folders' : `Show empty folders · ${inStudent.folders.filter((g) => g.docs.length === 0).length}`}
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>

        {/* ── Details: beside the list when there is room, a sheet when there is not ── */}
        {details && roomy && (
          <aside aria-label="Details" className="w-64 shrink-0 border-l border-line pl-6">
            {one ? <FileDetails doc={one} goneFromDrive={isGone(one)} /> : <p className="text-caption text-muted">{chosen.length > 1 ? `${chosen.length} files selected.` : 'Select a file.'}</p>}
          </aside>
        )}
      </div>
      {details && !roomy && one && (
        <Modal title="Details" onClose={() => setDetails(false)}>
          <FileDetails doc={one} goneFromDrive={isGone(one)} />
        </Modal>
      )}

      {menu && <Menu items={menuItems(menu.doc)} at={menu.at} label={`Actions for ${fileTitle(menu.doc)}`} onClose={() => setMenu(undefined)} />}
      {moving && moving.length > 0 && (
        <MoveDialog
          title={moving.length === 1 ? `Move “${fileTitle(moving[0])}” to` : `Move ${moving.length} files to`}
          current={moving.length === 1 ? folderOf(data, moving[0])?.id : undefined}
          doc={moving.length === 1 ? moving[0] : undefined}
          onClose={() => setMoving(undefined)}
          onChoose={(typeId) => {
            const docs = moving
            setMoving(undefined)
            moveTo(docs, typeId)
          }}
        />
      )}
      {renaming && (
        <Modal title={`Rename “${fileTitle(renaming.doc)}”`} onClose={() => setRenaming(undefined)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const { doc, title } = renaming
              setRenaming(undefined)
              void each([doc], (d) => rename(d, title), () => 'Renamed.')
            }}
          >
            <Field label="Title">
              <input className={inputClass} data-autofocus maxLength={200} value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} />
            </Field>
            <ModalFooter className="mt-2">
              <Button onClick={() => setRenaming(undefined)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!renaming.title.trim()}>
                Save
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {preview && previewList.length > 0 && (
        <PreviewWindow list={previewList} openId={preview.open} onOpen={(id) => setPreview((p) => p && { ...p, open: id })} onClose={() => setPreview(undefined)} lockStudent={Boolean(scope)} goneFromDrive={isGone} />
      )}
    </div>
  )
}

/** A heading inside the pane. What explains the list is its tooltip, not a paragraph. */
function SectionHead({ title, count, hint, action }: { title: string; count?: number; hint?: string; action?: ReactNode }) {
  return (
    <RuledHeading count={count} action={action || undefined} className="mb-4">
      <span title={hint}>{title}</span>
    </RuledHeading>
  )
}

function PlaceEmpty({ place, student, folderName, lockedOut, query, hasFolders }: { place: Place; student?: Student; folderName?: string; lockedOut: boolean; query: string; hasFolders: boolean }) {
  const title =
    place === 'search'
      ? `Nothing matches “${query.trim()}”.`
      : place === 'recent' || place === 'all'
        ? 'No files yet.'
        : place === 'drive'
          ? 'Nothing from Google Drive yet.'
          : place === 'folder' || place === 'folderAll'
            ? lockedOut
              ? `Only an owner can open files in “${folderName}”.`
              : `Nothing in “${folderName}” yet.`
            : student
              ? `No files for ${student.firstName} yet.`
              : 'No files yet.'
  // With nothing uploaded anywhere yet, say what the page is for; Upload is in the header.
  const first = (place === 'recent' || place === 'all') && !student
  return (
    <Empty title={title}>
      {first && <p className="text-body -mt-2 max-w-[44ch] text-muted">Transcripts, score reports and essays you upload show here, filed under each student. Press Upload, or drop files on the page.</p>}
      {place === 'student' && !hasFolders && <p className="text-caption text-warn">The firm has no folders yet. An owner adds them in Settings.</p>}
    </Empty>
  )
}
