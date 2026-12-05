// When the essay editor saves a version by itself. Pure: times in, a time out,
// so the checks can run it on a fake clock.
//
//   * after 3 seconds without typing;
//   * while someone keeps typing, once a minute at most: a save never comes
//     sooner than a minute after the last one, and typing without a pause is
//     saved a minute after the first unsaved change;
//   * when the page is left (the editor calls save at once; not timed here).

export const IDLE_MS = 3_000
export const MIN_GAP_MS = 60_000

export interface AutosaveClock {
  /** When the text first differed from the saved version. Undefined: nothing to save. */
  dirtySince?: number
  /** The last key press. */
  lastEditAt?: number
  /** When the last version was saved from this page. */
  lastSavedAt?: number
}

/** When the next save is due, or undefined when there is nothing to save. */
export function autosaveDueAt(clock: AutosaveClock): number | undefined {
  if (clock.dirtySince === undefined) return undefined
  const lastEdit = clock.lastEditAt ?? clock.dirtySince
  const wanted = Math.min(lastEdit + IDLE_MS, clock.dirtySince + MIN_GAP_MS)
  return clock.lastSavedAt === undefined ? wanted : Math.max(wanted, clock.lastSavedAt + MIN_GAP_MS)
}

/** Whether a save is due at `now`. */
export const autosaveDue = (clock: AutosaveClock, now: number): boolean => {
  const due = autosaveDueAt(clock)
  return due !== undefined && now >= due
}
