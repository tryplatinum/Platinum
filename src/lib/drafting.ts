// What is known about the drafts being written from one meeting's notes.
//
// A meeting is saved first and drafted from afterwards, and the two can come
// apart: the call can fail, run out of time, or be cut off by a reload. The
// database has no place for "tried and failed" (a meeting with notes and no
// drafts looks the same as one never drafted from), so the attempt is kept on
// this device, in localStorage, under the meeting's id:
//
//   drafting  a request is out. Believed only while it is younger than the time
//             limit: after that it is a failure, whatever became of the tab.
//   failed    the last attempt did not produce drafts.
//   (nothing) drafts were written, or no attempt was made on this device.
//
// What it cannot tell: an attempt made on another device. There the meeting
// reads "Notes saved. No drafts yet." with the buttons that draft.

import { deviceScope, onDeviceCleared } from './deviceData'

export type DraftMode = 'full' | 'tasks'

/** The longest a meeting's drafts may take, end to end. The request itself gives up at two minutes. */
export const DRAFT_TIME_LIMIT_MS = 150_000

export interface DraftAttempt {
  status: 'drafting' | 'failed'
  mode: DraftMode
  /** When the attempt started, in milliseconds. */
  at: number
  /** Why it failed, when the server said something a counselor can act on. */
  reason?: string
}

export type DraftingState = { status: 'drafting'; mode: DraftMode; endsAt: number } | { status: 'failed'; mode: DraftMode; reason?: string } | undefined

/**
 * What to show for a meeting with notes and no drafts. `running` is true when
 * this page itself has the request out.
 */
export function draftingState(attempt: DraftAttempt | undefined, now: number, running = false, limit = DRAFT_TIME_LIMIT_MS): DraftingState {
  if (!attempt) return undefined
  if (attempt.status === 'failed') return { status: 'failed', mode: attempt.mode, reason: attempt.reason }
  // A request this page does not hold is believed until the limit: another tab may be writing them.
  if (running || now - attempt.at < limit) return { status: 'drafting', mode: attempt.mode, endsAt: attempt.at + limit }
  return { status: 'failed', mode: attempt.mode }
}

const KEY = 'platinum.drafting.'

/** Reads one stored attempt. Anything unreadable is no attempt. */
export function parseAttempt(raw: string | null | undefined): DraftAttempt | undefined {
  if (!raw) return undefined
  try {
    const value = JSON.parse(raw) as Partial<DraftAttempt> | null
    if (!value || (value.status !== 'drafting' && value.status !== 'failed') || typeof value.at !== 'number') return undefined
    return { status: value.status, mode: value.mode === 'tasks' ? 'tasks' : 'full', at: value.at, reason: typeof value.reason === 'string' ? value.reason.slice(0, 300) : undefined }
  } catch {
    return undefined
  }
}

// ── The store: localStorage, with this page's listeners ─────────────────────

const listeners = new Set<() => void>()
let version = 0
const changed = () => {
  version++
  listeners.forEach((listener) => listener())
}

/** Under the firm and the person (lib/deviceData.ts): another member on this browser sees none of it. */
const keyOf = (meetingId: string): string | undefined => {
  const scope = deviceScope()
  return scope ? `${KEY}${scope}.${meetingId}` : undefined
}
/** With nobody signed in to a firm, attempts are kept for this page only. */
const memory = new Map<string, DraftAttempt>()
onDeviceCleared(() => {
  memory.clear()
  changed()
})

export function readAttempt(meetingId: string): DraftAttempt | undefined {
  const key = keyOf(meetingId)
  if (!key) return memory.get(meetingId)
  try {
    return parseAttempt(localStorage.getItem(key))
  } catch {
    return undefined
  }
}

export function writeAttempt(meetingId: string, attempt: DraftAttempt | undefined): void {
  const key = keyOf(meetingId)
  if (!key) {
    if (attempt) memory.set(meetingId, attempt)
    else memory.delete(meetingId)
  } else
    try {
      if (attempt) localStorage.setItem(key, JSON.stringify(attempt))
      else localStorage.removeItem(key)
    } catch {
      // No storage: the page that asked still knows, until it is reloaded.
    }
  changed()
}

export function subscribeAttempts(listener: () => void): () => void {
  listeners.add(listener)
  // Another tab finished, failed or started.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(KEY)) changed()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const attemptsVersion = () => version
