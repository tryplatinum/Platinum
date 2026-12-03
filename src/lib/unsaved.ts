// Notes typed into "Log a meeting" and not yet saved, kept on this device so a
// closed tab, a reload or an expired session does not lose them. One draft for
// each firm, student and meeting. Only in this browser's localStorage: never
// sent anywhere, never logged. Cleared when the meeting is saved, when the
// counselor discards it, on sign-out, and after 30 days.

export interface NotesDraft {
  notes: string
  /** The "About" line of a meeting that was not on the schedule. */
  title?: string
  /** The day it was held, as yyyy-mm-dd. */
  heldOn?: string
  mode?: 'full' | 'tasks'
  /** When it was last written, in milliseconds. */
  savedAt: number
}

/** The part of Storage this needs, so the checks can pass a plain object. */
export interface DraftStorage {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const PREFIX = 'platinum.unsaved.'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
/** A meeting that is not on the schedule yet has no id of its own. */
export const NEW_MEETING_DRAFT = 'new'

/** A new meeting and one already on the schedule are different drafts. */
export function draftKey(firmId: string, studentId: string, meetingId?: string): string {
  return `${PREFIX}${firmId}.meeting.${studentId}.${meetingId || NEW_MEETING_DRAFT}`
}

function storage(): DraftStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** The draft under this key, or undefined when there is none, it is blank, unreadable or too old. */
export function readDraft(key: string, now = Date.now(), store = storage()): NotesDraft | undefined {
  if (!store) return undefined
  try {
    const raw = store.getItem(key)
    if (!raw) return undefined
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return undefined
    const draft = value as Partial<NotesDraft>
    if (typeof draft.notes !== 'string' || !draft.notes.trim()) return undefined
    const savedAt = typeof draft.savedAt === 'number' ? draft.savedAt : 0
    if (now - savedAt > MAX_AGE_MS) {
      store.removeItem(key)
      return undefined
    }
    return {
      notes: draft.notes,
      title: typeof draft.title === 'string' ? draft.title : undefined,
      heldOn: typeof draft.heldOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(draft.heldOn) ? draft.heldOn : undefined,
      mode: draft.mode === 'tasks' || draft.mode === 'full' ? draft.mode : undefined,
      savedAt,
    }
  } catch {
    return undefined
  }
}

/** Keeps the draft. Blank notes are not a draft: the key is removed instead. False when it could not be kept. */
export function writeDraft(key: string, draft: Omit<NotesDraft, 'savedAt'>, now = Date.now(), store = storage()): boolean {
  if (!store) return false
  try {
    if (!draft.notes.trim()) store.removeItem(key)
    else store.setItem(key, JSON.stringify({ ...draft, savedAt: now }))
    return true
  } catch {
    // Storage is full or switched off: the form still works, it just is not kept.
    return false
  }
}

export function clearDraft(key: string, store = storage()): void {
  try {
    store?.removeItem(key)
  } catch {
    // Nothing to clear.
  }
}

/** Every draft on this device, or only one firm's. Used on sign-out. */
export function clearDrafts(firmId?: string, store = storage()): void {
  if (!store) return
  const prefix = firmId ? `${PREFIX}${firmId}.` : PREFIX
  try {
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) store.removeItem(key)
  } catch {
    // Nothing to clear.
  }
}

/** The draft written last for this firm, with the student and meeting it belongs to. */
export function latestDraft(firmId: string, now = Date.now(), store = storage()): { studentId: string; meetingId?: string; draft: NotesDraft } | undefined {
  if (!store) return undefined
  const prefix = `${PREFIX}${firmId}.meeting.`
  let best: { studentId: string; meetingId?: string; draft: NotesDraft } | undefined
  try {
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) {
      const draft = readDraft(key, now, store)
      const [studentId, meetingId] = key.slice(prefix.length).split('.')
      if (!draft || !studentId) continue
      if (!best || draft.savedAt > best.draft.savedAt) best = { studentId, meetingId: meetingId && meetingId !== NEW_MEETING_DRAFT ? meetingId : undefined, draft }
    }
  } catch {
    return undefined
  }
  return best
}
