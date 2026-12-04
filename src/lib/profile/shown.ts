// What was already said to this counselor today, kept on the device: which
// observations Today's line showed, which kinds went out as a small
// notification, and any response that did not reach the database yet.
// Observations carry no "shown at" time, so the day's count lives here. Pure.

import type { ISODate } from '../dates.js'
import type { ID } from '../../types'
import type { ObservationKind, ObservationStatus, StoppedKind } from './types.js'

/** A response that was not saved: tried once more on the next load. */
export interface WaitingResponse {
  id: ID
  status: ObservationStatus
  snoozeUntil?: string
  stopped?: StoppedKind[]
}

export interface ShownDay {
  day: ISODate
  /** The observations Today's line showed today, in order. */
  ids: ID[]
  /** The kinds said as a small notification today. */
  told: ObservationKind[]
  /** Responses still to be saved. These outlive the day. */
  waiting: WaitingResponse[]
}

export const shownKey = (firmId: ID, userId: ID) => `platinum.noticed.${firmId}.${userId}`

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** What the device holds, for today. Yesterday's line and notifications do not count; unsaved responses are kept. */
export function readShown(raw: string | null | undefined, today: ISODate): ShownDay {
  let parsed: Partial<Record<keyof ShownDay, unknown>> = {}
  try {
    const value: unknown = raw ? JSON.parse(raw) : null
    if (value && typeof value === 'object') parsed = value as typeof parsed
  } catch {
    // Unreadable: start the day again.
  }
  const waiting = (Array.isArray(parsed.waiting) ? parsed.waiting : []).filter((w): w is WaitingResponse => Boolean(w) && typeof w === 'object' && typeof (w as WaitingResponse).id === 'string' && typeof (w as WaitingResponse).status === 'string').slice(0, 20)
  if (parsed.day !== today) return { day: today, ids: [], told: [], waiting }
  return { day: today, ids: strings(parsed.ids), told: strings(parsed.told) as ObservationKind[], waiting }
}

/**
 * How many Part D things this counselor has met today, on this device and from
 * the assistant: Today's lines, small notifications, and observations the
 * assistant brought up (shown, with today's time). One budget for all three, so
 * the app never says more than `NOTICE.perDay` a day however it is said.
 */
export function saidToday(s: ShownDay, observations: readonly { id: ID; status: ObservationStatus; decidedAt?: string }[], today: ISODate, dayOf: (at: string) => ISODate): number {
  const mentioned = observations.filter((o) => o.status === 'shown' && o.decidedAt && dayOf(o.decidedAt) === today && !s.ids.includes(o.id)).length
  return s.ids.length + s.told.length + mentioned
}

export const withShown = (s: ShownDay, id: ID): ShownDay => (s.ids.includes(id) ? s : { ...s, ids: [...s.ids, id] })
export const withTold = (s: ShownDay, kind: ObservationKind): ShownDay => (s.told.includes(kind) ? s : { ...s, told: [...s.told, kind] })
export const withWaiting = (s: ShownDay, w: WaitingResponse): ShownDay => ({ ...s, waiting: [...s.waiting.filter((x) => x.id !== w.id), w] })
export const withoutWaiting = (s: ShownDay, id: ID): ShownDay => ({ ...s, waiting: s.waiting.filter((x) => x.id !== id) })
