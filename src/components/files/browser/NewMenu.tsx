// The one "New" button of the file browser, and what it opens: upload files,
// add from Google Drive, add a link, and, inside a student, link a Drive folder.
//
// Uploads and Drive files both go to the upload tray (files/Tray.tsx). "Upload
// files" opens the device's own file chooser; "Add from Google Drive" opens
// Google's Picker, with no window before either.
//
// The Drive entry says where Google stands:
//   * Google is not set up on this server: the entry is not shown;
//   * this person has not connected Google: "Connect Google Drive…", which goes to Settings;
//   * Google needs reconnecting: the entry is shown with the reconnect line, and goes to Settings;
//   * ready: "Add from Google Drive". Until it has been used once, the one line about what Platinum can open is under it.

import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FILE_TYPES_LABEL } from '../../../../shared/files'
import type { LinkedFolder } from '../../../../shared/google'
import { fullName } from '../../../lib/derive'
import { catchAllFolder, openFolders } from '../../../lib/files'
import { driveReady, useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student } from '../../../types'
import { DRIVE_FILES_LINE, DrivePicker } from '../../google/DrivePicker'
import { Button, Modal, SectionLabel, cx, inputBase } from '../../ui'
import { StudentPicker } from '../FilingRow'
import { addFromDrive, chooseFiles, type TrayContext } from '../Tray'
import { Menu, under, type MenuItem } from './Menu'

/** Where a new file is for: the student and the folder the browser is in, when it is in one. */
export type NewContext = TrayContext

const DRIVE_USED = 'platinum.documents.driveUsed'
const driveUsed = () => {
  try {
    return localStorage.getItem(DRIVE_USED) === '1'
  } catch {
    return false
  }
}

export function NewButton({ context, student, onLinked }: { context: NewContext; /** The student the browser is inside, if it is inside one. */ student?: Student; onLinked: (folder: LinkedFolder) => void }) {
  const google = useGoogleStatus()
  const navigate = useNavigate()
  const [at, setAt] = useState<{ x: number; y: number; right?: number }>()
  const [linkingFolder, setLinkingFolder] = useState(false)
  const [linking, setLinking] = useState(false)
  const ready = driveReady(google)
  const toSettings = () => navigate('/app/settings#google')

  const drive: MenuItem[] = !google?.available
    ? []
    : !google.connected || (!google.drive && !google.reconnect)
      ? [{ label: 'Connect Google Drive…', hint: 'In Settings. Then files can be added from Drive here.', onChoose: toSettings }]
      : !ready
        ? [{ label: 'Add from Google Drive', hint: 'Reconnect Google in Settings to add from Drive. Files already imported are not affected.', onChoose: toSettings }]
        : [
            {
              label: 'Add from Google Drive',
              hint: driveUsed() ? undefined : DRIVE_FILES_LINE,
              onChoose: () => {
                try {
                  localStorage.setItem(DRIVE_USED, '1')
                } catch {
                  // Not remembered: the line shows again next time.
                }
                void addFromDrive(context, student ? fullName(student) : undefined)
              },
            },
          ]
  const items: MenuItem[] = [
    { label: 'Upload files', hint: `${FILE_TYPES_LABEL}. Up to 25 MB each.`, onChoose: () => chooseFiles(context) },
    ...drive,
    { label: 'Add a link', hint: 'A name and an address. Nothing is copied from it.', onChoose: () => setLinking(true) },
    ...(ready && student ? [{ label: 'Link a Drive folder', hint: `Brings in ${student.firstName}’s files from a folder in Drive.`, onChoose: () => setLinkingFolder(true) }] : []),
  ]

  return (
    <>
      <Button variant="primary" className="self-start lg:w-full" aria-haspopup="menu" aria-expanded={Boolean(at)} onClick={(e) => setAt(under(e.currentTarget))}>
        <Plus size={18} strokeWidth={2} aria-hidden />
        New
      </Button>
      {/* "Link another Drive folder" on the linked folders card opens the same picker. */}
      {ready && student && <button type="button" hidden data-new-link-folder onClick={() => setLinkingFolder(true)} />}
      {at && <Menu items={items} at={{ x: at.x, y: at.y }} label="New" onClose={() => setAt(undefined)} />}
      {linkingFolder && student && <DrivePicker student={student} onClose={() => setLinkingFolder(false)} onLinked={onLinked} />}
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
