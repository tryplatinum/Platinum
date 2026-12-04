// What a screen asks before it offers to delete something: is a message about
// it still on its way? If so the counselor is told, in the one sentence, and
// the delete does not start. The rule itself is in held.ts; the store's delete
// actions apply it again, so a caller that forgets to ask is still refused.

import { useStore } from '../store/store'
import { heldReason, type About } from './held'
import { notify } from './notify'

/** True, after saying why, when a message about this record is still on its way. */
export function refusedWhileHeld(about: About, what: string): boolean {
  const held = heldReason(useStore.getState().data, about, what)
  if (held) notify(held)
  return held !== null
}
