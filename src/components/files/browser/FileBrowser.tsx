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

import { ArrowLeft, ChevronRight, Clock, CloudDownload, FolderOpen, Inbox, PanelRight, Search, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { activeStudents, fullName } from '../../../lib/derive'
import { canAcceptSuggestion, driveFiles, fileTitle, filesToFile, folderById, folderOf, isSorting, isStoredFile, isWaiting, listableFiles, recentFiles, searchFiles, sortFiles, studentFiles, studentFolders, type FileSortKey } from '../../../lib/files'
import { useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student, StudentDocument } from '../../../types'
import { DriveFolders, goneFromDrive, useLinkedFolders } from '../../google/DriveFolders'
import { MotionList, useRoomFor } from '../../motion'
import { Button, Card, Empty, Modal, Pill, SegmentedControl, cx, inputBase, useConfirm, useToast } from '../../ui'
import { FilingRow } from '../FilingRow'
import { FileDetails } from './DetailsPanel'
import { DRAG_TYPE, FileEntries, draggedIds, type FolderEntry } from './FileEntries'
import { Menu, type MenuItem } from './Menu'
import { MoveDialog } from './MoveDialog'
import { NewButton, type NewContext } from './NewMenu'
import { PreviewWindow } from './PreviewWindow'
import { confirmPlace, downloadFile, moveToFolder, reasonOf, remove, rename } from './ops'

type Place = 'all' | 'student' | 'folder' | 'folderAll' | 'tofile' | 'recent' | 'drive' | 'search'

const VIEW_KEY = 'platinum.documents.view'
const savedView = (): 'list' | 'grid' => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

/** The room the details panel needs beside the list. Narrower, it opens as a sheet. */
const ROOM_FOR_DETAILS = 980

export function FileBrowser({ student: fixed }: { /** A student's Documents tab: the browser starts, and stays, inside this student. */ student?: Student }) {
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
  const [uploads, setUploads] = useState<{ files: File[]; context: NewContext }>()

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
    if (!isStoredFile(doc) && doc.url) return void window.open(doc.url, '_blank', 'noreferrer')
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
      setUploads({ files: [...e.dataTransfer.files], context: here })
    },
  }

  // ── The rail ──
  const fresh = recentFiles(data, fixed?.id).filter((d) => !d.openedAt && d.fileStatus === 'filed').length
  const toFileCount = filesToFile(data, fixed?.id)
  const places: { key: Place; label: string; to: string; icon: ReactNode; count?: number; hint?: string }[] = [
    { key: 'tofile', label: 'To file', to: address({ place: 'tofile' }), icon: <Inbox size={18} strokeWidth={1.75} aria-hidden />, count: toFileCount.waiting.length + toFileCount.check.length, hint: 'to file' },
    { key: 'recent', label: 'Recent', to: address({ place: 'recent' }), icon: <Clock size={18} strokeWidth={1.75} aria-hidden />, count: fresh, hint: 'new' },
    fixed
      ? { key: 'student', label: 'Folders', to: top, icon: <FolderOpen size={18} strokeWidth={1.75} aria-hidden /> }
      : { key: 'all', label: 'All students', to: top, icon: <Users size={18} strokeWidth={1.75} aria-hidden /> },
    { key: 'drive', label: 'From Google Drive', to: address({ place: 'drive' }), icon: <CloudDownload size={18} strokeWidth={1.75} aria-hidden />, count: driveFiles(data, fixed?.id).length },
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
      if (!ids) return setUploads({ files: [...e.dataTransfer.files], context: { studentId: student?.id, folderId: target === 'student' ? undefined : target.folder } })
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
    <MotionList itemClassName="border-t border-line px-4 py-4 sm:px-5">
      {docs.map((d) => (
        <FilingRow key={d.id} doc={d} lockStudent={lock && Boolean(d.studentId)} onOpen={() => open(d, toFileList)} />
      ))}
    </MotionList>
  )
  const entries = (list: StudentDocument[], dirs: FolderEntry[], asFlat: boolean, label: string, withToolbar = true) => (
    <FileEntries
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
      onUploadToFolder={(id, dropped) => (setDropping(false), setUploads({ files: dropped, context: { studentId: student?.id, folderId: id } }))}
      onConfirmPlace={(doc) => {
        const at = folderOf(data, doc)
        if (at) void each([doc], (d) => confirmPlace(d, at.id), () => `Kept in ${at.name}.`)
      }}
      onMove={(doc) => setMoving([doc])}
      goneFromDrive={isGone}
      label={label}
      toolbar={
        withToolbar && selected.size > 0 && list.some((d) => selected.has(d.id)) ? (
          <div role="toolbar" aria-label="Selected files" className="flex min-h-11 flex-wrap items-center gap-2 border-b border-line bg-accent-soft px-3 py-1 sm:px-4">
            <Button variant="quiet" className="px-2" aria-label="Clear the selection" onClick={() => setSelected(new Set())}>
              <X size={20} strokeWidth={1.75} aria-hidden />
            </Button>
            <span className="nums text-sm font-semibold text-heading" role="status">
              {selected.size} selected
            </span>
            <span className="flex flex-1 flex-wrap justify-end gap-2">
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

  return (
    <div ref={frame} {...paneDrop} className={cx('flex flex-col gap-4 rounded-xl', dropping && 'outline-2 outline-dashed outline-offset-4 outline-accent')}>
      {/* ── Top bar ── */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-64">
          <span className="sr-only">Search files</span>
          <Search size={18} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            className={cx(inputBase, 'w-full pl-10')}
            placeholder={fixed ? `Search ${fixed.firstName}’s files` : 'Search files, students and folders'}
            value={typed}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && typed && (e.preventDefault(), search(''))}
          />
        </label>
        <SegmentedControl
          label="View"
          value={view}
          onChange={chooseView}
          options={[
            { value: 'list', label: 'List' },
            { value: 'grid', label: 'Grid' },
          ]}
        />
        <Button aria-pressed={details} onClick={() => setDetails(!details)} className={cx(details && 'bg-accent-soft-2')}>
          <PanelRight size={18} strokeWidth={1.75} aria-hidden />
          Details
        </Button>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* ── Rail: a column at laptop width, a row of chips on a phone ── */}
        <nav aria-label="Places" className="flex shrink-0 flex-col gap-3 lg:w-56">
          <NewButton context={here} student={student} onUpload={(picked, context) => setUploads({ files: picked, context })} onLinked={linked.linked} uploads={uploads} onUploadsClosed={() => setUploads(undefined)} />
          <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
            {places.map((p) => (
              <li key={p.key} className="shrink-0">
                <Link
                  to={p.to}
                  aria-current={current === p.key ? 'page' : undefined}
                  className={cx(
                    'flex min-h-11 items-center gap-2.5 whitespace-nowrap rounded-control border px-3 text-sm font-semibold lg:border-0',
                    current === p.key ? 'border-accent bg-accent-soft-2 text-accent-hover lg:bg-accent-soft lg:text-heading' : 'border-line-strong bg-surface text-ink-soft hover:bg-surface-2 lg:bg-transparent',
                  )}
                >
                  {p.icon}
                  <span className="flex-1">{p.label}</span>
                  {p.count ? (
                    <span className="nums rounded-full bg-chip px-2 text-xs font-semibold text-ink-soft" aria-label={`${p.count} ${p.hint ?? 'files'}`}>
                      {p.count}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
          {reconnect && (
            <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">
              Reconnect Google in{' '}
              <Link to="/app/settings#google" className="tap-link font-semibold underline">
                Settings
              </Link>{' '}
              to add from Drive{fixed ? ' and to sync linked folders' : ''}. Files already imported are not affected.
            </p>
          )}
          <p className="hidden text-[13px] text-muted lg:block">Drop files anywhere here to upload them. Folders are the firm’s: change them in Settings.</p>
        </nav>

        {/* ── Main pane ── */}
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <nav aria-label="Where you are" className="flex min-h-11 flex-wrap items-center gap-1 text-sm">
            {place === 'search' && (
              <Button variant="quiet" className="-ml-3" onClick={() => search('')}>
                <ArrowLeft size={18} strokeWidth={1.75} aria-hidden />
                Clear the search
              </Button>
            )}
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={16} strokeWidth={1.75} className="text-muted" aria-hidden />}
                {c.to ? (
                  <Link to={c.to} {...(c.drop ? crumbDrop(i, c.drop) : {})} className={cx('flex min-h-11 items-center rounded-control px-2 font-semibold text-accent hover:bg-accent-soft', overCrumb === i && 'bg-accent-soft outline-2 outline-accent')}>
                    {c.label}
                  </Link>
                ) : (
                  <span {...(c.drop ? crumbDrop(i, c.drop) : {})} aria-current="page" className={cx('flex min-h-11 items-center rounded-control px-2 font-semibold text-heading', overCrumb === i && 'bg-accent-soft outline-2 outline-accent')}>
                    {c.label}
                    {place === 'search' && <span className="nums font-normal text-muted">&nbsp;· {shown.length}</span>}
                  </span>
                )}
              </span>
            ))}
          </nav>

          {problem && (
            <p role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-bad-line bg-bad-tint px-3 py-2 text-[13px] text-bad">
              <span className="min-w-0 flex-1">{problem}</span>
              <button type="button" className="tap-link shrink-0 font-semibold underline" onClick={() => setProblem(undefined)}>
                Dismiss
              </button>
            </p>
          )}

          {/* Inside a student: their linked Drive folders, what is waiting for them, and what they just added. */}
          {student && (place === 'student' || (fixed && place === 'folder')) && <DriveFolders student={student} linked={linked} onLink={() => document.querySelector<HTMLElement>('[data-new-link-folder]')?.click()} />}
          {mine && place === 'student' && mine.waiting.length + mine.check.length > 0 && (
            <Card>
              <SectionHead title="To file" count={mine.waiting.length + mine.check.length} sub={`Uploads waiting to be filed for ${student!.firstName}, and files filed without a person choosing the folder.`} />
              {waitingRows(mine.waiting, true)}
              {mine.check.length > 0 && <div className="border-t border-line">{entries(mine.check, [], false, 'Files to check', false)}</div>}
            </Card>
          )}
          {justAdded.length > 0 && (
            <Card>
              <SectionHead title={`Just added by ${student!.firstName}`} count={justAdded.length} />
              <div className="border-t border-line">{entries(justAdded, [], false, 'Files being sorted', false)}</div>
            </Card>
          )}

          {place === 'tofile' ? (
            <>
              <Card>
                <SectionHead
                  title="Waiting for you"
                  count={toFile.waiting.length}
                  sub="Files you or a colleague uploaded that nobody has filed yet. They are on no student’s page until someone does."
                  action={
                    acceptable.length > 1 && (
                      <Button busy={busy} onClick={yesToAll}>
                        Yes to all suggestions · {acceptable.length}
                      </Button>
                    )
                  }
                />
                {toFile.waiting.length === 0 && <p className="border-t border-line px-5 py-4 text-sm text-muted">Nothing is waiting. Uploads you have not filed yet appear here.</p>}
                {waitingRows(toFile.waiting, Boolean(fixed))}
              </Card>
              <Card>
                <SectionHead title="Check these" count={toFile.check.length} sub="Filed without a person choosing the folder: the AI was not sure, could not be reached, or sorting is switched off. Move each one, or say it is in the right place." />
                {toFile.check.length === 0 ? <p className="border-t border-line px-5 py-4 text-sm text-muted">Nothing to check.</p> : <div className="border-t border-line">{entries(toFile.check, [], !fixed, 'Files to check')}</div>}
              </Card>
            </>
          ) : (
            <Card className="overflow-hidden">
              {place === 'recent' && <SectionHead title="Recent" count={shown.length} sub="Filed files, newest first. “New” marks one nobody has opened; opening it takes the mark off." />}
              {place === 'drive' && <SectionHead title="From Google Drive" count={shown.length} sub="Copies of files chosen in Drive, or brought in from a linked folder. Nothing in Drive is changed." />}
              {place === 'folder' && folder && (folder.archivedAt || folder.sensitivity !== 'standard') && (
                <p className="border-b border-line px-4 py-3 text-[13px] text-muted sm:px-5">{[folder.archivedAt && 'Archived folder: it takes no new files.', folder.sensitivity !== 'standard' && 'Only the firm’s owner can open files in this folder.'].filter(Boolean).join(' ')}</p>
              )}
              {nothing ? (
                <PlaceEmpty place={place} student={student} folderName={folder?.name} lockedOut={Boolean(folder && folder.sensitivity !== 'standard' && !owner)} query={query} hasFolders={data.documentTypes.length > 0} />
              ) : (
                entries(shown, folders, flat, place === 'all' ? 'Students' : place === 'student' ? `${student?.firstName ?? 'The student'}’s folders and files` : 'Files')
              )}
              {place === 'student' && inStudent && inStudent.folders.some((g) => g.docs.length === 0) && (
                <div className="border-t border-line px-3 py-1 sm:px-4">
                  <Button variant="quiet" aria-pressed={showEmpty} onClick={() => setShowEmpty(!showEmpty)}>
                    {showEmpty ? 'Hide empty folders' : `Show empty folders · ${inStudent.folders.filter((g) => g.docs.length === 0).length}`}
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>

        {/* ── Details: a panel beside the list when there is room, a sheet when there is not ── */}
        {details && roomy && (
          <Card className="w-72 shrink-0 p-4" >
            <aside aria-label="Details">{one ? <FileDetails doc={one} goneFromDrive={isGone(one)} /> : <p className="text-sm text-muted">{chosen.length > 1 ? `${chosen.length} files selected.` : 'Select a file to see its details.'}</p>}</aside>
          </Card>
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
          docs={moving}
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
            <label>
              <span className="mb-1 block text-xs font-semibold text-muted">Title</span>
              <input className={cx(inputBase, 'w-full')} data-autofocus maxLength={200} value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setRenaming(undefined)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!renaming.title.trim()}>
                Save
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {preview && previewList.length > 0 && (
        <PreviewWindow list={previewList} openId={preview.open} onOpen={(id) => setPreview((p) => p && { ...p, open: id })} onClose={() => setPreview(undefined)} lockStudent={Boolean(scope)} goneFromDrive={isGone} />
      )}
    </div>
  )
}

function SectionHead({ title, count, sub, action }: { title: string; count?: number; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="text-base font-semibold text-heading">
          {title}
          {count !== undefined && <span className="nums font-normal text-muted"> · {count}</span>}
        </h2>
        {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  )
}

function PlaceEmpty({ place, student, folderName, lockedOut, query, hasFolders }: { place: Place; student?: Student; folderName?: string; lockedOut: boolean; query: string; hasFolders: boolean }) {
  const title =
    place === 'search'
      ? `Nothing matches “${query.trim()}”. The search looks at titles, original filenames, student names and folder names.`
      : place === 'recent'
        ? 'Nothing here yet. Files your students add from their links, and files you upload and file, show here.'
        : place === 'drive'
          ? 'Nothing has been added from Google Drive.'
          : place === 'all'
            ? 'No students yet. A student’s folders appear here once the student is added.'
            : place === 'folder' || place === 'folderAll'
              ? lockedOut
                ? `Only the firm’s owner can open files in “${folderName}”. Anything filed here is not listed for you.`
                : `Nothing is filed under “${folderName}” yet.`
              : student
                ? `No documents for ${student.firstName} yet. Upload a transcript or a score report, or add a link. Files ${student.firstName} adds from their own link are sorted into folders here.`
                : 'Nothing here.'
  return (
    <Empty title={title}>
      {place === 'student' && !hasFolders && <Pill tone="warn">The firm has no folders yet. An owner adds them in Settings.</Pill>}
    </Empty>
  )
}
