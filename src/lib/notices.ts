// The rules of the small notification, as pure functions: which ones are on
// screen, what a countdown says, and when a draft or a sent message is worth a
// line. components/ui.tsx draws them; scripts/test-notices.ts checks them.

/** At most this many notifications show at once. */
export const NOTICES_AT_ONCE = 3

/**
 * Which notifications are on screen, oldest first.
 *
 * A notification that is `held` is one the counselor may still need to act on:
 * a countdown with Undo, a save that failed, a message that was not sent. A
 * passing one never pushes it out. Passing ones that do not fit have `gone`.
 * Held ones that do not fit (more than three at once) wait, unseen, and show
 * when there is room.
 */
export function showing<T extends { id: number; held: boolean }>(all: readonly T[], max = NOTICES_AT_ONCE): { show: T[]; gone: T[] } {
  const newestFirst = [...all].reverse()
  const held = newestFirst.filter((n) => n.held).slice(0, max)
  const passing = newestFirst.filter((n) => !n.held)
  const fits = passing.slice(0, max - held.length)
  const keep = new Set<number>([...held, ...fits].map((n) => n.id))
  return { show: all.filter((n) => keep.has(n.id)), gone: passing.slice(max - held.length) }
}
