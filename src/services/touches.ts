// Counting how often a counselor works on a student: opened, met, messaged,
// task, file. One number a student, day and kind, and nothing else: no page
// text, and nothing finer than a day.
//
// The store and two screens call touch(). It never blocks and never fails a
// save: it only adds to a batch in memory, which is written a few seconds
// later and when the page is hidden. A write that fails is dropped.
//
// Off until a counselor is signed in (src/services/profile.ts turns it on), so
// a student's own page counts nothing.

import { todayISO } from '../lib/dates'
import { onDeviceCleared, scopedKey } from '../lib/deviceData'
import { addTouch, openedFrom, takeBatch, type TouchBatch } from '../lib/profile/touchBatch'
import type { Touch, TouchKind } from '../lib/profile/types'
import type { ID } from '../types'
import { profileBackend } from './profileBackend'

const FLUSH_AFTER_MS = 4000
// Under the firm and the person (lib/deviceData.ts).
const OPENED_PREFIX = 'platinum.touches.opened.'

const batch: TouchBatch = new Map()
let opened: Set<string> | undefined
let openedDay = ''
let timer: ReturnType<typeof setTimeout> | undefined
let on = false
let listening = false

const store = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

let openedFor: string | undefined
function openedToday(day: string): Set<string> {
  const key = scopedKey(OPENED_PREFIX)
  if (!opened || openedDay !== day || openedFor !== key) {
    opened = openedFrom(key ? (store()?.getItem(key) ?? null) : null, day)
    openedDay = day
    openedFor = key
  }
  return opened
}

// Signing out, or someone else signing in: nothing counted for the last person is written for the next.
onDeviceCleared(() => {
  batch.clear()
  if (timer) clearTimeout(timer)
  timer = undefined
  opened = undefined
  openedFor = undefined
})

/** Turned on for a signed-in counselor and off for everyone else. Turning it off drops what is waiting. */
export function setTouchesOn(next: boolean): void {
  on = next
  if (!on) {
    batch.clear()
    if (timer) clearTimeout(timer)
    timer = undefined
    return
  }
  if (!listening && typeof document !== 'undefined') {
    listening = true
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushTouches()
    })
    window.addEventListener('pagehide', () => void flushTouches())
  }
}

/** Counts one touch. Safe to call from anywhere: it does nothing it could fail at. */
export function touch(studentId: ID | undefined, kind: TouchKind): void {
  try {
    if (!on || !studentId) return
    const day = todayISO()
    const seen = openedToday(day)
    if (!addTouch(batch, seen, studentId, kind, day)) return
    if (kind === 'opened' && openedFor) store()?.setItem(openedFor, JSON.stringify({ day, keys: [...seen] }))
    timer ??= setTimeout(() => void flushTouches(), FLUSH_AFTER_MS)
  } catch {
    // Counting is never worth an error.
  }
}

/** Touches counted and not yet written. */
export const waitingTouches = (): Touch[] => [...batch.values()].map((t) => ({ ...t }))

/** Writes what is waiting. Quiet whatever happens. */
export async function flushTouches(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = undefined
  const waiting = takeBatch(batch)
  if (!waiting.length) return
  try {
    await profileBackend().recordTouches(waiting)
  } catch {
    // Dropped: a count that did not land is not tried again.
  }
}
