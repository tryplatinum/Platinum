// Choosing in Google Drive. drive.file only covers files the counselor picks
// (or that this app creates), so Google's own Picker is opened instead of
// listing My Drive. Listings are not saved. Nothing in Drive is changed.
//
// openPicker opens the Picker and resolves with what was picked. Files go to
// the upload tray (files/Tray.tsx), which copies each one in. The window below
// is for linking one folder to a student.

import { useState } from 'react'
import type { LinkedFolder } from '../../../shared/google'
import { fullName } from '../../lib/derive'
import { GoogleFailure, callGoogle } from '../../services/google'
import type { Student } from '../../types'
import { ModalFooter, Button, Modal } from '../ui'

export interface PickedDoc {
  id: string
  name: string
  mimeType?: string
}

/** What went wrong, in words fit to show: Google's own reason, or the Picker's. */
export const pickerReason = (error: unknown) => (error instanceof GoogleFailure || error instanceof PickerFailure ? error.message : 'Something went wrong. Please try again.')

/** The Picker is not set up, or did not load. */
class PickerFailure extends Error {}

/** What the one sentence about Drive says, wherever files are chosen from it. */
export const DRIVE_FILES_LINE = 'You choose the files. Platinum can open only those. Google Docs, Sheets and Slides stay in Drive and open there. Other files are copied. Nothing in Drive is changed.'
/** What a linked folder can and cannot bring in, under the permission Platinum asks for. The card and the folder picker say the same. */
export const DRIVE_FOLDER_LINE = 'Platinum can only see files in a linked folder that you also picked, or that Platinum created. It does not read the rest of the folder, and it never changes Drive.'
const PICKER_KEY = (import.meta.env.VITE_GOOGLE_PICKER_KEY as string | undefined)?.trim()

/** False when this build has no Picker: nothing that opens it is offered. */
export const PICKER_READY = Boolean(PICKER_KEY)
const APP_ID = (import.meta.env.VITE_GOOGLE_APP_ID as string | undefined)?.trim()

type PickerBuilder = {
  addView: (view: unknown) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (id: string) => PickerBuilder
  setTitle: (title: string) => PickerBuilder
  setCallback: (cb: (data: { action: string; docs?: PickedDoc[] }) => void) => PickerBuilder
  enableFeature: (feature: unknown) => PickerBuilder
  build: () => { setVisible: (visible: boolean) => void }
}

type DocsView = {
  setIncludeFolders: (on: boolean) => DocsView
  setSelectFolderEnabled: (on: boolean) => DocsView
  setMimeTypes: (types: string) => DocsView
}

type PickerApi = {
  picker: {
    PickerBuilder: new () => PickerBuilder
    DocsView: new (viewId: string) => DocsView
    ViewId: { DOCS: string; FOLDERS: string }
    Feature: { MULTISELECT_ENABLED: unknown }
    Action: { PICKED: string; CANCEL: string }
  }
}

function pickerApi(): PickerApi | undefined {
  return (window as unknown as { google?: PickerApi }).google
}

function loadPicker(): Promise<void> {
  const existing = (window as unknown as { gapi?: { load: (name: string, options: { callback: () => void; onerror?: () => void }) => void } }).gapi
  const ready = () =>
    new Promise<void>((resolve, reject) => {
      const gapi = (window as unknown as { gapi?: { load: (name: string, options: { callback: () => void; onerror?: () => void }) => void } }).gapi
      if (!gapi) {
        reject(new PickerFailure('Google Picker could not be loaded.'))
        return
      }
      gapi.load('picker', { callback: () => resolve(), onerror: () => reject(new PickerFailure('Google Picker could not be loaded.')) })
    })
  if (existing) return ready()
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://apis.google.com/js/api.js'
    script.async = true
    script.onload = () => void ready().then(resolve, reject)
    script.onerror = () => reject(new PickerFailure('Google Picker could not be loaded.'))
    document.head.appendChild(script)
  })
}

/**
 * Opens Google's Picker: several files, or one folder. Resolves with what was
 * picked, or with nothing when it was closed. Rejects when the Picker is not
 * set up, cannot be loaded, or Google has ended the connection (pickerReason
 * gives the words).
 */
export async function openPicker(mode: 'files' | 'folder', title: string): Promise<PickedDoc[]> {
  if (!PICKER_KEY) throw new PickerFailure('Choosing from Google Drive is not available right now.')
  const { token } = await callGoogle<{ token: string }>('picker')
  await loadPicker()
  const google = pickerApi()
  if (!google) throw new PickerFailure('Google Picker could not be loaded.')
  return new Promise((resolve) => {
    const view =
      mode === 'folder'
        ? new google.picker.DocsView(google.picker.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder')
        : new google.picker.DocsView(google.picker.ViewId.DOCS)
    let builder = new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(PICKER_KEY).setTitle(title).setCallback((data) => {
      if (data.action === google.picker.Action.PICKED) resolve(data.docs ?? [])
      else if (data.action === google.picker.Action.CANCEL) resolve([])
    })
    if (mode === 'files') builder = builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
    if (APP_ID) builder = builder.setAppId(APP_ID)
    builder.build().setVisible(true)
  })
}

/** Linking one Drive folder to a student. The folder appears on the student's page at once and its first sync starts. */
export function DrivePicker({ student, onClose, onLinked }: { student: Student; onClose: () => void; onLinked?: (folder: LinkedFolder) => void }) {
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const title = `Link a Drive folder to ${fullName(student)}`

  const choose = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const [folder] = await openPicker('folder', title)
      if (!folder) return
      onLinked?.(await callGoogle<LinkedFolder>('link', { folderId: folder.id, studentId: student.id }))
      onClose()
    } catch (e) {
      setError(pickerReason(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">Choose one folder in Google Drive. {DRIVE_FOLDER_LINE}</p>
        {error && (
          <p role="alert" className="text-body text-bad">
            {error}
          </p>
        )}
      </div>
      <ModalFooter>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={busy} onClick={() => void choose()}>
          Choose a folder
        </Button>
      </ModalFooter>
    </Modal>
  )
}
