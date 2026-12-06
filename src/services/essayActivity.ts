// The firm's essay-thread activity as the signed-in member reads it (who and
// when, never text), for the Inbox's Students tab, Today's briefing and the
// Students list (lib/studentActivity.ts). Held outside the store, like the
// in-app messages: read on load, every minute while the tab is looked at, and
// again when an essay is opened. A read that fails keeps what was there.

import { useMemo, useSyncExternalStore } from 'react'
import { studentActivity, type StudentActivityRow } from '../lib/studentActivity'
import { useData, useStore } from '../store/store'
import { essayBackend, type ThreadActivity } from './essays'
import { useInAppMessages } from './inAppMessages'

/** How far back thread activity is read. */
export const ACTIVITY_DAYS = 30
const EVERY_MS = 60_000

let activity: ThreadActivity | undefined
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const now = () => activity
export const useEssayActivity = () => useSyncExternalStore(subscribe, now, now)

let loading: Promise<void> | undefined
export function loadEssayActivity(): Promise<void> {
  loading ??= (async () => {
    try {
      const { account } = useStore.getState()
      if (account.status !== 'ready') return
      const since = new Date(Date.now() - ACTIVITY_DAYS * 86_400_000).toISOString()
      const next = await essayBackend().threadActivity?.(account.firmId, account.userId, since)
      if (next) {
        activity = next
        for (const l of listeners) l()
      }
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/** Reads now, then every minute while this tab is the one being looked at. Returns how to stop. */
export function watchEssayActivity(): () => void {
  void loadEssayActivity()
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') void loadEssayActivity()
  }, EVERY_MS)
  return () => clearInterval(timer)
}

/** An essay was just opened: it is no longer new to this member. */
export function sawEssay(documentId: string): void {
  if (!activity) return
  const at = new Date().toISOString()
  activity = { ...activity, seen: [...activity.seen.filter((s) => s.documentId !== documentId), { documentId, lastSeenAt: at }] }
  for (const l of listeners) l()
}

/** What is new from students for the signed-in member: unread messages and essay threads that moved. */
export function useStudentActivity(): StudentActivityRow[] {
  const data = useData()
  const account = useStore((s) => s.account)
  const inApp = useInAppMessages()
  const thread = useEssayActivity()
  const me = account.status === 'ready' ? account.userId : ''
  return useMemo(() => studentActivity({ data, inApp, thread, me }), [data, inApp, thread, me])
}
