// The upload tray: one panel, docked at the bottom right, for every file on its
// way in, whether it was uploaded from this device or copied from Google Drive.
// Each file goes through the same stages: "Uploading 40%" or "Copying from
// Drive…", then its filing row (the pickers work at once; the AI's suggestion
// arrives when it answers), then "Filed under …" with a link that shows the
// file in its folder. Either way a person files it.
//
// It takes the place of the upload window and of the Drive import window. What
// each step does is theirs, unchanged: the store's uploadFile, suggestFile and
// fileDocument, and /api/google's import. Files are held here, outside any one
// screen, so an upload carries on while the counselor moves about the app.

import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { create } from 'zustand'
import { FILE_ACCEPT, FILE_TYPES_LABEL, formatBytes } from '../../../shared/files'
import { todayISO } from '../../lib/dates'
import { fullName } from '../../lib/derive'
import { essaysFolder, isLiveGoogle } from '../../lib/docEntries'
import { canAcceptSuggestion, duplicateOf, fileTitle, folderOf, isWaiting } from '../../lib/files'
import { callGoogle } from '../../services/google'
import { checkFile, hashFile, type DocumentRow } from '../../services/files'
import { useData, useStore } from '../../store/store'
import type { ID } from '../../types'
import { DRIVE_FILES_LINE, openPicker, pickerReason, type PickedDoc } from '../google/DrivePicker'
import { MotionList } from '../motion'
import { Button, ProgressBar, cx, useToast } from '../ui'
import { FilingRow } from './FilingRow'

/** Where new files are for: the student and the folder the counselor was in when they added them. */
export interface TrayContext {
  studentId?: ID
  folderId?: ID
  /** Opened inside My files or Firm files: the file is for that library, not a student. */
  library?: 'mine' | 'firm'
}

interface Item {
  key: string
  source: 'upload' | 'drive'
  name: string
  size?: number
  /**
   * checking: before anything is sent. duplicate: the student already has it; waiting for Keep both or Skip.
   * queued: a Drive file waiting its turn. copying: being copied from Drive. uploaded: arrived, to be filed.
   */
  stage: 'checking' | 'duplicate' | 'uploading' | 'queued' | 'copying' | 'uploaded' | 'already' | 'failed' | 'filed'
  progress: number
  context: TrayContext
  file?: File
  driveId?: string
  error?: string
  /** The title of the file this one duplicates. */
  sameAs?: string
  docId?: ID
  suggesting?: boolean
  note?: string
  /** For a file already here: where Open goes. */
  openTo?: string
}

interface Tray {
  items: Item[]
  /** Shown at all. Closed, files still on their way carry on. */
  open: boolean
  collapsed: boolean
  /** The Picker could not be opened: Google's or the Picker's own words. */
  problem?: string
  busyAll: boolean
}

export const useTray = create<Tray>()(() => ({ items: [], open: false, collapsed: false, busyAll: false }))

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Please try again.')
const patch = (key: string, change: Partial<Item>) => useTray.setState((s) => ({ items: s.items.map((i) => (i.key === key ? { ...i, ...change } : i)) }))
const drop = (key: string) => useTray.setState((s) => ({ items: s.items.filter((i) => i.key !== key) }))
const inFlight = (i: Item) => i.stage === 'checking' || i.stage === 'uploading' || i.stage === 'queued' || i.stage === 'copying'

// ── Uploads: the upload window's own steps ──────────────────────────────────

async function send(key: string, file: File, context: TrayContext): Promise<void> {
  const { uploadFile, suggestFile } = useStore.getState()
  patch(key, { stage: 'uploading', progress: 0, error: undefined })
  try {
    const doc = await uploadFile(file, { studentId: context.studentId, onProgress: (progress) => patch(key, { progress }) })
    patch(key, { stage: 'uploaded', docId: doc.id, suggesting: true })
    // The pickers are usable now. The suggestion arrives when the AI answers.
    void suggestFile(doc.id).then(() => patch(key, { suggesting: false }))
  } catch (e) {
    patch(key, { stage: 'failed', error: reasonOf(e) })
  }
}

/** Files chosen or dropped: each is checked, then sent straight to storage, then waits to be filed. */
export function addFiles(files: File[], context: TrayContext = {}): void {
  if (files.length === 0) return
  useTray.setState({ open: true, collapsed: false, problem: undefined })
  for (const file of files) {
    const key = crypto.randomUUID()
    useTray.setState((s) => ({ items: [...s.items, { key, source: 'upload', name: file.name, size: file.size, file, stage: 'checking', progress: 0, context }] }))
    void (async () => {
      try {
        checkFile(file)
        // The same file again for the same student: say so before sending anything.
        const again = context.studentId ? duplicateOf(useStore.getState().data, context.studentId, await hashFile(file)) : undefined
        if (again) return patch(key, { stage: 'duplicate', sameAs: fileTitle(again) })
        await send(key, file, context)
      } catch (e) {
        patch(key, { stage: 'failed', error: reasonOf(e) })
      }
    })()
  }
}

/** Opens the device's own file chooser, and takes what is chosen. */
export function chooseFiles(context: TrayContext = {}): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.accept = FILE_ACCEPT
  input.setAttribute('aria-label', 'Choose files to upload')
  input.className = 'sr-only'
  input.addEventListener('change', () => {
    addFiles([...(input.files ?? [])], context)
    input.remove()
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  input.click()
}

// ── Google Drive: the import window's own steps ─────────────────────────────

async function copy(key: string, driveId: string, context: TrayContext): Promise<void> {
  const { takeFiles, suggestFile } = useStore.getState()
  patch(key, { stage: 'copying', error: undefined })
  try {
    const done = await callGoogle<{ document: DocumentRow; already: boolean; sameAs?: string; where?: Where }>('import', { fileId: driveId, ...(context.studentId ? { studentId: context.studentId } : {}), today: todayISO() }, 75_000)
    takeFiles([done.document])
    if (done.already) return patch(key, { stage: 'already', docId: done.document.id, ...alreadyAt(done.where, done.document) })
    patch(key, { stage: 'uploaded', docId: done.document.id, suggesting: true, sameAs: done.sameAs })
    void suggestFile(done.document.id).then(() => patch(key, { suggesting: false }))
  } catch (e) {
    patch(key, { stage: 'failed', error: pickerReason(e) })
  }
}

/** Where a Drive file Platinum already holds is, as the server says (server/google/driveFiles.ts). */
type Where =
  | { kind: 'essay'; essayId: string; studentId: string; studentName?: string; title: string }
  | { kind: 'file' | 'google'; documentId: string; studentId?: string; studentName?: string; title: string; folderName?: string }

/** "Already in Kevin’s documents: “SAT score report”, in Test scores." and where Open goes. Never a bare "Already imported." */
function alreadyAt(where: Where | undefined, row: DocumentRow): Pick<Item, 'note' | 'openTo'> {
  const data = useStore.getState().data
  const title = where?.title ?? row.title ?? row.name
  const studentId = where?.studentId ?? row.student_id ?? undefined
  const first = where?.studentName ?? data.students.find((s) => s.id === studentId)?.firstName
  const whose = first ? `${first}’s documents` : 'Documents'
  if (where?.kind === 'essay') return { note: `Already in ${whose}: “${title}”, in ${essaysFolder(data)?.name ?? 'Essays and writing'}.`, openTo: `/app/students/${where.studentId}/essays/${where.essayId}` }
  const folderName = where?.folderName ?? data.documentTypes.find((f) => f.id === row.type_id)?.name
  const id = where?.documentId ?? row.id
  return {
    note: `Already in ${whose}: “${title}”${folderName ? `, in ${folderName}` : ''}.`,
    openTo: studentId ? `/app/students/${studentId}?tab=documents${row.type_id ? `&open=${row.type_id}` : ''}&doc=${id}` : '/app/documents',
  }
}

/** Files picked in Drive: copied in one at a time, as the import always did. */
async function addDriveFiles(docs: PickedDoc[], context: TrayContext): Promise<void> {
  const made = docs.map((doc): Item => ({ key: crypto.randomUUID(), source: 'drive', name: doc.name, driveId: doc.id, stage: 'queued', progress: 0, context }))
  useTray.setState((s) => ({ open: true, collapsed: false, items: [...s.items, ...made] }))
  for (const item of made) await copy(item.key, item.driveId!, context)
}

/**
 * "Add from Google Drive": Google's Picker opens at once, with no window before
 * it. If it cannot (no Picker key on this server, the Picker did not load,
 * Google ended the connection), the tray opens and says so in the existing words.
 */
export async function addFromDrive(context: TrayContext, studentName?: string): Promise<void> {
  useTray.setState({ problem: undefined })
  try {
    const docs = await openPicker('files', studentName ? `Add from Google Drive for ${studentName}` : 'Add from Google Drive')
    if (docs.length) await addDriveFiles(docs, context)
  } catch (e) {
    useTray.setState({ open: true, collapsed: false, problem: pickerReason(e) })
  }
}

const retry = (item: Item) => (item.source === 'drive' ? void copy(item.key, item.driveId!, item.context) : void send(item.key, item.file!, item.context))

// ── The panel ───────────────────────────────────────────────────────────────

export function UploadTray() {
  const data = useData()
  const toast = useToast()
  const { items, open, collapsed, problem, busyAll } = useTray()
  const { fileDocument } = useStore.getState()
  if (!open) return null

  const docOf = (item: Item) => data.documents.find((d) => d.id === item.docId)
  /** Arrived and still waiting for a person to file it. */
  const unfiled = (item: Item) => {
    const doc = item.stage === 'uploaded' ? docOf(item) : undefined
    return doc && isWaiting(doc) ? doc : undefined
  }
  // Suggestions that can be accepted as they stand, from either source: the AI named a folder and a student is known.
  const ready = items.flatMap((item) => {
    const doc = unfiled(item)
    return doc && canAcceptSuggestion(data, doc) ? [{ item, doc }] : []
  })
  const waiting = items.filter((i) => unfiled(i)).length
  const sending = items.filter(inFlight).length
  const fromDrive = items.some((i) => i.source === 'drive')

  const yesToAll = async () => {
    useTray.setState({ busyAll: true })
    for (const { item, doc } of ready) {
      try {
        const filed = await fileDocument(doc.id, { typeId: doc.aiSuggestion!.typeId, title: doc.aiSuggestion!.title, studentId: doc.studentId })
        patch(item.key, { stage: 'filed', note: `Filed under ${filed.folderName}.` })
      } catch (e) {
        patch(item.key, { error: reasonOf(e) })
      }
    }
    useTray.setState({ busyAll: false })
  }
  const close = () => {
    if (waiting > 0) toast(`${waiting} ${waiting === 1 ? 'file is' : 'files are'} not filed yet. ${waiting === 1 ? 'It waits' : 'They wait'} under “Unsorted” in Documents.`)
    else if (sending > 0) toast('Files still uploading carry on. They will be under “To file” in Documents.')
    // What is still on its way stays in the list, out of sight, and is there if the tray opens again.
    useTray.setState((s) => ({ open: false, problem: undefined, items: s.items.filter(inFlight) }))
  }

  const title = sending > 0 ? `Adding ${sending} ${sending === 1 ? 'file' : 'files'}…` : waiting > 0 ? `${waiting} to file` : items.length > 0 ? 'Everything here is filed' : 'Add files'

  return (
    <section
      aria-label="Files being added"
      className="motion-rise fixed inset-x-2 bottom-2 z-30 flex max-h-[min(78dvh,44rem)] flex-col overflow-hidden float sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[30rem]"
    >
      <header className="flex items-center gap-2 border-b border-line py-1 pl-4 pr-1">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-heading" role="status">
          {title}
        </h2>
        <Button variant="quiet" className="min-w-11 justify-center px-2" aria-expanded={!collapsed} aria-label={collapsed ? 'Show the files being added' : 'Hide the files being added'} title={collapsed ? 'Show the files being added' : 'Hide the files being added'} onClick={() => useTray.setState({ collapsed: !collapsed })}>
          {collapsed ? <ChevronUp size={20} strokeWidth={1.75} aria-hidden /> : <ChevronDown size={20} strokeWidth={1.75} aria-hidden />}
        </Button>
        <Button variant="quiet" className="min-w-11 justify-center px-2" aria-label="Close the tray" title="Close the tray" onClick={close}>
          <X size={20} strokeWidth={1.75} aria-hidden />
        </Button>
      </header>

      {!collapsed && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4">
          {problem && (
            <p role="alert" className="text-body text-bad">
              {problem}
            </p>
          )}
          {fromDrive && <p className="text-caption text-muted">{DRIVE_FILES_LINE}</p>}
          {ready.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 flex-1 basis-40 text-sm text-ink-soft">{ready.length} files have a suggestion you can accept as it stands.</p>
              <Button busy={busyAll} onClick={() => void yesToAll()}>
                Yes to all suggestions
              </Button>
            </div>
          )}

          {items.length > 0 && (
            <MotionList itemClassName="pb-3 last:pb-0">
              {items.map((item) => {
                const doc = docOf(item)
                const waitingDoc = unfiled(item)
                const student = data.students.find((s) => s.id === item.context.studentId)
                // Where a filed file went, to show it in its folder.
                const at = doc && doc.fileStatus === 'filed' && doc.studentId ? folderOf(data, doc) : undefined
                return (
                  <div key={item.key} className="border-b border-line py-3 last:border-b-0">
                    {waitingDoc && isLiveGoogle(waitingDoc) && <p className="text-caption mb-2 text-muted">Stays in Google Drive. Opens there.</p>}
                    {waitingDoc ? (
                      <FilingRow doc={waitingDoc} lockStudent={Boolean(item.context.studentId)} presetTypeId={item.context.folderId} presetLibrary={item.context.library} suggesting={item.suggesting} onFiled={(note) => patch(item.key, { stage: 'filed', note })} />
                    ) : (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0 break-all text-sm font-semibold">{item.name}</span>
                          <span className="text-caption text-muted">{item.size !== undefined ? formatBytes(item.size) : item.source === 'drive' ? 'From Google Drive' : ''}</span>
                        </div>
                        {item.stage === 'checking' && <p className="text-caption text-muted">Checking…</p>}
                        {item.stage === 'queued' && <p className="text-caption text-muted">Waiting…</p>}
                        {item.stage === 'copying' && <p className="text-caption text-muted">Copying from Drive…</p>}
                        {item.stage === 'uploading' && (
                          <div>
                            <ProgressBar label={`Uploading ${item.name}`} done={item.progress} />
                            <p className="nums mt-1 text-caption text-muted">{item.progress >= 1 ? 'Checking the file…' : `Uploading… ${Math.round(item.progress * 100)}%`}</p>
                          </div>
                        )}
                        {item.stage === 'duplicate' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 ">
                            <p className="min-w-0 flex-1 basis-40 text-caption text-warn">
                              {student?.firstName ?? 'This student'} already has this exact file: “{item.sameAs}”.
                            </p>
                            <div className="flex gap-2">
                              <Button onClick={() => void send(item.key, item.file!, item.context)}>Keep both</Button>
                              <Button onClick={() => drop(item.key)}>Skip</Button>
                            </div>
                          </div>
                        )}
                        {item.stage === 'failed' && (
                          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 ">
                            <p className="min-w-0 flex-1 basis-40 text-caption text-bad">
                              <strong>{item.source === 'drive' ? 'Not added.' : 'Not uploaded.'}</strong> {item.error}
                            </p>
                            <div className="flex gap-2">
                              <Button onClick={() => retry(item)}>Retry</Button>
                              <Button variant="quiet" onClick={() => drop(item.key)}>
                                Remove
                              </Button>
                            </div>
                          </div>
                        )}
                        {(item.stage === 'filed' || item.stage === 'already' || (item.stage === 'uploaded' && !waitingDoc)) && (
                          <p role="status" className={cx('motion-fade text-caption font-medium', item.stage === 'already' ? 'text-muted' : 'text-good')}>
                            {item.note ?? (doc ? 'Filed.' : 'Removed.')}{' '}
                            {item.stage === 'already' && item.openTo ? (
                              <Link to={item.openTo} className="tap-link font-semibold text-accent underline">
                                Open
                              </Link>
                            ) : (
                              at &&
                              doc && (
                                <Link to={`/app/students/${doc.studentId}?tab=documents&open=${at.id}&doc=${doc.id}`} className="tap-link font-semibold text-accent underline">
                                  Show it in {at.name}
                                </Link>
                              )
                            )}
                          </p>
                        )}
                        {item.stage !== 'failed' && item.error && (
                          <p role="alert" className="text-caption text-bad">
                            {item.error}
                          </p>
                        )}
                      </div>
                    )}
                    {/* A Drive file whose contents the student already has: said beside its filing row. */}
                    {waitingDoc && item.source === 'drive' && item.sameAs && (
                      <p className="mt-2 text-caption text-warn">
                        Added. {student?.firstName ?? 'This student'} already has a file with the same contents: “{item.sameAs}”.
                      </p>
                    )}
                    {waitingDoc && student && <p className="mt-2 text-caption text-muted">For {fullName(student)}.</p>}
                  </div>
                )
              })}
            </MotionList>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-48 text-caption text-muted">
              {sending > 0
                ? 'Files still uploading carry on if you close this.'
                : waiting > 0
                  ? `${waiting} ${waiting === 1 ? 'file is' : 'files are'} not filed yet. If you close now, ${waiting === 1 ? 'it waits' : 'they wait'} under “Unsorted” in Documents.`
                  : items.length > 0
                    ? 'Everything here is filed.'
                    : `Nothing is shown on a student’s page until you file it. ${FILE_TYPES_LABEL}. Up to 25 MB each.`}
            </p>
            <Button onClick={close}>{waiting > 0 || sending > 0 ? 'Close' : 'Done'}</Button>
          </div>
        </div>
      )}
    </section>
  )
}
