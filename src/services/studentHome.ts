// The counts that come with the student's page (GET /api/student's `home`):
// essays with new comments, unread messages, files requested. Kept here, out
// of the store, for the Home tab and the tab bar.

import { STUDENT_HOURS_LEFT, type StudentHomeCounts } from '../../shared/studentApi'

let counts: StudentHomeCounts | undefined
const listeners = new Set<() => void>()
export const homeCounts = {
  get: (): StudentHomeCounts | undefined => counts,
  set(next: StudentHomeCounts | undefined): void {
    counts = next
    listeners.forEach((l) => l())
  },
  /** After the student reads their messages, without asking the server again. */
  patch(change: Partial<StudentHomeCounts>): void {
    if (counts) homeCounts.set({ ...counts, ...change })
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

/** The counts that came with the page, or undefined. Read from GET /api/student's `home`. */
export function readHome(raw: unknown): StudentHomeCounts | undefined {
  const home = raw && typeof raw === 'object' ? (raw as { home?: unknown }).home : undefined
  if (!home || typeof home !== 'object') return undefined
  const h = home as Record<string, unknown>
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  const hoursLeft = STUDENT_HOURS_LEFT.safeParse(h.hoursLeft)
  return { essaysWithNewComments: n(h.essaysWithNewComments), unreadMessages: n(h.unreadMessages), filesRequested: n(h.filesRequested), ...(hoursLeft.success ? { hoursLeft: hoursLeft.data } : {}) }
}

