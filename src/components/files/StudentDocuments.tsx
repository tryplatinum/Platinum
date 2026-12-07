// Everything one student has, in one list: every documents row (stored files,
// links, live Google files, essays) and their kept stories, and the invoices
// this member may read, under the firm's folders, with what needs a decision
// in "Unsorted" on top. The student's Documents tab shows it with its own
// control row (search, filter chips, New); the sidebar Documents page shows the
// same component `nested` under a student's row, with the page's search and
// chips. What is listed, where, and what each entry can do is the read model's
// (lib/docEntries.ts); what each action does is useEntryActions'.
//
// Where the tab is, all in the address so a link reopens the same view:
//   ?tab=documents&q=<words>&show=writing|drive|shared&open=<folder id>,<folder id>
// Which folders are open is also remembered per student on this device.

import { Plus, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import type { CameFrom } from '../../../shared/essayWorkspace'
import { personKey } from '../../lib/deviceData'
import { fullName } from '../../lib/derive'
import { entriesForStudent, foldersForStudent, matchesFilter, searchEntries, type DocEntry, type DocFilter } from '../../lib/docEntries'
import { SYNC_STALE_MS } from '../../../shared/google'
import type { DocumentRow } from '../../services/files'
import { callGoogle, driveReady, useGoogleStatus } from '../../services/google'
import { storiesBackend } from '../../services/stories'
import { useData, useStore } from '../../store/store'
import type { ID, Student } from '../../types'
import { DriveFolderLines, useLinkedFolders } from '../google/DriveFolders'
import { Button, FilterChips, RuledHeading, cx, searchClass, useToast } from '../ui'
import { Menu } from './browser/Menu'
import { useNewMenu } from './browser/NewMenu'
import { confirmPlace } from './browser/ops'
import { reloadDocExtras, useDocExtras } from './docs'
import { DocTable, EntryRow, FolderRow, SelectionBar, UnsortedRow } from './DocTable'
import { FilingRow } from './FilingRow'
import { NewEssay } from './NewEssay'
import { addFiles, addFromDrive, chooseFiles } from './Tray'
import { useEntryActions } from './useEntryActions'

const SHOWS: DocFilter[] = ['writing', 'drive', 'shared']

// ── Which folders are open, per student, on this device ─────────────────────

const OPEN_KEY = 'platinum.documents.open.'
function savedOpen(studentId: ID): ID[] | undefined {
  try {
    const key = personKey(OPEN_KEY)
    const all = key ? (JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>) : {}
    const ids = all[studentId]
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : undefined
  } catch {
    return undefined
  }
}
function saveOpen(studentId: ID, ids: ID[]): void {
  try {
    const key = personKey(OPEN_KEY)
    if (!key) return
    const all = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>
    localStorage.setItem(key, JSON.stringify({ ...all, [studentId]: ids }))
  } catch {
    // Not remembered: private browsing, or storage is off.
  }
}

export function StudentDocuments({ student, nested, query: outerQuery = '', filter: outerFilter = 'all', from: outerFrom, onAdd }: {
  student: Student
  /** Under a student's row on the Documents page: no control row of its own; the page's search and chips apply. */
  nested?: boolean
  query?: string
  filter?: DocFilter
  /** Where an essay or story opened from here goes back to. */
  from?: CameFrom
  /** Nested: the page's own New menu, preset to this student (the row's "Add"). */
  onAdd?: (el: HTMLElement, folderId?: ID) => void
}) {
  const data = useData()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const first = student.firstName
  const extras = useDocExtras(useMemo(() => [student.id], [student.id]))
  const google = useGoogleStatus()
  const linked = useLinkedFolders(student.id, Boolean(google?.available) && !nested)

  // ── Search and filter: the tab's own, in the address; nested, the page's ──
  const [typed, setTyped] = useState(() => params.get('q') ?? '')
  const show = params.get('show')
  const query = nested ? outerQuery : typed
  const filter: DocFilter = nested ? outerFilter : SHOWS.includes(show as DocFilter) ? (show as DocFilter) : 'all'
  const setAddress = useCallback(
    (change: (p: URLSearchParams) => void) => {
      const next = new URLSearchParams(params)
      change(next)
      setParams(next, { replace: true })
    },
    [params, setParams],
  )
  const search = (words: string) => {
    setTyped(words)
    setAddress((p) => (words.trim() ? p.set('q', words) : p.delete('q')))
  }
  const narrowed = Boolean(query.trim()) || filter !== 'all'

  // ── What there is ──
  const entries = useMemo(() => entriesForStudent(data, extras, student.id), [data, extras, student.id])
  const groups = useMemo(() => foldersForStudent(data, extras, student.id, entries), [data, extras, student.id, entries])
  const unsorted = entries.filter((e) => e.unsorted)
  const listed = entries.filter((e) => !e.unsorted)
  const found = useMemo(() => (query.trim() ? new Set(searchEntries(data, listed, query).map((e) => e.key)) : undefined), [data, listed, query])
  const match = (e: DocEntry) => matchesFilter(e, filter) && (!found || found.has(e.key))
  const count = (f: DocFilter) => listed.filter((e) => matchesFilter(e, f)).length

  // A student's upload shows as "Sorting…" until the assistant has filed it: look again every few seconds while one is.
  const sorting = unsorted.some((e) => e.unsorted === 'sorting')
  useEffect(() => {
    if (!sorting) return
    const timer = setInterval(() => void useStore.getState().refreshFiles(), 4000)
    return () => clearInterval(timer)
  }, [sorting])

  // ── How Drive files stand: looked at once when the documents open, in the background, for this member's own
  // rows not checked in the last 15 minutes. A colleague's rows keep their last known state. ──
  const me = useStore((st) => (st.account.status === 'ready' ? st.account.userId : undefined))
  const looked = useRef(false)
  const canLook = driveReady(google) && extras.migrated !== false
  useEffect(() => {
    if (looked.current || !canLook || !me) return
    looked.current = true
    const stale = Date.now() - SYNC_STALE_MS
    const ids = useStore
      .getState()
      .data.documents.filter((d) => d.studentId === student.id && d.driveFileId && (d.kind === 'essay' ? d.googleDocOwner === me : d.uploadedByUser === me) && (!d.driveCheckedAt || Date.parse(d.driveCheckedAt) < stale))
      .map((d) => d.id)
      .slice(0, 50)
    if (ids.length) void callGoogle<{ documents: DocumentRow[] }>('drive_check', { ids }, 60_000).then((answer) => useStore.getState().takeFiles(answer.documents), () => undefined)
  }, [canLook, me, student.id])

  // ── A link to one document (the upload tray's Open): its row is scrolled to and marked for a moment ──
  const pointed = nested ? null : params.get('doc')
  const [flash, setFlash] = useState<string>()
  useEffect(() => {
    if (!pointed) return
    const key = `doc:${pointed}`
    const timer = setTimeout(() => {
      document.querySelector(`[data-entry="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' })
      setFlash(key)
    }, 50)
    const off = setTimeout(() => setFlash(undefined), 2500)
    return () => (clearTimeout(timer), clearTimeout(off))
  }, [pointed])

  // ── Open folders: the address (tab), else this device's memory, else the essays folder and any with something new ──
  const essaysId = groups[0]?.folder.id
  const fallback = useMemo(() => groups.filter((g) => g.folder.id === essaysId || g.entries.some((e) => e.isNew)).map((g) => g.folder.id), [groups, essaysId])
  const inAddress = nested ? null : params.get('open')
  const [mine, setMine] = useState<ID[] | undefined>(() => savedOpen(student.id))
  const opened = useMemo(() => new Set(inAddress !== null ? inAddress.split(',').filter(Boolean) : (mine ?? fallback)), [inAddress, mine, fallback])
  const toggle = (id: ID) => {
    const next = opened.has(id) ? [...opened].filter((x) => x !== id) : [...opened, id]
    setMine(next)
    saveOpen(student.id, next)
    if (!nested) setAddress((p) => p.set('open', next.join(',')))
  }

  // ── Doing things ──
  const location = useLocation()
  const from = outerFrom ?? { label: `${fullName(student)}, Documents`, to: `${location.pathname}${location.search}` }
  const act = useEntryActions({ from, studentFirstName: () => first })
  const [menu, setMenu] = useState<{ entry: DocEntry; at: { x: number; y: number; right?: number } }>()
  const [choosing, setChoosing] = useState<string>()
  const [filing, setFiling] = useState<ReadonlySet<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const newStory = async () => {
    try {
      const made = await storiesBackend().add(student.id, { title: 'New story' })
      void reloadDocExtras(student.id)
      act.open({ key: `story:${made.id}`, kind: 'story', id: made.id, studentId: student.id, title: made.title, what: '', livesIn: 'platinum', shared: false, updatedAt: '', isNew: false, open: { how: 'route', to: `/app/students/${student.id}/stories/${made.id}` }, can: { rename: true, move: false, share: 'none', download: false, delete: true } })
    } catch (error) {
      toast(error instanceof Error && error.message ? error.message : 'The story could not be added. Try again.')
    }
  }
  const newMenu = useNewMenu({ student, onNewEssay: () => setCreating(true), onNewStory: () => void newStory(), onLinked: linked.linked })
  const openNew = (el: HTMLElement, folderId?: ID) => {
    if (onAdd) return onAdd(el, folderId)
    newMenu.openAt(el, { studentId: student.id, folderId }, { writing: !folderId || folderId === essaysId })
  }

  // ── Selection: Shift and Ctrl or Cmd, as the old file list ──
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const anchor = useRef<string>(undefined)
  const rowsShown = groups.flatMap((g) => (narrowed || opened.has(g.folder.id) ? g.entries.filter(match) : []))
  const chosen = rowsShown.filter((e) => selected.has(e.key))
  useEffect(() => {
    // What left the list (moved away, deleted by a colleague) is no longer selected.
    if ([...selected].some((k) => !entries.some((e) => e.key === k))) setSelected(new Set([...selected].filter((k) => entries.some((e) => e.key === k))))
  }, [entries, selected])
  const pick = (entry: DocEntry, how: 'only' | 'toggle' | 'range') => {
    const keys = rowsShown.map((e) => e.key)
    if (how === 'range') {
      const from = anchor.current && keys.includes(anchor.current) ? anchor.current : entry.key
      const [a, b] = [keys.indexOf(from), keys.indexOf(entry.key)].sort((x, y) => x - y)
      return setSelected(new Set(keys.slice(a, b + 1)))
    }
    anchor.current = entry.key
    if (how === 'toggle') {
      const next = new Set(selected)
      if (next.has(entry.key)) next.delete(entry.key)
      else next.add(entry.key)
      return setSelected(next)
    }
    setSelected(new Set([entry.key]))
  }

  // ── Unsorted ──
  const fileIt = async (entry: DocEntry, typeId: ID, title: string) => {
    const doc = entry.doc
    if (!doc) return
    setFiling((s) => new Set([...s, entry.key]))
    try {
      const { fileDocument, fileLink } = useStore.getState()
      const filed = entry.kind === 'google' ? await fileLink(doc.id, { typeId, title, studentId: student.id }) : await fileDocument(doc.id, { typeId, title, studentId: student.id })
      toast(filed.hidden ? `Filed under ${filed.folderName}. Only the firm’s owner can open files in that folder.` : `Filed in ${filed.folderName}.`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That did not work. Try again.')
    } finally {
      setFiling((s) => new Set([...s].filter((k) => k !== entry.key)))
    }
  }
  const acceptable = unsorted.filter((e) => e.unsorted === 'needs_folder' && e.suggestion)
  const acceptAll = async () => {
    for (const e of acceptable) await fileIt(e, e.suggestion!.folderId, e.suggestion!.title)
  }
  const folderName = (id?: ID) => data.documentTypes.find((f) => f.id === id)?.name ?? 'Other'
  const unsortedRows = (
    <ul>
      {unsorted.map((e) => {
        const busy = filing.has(e.key)
        const picker = choosing === e.key && e.doc ? <FilingRow doc={e.doc} lockStudent presetTypeId={e.unsorted === 'check_folder' ? e.folderId : undefined} onFiled={() => setChoosing(undefined)} /> : undefined
        const toggleChoose = () => setChoosing(choosing === e.key ? undefined : e.key)
        if (e.unsorted === 'check_folder')
          return (
            <UnsortedRow
              key={e.key}
              entry={e}
              line={
                <>
                  The assistant put this in <span className="text-heading">{folderName(e.folderId)}</span> and was not sure.
                </>
              }
              primary={`Keep in ${folderName(e.folderId)}`}
              busy={busy}
              onPrimary={() => e.doc && e.folderId && void confirmPlace(e.doc, e.folderId).then(() => toast(`Kept in ${folderName(e.folderId)}.`), (error: unknown) => toast(error instanceof Error ? error.message : 'That did not work.'))}
              onChoose={toggleChoose}
              choosing={picker}
              onOpen={() => act.open(e, unsorted)}
            />
          )
        if (e.unsorted === 'sorting') return <UnsortedRow key={e.key} entry={e} line="" />
        return (
          <UnsortedRow
            key={e.key}
            entry={e}
            line={
              e.suggestion ? (
                <>
                  Suggested: <span className="text-heading">{folderName(e.suggestion.folderId)}</span>, as “{e.suggestion.title}”
                </>
              ) : (
                'No suggestion.'
              )
            }
            primary={e.suggestion ? 'Accept' : undefined}
            busy={busy}
            onPrimary={() => e.suggestion && void fileIt(e, e.suggestion.folderId, e.suggestion.title)}
            onChoose={toggleChoose}
            choosing={picker}
            onOpen={() => act.open(e, unsorted)}
          />
        )
      })}
    </ul>
  )

  // ── Files dropped from the desktop anywhere on the tab: an upload for this student, Unsorted ──
  const [dropping, setDropping] = useState(false)
  const paneDrop = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      setDropping(true)
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false),
    onDrop: (e: DragEvent) => {
      setDropping(false)
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      addFiles([...e.dataTransfer.files], { studentId: student.id })
    },
  }
  const byKey = (keys: string[]) => keys.flatMap((k) => entries.find((e) => e.key === k) ?? [])

  const reconnect = google?.available && google.connected && google.reconnect
  const empty = entries.length === 0

  return (
    <div {...paneDrop} className={cx('@container flex flex-col rounded-control', nested ? 'gap-4' : 'gap-8', dropping && 'outline-2 outline-dashed outline-offset-8 outline-accent')}>
      {!nested && reconnect && (
        <p role="status" className="text-caption text-warn">
          Reconnect Google in{' '}
          <Link to="/app/settings?section=connectors" className="underline">
            Settings
          </Link>{' '}
          to add from Drive. What Platinum last saw of each Drive file is kept.
        </p>
      )}
      {!nested && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="relative min-w-0 flex-1 basis-64">
            <span className="sr-only">Search</span>
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" className={searchClass} placeholder={`Search ${first}’s documents`} value={typed} onChange={(e) => search(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && typed && (e.preventDefault(), search(''))} />
          </label>
          <FilterChips
            label="Show"
            value={filter}
            onChange={(f) => setAddress((p) => (f === 'all' ? p.delete('show') : p.set('show', f)))}
            options={[
              { value: 'all', label: 'All', count: count('all') },
              { value: 'writing', label: 'Essays and stories', count: count('writing') },
              { value: 'drive', label: 'Google Drive', count: count('drive') },
              { value: 'shared', label: `Shared with ${first}`, count: count('shared') },
            ]}
          />
          <Button variant="primary" aria-expanded={newMenu.open} onClick={(e) => openNew(e.currentTarget)}>
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            New
          </Button>
        </div>
      )}

      {!narrowed && (unsorted.length > 0 || (!nested && linked.folders.length > 0)) && (
        <section aria-label="Unsorted">
          {unsorted.length > 0 && (
            <>
              <RuledHeading
                level={nested ? 3 : 2}
                count={unsorted.length}
                className="mb-0"
                action={
                  acceptable.length > 1 ? (
                    <Button variant="text" onClick={() => void acceptAll()}>
                      Accept all suggestions
                    </Button>
                  ) : undefined
                }
              >
                Unsorted
              </RuledHeading>
              {unsortedRows}
            </>
          )}
          {!nested && <DriveFolderLines student={student} linked={linked} onLink={() => document.querySelector<HTMLElement>('[data-new-link-folder]')?.click()} />}
        </section>
      )}

      {empty && !narrowed && (
        <p className="text-body flex flex-wrap items-center gap-x-1 text-muted">
          Nothing for {first} yet.
          <Button variant="text" onClick={() => chooseFiles({ studentId: student.id })}>
            Upload files
          </Button>
          ,
          <Button variant="text" onClick={() => void addFromDrive({ studentId: student.id }, fullName(student))}>
            add from Google Drive
          </Button>
          , or
          <Button variant="text" onClick={() => (onAdd ? onAdd(document.body) : setCreating(true))}>
            start an essay
          </Button>
          .
        </p>
      )}

      <section>
        <DocTable
          caption={`${first}’s documents, by folder`}
          toolbar={
            chosen.length > 0 ? (
              <SelectionBar
                count={chosen.length}
                busy={act.busy}
                canMove={chosen.some((e) => e.can.move)}
                canDownload={chosen.some((e) => e.can.download)}
                canDelete={chosen.some((e) => e.can.delete)}
                onClear={() => setSelected(new Set())}
                onMove={() => act.askMove(chosen)}
                onDownload={() => void act.download(chosen)}
                onDelete={() => void act.remove(chosen).then(() => setSelected(new Set()))}
              />
            ) : undefined
          }
        >
          {groups.flatMap((g) => {
            const shown = g.entries.filter(match)
            const open = narrowed || opened.has(g.folder.id)
            return [
              <FolderRow
                key={g.folder.id}
                group={g}
                shown={shown.length}
                narrowed={narrowed}
                open={open}
                onToggle={() => toggle(g.folder.id)}
                onAdd={(el) => openNew(el, g.folder.id)}
                onDropEntries={(keys) => void act.moveTo(byKey(keys), g.folder.id)}
                onDropFiles={(files) => (setDropping(false), addFiles(files, { studentId: student.id, folderId: g.folder.id }))}
              />,
              ...(open && !g.folder.locked
                ? shown.map((e) => (
                    <EntryRow
                      key={e.key}
                      entry={e}
                      firstName={first}
                      selected={selected.has(e.key)}
                      flash={flash === e.key}
                      onPick={(how) => pick(e, how)}
                      onOpen={() => act.open(e, shown)}
                      onMenu={(at) => setMenu({ entry: e, at })}
                      dragKeys={e.can.move ? () => (selected.has(e.key) ? chosen.filter((x) => x.can.move).map((x) => x.key) : [e.key]) : undefined}
                    />
                  ))
                : []),
            ]
          })}
        </DocTable>
      </section>

      {menu && <Menu items={act.menu(menu.entry, first)} at={menu.at} label={`Actions for ${menu.entry.title}`} onClose={() => setMenu(undefined)} />}
      {act.dialogs}
      {newMenu.node}
      {creating && <NewEssay studentId={student.id} extras={extras} from={from} onClose={() => setCreating(false)} />}
    </div>
  )
}
