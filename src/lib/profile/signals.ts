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
