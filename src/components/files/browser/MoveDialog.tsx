// "Move to": choose a folder for one file or for several. For one file the AI's
// other suggestions come first, as they did in the old "Change…" list. Folders
// only the firm's owner can open are marked. Folders are the firm's: they are
// made and renamed in Settings, not here.

import { Lock } from 'lucide-react'
import { fileTitle, folderById, folderOf, openFolders } from '../../../lib/files'
import { useData } from '../../../store/store'
import type { DocumentType, ID, StudentDocument } from '../../../types'
import { Button, Modal } from '../../ui'

export function MoveDialog({ docs, onChoose, onClose }: { docs: StudentDocument[]; onChoose: (typeId: ID) => void; onClose: () => void }) {
  const data = useData()
  const one = docs.length === 1 ? docs[0] : undefined
  const current = one ? folderOf(data, one)?.id : undefined
  const suggestion = one?.aiSuggestion
  const suggested = (suggestion ? [suggestion.typeId, ...suggestion.alternatives] : []).filter((id, i, all) => id !== one?.typeId && all.indexOf(id) === i && folderById(data, id) && !folderById(data, id)!.archivedAt)
  const others = openFolders(data).filter((f) => !suggested.includes(f.id))

  const row = (folder: DocumentType) => (
    <li key={folder.id}>
      <button
        type="button"
        disabled={folder.id === current}
        onClick={() => onChoose(folder.id)}
        className="flex min-h-11 w-full items-center gap-2 rounded-control px-3 text-left text-sm font-medium hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
      >
        <span className="min-w-0 flex-1">{folder.name}</span>
        {folder.id === current && <span className="text-xs">It is here now</span>}
        {folder.sensitivity !== 'standard' && (
          <span className="flex items-center gap-1 text-xs text-muted">
            <Lock size={14} strokeWidth={1.75} aria-hidden />
            owner only
          </span>
        )}
      </button>
    </li>
  )

  return (
    <Modal title={one ? `Move “${fileTitle(one)}” to` : `Move ${docs.length} files to`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {suggested.length > 0 && (
          <div>
            <p className="px-3 text-xs font-semibold text-muted">The AI’s other suggestions</p>
            <ul>{suggested.map((id) => row(folderById(data, id)!))}</ul>
          </div>
        )}
        <div>
          {suggested.length > 0 && <p className="px-3 text-xs font-semibold text-muted">All folders</p>}
          <ul>{others.map(row)}</ul>
        </div>
        <p className="px-3 text-xs text-muted">Each file stays with its student. Only the firm’s owner can open files in a folder marked “owner only”.</p>
        <div className="flex justify-end">
          <Button data-autofocus onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  )
}
