// "Move to": choose a folder for one document or for several. For one file the
// AI's other suggestions come first, as they did in the old "Change…" list.
// Folders only the firm's owner can open are marked. Folders are the firm's:
// they are made and renamed in Settings, not here. A document with no student
// (My files, Firm files) is moved among the library folders only.

import { Lock } from 'lucide-react'
import { libraryFolderList } from '../../../lib/docEntries'
import { folderById, openFolders } from '../../../lib/files'
import { useData } from '../../../store/store'
import type { DocumentType, ID, StudentDocument } from '../../../types'
import { ModalFooter, Button, Modal } from '../../ui'

export function MoveDialog({ title, current, doc, library, onChoose, onClose }: {
  /** "Move “Transcript” to", "Move 3 documents to". */
  title: string
  /** The folder it is in now (one document only). */
  current?: ID
  /** One stored file: the AI's other suggestions are offered first. */
  doc?: StudentDocument
  /** A library document: library folders only. */
  library?: boolean
  onChoose: (typeId: ID) => void
  onClose: () => void
}) {
  const data = useData()
  const suggestion = doc?.aiSuggestion
  const fits = (id: ID) => {
    const f = folderById(data, id)
    return Boolean(f && !f.archivedAt && (f.scope === 'library') === Boolean(library))
  }
  const suggested = (suggestion ? [suggestion.typeId, ...suggestion.alternatives] : []).filter((id, i, all) => id !== current && all.indexOf(id) === i && fits(id))
  const choices = library ? libraryFolderList(data).filter((f) => !f.archivedAt) : openFolders(data)
  const others = choices.filter((f) => !suggested.includes(f.id))

  const row = (folder: DocumentType) => (
    <li key={folder.id}>
      <button
        type="button"
        disabled={folder.id === current}
        onClick={() => onChoose(folder.id)}
        className="flex min-h-11 w-full items-center gap-2 rounded-control px-3 text-left text-sm font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
      >
        <span className="min-w-0 flex-1">{folder.name}</span>
        {folder.id === current && <span className="text-caption">It is here now</span>}
        {folder.sensitivity !== 'standard' && (
          <span className="flex items-center gap-1 text-caption text-muted">
            <Lock size={14} strokeWidth={1.75} aria-hidden />
            owner only
          </span>
        )}
      </button>
    </li>
  )

  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {suggested.length > 0 && (
          <div>
            <p className="px-3 text-caption text-muted">The AI’s other suggestions</p>
            <ul>{suggested.map((id) => row(folderById(data, id)!))}</ul>
          </div>
        )}
        <div>
          {suggested.length > 0 && <p className="px-3 text-caption text-muted">All folders</p>}
          <ul>{others.map(row)}</ul>
        </div>
      </div>
      <ModalFooter note={library ? 'Only the firm’s owner can open “owner only” folders.' : 'Each document stays with its student. Only the firm’s owner can open “owner only” folders.'}>
        <Button data-autofocus onClick={onClose}>
          Cancel
        </Button>
      </ModalFooter>
    </Modal>
  )
}
