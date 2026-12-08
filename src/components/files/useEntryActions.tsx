// What can be done to an entry of the documents list (lib/docEntries.ts), one
// function each, for the student's Documents tab and the sidebar Documents
// page alike. Each kind goes through its own existing path: a stored file
// through the store's file actions (browser/ops.ts), an essay through the
// store's ordinary save, a story through the stories service, a live Google
// file or a link through move_document and the ordinary save. An invoice is
// Billing's: here it only opens.
//
// The dialogs these open (rename, move, details, the preview window) are
// drawn by `dialogs`, which the screen puts once at its end.

import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { CameFrom } from '../../../shared/essayWorkspace'
import { safeHref } from '../../../shared/safeUrl'
import { STORIES_STAY, docsMigrated, type DocEntry } from '../../lib/docEntries'
import { essayDocBackend } from '../../services/essayDoc'
import { setSharedWithStudent } from '../../services/sharing'
import { storiesBackend } from '../../services/stories'
import { todayISO } from '../../lib/dates'
import { catchAllFolder, openFolders } from '../../lib/files'
import { callDocuments, type DocumentRow } from '../../services/files'
import { callGoogle } from '../../services/google'
import { useData, useStore } from '../../store/store'
import type { ID, StudentDocument } from '../../types'
import { Button, Field, Modal, ModalFooter, inputClass, useConfirm, useToast } from '../ui'
import { EntryDetails } from './browser/DetailsPanel'
import { EssayShareDialog } from '../essays/EssayShareDialog'
import { StudentPicker } from './FilingRow'
import { LiveShareDialog } from './ShareWithStudent'
import type { MenuItem } from './browser/Menu'
import { MoveDialog } from './browser/MoveDialog'
import { downloadFile, moveToFolder, reasonOf, remove } from './browser/ops'
import { PreviewWindow } from './browser/PreviewWindow'
import { patchStory, reloadDocExtras } from './docs'

const firstOf = (name: string | undefined) => name?.trim().split(/\s+/)[0]

/** Sets a document's folder in memory at once, before the server answers; `undo` puts it back. */
function placeAt(id: ID, typeId: ID | undefined): void {
  useStore.setState((s) => ({ data: { ...s.data, documents: s.data.documents.map((d) => (d.id === id ? { ...d, typeId } : d)) } }))
}

export interface EntryActions {
  open: (entry: DocEntry, list?: readonly DocEntry[]) => void
  /** The row menu, in the design's order. */
  menu: (entry: DocEntry, firstName?: string) => MenuItem[]
  moveTo: (entries: readonly DocEntry[], typeId: ID) => Promise<void>
  askMove: (entries: readonly DocEntry[]) => void
  remove: (entries: readonly DocEntry[]) => Promise<void>
  download: (entries: readonly DocEntry[]) => Promise<void>
  share: (entry: DocEntry, on: boolean, firstName?: string) => Promise<void>
  details: (entry: DocEntry) => void
  busy: boolean
  dialogs: ReactNode
}

export function useEntryActions({ from, studentFirstName }: { /** Where an essay or story opened from here goes back to. */ from: CameFrom; studentFirstName?: (entry: DocEntry) => string | undefined }): EntryActions {
  const navigate = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const [renaming, setRenaming] = useState<{ entry: DocEntry; title: string }>()
  const [moving, setMoving] = useState<readonly DocEntry[]>()
  const [showing, setShowing] = useState<DocEntry>()
  const [preview, setPreview] = useState<{ ids: ID[]; open: ID }>()
  const [giving, setGiving] = useState<DocEntry>()
  const [sharing, setSharing] = useState<DocEntry>()
  const [busy, setBusy] = useState(false)
  const data = () => useStore.getState().data
  const nameOf = (entry: DocEntry) => studentFirstName?.(entry) ?? firstOf(data().students.find((s) => s.id === entry.studentId)?.firstName)

  // ── Open ──
  const open = (entry: DocEntry, list: readonly DocEntry[] = [entry]) => {
    if (entry.open.how === 'route') return void navigate(entry.open.to, { state: { from } })
    if (entry.open.how === 'tab') {
      // A Google file that has left Drive: said, with the way to take it off the list.
      if (entry.kind === 'google' && entry.doc?.driveState === 'gone') {
        void confirm({ title: 'No longer in Google Drive', body: 'This file is no longer in Google Drive.', action: 'Remove from the list' }).then((yes) => {
          if (yes && entry.doc) void remove(entry.doc).then(() => toast('Removed from the list.'), (error: unknown) => toast(gone(error)))
        })
        return
      }
      const href = safeHref(entry.open.href)
      if (href) window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    const ids = list.filter((e) => e.open.how === 'preview' && e.doc && e.unsorted !== 'sorting').map((e) => e.id)
    setPreview({ ids: ids.includes(entry.id) ? ids : [entry.id], open: entry.id })
  }

  // ── Rename ──
  const rename = async (entry: DocEntry, title: string) => {
    const next = title.trim()
    if (!next || next === entry.title) return
    const { updateDocument, renameFile } = useStore.getState()
    if (entry.kind === 'essay') updateDocument(entry.id, { name: next })
    else if (entry.kind === 'story') {
      await storiesBackend().edit(entry.id, { title: next })
      if (entry.studentId) patchStory(entry.studentId, entry.id, { title: next })
    } else if (entry.kind === 'file') await renameFile(entry.id, next)
    else updateDocument(entry.id, { name: next, title: next })
  }

  // ── Move ──
  const moveOne = async (entry: DocEntry, typeId: ID): Promise<void> => {
    const doc = entry.doc
    if (!doc) return
    const target = data().documentTypes.find((f) => f.id === typeId)
    if (entry.kind === 'file') return void (await moveToFolder(doc, typeId))
    if (entry.kind === 'link' && !docsMigrated(data().documentTypes)) return void (await moveToFolder(doc, typeId))
    // An essay that is a shared Google Doc, going where only an owner can open: the doc's sharing stops first.
    if (entry.kind === 'essay' && doc.driveFileId && doc.sharedWithStudent && target && target.sensitivity !== 'standard') await essayDocBackend().share(doc.id, '', false)
    const before = doc.typeId
    placeAt(doc.id, typeId)
    try {
      await useStore.getState().moveDocument(doc.id, typeId)
    } catch (error) {
      placeAt(doc.id, before)
      throw error
    }
  }
  const moveTo = async (entries: readonly DocEntry[], typeId: ID) => {
    const target = data().documentTypes.find((f) => f.id === typeId)
    const name = target?.name ?? 'the folder'
    const todo = entries.filter((e) => e.can.move && e.folderId !== typeId)
    const skipped = entries.filter((e) => !e.can.move)
    const stories = skipped.filter((e) => e.kind === 'story').length
    if (todo.length === 0) return toast(stories ? `${stories === 1 ? 'A story stays' : 'Stories stay'} with the essays.` : entries.length === 1 ? `It is already in ${name}.` : `They are already in ${name}.`)
    // Moving a shared essay where only an owner can open stops sharing it: said first.
    const shared = todo.filter((e) => e.kind === 'essay' && e.shared)
    if (target && target.sensitivity !== 'standard' && shared.length) {
      const first = nameOf(shared[0]) ?? 'the student'
      if (!(await confirm({ title: 'Move to an owner-only folder', body: `Moving this to an owner-only folder stops sharing it with ${first}.`, action: 'Move' }))) return
    }
    setBusy(true)
    const failed: string[] = []
    for (const e of todo) {
      try {
        await moveOne(e, typeId)
      } catch (error) {
        failed.push(`“${e.title}”: ${gone(error)}`)
      }
    }
    setBusy(false)
    const done = todo.length - failed.length
    const skippedLine = stories ? ` ${stories === 1 ? 'One story was' : `${stories} stories were`} skipped: ${STORIES_STAY.toLowerCase()}.` : ''
    if (failed.length) toast(`${done ? `Moved ${done} to ${name}. ` : ''}${failed.length === 1 ? 'One could not be moved' : `${failed.length} could not be moved`}: ${failed.join(' ')}${skippedLine}`)
    else toast(`${done === 1 ? `Moved to ${name}.` : `Moved ${done} to ${name}.`}${skippedLine}`)
  }

  // ── Delete ──
  const removeAll = async (entries: readonly DocEntry[]) => {
    const list = entries.filter((e) => e.can.delete)
    if (list.length === 0) return
    const one = list.length === 1 ? list[0] : undefined
    const holder = (e: DocEntry) => {
      const owner = e.doc?.googleDocOwner
      const me = useStore.getState().account
      if (!owner || (me.status === 'ready' && me.userId === owner)) return 'your'
      const first = firstOf(data().firm.members?.[owner])
      return first ? `${first}’s` : 'a colleague’s'
    }
    const yes = await confirm(
      one
        ? one.kind === 'essay'
          ? { title: 'Delete essay', body: `Delete “${one.title}”? Its drafts in Platinum are removed for good.${one.doc?.driveFileId ? ` The Google Doc stays in ${holder(one)} Drive.` : ''}`, action: 'Delete essay' }
          : one.kind === 'story'
            ? { title: 'Delete story', body: `Delete the story “${one.title}”? Essays that use it keep their text.`, action: 'Delete story' }
            : one.kind === 'file'
              ? { title: 'Delete file', body: `Delete “${one.title}”? The file is removed for good.`, action: 'Delete file' }
              : { title: 'Remove from the list', body: `Remove “${one.title}”?${one.kind === 'google' ? ' The file stays in Google Drive.' : ''}`, action: 'Remove' }
        : { title: `Delete ${list.length} documents`, body: `Delete these ${list.length}? Stored files and essays are removed for good; links and Google files are taken off the list. Nothing in Google Drive is deleted.`, action: `Delete ${list.length}` },
    )
    if (!yes) return
    setBusy(true)
    const failed: string[] = []
    for (const e of list) {
      try {
        if (e.kind === 'essay') useStore.getState().removeDocument(e.id)
        else if (e.kind === 'story') {
          await storiesBackend().drop(e.id)
          if (e.studentId) patchStory(e.studentId, e.id, 'gone')
        } else if (e.doc) await remove(e.doc)
      } catch (error) {
        failed.push(`“${e.title}”: ${gone(error)}`)
      }
    }
    setBusy(false)
    const done = list.length - failed.length
    if (failed.length) toast(`${failed.length === 1 ? 'One could not be deleted' : `${failed.length} could not be deleted`}: ${failed.join(' ')}`)
    else toast(done === 1 ? 'Deleted.' : `Deleted ${done}.`)
  }

  // ── Download ──
  const download = async (entries: readonly DocEntry[]) => {
    const files = entries.filter((e) => e.can.download && e.doc)
    for (const e of files) {
      try {
        await downloadFile(e.doc!)
      } catch (error) {
        toast(`“${e.title}”: ${reasonOf(error)}`)
      }
    }
    if (files.length > 1) toast(`Downloading ${files.length} files.`)
  }

  // ── Share ──
  const share = async (entry: DocEntry, on: boolean, firstName = nameOf(entry)) => {
    const who = firstName ? `with ${firstName}` : 'with the student'
    try {
      if (entry.kind === 'story') {
        await storiesBackend().show(entry.id, on)
        if (entry.studentId) patchStory(entry.studentId, entry.id, { studentCanSee: on })
        void reloadDocExtras(entry.studentId!)
      } else if (entry.kind === 'essay' && entry.doc?.driveFileId) {
        // An essay that is a Google Doc: starting asks for the student's Google address and shares the doc first
        // (the essay page's own dialog); stopping takes the doc's access away first, and only then the essay's.
        if (on) return setSharing(entry)
        await essayDocBackend().share(entry.id, '', false)
        await setSharedWithStudent(entry.id, false)
      } else if (entry.kind === 'google' && on) return setSharing(entry)
      else await setSharedWithStudent(entry.id, on)
      toast(on ? `Shared ${who}.` : `No longer shared ${who}.`)
    } catch (error) {
      toast(gone(error))
    }
  }

  // ── Google Drive: update a copy, save a PDF of a Google file ──
  const drive = async (entry: DocEntry, action: 'drive_update' | 'drive_pdf') => {
    setBusy(true)
    try {
      const answer = await callGoogle<DocumentRow | { document: DocumentRow | null; folderName: string }>(action, { documentId: entry.id, today: todayISO() }, 75_000)
      const row = 'document' in answer ? answer.document : answer
      if (row) useStore.getState().takeFiles([row])
      toast(action === 'drive_update' ? 'The copy is up to date with Drive.' : `Saved a PDF copy${'folderName' in answer ? ` in ${answer.folderName}` : ''}.`)
    } catch (error) {
      toast(gone(error))
    } finally {
      setBusy(false)
    }
  }
  const holderOf = (entry: DocEntry) => {
    const id = entry.kind === 'essay' ? entry.doc?.googleDocOwner : entry.doc?.uploadedByUser
    const account = useStore.getState().account
    return { mine: Boolean(id) && account.status === 'ready' && account.userId === id, name: firstOf(id ? data().firm.members?.[id] : undefined) ?? 'the person who added it' }
  }
  const driveItems = (entry: DocEntry): MenuItem[] => {
    const holder = holderOf(entry)
    const off = holder.mine ? {} : { disabled: true, hint: `Only ${holder.name}, whose Google connection added it, can do this.` }
    return [
      ...(entry.livesIn === 'drive_copy' && entry.doc?.driveState === 'newer' ? [{ label: 'Update the copy from Drive', onChoose: () => void drive(entry, 'drive_update'), ...off }] : []),
      ...(entry.doc?.driveUrl && (entry.livesIn === 'google' || entry.livesIn === 'drive_copy') ? [{ label: 'Open in Drive', href: entry.doc.driveUrl }] : []),
      ...(entry.kind === 'google' && !entry.unsorted ? [{ label: 'Save a PDF copy', hint: holder.mine ? 'A separate file here, in the same folder' : undefined, onChoose: () => void drive(entry, 'drive_pdf'), ...off }] : []),
    ]
  }

  // ── My files and Firm files ──
  const toLibrary = async (entry: DocEntry, library: 'mine' | 'firm') => {
    if (library === 'firm') {
      const account = useStore.getState().account
      const others = Object.entries(data().firm.members ?? {})
        .filter(([id]) => !(account.status === 'ready' && account.userId === id))
        .map(([, name]) => name)
      const who = others.length ? `Everyone at the firm will see it: ${others.join(', ')}.` : 'Everyone at the firm will see it, and anyone who joins later.'
      if (!(await confirm({ title: 'Share with the firm', body: `Move “${entry.title}” from My files to Firm files? ${who}`, action: 'Share with the firm' }))) return
    }
    try {
      await useStore.getState().setLibrary(entry.id, library)
      toast(library === 'firm' ? 'Moved to Firm files.' : 'Moved to My files. Only you can see it.')
    } catch (error) {
      toast(gone(error))
    }
  }
  const libraryMenu = (entry: DocEntry): MenuItem[] => {
    const doc = entry.doc
    const why = entry.why ?? {}
    const account = useStore.getState().account
    const mine = account.status === 'ready' && doc?.uploadedByUser === account.userId
    const adder = firstOf(doc?.uploadedByUser ? data().firm.members?.[doc.uploadedByUser] : undefined) ?? 'the person'
    return [
      { label: entry.kind === 'google' ? `Open in ${entry.what === 'Google Sheet' ? 'Google Sheets' : entry.what === 'Google Slides' ? 'Google Slides' : 'Google Docs'}` : 'Open', onChoose: () => open(entry) },
      { label: 'Rename', disabled: !entry.can.rename, hint: entry.can.rename ? undefined : why.rename, onChoose: () => setRenaming({ entry, title: entry.title }) },
      { label: 'Move to', disabled: !entry.can.move, hint: entry.can.move ? undefined : why.move, onChoose: () => setMoving([entry]) },
      entry.library === 'mine'
        ? { label: 'Share with the firm', hint: 'Moves it from My files to Firm files', onChoose: () => void toLibrary(entry, 'firm') }
        : { label: 'Make it only mine', disabled: !mine, hint: mine ? 'Back to My files, while no one else has opened it' : `Only ${adder}, who added it, can do this.`, onChoose: () => void toLibrary(entry, 'mine') },
      { label: 'Give a copy to a student', hint: entry.kind === 'google' ? 'The student’s copy opens the same Google file' : 'A copy of its own, in a folder of theirs', onChoose: () => setGiving(entry) },
      ...driveItems(entry),
      { label: 'Download', disabled: !entry.can.download, hint: entry.can.download ? undefined : why.download, onChoose: () => void download([entry]) },
      { label: 'Details', onChoose: () => setShowing(entry) },
      { label: entry.kind === 'google' || entry.kind === 'link' ? 'Remove from the list' : 'Delete', danger: true, divide: true, disabled: !entry.can.delete, hint: entry.can.delete ? undefined : why.delete, onChoose: () => void removeAll([entry]) },
    ]
  }

  // ── The menu ──
  const menu = (entry: DocEntry, firstName = nameOf(entry)): MenuItem[] => {
    if (entry.library) return libraryMenu(entry)
    const why = entry.why ?? {}
    const openLabel = entry.kind === 'essay' ? 'Open in the essay editor' : entry.kind === 'story' ? 'Open the story' : entry.kind === 'invoice' ? 'Open in Billing' : entry.kind === 'google' ? `Open in ${entry.what === 'Google Doc' ? 'Google Docs' : entry.what === 'Google Sheet' ? 'Google Sheets' : 'Google Slides'}` : 'Open'
    const shareItem: MenuItem[] =
      entry.can.share === 'toggle'
        ? [{ label: entry.shared ? `Stop sharing with ${firstName ?? 'the student'}` : `Share with ${firstName ?? 'the student'}`, onChoose: () => void share(entry, !entry.shared, firstName) }]
        : why.share
          ? [{ label: `Share with ${firstName ?? 'the student'}`, disabled: true, hint: why.share }]
          : []
    return [
      { label: openLabel, onChoose: () => open(entry) },
      { label: 'Rename', disabled: !entry.can.rename, hint: entry.can.rename ? undefined : why.rename, onChoose: () => setRenaming({ entry, title: entry.title }) },
      { label: 'Move to', disabled: !entry.can.move, hint: entry.can.move ? undefined : why.move, onChoose: () => setMoving([entry]) },
      ...shareItem,
      ...driveItems(entry),
      { label: 'Download', disabled: !entry.can.download, hint: entry.can.download ? undefined : why.download, onChoose: () => void download([entry]) },
      { label: 'Details', onChoose: () => setShowing(entry) },
      { label: entry.kind === 'google' || entry.kind === 'link' ? 'Remove from the list' : 'Delete', danger: true, divide: true, disabled: !entry.can.delete, hint: entry.can.delete ? undefined : why.delete, onChoose: () => void removeAll([entry]) },
    ]
  }

  const previewDocs = preview ? preview.ids.flatMap((id) => data().documents.find((d) => d.id === id) ?? []) : []
  const one = moving?.length === 1 ? moving[0] : undefined
  const dialogs = (
    <>
      {renaming && (
        <Modal title={`Rename “${renaming.entry.title}”`} onClose={() => setRenaming(undefined)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const { entry, title } = renaming
              setRenaming(undefined)
              rename(entry, title).then(
                () => toast('Renamed.'),
                (error) => toast(gone(error)),
              )
            }}
          >
            <Field label="Title">
              <input className={inputClass} data-autofocus maxLength={200} value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} />
            </Field>
            <ModalFooter className="mt-2">
              <Button onClick={() => setRenaming(undefined)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!renaming.title.trim()}>
                Save
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
      {moving && moving.length > 0 && (
        <MoveDialog
          title={one ? `Move “${one.title}” to` : `Move ${moving.length} documents to`}
          current={one?.folderId}
          doc={one?.kind === 'file' ? one.doc : undefined}
          library={moving.every((e) => e.library)}
          onClose={() => setMoving(undefined)}
          onChoose={(typeId) => {
            const list = moving
            setMoving(undefined)
            void moveTo(list, typeId)
          }}
        />
      )}
      {showing && (
        <Modal title="Details" onClose={() => setShowing(undefined)}>
          <EntryDetails entry={showing} studentFirstName={nameOf(showing)} />
        </Modal>
      )}
      {giving && <GiveCopy entry={giving} onClose={() => setGiving(undefined)} />}
      {sharing?.doc && sharing.kind === 'essay' && data().students.some((x) => x.id === sharing.studentId) && <EssayShareDialog essay={sharing.doc} student={data().students.find((x) => x.id === sharing.studentId)!} doc="mine" onClose={() => setSharing(undefined)} />}
      {sharing?.doc && sharing.kind === 'google' && <LiveShareDialog doc={sharing.doc} firstName={nameOf(sharing) ?? 'The student'} onClose={() => setSharing(undefined)} />}
      {preview && previewDocs.length > 0 && <PreviewWindow list={previewDocs as StudentDocument[]} openId={preview.open} onOpen={(id) => setPreview((p) => p && { ...p, open: id })} onClose={() => setPreview(undefined)} lockStudent goneFromDrive={(d) => d.driveState === 'gone'} />}
    </>
  )

  return { open, menu, moveTo, askMove: (entries) => setMoving(entries), remove: removeAll, download, share, details: setShowing, busy, dialogs }
}

/** A document a colleague deleted or moved away while this screen was open. */
function gone(error: unknown): string {
  const text = reasonOf(error)
  return /not found|no longer there/i.test(text) ? 'That document is no longer there.' : text
}

/** "Give a copy to a student": choose the student and their folder. The copy is theirs from then on. */
function GiveCopy({ entry, onClose }: { entry: DocEntry; onClose: () => void }) {
  const data = useData()
  const toast = useToast()
  const [studentId, setStudentId] = useState<ID>()
  const folders = openFolders(data)
  const [typeId, setTypeId] = useState<ID>(catchAllFolder(data)?.id ?? folders[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const student = data.students.find((s) => s.id === studentId)
  return (
    <Modal title={`Give a copy of “${entry.title}”`} onClose={() => !busy && onClose()}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!studentId || !typeId) return
          setBusy(true)
          setProblem(undefined)
          callDocuments<{ document: DocumentRow | null; hidden: boolean; folderName: string }>('give_copy', { documentId: entry.id, studentId, typeId, today: todayISO() }, 75_000).then(
            (given) => {
              if (given.document) useStore.getState().takeFiles([given.document])
              toast(`Given to ${student?.firstName ?? 'the student'}, in ${given.folderName}.`)
              onClose()
            },
            (error: unknown) => {
              setBusy(false)
              setProblem(gone(error))
            },
          )
        }}
      >
        <StudentPicker value={studentId} onChange={setStudentId} />
        <Field label="Folder">
          <select className={inputClass} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
                {f.sensitivity !== 'standard' ? ' (owner only)' : ''}
              </option>
            ))}
          </select>
        </Field>
        {problem && (
          <p role="alert" className="text-body text-bad">
            {problem}
          </p>
        )}
        <ModalFooter className="mt-2" note={entry.kind === 'google' ? 'The copy opens the same Google file. Who can open it is Google’s sharing.' : 'The copy is the student’s own: changing one does not change the other.'}>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!studentId || !typeId}>
            Give a copy
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
