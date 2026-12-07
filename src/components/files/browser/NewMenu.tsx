// The documents screens' one "New" menu, opened from the page's filled button
// or from a folder's "Add":
//
//   on a student      New essay, New story · Upload files, Add from Google Drive, Add a link · Link a Drive folder
//   on the firm page  Upload files, Add from Google Drive, Add a link · New essay (asks for a student first)
//
// New essay and New story are offered only from the top button or the essays
// folder. Opened from a folder, uploads and links land in that folder; opened
// inside My files or Firm files, the library is already chosen. Folders are the
// firm's and are made in Settings, not here.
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

import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { FILE_TYPES_LABEL } from '../../../../shared/files'
import type { LinkedFolder } from '../../../../shared/google'
import { personKey } from '../../../lib/deviceData'
import { fullName } from '../../../lib/derive'
import { libraryFolderList } from '../../../lib/docEntries'
import { catchAllFolder, openFolders } from '../../../lib/files'
import { driveReady, useGoogleStatus } from '../../../services/google'
import { useData, useStore } from '../../../store/store'
import type { ID, Student } from '../../../types'
import { DRIVE_FILES_LINE, DrivePicker, PICKER_READY } from '../../google/DrivePicker'
import { ModalFooter, Button, Field, Modal, inputClass } from '../../ui'
import { StudentPicker } from '../FilingRow'
import { addFromDrive, chooseFiles, type TrayContext } from '../Tray'
import { Menu, under, type MenuItem } from './Menu'

/** Where a new document is for: the student, the folder and the library the menu was opened in. */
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

export interface NewMenuOptions {
  /** On a student's documents: the student. On the firm page: none. */
  student?: Student
  /** New essay: on a student it opens the dialog with the student fixed; on the firm page it asks for a student first. */
  onNewEssay?: () => void
  onNewStory?: () => void
  /** A Drive folder was linked to the student. */
  onLinked?: (folder: LinkedFolder) => void
}

/**
 * The menu and the windows it opens (a link, a Drive folder). `openAt` opens it
 * under a button with the context it was opened in; `node` is put once in the screen.
 */
export function useNewMenu({ student, onNewEssay, onNewStory, onLinked }: NewMenuOptions): { openAt: (el: Element, context: NewContext, options?: { writing?: boolean }) => void; open: boolean; node: ReactNode } {
  const google = useGoogleStatus()
  const navigate = useNavigate()
  const [menu, setMenu] = useState<{ at: { x: number; y: number; right?: number }; context: NewContext; writing: boolean }>()
  const [linkingFolder, setLinkingFolder] = useState(false)
  const [linking, setLinking] = useState<NewContext>()
  // No Picker in this build: nothing that would open it is offered.
  const ready = PICKER_READY && driveReady(google)
  const toSettings = () => navigate('/app/settings?section=connectors')

  const items = (context: NewContext, writing: boolean): MenuItem[] => {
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
    const files: MenuItem[] = [
      { label: 'Upload files', hint: student || context.library ? `${FILE_TYPES_LABEL}. Up to 25 MB each.` : 'For a student, for the firm, or just for you', onChoose: () => chooseFiles(context) },
      ...drive,
      { label: 'Add a link', hint: 'A name and an address. Nothing is copied from it.', onChoose: () => setLinking(context) },
    ]
    if (!student) return [...files, ...(onNewEssay && !context.library ? [{ label: 'New essay', hint: 'Choose a student', divide: true, onChoose: onNewEssay }] : [])]
    const writingItems: MenuItem[] = writing
      ? [...(onNewEssay ? [{ label: 'New essay', hint: 'Opens in the essay editor', onChoose: onNewEssay }] : []), ...(onNewStory ? [{ label: 'New story', onChoose: onNewStory }] : [])]
      : []
    return [
      ...writingItems,
      ...files.map((item, i) => (i === 0 && writingItems.length ? { ...item, divide: true } : item)),
      ...(ready ? [{ label: 'Link a Drive folder', hint: `Brings in ${student.firstName}’s files from a folder in Drive.`, divide: true, onChoose: () => setLinkingFolder(true) }] : []),
    ]
  }

  const node = (
    <>
      {menu && <Menu items={items(menu.context, menu.writing)} at={menu.at} label="New" onClose={() => setMenu(undefined)} />}
      {/* "Link another Drive folder" on the linked folders line opens the same picker. */}
      {ready && student && <button type="button" hidden aria-label="Link a Drive folder" data-new-link-folder onClick={() => setLinkingFolder(true)} />}
      {linkingFolder && student && <DrivePicker student={student} onClose={() => setLinkingFolder(false)} onLinked={onLinked} />}
      {linking && <AddLink context={linking} student={student} onClose={() => setLinking(undefined)} />}
    </>
  )
  return {
    openAt: (el, context, options) => setMenu({ at: under(el), context, writing: options?.writing ?? true }),
    open: Boolean(menu),
    node,
  }
}

/** A link is recorded as it is: a name, an address, a folder. Nothing is fetched or stored. */
function AddLink({ context, student, onClose }: { context: NewContext; student?: Student; onClose: () => void }) {
  const data = useData()
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  const { addDocument } = useStore.getState()
  const library = context.library
  const folders = library ? libraryFolderList(data).filter((f) => !f.archivedAt) : openFolders(data)
  const other = library ? (folders.find((f) => f.name === 'Other') ?? folders.at(-1)) : catchAllFolder(data)
  const [studentId, setStudentId] = useState<ID | undefined>(student?.id ?? context.studentId)
  const [f, setF] = useState({ name: '', url: '', typeId: context.folderId ?? '' })
  const ok = Boolean(f.name.trim()) && (Boolean(studentId) || Boolean(library))
  return (
    <Modal title={student ? `Add a link for ${student.firstName}` : library === 'mine' ? 'Add a link to My files' : library === 'firm' ? 'Add a link to Firm files' : 'Add a link'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ok) return
          addDocument({ studentId: library ? '' : studentId!, name: f.name.trim(), kind: 'other', category: 'other', addedBy: 'counselor', url: f.url.trim() || undefined, typeId: f.typeId || other?.id, ...(library ? { library, uploadedByUser: me } : {}) })
          onClose()
        }}
      >
        {!student && !library && <StudentPicker value={studentId} onChange={setStudentId} />}
        <Field label="Name">
          <input className={inputClass} data-autofocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name" />
        </Field>
        <Field label="Link">
          <input className={inputClass} type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://…" />
        </Field>
        <Field label="Folder">
          <select className={inputClass} value={f.typeId || other?.id || ''} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
            {folders.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <ModalFooter className="mt-2" note="Nothing is copied from a link.">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!ok}>
            Add
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
