// Documents: the counselor's whole document space, laid out like a student's
// Documents tab one level up. Top to bottom: what needs sorting across the
// firm, My files (only the signed-in member's, with no student), Firm files
// (no student, open to every member), then every student. A student's row
// opens that student's documents in place, under the row, and a second press
// closes them; it never leaves the page. It is the same StudentDocuments
// component as the tab, `nested`.
//
// With Recent, Essays and stories or Google Drive chosen, or a search typed,
// the sections give way to one flat list, newest first, of what matches from
// every student, My files and Firm files.
//
// In the address, so reload, Back and a shared link reopen the same view:
//   ?q=<words>&show=recent|writing|drive&open=<student id>,<student id>

import { ChevronDown, ChevronRight, Plus, Search, Users } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import type { CameFrom } from '../../../shared/essayWorkspace'
import { PageHelp } from '../../components/PageHelp'
import { Portrait } from '../../components/Portrait'
import { DocTable, EntryRow, FolderRow, UnsortedRow } from '../../components/files/DocTable'
import { FilingRow } from '../../components/files/FilingRow'
import { NewEssay } from '../../components/files/NewEssay'
import { StudentDocuments } from '../../components/files/StudentDocuments'
import { Menu } from '../../components/files/browser/Menu'
import { useNewMenu } from '../../components/files/browser/NewMenu'
import { confirmPlace } from '../../components/files/browser/ops'
import { reloadDocExtras, useDocExtras } from '../../components/files/docs'
import { addFiles } from '../../components/files/Tray'
import { useEntryActions } from '../../components/files/useEntryActions'
import { Button, FilterChips, PageHeader, Pill, RuledHeading, cx, searchClass, usePageTitle, useToast } from '../../components/ui'
import { activeStudents, fullName } from '../../lib/derive'
import { docsMigrated, entriesForFirm, entryKindOf, folderNameOf, libraryFolders, matchesFilter, ownerLabelOf, recentForFirm, searchEntries, unsortedForFirm, unsortedOf, type DocEntry, type FolderGroup } from '../../lib/docEntries'
import { storiesBackend } from '../../services/stories'
import { useData, useStore } from '../../store/store'
import type { ID, Student } from '../../types'

type Show = 'all' | 'recent' | 'writing' | 'drive'
const SHOWS: Show[] = ['recent', 'writing', 'drive']
/** How many Unsorted rows show before "Show all". */
const UNSORTED_SHOWN = 8

export default function Documents() {
  usePageTitle('Documents')
  const data = useData()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const students = activeStudents(data)
  const openParam = params.get('open') ?? ''
  const openIds = useMemo(() => openParam.split(',').filter(Boolean), [openParam])
  const [typed, setTyped] = useState(() => params.get('q') ?? '')
  const query = typed
  const wanted = params.get('show')
  const show: Show = SHOWS.includes(wanted as Show) ? (wanted as Show) : 'all'
  const flat = Boolean(query.trim()) || show !== 'all'
  // Stories and essay facts are read for the students who are open, and for every student while searching or filtering.
  const allIds = students.map((s) => s.id).join(',')
  const readFor = useMemo(() => (flat ? allIds.split(',').filter(Boolean) : openIds), [flat, allIds, openIds])
  const extras = useDocExtras(readFor)
  const migrated = docsMigrated(data.documentTypes)

  const setAddress = (change: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params)
    change(next)
    setParams(next, { replace: true })
  }
  const search = (words: string) => {
    setTyped(words)
    setAddress((p) => (words.trim() ? p.set('q', words) : p.delete('q')))
  }
  const toggleStudent = (id: ID) => {
    const next = openIds.includes(id) ? openIds.filter((x) => x !== id) : [...openIds, id]
    const p = new URLSearchParams(params)
    if (next.length) p.set('open', next.join(','))
    else p.delete('open')
    // A push, not a replace: Back closes what was just opened.
    setParams(p)
  }

  // ── What there is ──
  const unsorted = useMemo(() => unsortedForFirm(data, extras), [data, extras])
  const [allUnsorted, setAllUnsorted] = useState(false)
  const mine = useMemo(() => (migrated ? libraryFolders(data, extras, 'mine') : []), [data, extras, migrated])
  const firm = useMemo(() => (migrated ? libraryFolders(data, extras, 'firm') : []), [data, extras, migrated])
  const flatList = useMemo(() => {
    if (!flat) return []
    const pool = show === 'recent' ? recentForFirm(data, extras) : entriesForFirm(data, extras).filter((e) => e.unsorted !== 'sorting' && (show === 'all' || matchesFilter(e, show)))
    return query.trim() ? searchEntries(data, pool, query) : pool
  }, [flat, show, data, extras, query])
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matchingStudents = words.length ? students.filter((s) => words.every((w) => `${fullName(s)} ${s.localName ?? ''}`.toLowerCase().includes(w))) : []

  // ── Doing things ──
  const from: CameFrom = { label: 'Documents', to: `${location.pathname}${location.search}` }
  const act = useEntryActions({ from })
  const [menu, setMenu] = useState<{ entry: DocEntry; at: { x: number; y: number; right?: number } }>()
  const [creating, setCreating] = useState<{ studentId?: ID }>()
  const [addFor, setAddFor] = useState<Student>()
  const newStory = async (student: Student) => {
    try {
      const made = await storiesBackend().add(student.id, { title: 'New story' })
      void reloadDocExtras(student.id)
      void navigate(`/app/students/${student.id}/stories/${made.id}`, { state: { from } })
    } catch (error) {
      toast(error instanceof Error && error.message ? error.message : 'The story could not be added. Try again.')
    }
  }
  const firmMenu = useNewMenu({ onNewEssay: () => setCreating({}) })
  const studentMenu = useNewMenu({ student: addFor, onNewEssay: () => addFor && setCreating({ studentId: addFor.id }), onNewStory: () => addFor && void newStory(addFor) })
  const [choosing, setChoosing] = useState<string>()
  const [filing, setFiling] = useState<ReadonlySet<string>>(new Set())

  const fileIt = async (entry: DocEntry, typeId: ID, title: string) => {
    const doc = entry.doc
    if (!doc) return
    setFiling((s) => new Set([...s, entry.key]))
    try {
      const { fileDocument, fileLink } = useStore.getState()
      const where = { typeId, title, studentId: doc.studentId || undefined }
      const filed = entry.kind === 'google' ? await fileLink(doc.id, where) : await fileDocument(doc.id, where)
      toast(filed.hidden ? `Filed under ${filed.folderName}. Only the firm’s owner can open files in that folder.` : `Filed in ${filed.folderName}.`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That did not work. Try again.')
    } finally {
      setFiling((s) => new Set([...s].filter((k) => k !== entry.key)))
    }
  }
  const acceptable = unsorted.filter((e) => e.unsorted === 'needs_folder' && e.suggestion && e.studentId)
  const acceptAll = async () => {
    for (const e of acceptable) await fileIt(e, e.suggestion!.folderId, e.suggestion!.title)
  }
  const folderName = (id?: ID) => data.documentTypes.find((f) => f.id === id)?.name ?? 'Other'
  const studentName = (id?: ID) => {
    const s = data.students.find((x) => x.id === id)
    return s ? fullName(s) : undefined
  }

  // ── My files and Firm files: the first folder holding something starts open ──
  const [libOpen, setLibOpen] = useState<ReadonlySet<string>>(() => new Set([...mine.filter((g) => g.entries.length).slice(0, 1).map((g) => `mine:${g.folder.id}`), ...firm.filter((g) => g.entries.length).slice(0, 1).map((g) => `firm:${g.folder.id}`)]))
  const libraryTable = (which: 'mine' | 'firm', groups: FolderGroup[]) => (
    <DocTable caption={which === 'mine' ? 'My files, by folder' : 'Firm files, by folder'} sharedHead="Who can see">
      {groups.flatMap((g) => {
        const key = `${which}:${g.folder.id}`
        const open = libOpen.has(key)
        return [
          <FolderRow
            key={key}
            group={g}
            shown={g.entries.length}
            narrowed={false}
            open={open}
            onToggle={() =>
              setLibOpen((s) => {
                const next = new Set(s)
                if (next.has(key)) next.delete(key)
                else next.add(key)
                return next
              })
            }
            onAdd={(el) => firmMenu.openAt(el, { library: which, folderId: g.folder.id })}
            onDropEntries={(keys) => void act.moveTo(keys.flatMap((k) => groups.flatMap((x) => x.entries).find((e) => e.key === k) ?? []), g.folder.id)}
            onDropFiles={(files) => addFiles(files, { library: which, folderId: g.folder.id })}
          />,
          ...(open
            ? g.entries.map((e) => (
                <EntryRow
                  key={e.key}
                  entry={e}
                  sharedText={which === 'mine' ? 'Only you' : g.folder.sensitivity !== 'standard' ? 'Owners' : 'Everyone at the firm'}
                  selected={false}
                  onPick={() => undefined}
                  onOpen={() => act.open(e, g.entries)}
                  onMenu={(at) => setMenu({ entry: e, at })}
                  dragKeys={e.can.move ? () => [e.key] : undefined}
                />
              ))
            : []),
        ]
      })}
    </DocTable>
  )

  const shownUnsorted = allUnsorted ? unsorted : unsorted.slice(0, UNSORTED_SHOWN)
  const mineCount = mine.reduce((n, g) => n + g.entries.length, 0)
  const firmCount = firm.reduce((n, g) => n + g.entries.length, 0)

  return (
    <>
      <PageHeader title="Documents" rule help={<PageHelp page="documents" />} />
      <div className="@container flex flex-col gap-10">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="relative min-w-0 flex-1 basis-64">
            <span className="sr-only">Search</span>
            <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" className={searchClass} placeholder="Search every document, student and folder" value={typed} onChange={(e) => search(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && typed && (e.preventDefault(), search(''))} />
          </label>
          <FilterChips
            label="Show"
            value={show}
            onChange={(v) => setAddress((p) => (v === 'all' ? p.delete('show') : p.set('show', v)))}
            options={[
              { value: 'all', label: 'All' },
              { value: 'recent', label: 'Recent' },
              { value: 'writing', label: 'Essays and stories' },
              { value: 'drive', label: 'Google Drive' },
            ]}
          />
          <Button variant="primary" aria-expanded={firmMenu.open} onClick={(e) => firmMenu.openAt(e.currentTarget, {})}>
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            New
          </Button>
        </div>

        {flat ? (
          <section aria-label={query.trim() ? 'Search results' : 'Documents'}>
            {matchingStudents.length > 0 && (
              <ul className="mb-6">
                {matchingStudents.map((s) => (
                  <li key={s.id} className="border-b border-line">
                    <button type="button" className="row flex min-h-12 w-full items-center gap-3 text-left" onClick={() => (search(''), toggleStudent(s.id))}>
                      <Portrait name={fullName(s)} id={s.id} size={28} />
                      <span className="text-row flex-1">{fullName(s)}</span>
                      <span className="text-caption text-muted">Open their documents</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <RuledHeading count={flatList.length} className="mb-0">
              {query.trim() ? 'Matching documents' : show === 'recent' ? 'Recent' : show === 'writing' ? 'Essays and stories' : 'Google Drive'}
            </RuledHeading>
            {flatList.length === 0 ? (
              <p className="text-caption flex min-h-10 items-center border-b border-line text-muted">{query.trim() ? `Nothing matches “${query.trim()}”.` : 'Nothing here yet.'}</p>
            ) : (
              <DocTable caption="Documents, newest first">
                {flatList.slice(0, 200).map((e) => (
                  <EntryRow
                    key={e.key}
                    entry={e}
                    firstName={data.students.find((s) => s.id === e.studentId)?.firstName}
                    place={[ownerLabelOf(data, e), e.unsorted ? 'Unsorted' : folderNameOf(data, e)].filter(Boolean).join(' · ')}
                    selected={false}
                    onPick={() => undefined}
                    onOpen={() => act.open(e, flatList)}
                    onMenu={(at) => setMenu({ entry: e, at })}
                  />
                ))}
              </DocTable>
            )}
          </section>
        ) : (
          <>
            {unsorted.length > 0 && (
              <section>
                <RuledHeading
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
                <ul>
                  {shownUnsorted.map((e) => {
                    const who = studentName(e.studentId)
                    const picker = choosing === e.key && e.doc ? <FilingRow doc={e.doc} lockStudent={Boolean(e.studentId)} presetTypeId={e.unsorted === 'check_folder' ? e.folderId : undefined} onFiled={() => setChoosing(undefined)} /> : undefined
                    const toggleChoose = () => setChoosing(choosing === e.key ? undefined : e.key)
                    if (e.unsorted === 'sorting') return <UnsortedRow key={e.key} entry={e} line="" />
                    if (e.unsorted === 'check_folder')
                      return (
                        <UnsortedRow
                          key={e.key}
                          entry={e}
                          line={
                            <>
                              The assistant put this in{' '}
                              <span className="text-heading">
                                {who ? `${who}, ` : ''}
                                {folderName(e.folderId)}
                              </span>{' '}
                              and was not sure.
                            </>
                          }
                          primary={`Keep in ${folderName(e.folderId)}`}
                          busy={filing.has(e.key)}
                          onPrimary={() => e.doc && e.folderId && void confirmPlace(e.doc, e.folderId).then(() => toast(`Kept in ${folderName(e.folderId)}.`), (error: unknown) => toast(error instanceof Error ? error.message : 'That did not work.'))}
                          onChoose={toggleChoose}
                          choosing={picker}
                          onOpen={() => act.open(e, unsorted)}
                        />
                      )
                    return (
                      <UnsortedRow
                        key={e.key}
                        entry={e}
                        line={
                          e.suggestion ? (
                            <>
                              Suggested:{' '}
                              <span className="text-heading">
                                {who ? `${who}, ` : ''}
                                {folderName(e.suggestion.folderId)}
                              </span>
                              {!who && ' · no student yet'}
                            </>
                          ) : who ? (
                            `No suggestion. For ${who}.`
                          ) : (
                            'No suggestion · no student yet'
                          )
                        }
                        primary={who ? (e.suggestion ? 'Accept' : undefined) : 'Choose a student'}
                        busy={filing.has(e.key)}
                        onPrimary={() => (who ? e.suggestion && void fileIt(e, e.suggestion.folderId, e.suggestion.title) : toggleChoose())}
                        onChoose={who ? toggleChoose : undefined}
                        choosing={picker}
                        onOpen={() => act.open(e, unsorted)}
                      />
                    )
                  })}
                </ul>
                {unsorted.length > UNSORTED_SHOWN && (
                  <div className="mt-2">
                    <Button variant="text" aria-expanded={allUnsorted} onClick={() => setAllUnsorted(!allUnsorted)}>
                      {allUnsorted ? 'Show fewer' : `Show all ${unsorted.length}`}
                    </Button>
                  </div>
                )}
              </section>
            )}

            {migrated && (
              <section>
                <RuledHeading className="mb-0" count={mineCount} action={<span className="text-caption text-muted">Only you can see these</span>}>
                  My files
                </RuledHeading>
                {libraryTable('mine', mine)}
              </section>
            )}

            {migrated && (
              <section>
                <RuledHeading className="mb-0" count={firmCount} action={<span className="text-caption text-muted">Everyone at the firm</span>}>
                  Firm files
                </RuledHeading>
                {libraryTable('firm', firm)}
              </section>
            )}

            <section>
              <RuledHeading
                className="mb-0"
                count={students.length}
                action={
                  <span className="text-caption inline-flex items-center gap-1 text-muted">
                    <Users size={14} strokeWidth={1.75} aria-hidden />
                    Click a student to open or close their documents
                  </span>
                }
              >
                Students
              </RuledHeading>
              {students.length === 0 ? (
                <p className="text-caption flex min-h-10 items-center border-b border-line text-muted">No students yet.</p>
              ) : (
                <ul>
                  {students.map((s) => (
                    <StudentRow
                      key={s.id}
                      student={s}
                      open={openIds.includes(s.id)}
                      onToggle={() => toggleStudent(s.id)}
                      onAdd={(el) => {
                        setAddFor(s)
                        // The menu is the student's own: it opens once the student is set.
                        queueMicrotask(() => studentMenu.openAt(el, { studentId: s.id }))
                      }}
                      from={from}
                    />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
      {menu && <Menu items={act.menu(menu.entry)} at={menu.at} label={`Actions for ${menu.entry.title}`} onClose={() => setMenu(undefined)} />}
      {act.dialogs}
      {firmMenu.node}
      {studentMenu.node}
      {creating && <NewEssay studentId={creating.studentId} extras={extras} from={from} onClose={() => setCreating(undefined)} />}
    </>
  )
}

/** One student: a disclosure. Open, their documents are listed under the row, as on their own tab. */
function StudentRow({ student, open, onToggle, onAdd, from }: { student: Student; open: boolean; onToggle: () => void; onAdd: (el: HTMLElement) => void; from: CameFrom }) {
  const data = useData()
  const theirs = data.documents.filter((d) => d.studentId === student.id)
  const unsortedCount = theirs.filter((d) => unsortedOf(d)).length
  const essays = theirs.filter((d) => d.kind === 'essay').length
  const files = theirs.filter((d) => {
    const kind = entryKindOf(d)
    return (kind === 'file' || kind === 'google' || kind === 'link') && !unsortedOf(d)
  }).length
  const [dropping, setDropping] = useState(false)
  // Files from the desktop dropped on an open student: an upload for that student.
  const drop = open
    ? {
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
    : {}
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <li className={cx('border-b border-line', dropping && 'bg-accent-soft')} {...drop}>
      <div className="flex items-center">
        <button type="button" aria-expanded={open} className="row flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left" onClick={onToggle}>
          <Chevron size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
          <Portrait name={fullName(student)} id={student.id} size={28} />
          <span className={cx('text-row min-w-0 flex-1', open && 'font-medium')}>{fullName(student)}</span>
          {unsortedCount > 0 && <Pill tone="warn">{unsortedCount} unsorted</Pill>}
          <span className="nums text-caption hidden w-40 text-right text-muted @md:block">
            {essays} {essays === 1 ? 'essay' : 'essays'} · {files} {files === 1 ? 'file' : 'files'}
          </span>
        </button>
        {open && (
          <span className="flex shrink-0 items-center gap-1 pl-3">
            <Button variant="text" onClick={(e) => onAdd(e.currentTarget)}>
              <Plus size={14} strokeWidth={1.75} aria-hidden />
              Add
            </Button>
            <Link to={`/app/students/${student.id}`} className="text-caption control flex items-center px-2 text-accent hover:underline">
              Profile
            </Link>
          </span>
        )}
      </div>
      {/* Only an open student's documents are drawn: ten open at once stay quick. */}
      {open && (
        <div className="motion-rise ml-2 border-l-2 border-line pb-6 pl-6">
          <StudentDocuments student={student} nested from={from} />
        </div>
      )}
    </li>
  )
}
