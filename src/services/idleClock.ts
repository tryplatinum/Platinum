// The clock automatic sign-out shares between tabs (services/idle.ts): its
// keys in this browser's storage, and the mark a password sign-in leaves.
// Times only, never who. Imports nothing, so store/session.ts can use it
// whatever order the modules load in.

/** The keys in this browser's storage. Times only, as numbers of milliseconds. */
export const IDLE_KEYS = {
  /** The last activity in any tab. */
  last: 'platinum.idle.last',
  /** The last password sign-in. */
  since: 'platinum.idle.since',
  /** When a tab signed out at the limit: the others follow. */
  out: 'platinum.idle.out',
  /** Until when a tab is still finishing its saves before the session ends. */
  hold: 'platinum.idle.hold',
} as const

export interface IdleStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** This browser's storage, or undefined when there is none. */
export function browserStorage(): IdleStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

/**
 * A password sign-in has just completed: the longest session counts from now,
 * and so does the idle clock. Called by signIn() in store/session.ts.
 */
export function markSignIn(storage: IdleStorage | undefined = browserStorage(), now = Date.now()): void {
  try {
    storage?.setItem(IDLE_KEYS.since, String(now))
    storage?.setItem(IDLE_KEYS.last, String(now))
  } catch {
    // No storage: the watcher starts the clock when it first sees the person.
  }
}
