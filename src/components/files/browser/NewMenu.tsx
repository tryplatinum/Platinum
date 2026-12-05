// The one "Upload" button of the file browser (it was "New"), and what it opens: upload files,
// add from Google Drive, add a link, a new folder, and, inside a student, link
// a Drive folder. A folder is the firm's: it is made here with the same form as
// in Settings, and only by an owner (the database refuses anyone else).
//
// Uploads and Drive files both go to the upload tray (files/Tray.tsx). "Upload
// files" opens the device's own file chooser; "Add from Google Drive" opens
// Google's Picker, with no window before either.
//
// The Drive entry says where Google stands:
//   * the server has no Google, or this build has no Picker: the entry is not shown;
//   * this person has not connected Google: "Connect Google Drive…", which goes to Settings;
//   * Google needs reconnecting: the entry is shown with the reconnect line, and goes to Settings;
//   * ready: "Add from Google Drive". Until it has been used once, the one line about what Platinum can open is under it.

import { Upload } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FILE_TYPES_LABEL } from '../../../../shared/files'
import type { LinkedFolder } from '../../../../shared/google'
import { personKey } from '../../../lib/deviceData'
import { fullName } from '../../../lib/derive'
import { catchAllFolder, openFolders } from '../../../lib/files'
import { driveReady, useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student } from '../../../types'
import { DRIVE_FILES_LINE, DrivePicker, PICKER_READY } from '../../google/DrivePicker'
import { ModalFooter, Button, Field, Modal, inputClass, useToast } from '../../ui'
import { StudentPicker } from '../FilingRow'
import { FolderForm } from '../FolderSettings'
import { addFromDrive, chooseFiles, type TrayContext } from '../Tray'
import { Menu, opensMenu, under, type MenuItem } from './Menu'

/** Where a new file is for: the student and the folder the browser is in, when it is in one. */
export type NewContext = TrayContext

// For the person signed in (lib/deviceData.ts).
const driveUsedKey = () => personKey('platinum.documents.driveUsed.')
const driveUsed = () => {
  try {
    const key = driveUsedKey()
    return key ? localStorage.getItem(key) === '1' : false
  } catch {
    return false
  }
}

export function NewButton({ context, student, onLinked, primary }: { context: NewContext; /** The page's one filled button. */ primary?: boolean; /** The student the browser is inside, if it is inside one. */ student?: Student; onLinked: (folder: LinkedFolder) => void }) {
  const google = useGoogleStatus()
  const navigate = useNavigate()
  const [at, setAt] = useState<{ x: number; y: number; right?: number }>()
  const [linkingFolder, setLinkingFolder] = useState(false)
  const [linking, setLinking] = useState(false)
  const [makingFolder, setMakingFolder] = useState(false)
  const folderCount = useStore((s) => s.data.documentTypes.length)
  const toast = useToast()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  // No Picker in this build: nothing that would open it is offered.
  const ready = PICKER_READY && driveReady(google)
  const toSettings = () => navigate('/app/settings?section=connectors')

  const drive: MenuItem[] = !google?.available || !PICKER_READY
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
                  const key = driveUsedKey()
                  if (key) localStorage.setItem(key, '1')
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
    owner
      ? { label: 'New folder', hint: 'A folder for the whole firm: every student gets it.', onChoose: () => setMakingFolder(true) }
      : { label: 'New folder', hint: 'Only an owner of the firm can add folders.', disabled: true },
    ...(ready && student ? [{ label: 'Link a Drive folder', hint: `Brings in ${student.firstName}’s files from a folder in Drive.`, onChoose: () => setLinkingFolder(true) }] : []),
  ]

  return (
    <>
      <Button variant={primary ? 'primary' : 'quiet'} data-upload {...opensMenu((el) => setAt(under(el)))} aria-expanded={Boolean(at)}>
        <Upload size={16} strokeWidth={1.75} aria-hidden />
        Upload
      </Button>
      {/* "Link another Drive folder" on the linked folders card opens the same picker. */}
      {ready && student && <button type="button" hidden aria-label="Link a Drive folder" data-new-link-folder onClick={() => setLinkingFolder(true)} />}
      {at && <Menu items={items} at={at} label="Upload" onClose={() => setAt(undefined)} />}
      {linkingFolder && student && <DrivePicker student={student} onClose={() => setLinkingFolder(false)} onLinked={onLinked} />}
      {makingFolder && (
        <Modal title="New folder" onClose={() => setMakingFolder(false)}>
          <div className="flex flex-col gap-3">
            <FolderForm
              modal
              onDone={() => {
                // The form closes the same way on Cancel: say so only when a folder was added.
                const now = useStore.getState().data.documentTypes
                if (now.length > folderCount) toast(`Added the folder “${now[now.length - 1].name}”. It shows on a student once it holds a file.`)
                setMakingFolder(false)
              }}
            />
          </div>
        </Modal>
      )}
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
        <Field label="Name">
          <input className={inputClass} data-autofocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name" />
        </Field>
        <Field label="Link">
          <input className={inputClass} type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" />
        </Field>
        <Field label="Folder">
          <select className={inputClass} value={f.typeId || other?.id || ''} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
            {openFolders(data).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <ModalFooter className="mt-2" note="Nothing is copied from a link.">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!f.name.trim() || !studentId}>
            Add
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
