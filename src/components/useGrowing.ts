// A long list drawn in steps: the first rows at once, the rest a step at a time
// once the page has painted, until every row is drawn.
//
// On a large firm the Inbox can hold over a thousand rows. Drawing all of them
// before the first paint kept the page blank for seconds on a slow laptop.
// Every row is still drawn, a moment later, so a search of the page, the
// keyboard and "Select all" find them; `upTo` draws at once whatever must be
// on the page now, such as the row the keyboard moved to.

import { useEffect, useState } from 'react'

/** Rows drawn before the first paint, and in each step after it. */
export const FIRST_ROWS = 60
export const STEP_ROWS = 120

/** How many of `total` rows to draw now. It grows to `total` on its own; `upTo` (an index) is always included. */
export function useGrowing(total: number, upTo = -1): number {
  const [shown, setShown] = useState(FIRST_ROWS)
  const need = Math.max(shown, upTo + 1)
  useEffect(() => {
    if (need >= total) return
    // After this paint: the next step, then the next, each its own task so a key press is never kept waiting long.
    const next = window.setTimeout(() => setShown(Math.min(total, need + STEP_ROWS)), 0)
    return () => window.clearTimeout(next)
  }, [need, total])
  return Math.min(total, need)
}
