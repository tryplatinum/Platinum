// What Platinum keeps in this browser, in one place.
//
// Every key that holds a firm's records or a person's text is written under
// the firm id AND the signed-in person's id (`scopedKey`), so two members who
// share a browser never read each other's. Signing out clears all of them
// (`clearDeviceData`), and so does a different person signing in on the same
// browser (`claimDevice`). A session that simply expires keeps them, so notes
// typed into Log meeting are still there when the same person signs back in.
//
// DEVICE_KEYS is the whole list. A check reads the source and fails when a key
// appears that is not in it, so a new one cannot be added without deciding
// whether it is cleared.

export interface DeviceKey {
  /** The key, or the start of every key of this kind. */
  key: string
  prefix: boolean
  storage: 'local' | 'session'
  /** What it holds. */
  holds: string
  /** Cleared on sign-out and when someone else signs in. */
  personal: boolean
}

export const DEVICE_KEYS: readonly DeviceKey[] = [
  { key: 'platinum.unsaved.', prefix: true, storage: 'local', holds: 'Notes typed into Log meeting, and essay text, comments and suggested edits typed in the essay editor, not yet saved or sent', personal: true },
  { key: 'platinum.drafting.', prefix: true, storage: 'local', holds: 'Whether a meeting’s drafts are being written or failed, and the reason', personal: true },
  { key: 'platinum.getting-started.', prefix: true, storage: 'local', holds: 'Getting started hidden, seen and finished', personal: true },
  { key: 'platinum.reminder-edits.', prefix: true, storage: 'local', holds: 'Reworded reminders, only while the database cannot keep them', personal: true },
  { key: 'platinum.reminders-told.', prefix: true, storage: 'local', holds: 'Which due reminders were already told about', personal: true },
  { key: 'platinum.noticed.', prefix: true, storage: 'local', holds: 'What Today’s line showed today', personal: true },
  { key: 'platinum.morningSummary.', prefix: true, storage: 'local', holds: 'How many rows Today’s morning summary showed and on which day (a count, never its lines), so the next open holds that room', personal: true },
  { key: 'platinum.touches.opened.', prefix: true, storage: 'local', holds: 'Which students were opened today, so each counts once', personal: true },
  { key: 'platinum.collegeMatchesDismissed.', prefix: true, storage: 'local', holds: 'College suggestions turned down', personal: true },
  { key: 'platinum.documents.driveUsed.', prefix: true, storage: 'local', holds: 'This person has used Google Drive here', personal: true },
  { key: 'platinum.documents.open.', prefix: true, storage: 'local', holds: 'Which folders of each student’s documents this person left open', personal: true },
  { key: 'platinum.idle.', prefix: true, storage: 'local', holds: 'Times only: the last activity in any tab, the last password sign-in, and an automatic sign-out under way, for signing out when idle', personal: true },
  { key: 'platinum.recorder.declined.', prefix: true, storage: 'local', holds: 'Meetings this person chose not to record on this device', personal: true },
  { key: 'platinum.transcripts.dismissed.', prefix: true, storage: 'local', holds: 'Transcripts this person put aside in the Inbox on this device (their ids only)', personal: true },
  { key: 'platinum.promises.notSame.', prefix: true, storage: 'local', holds: 'Tasks this person said a meeting promise is not the same as (ids only)', personal: true },
  // Automatic drafting's lease between tabs (services/transcriptDrafts.ts): a time, nothing about anyone.
  { key: 'platinum.transcriptDrafts.lease', prefix: false, storage: 'local', holds: 'Until when a tab of this browser is asking the server to draft from a transcript, so only one does', personal: false },
  // The meeting recorder's lock between tabs: a tab id and a time, nothing about anyone.
  { key: 'platinum.recorder.lock', prefix: false, storage: 'local', holds: 'Which tab of this browser is recording, so only one does', personal: false },
  { key: 'platinum.device.user', prefix: false, storage: 'local', holds: 'Who last signed in on this browser, to know when someone else does', personal: false },
  { key: 'pending-firm', prefix: false, storage: 'local', holds: 'The firm, name and address typed at sign-up, until the address is confirmed', personal: true },
  { key: 'platinum-v0', prefix: false, storage: 'local', holds: 'An old copy of data saved before accounts. Never read; removed with the rest on sign-out', personal: true },
  // Old forms of keys above, written before they carried the person's id. Removed with the rest.
  { key: 'platinum.collegeMatchesDismissed', prefix: false, storage: 'local', holds: 'Old form, no person', personal: true },
  { key: 'platinum.documents.driveUsed', prefix: false, storage: 'local', holds: 'Old form, no person', personal: true },
  { key: 'platinum.touches.opened', prefix: false, storage: 'local', holds: 'Old form, no person', personal: true },
  // Kept: how this browser shows things, nothing about anyone.
  { key: 'appearance', prefix: false, storage: 'local', holds: 'Light, dark or automatic', personal: false },
  { key: 'platinum.documents.view', prefix: false, storage: 'local', holds: 'Documents as a list or a grid', personal: false },
  { key: 'platinum.essays.view', prefix: false, storage: 'local', holds: 'Essays as a list or a grid', personal: false },
  { key: 'platinum.agentPanel', prefix: false, storage: 'session', holds: 'Whether the assistant is open in this tab', personal: false },
  // The student link's own credential, for this tab only. The link page removes it; it is never in localStorage.
  { key: 'student-link', prefix: false, storage: 'session', holds: 'A student link’s token, this tab only', personal: false },
  // The student's essay editor under a link: the same drafts as the essay editor's, kept for this tab only.
  { key: 'platinum.unsaved.', prefix: true, storage: 'session', holds: 'Essay text a student typed under their link, not yet saved, this tab only', personal: true },
]

// ── Who is signed in ────────────────────────────────────────────────────────

type Scope = { firmId?: string; userId?: string }
let current: () => Scope = () => ({})

/** The store says who is signed in. Kept as a function so this file imports nothing. */
export function provideDeviceScope(read: () => Scope): void {
  current = read
}

/** `<firm>.<person>`, or undefined when nobody is signed in to a firm: then nothing is kept. */
export function deviceScope(firmId = current().firmId, userId = current().userId): string | undefined {
  return firmId && userId ? `${firmId}.${userId}` : undefined
}

/** `prefix` followed by the firm and the person. Undefined when there is no one to keep it for. */
export function scopedKey(prefix: string, firmId?: string, userId?: string): string | undefined {
  const scope = deviceScope(firmId ?? current().firmId, userId ?? current().userId)
  return scope ? `${prefix}${scope}` : undefined
}

/** `prefix` followed by the person alone, for what is not about one firm. */
export function personKey(prefix: string, userId = current().userId): string | undefined {
  return userId ? `${prefix}${userId}` : undefined
}

// ── Clearing ────────────────────────────────────────────────────────────────

type Store = Pick<Storage, 'length' | 'key' | 'removeItem'>

const local = (): Store | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}
const session = (): Store | undefined => {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage
  } catch {
    return undefined
  }
}

const resets = new Set<() => void>()

/** Code holding a person's data in memory (a cache, a batch) registers how to drop it. */
export function onDeviceCleared(reset: () => void): () => void {
  resets.add(reset)
  return () => resets.delete(reset)
}

/** True for a key this clears. */
export const isPersonalKey = (key: string, kind: 'local' | 'session' = 'local'): boolean =>
  DEVICE_KEYS.some((k) => k.personal && k.storage === kind && (k.prefix ? key.startsWith(k.key) : key === k.key))

function sweep(store: Store | undefined, kind: 'local' | 'session'): void {
  if (!store) return
  try {
    const gone: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key && isPersonalKey(key, kind)) gone.push(key)
    }
    gone.forEach((key) => store.removeItem(key))
  } catch {
    // Nothing to clear, or storage is switched off.
  }
}

/** Removes every firm's records and every person's text from this browser, and from memory. */
export function clearDeviceData(stores: { local?: Store; session?: Store } = { local: local(), session: session() }): void {
  sweep(stores.local, 'local')
  sweep(stores.session, 'session')
  for (const reset of resets) {
    try {
      reset()
    } catch {
      // One cache failing to drop must not keep the others.
    }
  }
}

const OWNER = 'platinum.device.user'
const PENDING_FIRM = 'pending-firm'

/**
 * Someone has signed in. When it is not the person who signed in last on this
 * browser, everything the last one left is cleared first. The first sign-in
 * after this change finds no one recorded and clears nothing.
 */
export function claimDevice(userId: string, store: Pick<Storage, 'getItem' | 'setItem' | 'length' | 'key' | 'removeItem'> | undefined = local() as Storage | undefined): void {
  if (!store) return
  try {
    const last = store.getItem(OWNER)
    if (last && last !== userId) {
      // A firm named at sign-up is read only for the address that named it; the person signing in now may be that one.
      const pending = store.getItem(PENDING_FIRM)
      clearDeviceData({ local: store, session: session() })
      if (pending) store.setItem(PENDING_FIRM, pending)
    }
    store.setItem(OWNER, userId)
  } catch {
    // No storage: nothing was kept to clear.
  }
}

/** Signing out on purpose: everything personal goes, and no one is recorded. */
export function releaseDevice(store: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined = local()): void {
  clearDeviceData({ local: store, session: session() })
  try {
    store?.removeItem(OWNER)
  } catch {
    // Nothing to clear.
  }
}
