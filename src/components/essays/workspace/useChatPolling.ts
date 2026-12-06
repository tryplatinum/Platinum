// The Chat tab's new items: asked for every `ms` while the tab is on screen and
// the page is visible, and not at all otherwise. 5 seconds for a counselor, 10
// for a student.

import { useEffect } from 'react'

export const CHAT_POLL_MS = { counselor: 5000, student: 10_000 } as const

export function useChatPolling(poll: () => Promise<void> | void, ms: number, open: boolean): void {
  useEffect(() => {
    if (!open) return
    let busy = false
    const ask = async () => {
      if (busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        await poll()
      } finally {
        busy = false
      }
    }
    const timer = window.setInterval(() => void ask(), ms)
    // Coming back to the page asks at once.
    const shown = () => void ask()
    document.addEventListener('visibilitychange', shown)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', shown)
    }
  }, [poll, ms, open])
}
