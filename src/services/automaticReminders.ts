// "Send reminders automatically" (Settings, Reminders). With the switch on, an owner's
// browser queues each due rule reminder when the app loads and once an hour
// while it stays open, exactly as a press on "Approve and send" would: through
// the store's sendMessage, so each gets its 10 seconds and Undo, and the
// dispatcher sends it like any other message. With the switch off this does
// nothing at all.
//
// What can be queued here is decided by automaticReminders in lib/reminders.ts:
// rule reminders only, only on a channel Platinum can deliver on, never one
// that was skipped or undone. Nothing written after a meeting, by the
// assistant, from a template or by hand ever passes through this file.
//
// The same reminder is not queued twice: this tab remembers what it queued,
// tabs on one device take turns (a browser lock), and just before queuing the
// database is asked which keys already have a message. If it cannot be asked,
// nothing is queued and the next run tries again.

import { reminderKeysTaken } from '../data/repo'
import { addDays, todayISO } from '../lib/dates'
import { automaticReminders, REPEAT_AFTER_DAYS } from '../lib/reminders'
import { asOneNotice } from '../lib/notify'
import { onReminderEdits, openReminderEdits, pruneReminderEdits, setReminderEditsBackend } from '../lib/reminderEdits'
import { databaseReminderEdits } from './reminderEditsBackend'
import { useStore } from '../store/store'

const EVERY_MS = 60 * 60_000

/** Whose open Platinum queues reminders by itself: an owner of the firm, and nobody else. */
export const queuesAutomatically = (account: { status: string; role?: string }): boolean => account.status === 'ready' && account.role === 'owner'

/** Keys this tab has queued since it opened. */
const queuedHere = new Set<string>()
let running = false

/** One tab on this device at a time. Without the browser's lock, this tab alone decides. */
async function oneTab(name: string, work: () => Promise<number>): Promise<number> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return work()
  return (await locks.request(name, { ifAvailable: true }, (lock) => (lock ? work() : 0))) as number
}

/** Queues what is due. Resolves to how many were queued. Quiet when there is nothing to do or it cannot be done. */
export async function runAutomaticReminders(): Promise<number> {
  if (running) return 0
  const { account, load, mode, data } = useStore.getState()
  if (account.status !== 'ready' || load !== 'ready' || mode !== 'firm') return 0
  // Only an owner's browser sends by itself: the reminders go from the owner's account, as the switch says.
  if (!queuesAutomatically(account)) return 0
  if (automaticReminders(data, queuedHere).length === 0) return 0
  const firmId = account.firmId
  running = true
  try {
    return await oneTab(`platinum.automatic-reminders.${firmId}`, async () => {
      const due = automaticReminders(useStore.getState().data, queuedHere)
      const taken = await reminderKeysTaken(
        firmId,
        due.map((r) => r.key),
        `${addDays(todayISO(), -REPEAT_AFTER_DAYS)}T00:00:00Z`,
      )
      const go = due.filter((r) => !taken.has(r.key))
      // One run is one countdown with one Undo, however many reminders it queued.
      await asOneNotice(async () => {
        for (const r of go) {
          queuedHere.add(r.key)
          useStore.getState().sendMessage({ ...r.message, trigger: 'automatic' })
        }
        await useStore.getState().whenSaved()
      })
      // A save that did not land was undone by the store: that reminder may be tried again.
      const held = new Set(useStore.getState().data.outbox.map((m) => m.dedupeKey))
      for (const r of go) if (!held.has(r.key)) queuedHere.delete(r.key)
      return go.length
    })
  } catch {
    return 0
  } finally {
    running = false
  }
}

/** Runs once when the firm's data has loaded, then once an hour while the app is open. Returns how to stop. */
export function watchAutomaticReminders(): () => void {
  // The firm's reworded reminders are kept in its table, so every device reads the same words.
  setReminderEditsBackend(databaseReminderEdits)
  let ranAtLoad = false
  // A reworded reminder is not in the firm's data, so the screens are told to read the queue again when one changes.
  const stopEdits = onReminderEdits(() => useStore.setState((s) => ({ data: { ...s.data } })))
  const atLoad = () => {
    const { account, load } = useStore.getState()
    if (ranAtLoad || account.status !== 'ready' || load !== 'ready') return
    ranAtLoad = true
    // The reworded reminders come back before anything is queued: one being reworded is never sent by the switch.
    void openReminderEdits(account.firmId, undefined, undefined, account.userId).then(() => {
      pruneReminderEdits(reminderHasGone(useStore.getState().data.outbox))
      void runAutomaticReminders()
    })
  }
  const stop = useStore.subscribe(atLoad)
  atLoad()
  // Another device may have reworded one since: read them again when the window comes back, as the firm's data is.
  let last = 0
  const again = () => {
    const { account, load } = useStore.getState()
    if (!ranAtLoad || document.visibilityState !== 'visible' || Date.now() - last < 5_000 || account.status !== 'ready' || load !== 'ready') return
    last = Date.now()
    void openReminderEdits(account.firmId, undefined, undefined, account.userId)
  }
  window.addEventListener('focus', again)
  document.addEventListener('visibilitychange', again)
  const timer = setInterval(() => {
    pruneReminderEdits(reminderHasGone(useStore.getState().data.outbox))
    void runAutomaticReminders()
  }, EVERY_MS)
  return () => {
    stop()
    stopEdits()
    clearInterval(timer)
    window.removeEventListener('focus', again)
    document.removeEventListener('visibilitychange', again)
  }
}

/** True for a reminder that went after it was reworded: that text is finished with. One still in its 10 seconds, or undone, keeps it. */
export const reminderHasGone =
  (outbox: readonly { dedupeKey?: string; status: string; sentAt: string }[]) =>
  (key: string, edit: { at: string }): boolean =>
    outbox.some((m) => m.dedupeKey === key && m.status !== 'queued' && m.status !== 'cancelled' && m.sentAt >= edit.at)
