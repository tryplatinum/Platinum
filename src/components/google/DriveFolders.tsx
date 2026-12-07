// Drive folders linked to one student: what is linked, how the sync is going,
// "Sync now" and "Unlink". Shown on the student's Documents tab.
//
// A sync is a run of short calls. Each call imports a batch and says whether
// more remains; this keeps calling until it does not, showing "Imported 12 of
// 87" as it goes. Leaving the page stops the calls; the next visit carries on
// where it stopped. A sync starts when a folder is linked, when "Sync now" is
// pressed, and when this tab opens with a folder last synced over 15 minutes ago.

import { FolderSync, MoreHorizontal } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { REASON, SYNC_STALE_MS, type LinkedFolder } from '../../../shared/google'
import { todayISO } from '../../lib/dates'
import { GoogleFailure, callGoogle, driveReady, loadGoogleStatus, useGoogleStatus } from '../../services/google'
import type { DocumentRow } from '../../services/files'
import { DRIVE_FOLDER_LINE } from './DrivePicker'
import { useStore } from '../../store/store'
import type { ID, Student } from '../../types'
import {Button, CardHeader, Pill, ProgressBar, useConfirm, useToast } from '../ui'
import { ExternalLink } from '../ExternalLink'
import { Menu, under, type MenuItem } from '../files/browser/Menu'

interface SyncAnswer {
  folder: LinkedFolder
  more: boolean
  busy: boolean
  documents: DocumentRow[]
}

/** Reasons that are about the folder, not one file. */
const GENERAL: string[] = [REASON.tooMany]

const reasonOf = (error: unknown) => (error instanceof GoogleFailure ? error.message : 'Something went wrong. Please try again.')

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** A student's linked folders, kept up to date, with the actions on them. */
export function useLinkedFolders(studentId: ID, enabled: boolean) {
  const { takeFiles } = useStore.getState()
  const [folders, setFolders] = useState<LinkedFolder[]>([])
  const [error, setError] = useState<string>()
  /** Folders with a run of sync calls under way in this tab. */
  const running = useRef(new Set<string>())
  const [active, setActive] = useState<string[]>([])
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const put = (folder: LinkedFolder) => setFolders((all) => (all.some((f) => f.id === folder.id) ? all.map((f) => (f.id === folder.id ? folder : f)) : [...all, folder]))

  const sync = useCallback(
    async (id: string, restart = false) => {
      if (running.current.has(id)) return
      running.current.add(id)
      setActive([...running.current])
      setError(undefined)
      try {
        // A run ends when nothing remains, when Google needs reconnecting, or when the page is left.
        for (let calls = 0, waits = 0; alive.current && calls < 200; calls++) {
          const answer = await callGoogle<SyncAnswer>('sync', { id, today: todayISO(), ...(restart && calls === 0 ? { restart: true } : {}) }, 75_000)
          if (!alive.current) return
          takeFiles(answer.documents)
          put(answer.folder)
          // The sync found that Google has ended the connection: every screen should say so.
          if (answer.folder.status === 'reconnect') void loadGoogleStatus(true)
          if (answer.busy) {
            // Someone else's call is syncing this folder. Look again shortly, a few times.
            if (++waits > 10) break
            await new Promise((resolve) => setTimeout(resolve, 4000))
            continue
          }
          if (!answer.more) break
        }
      } catch (e) {
        if (alive.current) setError(reasonOf(e))
      } finally {
        running.current.delete(id)
        if (alive.current) setActive([...running.current])
      }
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    setFolders([])
    callGoogle<LinkedFolder[]>('folders', { studentId }).then(
      (found) => {
        if (cancelled) return
        setFolders(found)
        for (const folder of found) {
          const stale = !folder.lastSyncedAt || Date.now() - Date.parse(folder.lastSyncedAt) > SYNC_STALE_MS
          // Carry on a sync that was cut off, or start one when the last is old. A folder waiting for a reconnect is left alone.
          if (folder.status === 'syncing' || (stale && folder.status !== 'reconnect')) void sync(folder.id)
        }
      },
      (e) => !cancelled && setError(reasonOf(e)),
    )
    return () => {
      cancelled = true
    }
  }, [studentId, enabled, sync])

  return {
    folders,
    error,
    syncing: (id: string) => active.includes(id),
    sync,
    /** A folder just linked: shown at once, and its first sync started. */
    linked: (folder: LinkedFolder) => {
      put(folder)
      void sync(folder.id)
    },
    unlink: async (id: string) => {
      await callGoogle('unlink', { id })
      setFolders((all) => all.filter((f) => f.id !== id))
    },
    importRemoved: async (id: string) => {
      put(await callGoogle<LinkedFolder>('import_removed', { id }))
      void sync(id, true)
    },
  }
}

export type LinkedFolders = ReturnType<typeof useLinkedFolders>

/** Drive ids of this student's files that are no longer in their linked folder. */
export const goneFromDrive = (folders: LinkedFolder[]) => new Set(folders.flatMap((f) => f.missingFileIds))

export function DriveFolders({ student, linked, onLink }: { student: Student; linked: LinkedFolders; onLink: () => void }) {
  const status = useGoogleStatus()
  const toast = useToast()
  const confirm = useConfirm()
  const [open, setOpen] = useState<string>()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  if (!status?.available || linked.folders.length === 0) return null
  const ready = driveReady(status)

  return (
    <section>
      <CardHeader className="mb-4" title={<span title={`Files in a linked folder are imported for ${student.firstName} and kept in sync. ${DRIVE_FOLDER_LINE}`}>Linked Drive folders</span>} count={linked.folders.length} />
      {linked.error && (
        <p role="alert" className="text-body mb-3 text-bad">
          {linked.error}
        </p>
      )}
      <ul>
        {linked.folders.map((folder) => {
          const busy = linked.syncing(folder.id)
          const working = busy || folder.status === 'syncing'
          const named = folder.skipped.filter((s) => s.name)
          // Notes about the folder as a whole (too many files, too deep) have no file name for anyone.
          const notes = folder.skipped.filter((s) => !s.name && (folder.mine || owner || GENERAL.includes(s.reason)))
          return (
            <li key={folder.id} className="flex flex-col gap-2 border-b border-line py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <FolderSync size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
                <div className="min-w-[12rem] flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-row break-all">{folder.name}</span>
                    {folder.status === 'reconnect' && <Pill tone="warn">Reconnect Google to sync</Pill>}
                    {folder.status === 'error' && !busy && <Pill tone="bad">Sync stopped</Pill>}
                  </div>
                  <p role="status" className="text-caption text-muted">
                    {working && folder.total > 0
                      ? `Imported ${folder.done} of ${folder.total}…`
                      : working
                        ? 'Reading the folder…'
                        : folder.status === 'reconnect'
                          ? folder.mine
                            ? 'Your Google connection has ended. Reconnect it in Settings.'
                            : 'The colleague who linked this folder needs to reconnect Google.'
                          : folder.status === 'error'
                            ? (folder.lastError ?? 'The last sync stopped.')
                            : folder.lastSyncedAt
                              ? `Last synced ${when(folder.lastSyncedAt)}`
                              : 'Not synced yet'}
                    {!folder.mine && folder.status !== 'reconnect' && ' · linked by a colleague'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {folder.url && (
                    <ExternalLink href={folder.url} http={false} className="text-label flex min-h-8 items-center px-1 text-accent hover:underline pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                      Open in Drive
                    </ExternalLink>
                  )}
                  <Button busy={working} disabled={folder.status === 'reconnect'} onClick={() => void linked.sync(folder.id, true)}>
                    {working ? 'Syncing…' : 'Sync now'}
                  </Button>
                  <Button
                    variant="text"
                    disabled={busy}
                    aria-label={`Unlink the folder ${folder.name}`}
                    onClick={async () => {
                      if (!(await confirm({ title: 'Unlink folder', body: `Unlink “${folder.name}”? Files already imported stay. New files in the folder are no longer imported.`, action: 'Unlink folder' }))) return
                      linked.unlink(folder.id).then(
                        () => toast('Folder unlinked. Imported files stay.'),
                        (e) => toast(reasonOf(e)),
                      )
                    }}
                  >
                    Unlink
                  </Button>
                </div>
              </div>

              {working && folder.total > 0 && (
                <ProgressBar label={`Importing from ${folder.name}`} done={folder.done} total={folder.total} />
              )}

              {(folder.skipped.length > 0 || folder.removedHere > 0 || folder.missingFileIds.length > 0) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted">
                  {folder.skipped.length > 0 && (
                    <button type="button" className="min-h-8 text-accent underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" aria-expanded={open === folder.id} onClick={() => setOpen(open === folder.id ? undefined : folder.id)}>
                      {folder.skippedCount > notes.length ? `${folder.skippedCount - notes.length} ${folder.skippedCount - notes.length === 1 ? 'file was' : 'files were'} not imported` : 'Some of the folder was not read'}
                    </button>
                  )}
                  {folder.missingFileIds.length > 0 && (
                    <span>
                      {folder.missingFileIds.length} {folder.missingFileIds.length === 1 ? 'file is' : 'files are'} no longer in Drive. The stored {folder.missingFileIds.length === 1 ? 'copy is' : 'copies are'} kept.
                    </span>
                  )}
                  {folder.removedHere > 0 && (
                    <span className="flex flex-wrap items-center gap-2">
                      {folder.removedHere} deleted here {folder.removedHere === 1 ? 'is' : 'are'} not imported again.
                      <button type="button" className="min-h-8 text-accent underline pointer-coarse:min-h-11 pointer-coarse:min-w-11" disabled={working || !ready} onClick={() => void linked.importRemoved(folder.id).catch((e) => toast(reasonOf(e)))}>
                        Import {folder.removedHere === 1 ? 'it' : 'them'} again
                      </button>
                    </span>
                  )}
                </div>
              )}
              {open === folder.id && folder.skipped.length > 0 && (
                <ul className="motion-rise text-caption flex flex-col gap-1 border-l-2 border-line pl-4">
                  {notes.map((s, i) => (
                    <li key={`note-${i}`} className="text-muted">
                      {s.reason}
                    </li>
                  ))}
                  {named.map((s, i) => (
                    <li key={i}>
                      <span className="break-all font-medium">{s.name}</span> <span className="text-muted">{s.reason}</span>
                    </li>
                  ))}
                  {/* Someone who did not link the folder is told why files were left out, not their names. */}
                  {named.length === 0 &&
                    folder.skipped
                      .filter((s) => !s.name && !GENERAL.includes(s.reason))
                      .map((s, i) => (
                        <li key={`why-${i}`} className="text-muted">
                          {s.reason}
                        </li>
                      ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {ready && (
        <div className="mt-3">
          <Button onClick={onLink}>Link another Drive folder</Button>
        </div>
      )}
    </section>
  )
}

/**
 * The same folders on the Documents tab, under Unsorted: one line each, with
 * "Sync now" and a menu for the rest (open in Drive, what was not imported,
 * import again, link another, unlink).
 */
export function DriveFolderLines({ student, linked, onLink }: { student: Student; linked: LinkedFolders; onLink: () => void }) {
  const status = useGoogleStatus()
  const toast = useToast()
  const confirm = useConfirm()
  const [menu, setMenu] = useState<{ folder: LinkedFolder; at: { x: number; y: number; right?: number } }>()
  const [open, setOpen] = useState<string>()
  if (!status?.available || linked.folders.length === 0) return null
  const ready = driveReady(status)
  const items = (folder: LinkedFolder): MenuItem[] => {
    const working = linked.syncing(folder.id) || folder.status === 'syncing'
    return [
      ...(folder.url ? [{ label: 'Open in Drive', href: folder.url }] : []),
      ...(folder.skipped.length > 0 ? [{ label: open === folder.id ? 'Hide what was not imported' : `What was not imported · ${folder.skippedCount}`, onChoose: () => setOpen(open === folder.id ? undefined : folder.id) }] : []),
      ...(folder.removedHere > 0 ? [{ label: `Import ${folder.removedHere === 1 ? 'the one' : `the ${folder.removedHere}`} deleted here again`, disabled: working || !ready, onChoose: () => void linked.importRemoved(folder.id).catch((e) => toast(reasonOf(e))) }] : []),
      ...(ready ? [{ label: 'Link another Drive folder', onChoose: onLink }] : []),
      {
        label: 'Unlink',
        danger: true,
        divide: true,
        disabled: linked.syncing(folder.id),
        onChoose: async () => {
          if (!(await confirm({ title: 'Unlink folder', body: `Unlink “${folder.name}”? Files already imported stay. New files in the folder are no longer imported.`, action: 'Unlink folder' }))) return
          linked.unlink(folder.id).then(
            () => toast('Folder unlinked. Imported files stay.'),
            (e) => toast(reasonOf(e)),
          )
        },
      },
    ]
  }
  return (
    <ul aria-label={`Drive folders linked to ${student.firstName}`}>
      {linked.error && (
        <li role="alert" className="text-caption py-2 text-bad">
          {linked.error}
        </li>
      )}
      {linked.folders.map((folder) => {
        const busy = linked.syncing(folder.id)
        const working = busy || folder.status === 'syncing'
        return (
          <li key={folder.id} className="border-b border-line">
            <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1">
              <FolderSync size={16} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="text-row break-all" title={DRIVE_FOLDER_LINE}>
                  {folder.name}
                </span>
                <span role="status" className="text-caption block text-muted">
                  {working && folder.total > 0
                    ? `Imported ${folder.done} of ${folder.total}…`
                    : working
                      ? 'Reading the folder…'
                      : folder.status === 'reconnect'
                        ? folder.mine
                          ? 'Your Google connection has ended. Reconnect it in Settings.'
                          : 'The colleague who linked this folder needs to reconnect Google.'
                        : folder.status === 'error'
                          ? (folder.lastError ?? 'The last sync stopped.')
                          : folder.lastSyncedAt
                            ? `Linked Drive folder · last synced ${when(folder.lastSyncedAt)}`
                            : 'Linked Drive folder · not synced yet'}
                  {folder.missingFileIds.length > 0 && ` · ${folder.missingFileIds.length} no longer in Drive`}
                </span>
              </span>
              <Button busy={working} disabled={folder.status === 'reconnect'} onClick={() => void linked.sync(folder.id, true)}>
                {working ? 'Syncing…' : 'Sync now'}
              </Button>
              <button
                type="button"
                aria-label={`More for ${folder.name}`}
                className="control flex w-10 items-center justify-center rounded-control text-muted hover:bg-surface-2 hover:text-heading pointer-coarse:w-11"
                onClick={(e) => setMenu({ folder, at: under(e.currentTarget) })}
              >
                <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </div>
            {open === folder.id && folder.skipped.length > 0 && (
              <ul className="motion-rise text-caption mb-3 flex flex-col gap-1 border-l-2 border-line pl-4">
                {folder.skipped.map((s, i) => (
                  <li key={i}>
                    {/* Someone who did not link the folder is told why files were left out, not their names. */}
                    {s.name && folder.mine && <span className="break-all font-medium">{s.name} </span>}
                    <span className="text-muted">{s.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
      {menu && <Menu items={items(menu.folder)} at={menu.at} label={`More for ${menu.folder.name}`} onClose={() => setMenu(undefined)} />}
    </ul>
  )
}
