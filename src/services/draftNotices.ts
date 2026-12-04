// "A draft is ready": the two lines that come from the firm's data changing
// while the app is open. Reminders that became due as drafts are told once a
// load; a reply is told when it arrives. (A meeting's drafts are told by
// services/meetingDrafting.ts and the assistant's by its panel.)
//
// The decisions are pure functions in lib/notices.ts. This file only watches
// the store and remembers, on this device, which reminders it has told about.
// Nothing here sends, queues or drafts anything, and nothing leaves the page:
// no sound, no browser notification.

import { conversationOfReply } from '../lib/conversations'
import { scopedKey } from '../lib/deviceData'
import { remindersLine, replyLine } from '../lib/notices'
import { notify } from '../lib/notify'
import { reminderQueue } from '../lib/reminders'
import { whereNow } from '../lib/where'
import { useStore } from '../store/store'

// Under the firm and the person (lib/deviceData.ts).
const toldKey = (firmId: string) => scopedKey('platinum.reminders-told.', firmId)

function readTold(firmId: string): string[] | null {
  const key = toldKey(firmId)
  if (!key) return null
  try {
    const raw = localStorage.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : null
  } catch {
    return null
  }
}

function writeTold(firmId: string, keys: string[]): void {
  const key = toldKey(firmId)
  if (!key) return
  try {
    localStorage.setItem(key, JSON.stringify(keys.slice(0, 500)))
  } catch {
    // Private mode: the same reminders may be told again after a reload.
  }
}

/** Starts watching once the firm has loaded. Returns how to stop. */
export function watchDraftNotices(): () => void {
  let toldAtLoad = false
  let replies: string[] | null = null
  const look = () => {
    const { account, load, mode, data } = useStore.getState()
    if (account.status !== 'ready' || load !== 'ready' || mode !== 'firm') return
    const where = whereNow()
    if (!toldAtLoad) {
      toldAtLoad = true
      // Reminders waiting as drafts. One sent automatically is not a draft and is told when it goes.
      const due = reminderQueue(data)
        .filter((r) => r.mode === 'needs_approval')
        .map((r) => r.key)
      const { line, told } = remindersLine({ due, told: readTold(account.firmId), where })
      writeTold(account.firmId, told)
      if (line) notify(line.message, { action: line.action })
    }
    const now = data.replies
    if (replies !== null && now.some((r) => !replies!.includes(r.id))) {
      const open = where.pathname === '/app/messages' ? (new URLSearchParams(where.search).get('c') ?? undefined) : undefined
      const line = replyLine({ before: replies, now: now.map((r) => ({ id: r.id, fromName: r.fromName, fromAddress: r.fromAddress, seenAt: r.seenAt, conversation: conversationOfReply(data, r) })), where, openConversation: open })
      if (line) notify(line.message, { action: line.action })
    }
    replies = now.map((r) => r.id)
  }
  const stop = useStore.subscribe(look)
  look()
  return stop
}
