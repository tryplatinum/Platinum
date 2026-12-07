// One uploaded file that is waiting for a person to file it. Used in the upload
// tray, under "To file" in Documents, beside a file's preview and in the Inbox.
//
// Two parts. The pickers (Student, Folder, title, Save) work at once, without
// waiting for the AI. The suggestion line appears above them as soon as the AI
// answers, with "Yes, put it there". Either way a person files it; the AI never
// files a counselor's upload on its own.

import { useEffect, useId, useState } from 'react'
import { formatBytes } from '../../../shared/files'
import { activeStudents, fullName } from '../../lib/derive'
import { catchAllFolder, duplicateOf, fileKind, fileTitle, folderById, openFolders, suggestionLine } from '../../lib/files'
import { docsMigrated, isLiveGoogle, libraryFolderList } from '../../lib/docEntries'
import { useData, useStore } from '../../store/store'
import type { ID, StudentDocument } from '../../types'
import { Button, Pill, Thinking, cx, inputBase, useConfirm, useToast } from '../ui'
import { ExternalLink } from '../ExternalLink'

/** What the owner-only folders mean for someone who is not the owner. */
export const hiddenNote = (folderName: string) => `Filed under ${folderName}. Only the firm’s owner can open files in that folder, so it has left your lists.`

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Please try again.')

/** A searchable student picker: type part of a name, pick from the list. */
export function StudentPicker({ value, onChange, disabled, label = 'Student' }: { value: ID | undefined; onChange: (id: ID | undefined) => void; disabled?: boolean; label?: string }) {
  const data = useData()
  const listId = useId()
  const students = activeStudents(data)
  const labelOf = (id: ID | undefined) => {
    const s = data.students.find((x) => x.id === id)
    return s ? `${fullName(s)} (${s.gradYear})` : ''
  }
  const [text, setText] = useState(labelOf(value))
  // The value can change from outside (the name on the file matched a student).
  useEffect(() => setText(labelOf(value)), [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="min-w-0 flex-1 basis-52">
      <span className="text-label mb-1 block text-heading">{label}</span>
      <input
        className={cx(inputBase, 'w-full')}
        list={listId}
        value={text}
        disabled={disabled}
        placeholder="Type a name…"
        onChange={(e) => {
          setText(e.target.value)
          const typed = e.target.value.trim().toLowerCase()
          const exact = students.filter((s) => labelOf(s.id).toLowerCase() === typed || fullName(s).toLowerCase() === typed)
          onChange(exact.length === 1 ? exact[0].id : undefined)
        }}
        onBlur={() => setText(labelOf(value))}
      />
      <datalist id={listId}>
        {students.map((s) => (
          <option key={s.id} value={labelOf(s.id)} />
        ))}
      </datalist>
    </label>
  )
}

export function FilingRow({
  doc,
  lockStudent,
  suggesting,
  onFiled,
  primary,
  presetTypeId,
  presetLibrary,
  onOpen,
}: {
  doc: StudentDocument
  lockStudent?: boolean
  suggesting?: boolean
  onFiled?: (note: string) => void
  /** The one filled button of its view. */
  primary?: boolean
  /** The folder the file was dropped into. It starts chosen in the picker; the counselor still saves. */
  presetTypeId?: ID
  /** Added inside My files or Firm files: it starts as that library's. */
  presetLibrary?: 'mine' | 'firm'
  /** Shows an "Open" link beside the filename, for a screen that can show the file. */
  onOpen?: () => void
}) {
  const data = useData()
  const toast = useToast()
  const confirm = useConfirm()
  const { fileDocument, deleteFile } = useStore.getState()
  const suggestion = doc.aiSuggestion && folderById(data, doc.aiSuggestion.typeId) ? doc.aiSuggestion : undefined
  const [studentId, setStudentId] = useState<ID | undefined>(doc.studentId || undefined)
  const [typeId, setTypeId] = useState<ID | undefined>(presetTypeId ?? suggestion?.typeId ?? doc.typeId)
  const [title, setTitle] = useState(suggestion?.title ?? fileTitle(doc))
  const [touched, setTouched] = useState({ student: false, folder: false, title: false })
  const [busy, setBusy] = useState<'suggestion' | 'save' | 'delete'>()
  const [error, setError] = useState<string>()

  // When the AI answers, its suggestion fills whatever the counselor has not set themselves.
  useEffect(() => {
    if (!touched.student && doc.studentId) setStudentId(doc.studentId)
    if (!touched.folder) setTypeId(presetTypeId ?? suggestion?.typeId ?? doc.typeId ?? undefined)
    if (!touched.title) setTitle(suggestion?.title ?? fileTitle(doc))
  }, [doc.aiSuggestion, doc.studentId, doc.typeId]) // eslint-disable-line react-hooks/exhaustive-deps

  // A file with no student may be kept in My files or Firm files instead (after 20261215000026).
  const libraries = !lockStudent && !doc.studentId && docsMigrated(data.documentTypes)
  const [library, setLibrary] = useState<'mine' | 'firm' | undefined>(libraries ? presetLibrary : undefined)
  const libraryFolders = libraryFolderList(data).filter((f) => !f.archivedAt)
  const folders = library ? libraryFolders : openFolders(data)
  const chosenFolder = folderById(data, typeId)
  const folder = library
    ? chosenFolder?.scope === 'library'
      ? chosenFolder
      : (libraryFolders.find((f) => f.name === 'Other') ?? libraryFolders.at(-1))
    : chosenFolder && chosenFolder.scope !== 'library'
      ? chosenFolder
      : typeId && !chosenFolder
        ? undefined
        : catchAllFolder(data)
  const again = duplicateOf(data, studentId, doc.contentHash, doc.id)
  const line = suggestionLine(data, doc)

  const file = async (where: { typeId: ID; title: string; studentId?: ID; library?: 'mine' | 'firm' }, which: 'suggestion' | 'save') => {
    setBusy(which)
    setError(undefined)
    try {
      // A Google Doc, Sheet or Slides file kept in Drive has no stored copy: it is filed through file_link.
      const filed = isLiveGoogle(doc) ? await useStore.getState().fileLink(doc.id, where) : await fileDocument(doc.id, where)
      const student = data.students.find((s) => s.id === where.studentId)
      const note = filed.hidden ? hiddenNote(filed.folderName) : `Filed under ${student ? `${fullName(student)}, ` : where.library === 'mine' ? 'My files, ' : where.library === 'firm' ? 'Firm files, ' : ''}${filed.folderName}.`
      toast(note)
      onFiled?.(note)
    } catch (e) {
      setError(reasonOf(e))
      setBusy(undefined)
    }
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Delete file', body: `Delete “${fileTitle(doc)}”? The file is removed for good.`, action: 'Delete file' }))) return
    setBusy('delete')
    try {
      await deleteFile(doc.id)
    } catch (e) {
      setError(reasonOf(e))
      setBusy(undefined)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Pill>{fileKind(doc)}</Pill>
        <span className="min-w-0 break-all text-sm font-semibold">{doc.originalFilename ?? doc.name}</span>
        {doc.sizeBytes !== undefined && <span className="text-caption text-muted">{formatBytes(doc.sizeBytes)}</span>}
        {onOpen && (
          <Button variant="text" aria-label={`Open ${doc.originalFilename ?? doc.name}`} onClick={onOpen}>
            Open
          </Button>
        )}
        {doc.source === 'google_drive' &&
          (doc.driveUrl ? (
            <ExternalLink href={doc.driveUrl} http={false} className="tap-link text-caption font-medium text-ink-soft underline">
              From Google Drive
            </ExternalLink>
          ) : (
            <span className="text-caption text-muted">From Google Drive</span>
          ))}
      </div>

      {line && suggestion ? (
        <div className="motion-fade flex flex-wrap items-center justify-between gap-3 ">
          <p className="min-w-0 flex-1 basis-64 text-sm">
            <span className="font-semibold">{line}</span>
            {suggestion.reason && <span className="block text-caption text-muted">{suggestion.reason}</span>}
            {!suggestion.sure && <span className="block text-caption text-warn">The AI was not sure about this one.</span>}
            {!doc.studentId && !studentId && <span className="block text-caption text-muted">Choose a student below first: the AI never picks one.</span>}
          </p>
          <Button variant={primary ? 'primary' : 'secondary'} data-action="approve" busy={busy === 'suggestion'} disabled={Boolean(busy) || !(doc.studentId || studentId)} onClick={() => void file({ typeId: suggestion.typeId, title: suggestion.title, studentId: doc.studentId || studentId }, 'suggestion')}>
            Yes, put it there
          </Button>
        </div>
      ) : suggesting ? (
        <Thinking inline label="The AI is reading it. You do not have to wait: choose below and save." />
      ) : (
        <p className="text-caption text-muted">{data.firm.sortFilesAutomatically ? 'No suggestion for this file. Choose where it goes.' : '“Sort files automatically” is off, so there is no suggestion. Choose where it goes.'}</p>
      )}

      {/* The fields, then Save and Delete on the same row at the far right. */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3 [&_select]:max-w-44">
        {libraries && (
          <label>
            <span className="text-label mb-1 block text-heading">Who is this for?</span>
            <select className={cx(inputBase, 'max-w-full')} value={library ?? 'student'} disabled={Boolean(busy)} onChange={(e) => setLibrary(e.target.value === 'mine' || e.target.value === 'firm' ? e.target.value : undefined)}>
              <option value="student">A student</option>
              <option value="mine">Just me (My files)</option>
              <option value="firm">The firm (Firm files)</option>
            </select>
          </label>
        )}
        {!library && (
          <StudentPicker
            value={studentId}
            disabled={lockStudent || Boolean(busy)}
            onChange={(id) => {
              setStudentId(id)
              setTouched((t) => ({ ...t, student: true }))
            }}
          />
        )}
        <label>
          <span className="text-label mb-1 block text-heading">Folder</span>
          <select
            className={cx(inputBase, 'max-w-full')}
            value={folder?.id ?? ''}
            disabled={Boolean(busy)}
            onChange={(e) => {
              setTypeId(e.target.value)
              setTouched((t) => ({ ...t, folder: true }))
            }}
          >
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
                {f.sensitivity !== 'standard' ? ' (owner only)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 flex-[2] basis-40">
          <span className="text-label mb-1 block text-heading">Title</span>
          <input
            className={cx(inputBase, 'w-full')}
            value={title}
            maxLength={200}
            disabled={Boolean(busy)}
            onChange={(e) => {
              setTitle(e.target.value)
              setTouched((t) => ({ ...t, title: true }))
            }}
          />
        </label>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
        <Button variant={line || !primary ? 'secondary' : 'primary'} data-action={line ? undefined : 'approve'} busy={busy === 'save'} disabled={Boolean(busy) || !(studentId || library) || !folder || !title.trim()} onClick={() => folder && void file(library ? { typeId: folder.id, title: title.trim(), library } : { typeId: folder.id, title: title.trim(), studentId }, 'save')}>
          Save
        </Button>
        <Button variant="danger" busy={busy === 'delete'} disabled={Boolean(busy)} onClick={() => void remove()} aria-label={`Delete ${fileTitle(doc)}`}>
          Delete
        </Button>
        </div>
      </div>

      {again && (
        <p className="text-caption text-warn">
          This student already has the same file: “{fileTitle(again)}”. Save to keep both, or Delete to skip this one.
        </p>
      )}
      {error && (
        <p role="alert" className="text-body text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
