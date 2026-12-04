// Touches are collected in memory and written a few at a time. Pure: what goes
// into the batch and what comes out of it. Sending is src/services/touches.ts.

import type { ID } from '../../types'
import type { ISODate } from '../dates'
import type { Touch, TouchKind } from './types'

/** Touches waiting to be written, one entry for each student, day and kind. */
export type TouchBatch = Map<string, Touch>

const keyOf = (studentId: ID, day: ISODate, kind: TouchKind) => `${studentId}|${day}|${kind}`

/**
 * Adds one touch to the batch. `opened` is once a student a day: `openedToday`
 * holds the students already counted today, and a second open adds nothing.
 * Returns true when the batch changed.
 */
export function addTouch(batch: TouchBatch, openedToday: Set<string>, studentId: ID, kind: TouchKind, day: ISODate): boolean {
  if (!studentId) return false
  const key = keyOf(studentId, day, kind)
  if (kind === 'opened') {
    if (openedToday.has(key)) return false
    openedToday.add(key)
    batch.set(key, { studentId, day, kind, count: 1 })
    return true
  }
  const waiting = batch.get(key)
  batch.set(key, { studentId, day, kind, count: (waiting?.count ?? 0) + 1 })
  return true
}

/** Empties the batch and returns what was in it. */
export function takeBatch(batch: TouchBatch): Touch[] {
  const all = [...batch.values()]
  batch.clear()
  return all
}

/** The students already counted as opened on `day`, from what an earlier page load remembered. Anything from another day is dropped. */
export function openedFrom(stored: string | null, day: ISODate): Set<string> {
  try {
    const parsed = JSON.parse(stored ?? 'null') as { day?: string; keys?: unknown } | null
    if (parsed?.day === day && Array.isArray(parsed.keys)) return new Set(parsed.keys.filter((k): k is string => typeof k === 'string'))
  } catch {
    // Unreadable: start the day again.
  }
  return new Set()
}

/** Touches from the database and touches still waiting, as one list with each student, day and kind once. */
export function mergeTouches(stored: readonly Touch[], waiting: readonly Touch[]): Touch[] {
  const all = new Map<string, Touch>()
  for (const t of [...stored, ...waiting]) {
    const key = keyOf(t.studentId, t.day, t.kind)
    const seen = all.get(key)
    all.set(key, seen ? { ...t, count: t.kind === 'opened' ? 1 : seen.count + t.count } : { ...t })
  }
  return [...all.values()]
}
