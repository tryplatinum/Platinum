// Replies to emails Platinum sent. The browser only asks the server to look,
// and reloads when the server says it stored something new. The reading is the
// server's (server/google/replies.ts): the counselor's own conversations that
// Platinum started, and nothing else in their mailbox.
//
// Nothing happens unless the counselor's Google status says replies are on.
// Always quiet: a check that fails is tried again by the next one.

import { REPLIES_EVERY_MS } from '../../shared/google'
import { callGoogle, googleStatusNow, loadGoogleStatus } from './google'

let checking: Promise<void> | undefined

/** Asks the server to look for new replies, when replies are on. One check at a time. */
export function checkReplies(): Promise<void> {
  checking ??= (async () => {
    try {
      // The status is held only once a screen has asked for it: ask now if nobody has.
      if (!googleStatusNow()) await loadGoogleStatus()
      const status = googleStatusNow()
      if (!status?.available || !status.connected || !status.replies || status.reconnect) return
      const { added } = await callGoogle<{ added: number }>('replies_check')
      if (added > 0) {
        const { useStore } = await import('../store/store')
        await useStore.getState().reload(true)
      }
    } catch {
      // Offline, signed out, or the server is busy.
    } finally {
      checking = undefined
    }
  })()
  return checking
}

/** Looks again every minute while this tab is the one being looked at. Returns how to stop. */
export function watchReplies(): () => void {
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') void checkReplies()
  }, REPLIES_EVERY_MS)
  return () => clearInterval(timer)
}
