// The one "New" button of the file browser, and what it opens: upload files,
// add from Google Drive, add a link, and, inside a student, link a Drive folder.

import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { LinkedFolder } from '../../../../shared/google'
import { catchAllFolder, openFolders } from '../../../lib/files'
import { driveReady, useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student } from '../../../types'
import { DrivePicker } from '../../google/DrivePicker'
import { Button, Modal, SectionLabel, cx, inputBase } from '../../ui'
import { StudentPicker } from '../FilingRow'
import { UploadWindow } from '../UploadWindow'
import { Menu, under, type MenuItem } from './Menu'

/** Where a new file is for: the student and the folder the browser is in, when it is in one. */
export interface NewContext {
  studentId?: ID
  folderId?: ID
}

export function NewButton({
  context,
  student,
  onUpload,
  onLinked,
  uploads,
  onUploadsClosed,
}: {
  context: NewContext
  /** The student the browser is inside, if it is inside one. */
  student?: Student
  onUpload: (files: File[], context: NewContext) => void
  onLinked: (folder: LinkedFolder) => void
  /** Files chosen or dropped, and where they were dropped. */
  uploads?: { files: File[]; context: NewContext }
  onUploadsClosed: () => void
}) {
  const google = useGoogleStatus()
  const [at, setAt] = useState<{ x: number; y: number; right?: number }>()
  const [drive, setDrive] = useState<'files' | 'folder'>()
  const [linking, setLinking] = useState(false)
  const ready = driveReady(google)

  const items: MenuItem[] = [
    { label: 'Upload files', onChoose: () => onUpload([], context) },
    ...(ready ? [{ label: 'Add from Google Drive', onChoose: () => setDrive('files') }] : []),
    { label: 'Add a link', hint: 'A name and an address. Nothing is copied from it.', onChoose: () => setLinking(true) },
    ...(ready && student ? [{ label: 'Link a Drive folder', hint: `Keeps ${student.firstName}’s files in step with a folder in Drive.`, onChoose: () => setDrive('folder') }] : []),
  ]

  return (
    <>
      <Button variant="primary" className="self-start lg:w-full" aria-haspopup="menu" aria-expanded={Boolean(at)} onClick={(e) => setAt(under(e.currentTarget))}>
        <Plus size={18} strokeWidth={2} aria-hidden />
        New
      </Button>
      {/* "Link another Drive folder" on the linked folders card opens the same picker. */}
      {ready && student && <button type="button" hidden data-new-link-folder onClick={() => setDrive('folder')} />}
      {at && <Menu items={items} at={{ x: at.x, y: at.y }} label="New" onClose={() => setAt(undefined)} />}
      {uploads && <UploadWindow studentId={uploads.context.studentId} folderId={uploads.context.folderId} initialFiles={uploads.files} onClose={onUploadsClosed} />}
      {drive && <DrivePicker mode={drive} student={student} onClose={() => setDrive(undefined)} onLinked={onLinked} />}
      {linking && <AddLink context={context} student={student} onClose={() => setLinking(false)} />}
    </>
  )
}

/** A link is recorded as it is: a name, an address, a folder. Nothing is fetched or stored. */
function AddLink({ context, student, onClose }: { context: NewContext; student?: Student; onClose: () => void }) {
  const data = useData()
  const { addDocument } = useStore.getState()
  const other = catchAllFolder(data)
  const [studentId, setStudentId] = useState<ID | undefined>(student?.id ?? context.studentId)
  const [f, setF] = useState({ name: '', url: '', typeId: context.folderId ?? '' })
  return (
    <Modal title={student ? `Add a link for ${student.firstName}` : 'Add a link'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!f.name.trim() || !studentId) return
          addDocument({ studentId, name: f.name.trim(), kind: 'other', category: 'other', addedBy: 'counselor', url: f.url.trim() || undefined, typeId: f.typeId || other?.id })
          onClose()
        }}
      >
        {!student && <StudentPicker value={studentId} onChange={setStudentId} />}
        <label>
          <SectionLabel className="mb-1">Name</SectionLabel>
          <input className={cx(inputBase, 'w-full')} data-autofocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Common App essay (Google Doc)" />
        </label>
        <label>
          <SectionLabel className="mb-1">Link</SectionLabel>
          <input className={cx(inputBase, 'w-full')} type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" />
        </label>
        <label>
          <SectionLabel className="mb-1">Folder</SectionLabel>
          <select className={cx(inputBase, 'w-full')} value={f.typeId || other?.id || ''} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
            {openFolders(data).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted">A link is recorded as it is; nothing is copied from it. To store a file, use “Upload files”.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!f.name.trim() || !studentId}>
            Add
          </Button>
        </div>
      </form>
    </Modal>
  )
}
