// A rule reminder's words are the rule's fixed sentence, written fresh each time
// it is read, so nothing stored holds a draft of one. When a counselor edits a
// due reminder before approving it, the change is kept here: in memory, and on
// this device (localStorage, by firm and by the reminder's key) so a reload
// keeps it. No table, no outbox row. It is cleared when the reminder has been
// sent or skipped, when the counselor goes back to the rule's wording, and it
// is passed over when the rule's own sentence has changed since (a new due
// date, a new title), because the edit was made to other words.

export interface ReminderEdit {
  /** The rule's sentence the edit was made to, as the recipient would have received it. */
  base: string
  body: string
  /** The English beside it, when the recipient reads another language. */
  bodyEn?: string
  at: string
}

export type ReminderEdits = Readonly<Record<string, ReminderEdit>>

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const KEEP_DAYS = 30
const PREFIX = 'platinum.reminder-edits.'
const storageKey = (firmId: string) => `${PREFIX}${firmId}`

let firm: string | undefined
let edits: Record<string, ReminderEdit> = {}
let store: Store | undefined
const listeners = new Set<() => void>()

const browserStore = (): Store | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

function parse(raw: string | null | undefined, now: number): Record<string, ReminderEdit> {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const out: Record<string, ReminderEdit> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue
      const e = v as Partial<ReminderEdit>
      if (typeof e.base !== 'string' || typeof e.body !== 'string' || typeof e.at !== 'string') continue
      if (e.bodyEn !== undefined && typeof e.bodyEn !== 'string') continue
      const age = now - Date.parse(e.at)
      if (!(age < KEEP_DAYS * 86_400_000)) continue
      out[key] = { base: e.base, body: e.body, bodyEn: e.bodyEn, at: e.at }
    }
    return out
  } catch {
    return {}
  }
}

function write() {
  if (!firm || !store) return
  try {
    if (Object.keys(edits).length === 0) store.removeItem(storageKey(firm))
    else store.setItem(storageKey(firm), JSON.stringify(edits))
  } catch {
    // A full or closed store: the edit lives for this tab only.
  }
}

const tell = () => listeners.forEach((fn) => fn())

/** Reads this firm's edits from the device. Called when the firm's data has loaded, so a reload brings them back. */
export function openReminderEdits(firmId: string | undefined, storage: Store | undefined = browserStore(), now = Date.now()) {
  firm = firmId
  store = storage
  edits = firmId && storage ? parse(storage.getItem(storageKey(firmId)), now) : {}
  tell()
}

/** The edits being held now. */
export const reminderEdits = (): ReminderEdits => edits

/** Keeps a change to one reminder. Text the same as the rule's own is no edit at all. */
export function setReminderEdit(key: string, edit: { base: string; baseEn?: string; body: string; bodyEn?: string } | undefined, now = new Date()) {
  const same = edit && edit.body === edit.base && (edit.bodyEn === undefined || edit.bodyEn === edit.baseEn)
  const next = { ...edits }
  if (!edit || same) {
    if (!(key in next)) return
    delete next[key]
  } else {
    next[key] = { base: edit.base, body: edit.body, bodyEn: edit.bodyEn, at: now.toISOString() }
  }
  edits = next
  write()
  tell()
}

/** Drops every edit `gone` says is finished with (its reminder was sent or skipped). */
export function pruneReminderEdits(gone: (key: string, edit: ReminderEdit) => boolean) {
  const keys = Object.keys(edits).filter((key) => gone(key, edits[key]))
  if (keys.length === 0) return
  const next = { ...edits }
  for (const key of keys) delete next[key]
  edits = next
  write()
  tell()
}

/** Signing out leaves no message text behind on the device, for any firm. */
export function clearReminderEdits(storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined = browserStore() as Storage | undefined) {
  edits = {}
  try {
    if (storage) {
      const keys: string[] = []
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i)
        if (k?.startsWith(PREFIX)) keys.push(k)
      }
      keys.forEach((k) => storage.removeItem(k))
    }
  } catch {
    // Nothing to clear.
  }
  tell()
}

export function onReminderEdits(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** The edit that applies to a reminder whose rule sentence is `ruleBody`: none when the rule's words have changed since. */
export const editFor = (all: ReminderEdits, key: string, ruleBody: string): ReminderEdit | undefined => {
  const edit = all[key]
  return edit && edit.base === ruleBody ? edit : undefined
}
