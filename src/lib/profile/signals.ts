// A way for the store to say "a rule reminder was decided" without importing
// the profile (which imports the store). The profile listens; with nobody
// listening the word is dropped. Imports nothing.

import type { DraftOutcome } from './types'

export interface ReminderSignal {
  kind: 'reminder_upcoming' | 'reminder_late'
  outcome: DraftOutcome
}

let listener: ((signal: ReminderSignal) => void) | undefined

export function onReminderDecided(next: ((signal: ReminderSignal) => void) | undefined): void {
  listener = next
}

/** Never throws: counting is not worth an error in a save. */
export function reminderDecided(signal: ReminderSignal): void {
  try {
    listener?.(signal)
  } catch {
    // Dropped.
  }
}

// The same for "a meeting's notes were approved", which is when the one
// question about promises is asked (src/services/promises.ts).

let notesListener: ((meetingId: string) => void) | undefined

export function onNotesApproved(next: ((meetingId: string) => void) | undefined): void {
  notesListener = next
}

/** Never throws, and never waits: the approval is already done. */
export function notesApproved(meetingId: string): void {
  try {
    notesListener?.(meetingId)
  } catch {
    // Dropped.
  }
}
