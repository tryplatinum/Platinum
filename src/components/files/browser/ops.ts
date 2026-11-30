// What can be done to a document, one function each. These are the file row's
// own steps (FileRow.tsx), taken out so a menu, a toolbar, a drag and a key can
// all do exactly the same thing. Each calls the store's existing action; none
// touches storage or the server directly. Each throws with a message to show.

import { fileTitle, folderById, isStoredFile } from '../../../lib/files'
import { useStore } from '../../../store/store'
import type { ID, StudentDocument } from '../../../types'
import { hiddenNote } from '../FilingRow'

export const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Please try again.')

/** Starts a download without leaving the page. The link is good for 60 seconds and is used at once. */
export function download(url: string): void {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const isOwner = () => {
  const { account } = useStore.getState()
  return account.status === 'ready' && account.role === 'owner'
}

/**
 * Moves a document to a folder. Resolves with what to tell the counselor. A
 * stored file is filed by the server, as "Move to" always did; a link or a name
 * is an ordinary row, and only the owner may put one under an owner-only folder.
 */
export async function moveToFolder(doc: StudentDocument, typeId: ID): Promise<string> {
  const { data, fileDocument, updateDocument } = useStore.getState()
  if (!isStoredFile(doc)) {
    const target = folderById(data, typeId)
    if (target && target.sensitivity !== 'standard' && !isOwner()) throw new Error(`Only the firm’s owner can put a link under “${target.name}”.`)
    updateDocument(doc.id, { typeId })
    return `Moved to ${target?.name ?? 'the folder'}.`
  }
  const filed = await fileDocument(doc.id, { typeId, title: fileTitle(doc) })
  return filed.hidden ? hiddenNote(filed.folderName) : `Moved to ${filed.folderName}.`
}

/** "It is in the right place": a person confirms the folder the AI chose. */
export async function confirmPlace(doc: StudentDocument, typeId: ID): Promise<void> {
  await useStore.getState().fileDocument(doc.id, { typeId, title: fileTitle(doc) })
}

export async function rename(doc: StudentDocument, title: string): Promise<void> {
  const next = title.trim()
  if (!next || next === fileTitle(doc)) return
  const { renameFile, updateDocument } = useStore.getState()
  if (isStoredFile(doc)) await renameFile(doc.id, next)
  else updateDocument(doc.id, { name: next })
}

/** Removes a stored file for good (object and row), or takes a link or a name off the list. */
export async function remove(doc: StudentDocument): Promise<void> {
  const { deleteFile, removeDocument } = useStore.getState()
  if (isStoredFile(doc)) await deleteFile(doc.id)
  else removeDocument(doc.id)
}

/** Saves a stored file to the counselor's device. A link or a name has nothing to save. */
export async function downloadFile(doc: StudentDocument): Promise<void> {
  if (!isStoredFile(doc)) throw new Error(`“${fileTitle(doc)}” is ${doc.url ? 'a link' : 'a name only'}: there is no file to download.`)
  download(await useStore.getState().openFile(doc.id, 'download'))
}
