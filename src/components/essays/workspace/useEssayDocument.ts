// One essay open in Platinum's editor, wherever it is kept. The page sees one
// thing: an editor, what it shows, and a save line. Underneath there are two
// places an essay can be:
//
//   * a Google Doc: the sync (../docSync.ts) sends the person's changes to
//     the doc and brings the doc's changes in;
//   * Platinum's own versions, as PR 81 keeps them: the session
//     (../session.ts) saves a version after a pause in typing, now with the
//     editor's document beside the clean text.
//
// Which one is decided for the person, by what the server answers.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { cleanText, withoutHeld, type EssayDoc, type EssayLimit, type Kept } from '../../../../shared/essayWorkspace'
import { onDeviceCleared } from '../../../lib/deviceData'
import { essayDocBackend } from '../../../services/essayDoc'
import { EssayDocSync, type SyncSnapshot } from '../docSync'
import type { EditorMode } from '../editor/suggesting'
import type { EditorHandle, EditorNow } from '../editor/types'
import { useEssayEditor } from '../editor/useEssayEditor'
import type { EssaySession, SaveState } from '../session'
import type { SaveLine } from './contract'
import { heldFor, keepHeld } from './held'

const SESSION_LINE: Record<SaveState, SaveLine> = { saved: 'Saved', saving: 'Saving…', unsaved: 'Saving…', failed: 'Not saved', too_long: 'Too long to save', conflict: 'Not saved' }

/** How many mounted hooks use each sync. */
const uses = new WeakMap<EssayDocSync, number>()

export interface EssayDocument {
  editor: ReturnType<typeof useEssayEditor>['editor']
  now: EditorNow
  handle: EditorHandle
  /** Undefined until the essay has been read. */
  kept?: Kept
  load: 'loading' | 'ready' | 'failed'
  problem?: string
  save: SaveLine
  sync: SyncSnapshot
  resolve: (blockId: string, keep: 'mine' | 'theirs') => void
  /** What a run with no font of its own is drawn in. */
  defaults?: { font: string; size: number }
  /** Reads the essay again from the start (after it was moved to a Google Doc). */
  reload: () => void
}

export function useEssayDocument(o: {
  documentId: string
  /** Where unsent changes are kept on this device. */
  draftKey: string
  /** PR 81's session: the versions, the chat, and the saving of an essay kept in Platinum. */
  session: EssaySession
  limit: EssayLimit
  who?: string
  mode: EditorMode
  /** The person may write at all (a comparison or a finished load decide the rest). */
  canWrite: boolean
  onStory?: (id: string) => void
  onLinkKey?: () => void
  onCommentKey?: () => void
  onFindKey?: () => void
}): EssayDocument {
  const [round, setRound] = useState(0)
  const session = o.session
  const sync = useMemo(
    () =>
      new EssayDocSync({
        backend: essayDocBackend(),
        documentId: o.documentId,
        draftKey: `${o.draftKey}.doc`,
        // A dated copy was kept: the history and the chat's edit lines show it.
        onRow: () => void session.load(),
      }),
    // A new round reads the essay again from the start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [o.documentId, o.draftKey, session, round],
  )
  const snap = useSyncExternalStore(sync.subscribe, () => sync.snapshot)
  const sessionSnap = useSyncExternalStore(session.subscribe, () => session.snapshot)
  const [load, setLoad] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [defaults, setDefaults] = useState<{ font: string; size: number }>()
  const caret = useRef<string | undefined>(undefined)
  const kept = snap.kept
  const google = kept?.where === 'google'
  const writesDoc = google && kept.write
  const inPlatinum = kept?.where === 'platinum'
  const keptRef = useRef(kept)
  keptRef.current = kept

  const heldKey = `${o.draftKey}.heldDoc`
  const { editor, now, handle } = useEssayEditor({
    doc: { blocks: [] },
    groups: 'essay',
    editable: o.canWrite && load === 'ready' && (writesDoc || (inPlatinum && sessionSnap.save !== 'conflict')),
    mode: o.mode,
    limit: o.limit,
    who: o.who,
    explicitType: google,
    onChange: (doc: EssayDoc) => {
      const where = keptRef.current
      if (where?.where === 'google') sync.changed()
      else if (where?.where === 'platinum') {
        session.edit(cleanText(doc))
        keepHeld(heldKey, doc)
      }
    },
    onCaret: (blockId) => {
      caret.current = blockId
      sync.caretMoved(blockId)
    },
    onStory: o.onStory,
    onLinkKey: o.onLinkKey,
    onCommentKey: o.onCommentKey,
    onFindKey: o.onFindKey,
  })
  const handleRef = useRef(handle)
  handleRef.current = handle

  // An essay kept in Platinum saves the editor's document beside its clean text.
  useEffect(() => {
    // What is held is the person's own until it is sent: the saved document is the essay without it.
    session.rich = () => (keptRef.current?.where === 'platinum' ? withoutHeld(handleRef.current.getDoc()) : undefined)
    return () => {
      session.rich = undefined
    }
  }, [session])

  // The sync lives as long as some mount of this hook uses it. A cleanup that is followed at once by
  // the same sync being used again (the editor arriving, a development double mount) must not stop it.
  useEffect(() => {
    uses.set(sync, (uses.get(sync) ?? 0) + 1)
    const shown = () => {
      if (document.visibilityState === 'hidden') void sync.leave()
      else void sync.watch()
    }
    const leaving = () => void sync.leave()
    // Signing out clears this device: the sync then keeps and sends nothing more.
    const forget = onDeviceCleared(() => sync.forget())
    document.addEventListener('visibilitychange', shown)
    window.addEventListener('pagehide', leaving)
    return () => {
      document.removeEventListener('visibilitychange', shown)
      window.removeEventListener('pagehide', leaving)
      forget()
      uses.set(sync, (uses.get(sync) ?? 1) - 1)
      // The editor is taken off the page a moment after this: the sync copies the document now and sends from the copy.
      const last = (uses.get(sync) ?? 0) <= 0
      void sync.leave(last).finally(() => (uses.get(sync) ?? 0) <= 0 && sync.stop())
    }
  }, [sync])

  useEffect(() => {
    if (!editor) return
    let live = true
    setLoad('loading')
    void sync.load().then((doc) => {
      if (!live) return
      if (!doc) {
        setLoad('failed')
        return
      }
      setDefaults(doc.defaults)
      handleRef.current.setDoc(sync.snapshot.kept?.where === 'platinum' ? (heldFor(heldKey, doc) ?? doc) : doc)
      sync.attach({ getDoc: () => handleRef.current.getDoc(), setDoc: (next, incoming) => handleRef.current.setDoc(next, incoming), caret: () => caret.current })
      setLoad('ready')
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync, editor])

  const save: SaveLine = !kept
    ? ''
    : inPlatinum
      ? SESSION_LINE[sessionSnap.save]
      : !writesDoc
        ? kept.why === 'reconnect'
          ? 'Reconnect Google'
          : 'Read only'
        : snap.state === 'reconnecting'
          ? 'Reconnecting'
          : snap.state === 'failed'
            ? 'Not saved'
            : snap.state === 'saving' || snap.state === 'unsaved'
              ? 'Saving…'
              : snap.other
                ? `${snap.other.split(' ')[0]} is writing`
                : 'Saved to Google Docs'

  const reload = useCallback(() => setRound((n) => n + 1), [])
  const resolve = useCallback((blockId: string, keep: 'mine' | 'theirs') => sync.resolve(blockId, keep), [sync])

  return { editor, now, handle, kept, load, problem: snap.problem, save, sync: snap, resolve, defaults, reload }
}
