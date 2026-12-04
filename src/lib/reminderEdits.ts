// A rule reminder's words are the rule's fixed sentence, written fresh each time
// it is read, so nothing stored holds a draft of one. When a counselor edits a
// due reminder before approving it, the change is kept here: in memory, and in
// the firm's `reminder_edits` table so every device of the firm reads the same
// words and the text that is approved is the text everyone sees. Until that
// table exists (its migration not pushed) the change is kept on this device
// instead, under the firm and the person (lib/deviceData.ts), as before.
//
// It is cleared when the reminder has been sent or skipped, when the counselor
// goes back to the rule's wording, and it is passed over when the rule's own
// sentence has changed since (a new due date, a new title), because the edit
// was made to other words.

import { onDeviceCleared, scopedKey } from './deviceData.js'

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

/** Where the edits are kept. The database one is in services/reminderEditsBackend.ts. */
export interface ReminderEditsBackend {
  /** The firm's edits, or 'missing' when the table is not there, or 'failed'. */
  load(firmId: string): Promise<Record<string, ReminderEdit> | 'missing' | 'failed'>
  /** Keeps one edit, or removes it (`undefined`). False when it did not land. */
  save(firmId: string, key: string, edit: ReminderEdit | undefined): Promise<boolean>
}

const KEEP_DAYS = 30
const PREFIX = 'platinum.reminder-edits.'

let firm: string | undefined
let person: string | undefined
let edits: Record<string, ReminderEdit> = {}
let store: Store | undefined
let backend: ReminderEditsBackend | undefined
/** 'database' once the firm's table answered; until then, and without it, this device. */
let where: 'device' | 'database' = 'device'
/** Counts opens, so a load that finishes after a newer open writes nothing. */
let opening = 0
const listeners = new Set<() => void>()

const browserStore = (): Store | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

/** A short, stable fingerprint of the rule's sentence an edit was made to. Not a secret: a way to tell two sentences apart. */
export function ruleTextHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `${h.toString(16).padStart(8, '0')}-${text.length}`
}

/** Reads one stored edit; anything malformed or older than 30 days is no edit. */
export function readEdit(v: unknown, now: number): ReminderEdit | undefined {
  if (!v || typeof v !== 'object') return undefined
  const e = v as Partial<ReminderEdit>
  if (typeof e.base !== 'string' || typeof e.body !== 'string' || typeof e.at !== 'string') return undefined
  if (e.bodyEn !== undefined && e.bodyEn !== null && typeof e.bodyEn !== 'string') return undefined
  const age = now - Date.parse(e.at)
  if (!(age < KEEP_DAYS * 86_400_000)) return undefined
  return { base: e.base, body: e.body, bodyEn: typeof e.bodyEn === 'string' ? e.bodyEn : undefined, at: e.at }
}

function parse(raw: string | null | undefined, now: number): Record<string, ReminderEdit> {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const out: Record<string, ReminderEdit> = {}
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      const edit = readEdit(v, now)
      if (edit) out[key] = edit
    }
    return out
  } catch {
    return {}
  }
}

const deviceKey = () => (firm && person ? scopedKey(PREFIX, firm, person) : undefined)

function writeDevice() {
  const key = deviceKey()
  if (!key || !store) return
  try {
    if (Object.keys(edits).length === 0) store.removeItem(key)
    else store.setItem(key, JSON.stringify(edits))
  } catch {
    // A full or closed store: the edit lives for this tab only.
  }
}

/** Keeps one change where the firm keeps them. A database save that does not land is kept on this device too, so nothing typed is lost. */
function persist(key: string, edit: ReminderEdit | undefined) {
  if (where === 'database' && backend && firm) {
    const f = firm
    void backend.save(f, key, edit).then((ok) => {
      if (!ok && f === firm) writeDevice()
    })
    return
  }
  writeDevice()
}

const tell = () => listeners.forEach((fn) => fn())

/** Where the firm's edits come from: the database, from here on. Set once by the app; the checks set their own. */
export function setReminderEditsBackend(next: ReminderEditsBackend | undefined) {
  backend = next
}

/**
 * Reads this firm's edits. Called when the firm's data has loaded (and again when
 * the window comes back, so another device's edit is seen), before anything is
 * queued. What this device holds is read at once; the database's answer then
 * replaces it, and anything that was only on this device is moved into the table.
 */
export async function openReminderEdits(firmId: string | undefined, storage: Store | undefined = browserStore(), now = Date.now(), userId?: string): Promise<void> {
  const mine = ++opening
  firm = firmId
  person = userId ?? person
  store = storage
  const key = deviceKey()
  const onDevice = key && storage ? parse(storage.getItem(key), now) : {}
  // Kept before edits carried the person's id (`platinum.reminder-edits.<firm>`): typed words, so taken over, not dropped.
  if (firmId && key && storage) {
    try {
      const legacy = parse(storage.getItem(`${PREFIX}${firmId}`), now)
      if (Object.keys(legacy).length > 0) {
        for (const [k, v] of Object.entries(legacy)) if (!onDevice[k]) onDevice[k] = v
        storage.setItem(key, JSON.stringify(onDevice))
      }
      storage.removeItem(`${PREFIX}${firmId}`)
    } catch {
      // Nothing to take over.
    }
  }
  if (where === 'device' || !firmId) edits = firmId ? onDevice : {}
  tell()
  if (!firmId || !backend) {
    where = 'device'
    return
  }
  const remote = await backend.load(firmId).catch(() => 'failed' as const)
  if (mine !== opening) return
  if (remote === 'missing' || remote === 'failed') {
    // No table yet, or no answer: this device keeps them, as before.
    if (remote === 'missing') where = 'device'
    if (where === 'device') edits = onDevice
    tell()
    return
  }
  where = 'database'
  const fresh: Record<string, ReminderEdit> = {}
  for (const [k, v] of Object.entries(remote)) {
    const edit = readEdit(v, now)
    if (edit) fresh[k] = edit
  }
  // Typed on this device before the table existed (or while it could not be reached): moved into it, not lost.
  const moved = Object.entries(onDevice).filter(([k, v]) => !fresh[k] || fresh[k].at < v.at)
  for (const [k, v] of moved) fresh[k] = v
  edits = fresh
  tell()
  const saved = await Promise.all(moved.map(([k, v]) => backend!.save(firmId, k, v).catch(() => false)))
  if (mine === opening && saved.every(Boolean) && key && storage) {
    try {
      storage.removeItem(key)
    } catch {
      // Nothing to clear.
    }
  }
}

/** The edits being held now. */
export const reminderEdits = (): ReminderEdits => edits

/** Where they are kept now. */
export const reminderEditsKeptIn = (): 'device' | 'database' => where

/** Keeps a change to one reminder. Text the same as the rule's own is no edit at all. */
export function setReminderEdit(key: string, edit: { base: string; baseEn?: string; body: string; bodyEn?: string } | undefined, now = new Date()) {
  const same = edit && edit.body === edit.base && (edit.bodyEn === undefined || edit.bodyEn === edit.baseEn)
  const next = { ...edits }
  let kept: ReminderEdit | undefined
  if (!edit || same) {
    if (!(key in next)) return
    delete next[key]
  } else {
    kept = { base: edit.base, body: edit.body, bodyEn: edit.bodyEn, at: now.toISOString() }
    next[key] = kept
  }
  edits = next
  persist(key, kept)
  tell()
}

/** Drops every edit `gone` says is finished with (its reminder was sent or skipped). */
export function pruneReminderEdits(gone: (key: string, edit: ReminderEdit) => boolean) {
  const keys = Object.keys(edits).filter((key) => gone(key, edits[key]))
  if (keys.length === 0) return
  const next = { ...edits }
  for (const key of keys) delete next[key]
  edits = next
  for (const key of keys) persist(key, undefined)
  tell()
}

/** Every reworded reminder on this device and in memory goes (the firm's table keeps the firm's). */
export function clearReminderEdits(storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | undefined = browserStore() as Storage | undefined) {
  edits = {}
  firm = undefined
  person = undefined
  where = 'device'
  opening++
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

// Signing out, or someone else signing in, drops what is held in memory; the device keys go with the rest.
onDeviceCleared(() => clearReminderEdits(undefined))

export function onReminderEdits(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** The edit that applies to a reminder whose rule sentence is `ruleBody`: none when the rule's words have changed since. */
export const editFor = (all: ReminderEdits, key: string, ruleBody: string): ReminderEdit | undefined => {
  const edit = all[key]
  return edit && edit.base === ruleBody ? edit : undefined
}
