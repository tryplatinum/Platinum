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

// ── Where they sit ──────────────────────────────────────────────────────────

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The gap kept from the page's edges, and from anything the stack is moved above. */
export const NOTICE_EDGE = 16
const NOTICE_GAP = 8

/**
 * Where the stack of notifications sits, as `left` and `bottom` from the
 * window's edges.
 *
 * With a sidebar (1024px and wider) it is the bottom left of the page area, 16px
 * from its edges, so it is never over the sidebar; the assistant and the peek
 * are at the right. Below that it is at the left above the bottom bar. In both,
 * it is moved up above anything in `obstacles` it would cover: a decision bar,
 * the bottom bar, a filled button.
 */
export function noticePlace({ viewport, page, stack, obstacles, laptop }: { viewport: { width: number; height: number }; page: Box | null; stack: { width: number; height: number }; obstacles: readonly Box[]; laptop: boolean }): { left: number; bottom: number } {
  const left = laptop && page ? page.left + NOTICE_EDGE : NOTICE_EDGE
  let bottom = (laptop && page ? Math.max(0, viewport.height - Math.min(page.bottom, viewport.height)) : 0) + NOTICE_EDGE
  const right = left + stack.width
  for (let pass = 0; pass < 12; pass++) {
    const low = viewport.height - bottom
    const high = low - stack.height
    const hit = obstacles.find((o) => o.right > left && o.left < right && o.bottom > high - NOTICE_GAP && o.top < low + NOTICE_GAP)
    if (!hit) break
    const above = viewport.height - hit.top + NOTICE_GAP
    // Nothing is gained by leaving the window to get above something: stay where there is room.
    if (above + stack.height > viewport.height - NOTICE_EDGE) break
    bottom = Math.max(bottom, above)
  }
  return { left, bottom }
}
