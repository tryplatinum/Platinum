// Settings, Folders: the firm's own list of folders files are sorted
// into, and the switch for sorting with AI. Only the firm's owner can change
// either; the database refuses anyone else, and this screen says so.

import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { foldersInOrder } from '../../lib/files'
import { useData, useStore } from '../../store/store'
import type { DocumentType, FolderSensitivity } from '../../types'
import { SettingRow, Toggle } from '../settings'
import { Button, Field, Section, inputClass } from '../ui'

const ICON_BUTTON = 'control flex w-10 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:w-11'

const WHO: Record<FolderSensitivity, string> = { standard: 'Everyone in the firm', restricted: 'Owner only', firm_only: 'Owner only (firm paperwork)' }

/** Adds a folder, or changes one. Also the body of "New folder" in the file browser. */
export function FolderForm({ folder, onDone }: { folder?: DocumentType; onDone: () => void }) {
  const data = useData()
  const { addFolder, updateFolder } = useStore.getState()
  const [name, setName] = useState(folder?.name ?? '')
  const [description, setDescription] = useState(folder?.description ?? '')
  const [sensitivity, setSensitivity] = useState<FolderSensitivity>(folder?.sensitivity ?? 'standard')
  const taken = data.documentTypes.some((f) => f.id !== folder?.id && f.name.toLowerCase() === name.trim().toLowerCase())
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
      <Field label="What goes in it" hint="One line. The AI reads it when sorting.">
        <input className={inputClass} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Who can open">
        <select className={inputClass} value={sensitivity} onChange={(e) => setSensitivity(e.target.value as FolderSensitivity)}>
          <option value="standard">Everyone in the firm</option>
          <option value="restricted">Owner only</option>
          <option value="firm_only">Owner only (firm paperwork)</option>
        </select>
      </Field>
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || taken}>
          {folder ? 'Save' : 'Add folder'}
        </Button>
      </div>
    </form>
  )
}

export function FolderSettings() {
  const data = useData()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const { updateFirm, moveFolder, archiveFolder } = useStore.getState()
  const [editing, setEditing] = useState<string>()
  const folders = foldersInOrder(data)

  return (
    <Section title="Folders">
      {!owner && <p className="text-caption mb-3 text-muted">Only an owner can change folders.</p>}
      <div className="border-t border-line">
        <SettingRow label="Sort files automatically" caption="The AI files uploads. You confirm yours.">
          <Toggle label="Sort files automatically" checked={data.firm.sortFilesAutomatically} disabled={!owner} onChange={(sortFilesAutomatically) => updateFirm({ sortFilesAutomatically })} />
        </SettingRow>
        <ul>
          {folders.map((f, i) =>
            editing === f.id ? (
              <li key={f.id} className="border-b border-line py-4">
                <FolderForm folder={f} onDone={() => setEditing(undefined)} />
              </li>
            ) : (
              <li key={f.id}>
                {/* What goes in a folder is shown only while it is being edited. */}
                <SettingRow
                  compact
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
                      <button type="button" className={ICON_BUTTON} disabled={i === 0} aria-label={`Move ${f.name} up`} onClick={() => moveFolder(f.id, -1)}>
                        <ArrowUp size={16} strokeWidth={1.75} aria-hidden />
                      </button>
                      <button type="button" className={ICON_BUTTON} disabled={i === folders.length - 1} aria-label={`Move ${f.name} down`} onClick={() => moveFolder(f.id, 1)}>
                        <ArrowDown size={16} strokeWidth={1.75} aria-hidden />
                      </button>
                      <Button variant="text" aria-label={`Edit ${f.name}`} onClick={() => setEditing(f.id)}>
                        Edit
                      </Button>
                      <Button variant="text" aria-label={`${f.archivedAt ? 'Restore' : 'Archive'} ${f.name}`} onClick={() => archiveFolder(f.id, !f.archivedAt)}>
                        {f.archivedAt ? 'Restore' : 'Archive'}
                      </Button>
                    </>
                  )}
                </SettingRow>
              </li>
            ),
          )}
        </ul>
      </div>
      {owner && <div className="mt-4">{editing === 'new' ? <FolderForm onDone={() => setEditing(undefined)} /> : <Button onClick={() => setEditing('new')}>Add folder</Button>}</div>}
    </Section>
  )
}
