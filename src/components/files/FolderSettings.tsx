// Settings, Folders: the firm's own list of folders files are sorted
// into, and the switch for sorting with AI. Only the firm's owner can change
// either; the database refuses anyone else, and this screen says so.

import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { libraryFolderList } from '../../lib/docEntries'
import { foldersInOrder } from '../../lib/files'
import { SORTING_SENT, SORTING_SHORT } from '../../lib/sortingFacts'
import { useData, useStore } from '../../store/store'
import type { DocumentType, FolderSensitivity } from '../../types'
import { SettingRow, Toggle } from '../settings'
import { Button, Disclosure, Field, IconButton, ModalFooter, Section, SectionFooter, inputClass } from '../ui'

/** Why a folder Platinum relies on cannot be archived or opened up: said in place of the control. */
export const SYSTEM_FOLDER_REASON: Record<NonNullable<DocumentType['systemKey']>, string> = {
  essays: 'Essays live here, so this folder cannot be archived or made owner-only.',
  billing: 'Invoices are listed here, so this folder stays owner-only and cannot be archived.',
}

const WHO: Record<FolderSensitivity, string> = { standard: 'Everyone in the firm', restricted: 'Owner only', firm_only: 'Owner only (firm paperwork)' }

/** Adds a folder, or changes one. Also the body of "New folder" in the file browser. */
export function FolderForm({ folder, onDone, modal }: { folder?: DocumentType; onDone: () => void; /** Inside a dialog: the buttons sit on the dialog's footer row. */ modal?: boolean }) {
  const Footer = modal ? ModalFooter : SectionFooter
  const data = useData()
  const { addFolder, updateFolder } = useStore.getState()
  const [name, setName] = useState(folder?.name ?? '')
  const [description, setDescription] = useState(folder?.description ?? '')
  const [sensitivity, setSensitivity] = useState<FolderSensitivity>(folder?.sensitivity ?? 'standard')
  // Names are unique within a list: a library folder may share a name with a student folder ("Other").
  const taken = data.documentTypes.some((f) => f.id !== folder?.id && (f.scope === 'library') === (folder?.scope === 'library') && f.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!name.trim() || taken) return
        if (folder) updateFolder(folder.id, { name, description, sensitivity })
        else addFolder({ name, description, sensitivity })
        onDone()
      }}
    >
      <Field label="Name">
        <input className={inputClass} autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        {taken && <span className="text-caption mt-1 block text-bad">That name is taken.</span>}
      </Field>
      <Field label="What goes in it" hint="The AI reads it when sorting.">
        <input className={inputClass} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {folder?.systemKey ? (
        <Field label="Who can open">
          <p className="text-caption text-muted">{SYSTEM_FOLDER_REASON[folder.systemKey]}</p>
        </Field>
      ) : (
        <Field label="Who can open">
          <select className={inputClass} value={sensitivity} onChange={(e) => setSensitivity(e.target.value as FolderSensitivity)}>
            <option value="standard">Everyone in the firm</option>
            <option value="restricted">Owner only</option>
            <option value="firm_only">Owner only (firm paperwork)</option>
          </select>
        </Field>
      )}
      <Footer className={modal ? 'mt-2' : 'mt-0'} note={modal && !folder ? 'Every student gets it. Hidden until it holds a file.' : undefined}>
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || taken}>
          {folder ? 'Save' : 'Add folder'}
        </Button>
      </Footer>
    </form>
  )
}

export function FolderSettings() {
  const data = useData()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const { updateFirm, moveFolder, archiveFolder } = useStore.getState()
  const [editing, setEditing] = useState<string>()
  const folders = foldersInOrder(data)
  const library = libraryFolderList(data)
  const list = (shown: DocumentType[]) => (
    <ul>
      {shown.map((f, i) =>
        editing === f.id ? (
          <li key={f.id} className="border-b border-line py-4">
            <FolderForm folder={f} onDone={() => setEditing(undefined)} />
          </li>
        ) : (
          <li key={f.id}>
            {/* What goes in a folder is shown only while it is being edited. */}
            <SettingRow
              className="min-h-12 py-1"
              label={<span title={f.description || undefined}>{f.name}</span>}
              state={
                <>
                  {f.sensitivity !== 'standard' && <span className="text-caption text-muted">{WHO[f.sensitivity]}</span>}
                  {f.archivedAt && <span className="text-caption text-muted">Archived</span>}
                </>
              }
            >
              {owner && (
                <>
                  <IconButton className="pointer-coarse:w-11" disabled={i === 0} label={`Move ${f.name} up`} onClick={() => moveFolder(f.id, -1)}>
                    <ArrowUp size={16} strokeWidth={1.75} aria-hidden />
                  </IconButton>
                  <IconButton className="pointer-coarse:w-11" disabled={i === shown.length - 1} label={`Move ${f.name} down`} onClick={() => moveFolder(f.id, 1)}>
                    <ArrowDown size={16} strokeWidth={1.75} aria-hidden />
                  </IconButton>
                  <Button variant="text" aria-label={`Edit ${f.name}`} onClick={() => setEditing(f.id)}>
                    Edit
                  </Button>
                  {f.systemKey ? (
                    <span className="text-caption max-w-56 text-muted" title={SYSTEM_FOLDER_REASON[f.systemKey]}>
                      Cannot be archived
                    </span>
                  ) : (
                    <Button variant="text" aria-label={`${f.archivedAt ? 'Restore' : 'Archive'} ${f.name}`} onClick={() => archiveFolder(f.id, !f.archivedAt)}>
                      {f.archivedAt ? 'Restore' : 'Archive'}
                    </Button>
                  )}
                </>
              )}
            </SettingRow>
          </li>
        ),
      )}
    </ul>
  )

  return (
    <Section
      title="Folders"
      sub={owner ? undefined : 'Only an owner can change folders.'}
      action={
        owner && editing !== 'new' ? (
          <Button variant="text" onClick={() => setEditing('new')}>
            Add folder
          </Button>
        ) : undefined
      }
    >
      <div>
        <SettingRow
          label="Sort files automatically"
          caption={
            <>
              The AI files uploads. You confirm yours.
              <span className="block">{SORTING_SHORT}</span>
              {/* The full list, one press away; the same words as /privacy. */}
              <Disclosure label="What is sent" className="mt-1">
                <span data-sorting-facts className="block max-w-[72ch] pb-1">
                  {SORTING_SENT}
                </span>
              </Disclosure>
            </>
          }
        >
          <Toggle label="Sort files automatically" checked={data.firm.sortFilesAutomatically} disabled={!owner} onChange={(sortFilesAutomatically) => updateFirm({ sortFilesAutomatically })} />
        </SettingRow>
        {library.length > 0 && <h3 className="text-label mt-6 border-b border-line pb-2 text-heading">Student folders</h3>}
        {list(folders)}
        {library.length > 0 && (
          <>
            <h3 className="text-label mt-6 border-b border-line pb-2 text-heading">My files and Firm files</h3>
            {list(library)}
          </>
        )}
      </div>
      {owner && editing === 'new' && (
        <div className="border-b border-line py-4">
          <FolderForm onDone={() => setEditing(undefined)} />
        </div>
      )}
    </Section>
  )
}
