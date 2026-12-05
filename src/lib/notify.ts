import { onDeviceCleared } from './deviceData'
import { countdowns, type Queued } from './notices'

// Lets code outside React (the store, the session) show a toast. ToastProvider
// in components/ui.tsx listens; screens keep using useToast().

/** The one thing a notification offers: a page to open, or something to do. It is drawn as a text link. */
export interface NoticeAction {
  label: 'Undo' | 'Review' | 'View' | 'See why' | 'Try again' | 'Reload' | 'Open it' | 'Prepare briefs'
  to?: string
  run?: () => void
}

export interface NoticeOptions {
  action?: NoticeAction
  /** Stays until it is pressed or closed, in the alert colour: a message that was not sent. */
  alert?: boolean
  /** How long it shows, when not the usual five seconds. */
  ms?: number
}

export type Notice =
  | ({ kind: 'text'; message: string } & NoticeOptions)
  | { kind: 'queue'; messageId: string; sendAfter: string; /** The other messages queued by the same press. One notice and one Undo cover them all. */ also?: string[]; /** The press also approved things that send nothing; they stay approved after Undo, and the Undo says so. */ kept?: true; /** Meeting notices that waited for the meeting's video link: whether they go with it. */ link?: 'with' | 'zoom' | 'without' }
  | { kind: 'skip_undo'; skipId: string; message: string }
  | { kind: 'retry'; message: string; retry: () => void }
  | { kind: 'undo'; message: string; undo: () => void }

type Listener = (notice: Notice) => void

const listeners = new Set<Listener>()
/** Said before the page was listening (the firm can be ready before the notifications are): shown as soon as it is. */
let early: { notice: Notice; at: number }[] = []
/** How many of the listeners draw notifications on the page. */
let pages = 0

function emit(notice: Notice): void {
  // Only a plain line is worth keeping for a moment. A countdown is the page's own business once it is there.
  if (pages === 0 && notice.kind === 'text') early.push({ notice, at: Date.now() })
  listeners.forEach((listener) => listener(notice))
}

export function notify(message: string, options?: NoticeOptions): void {
  emit({ kind: 'text', message, ...options })
}

/** The messages this tab has queued and not yet said the end of ("Sent to …", services/sentNotices.ts). */
const queuedHere = new Set<string>()
export const queuedInThisTab = (): ReadonlySet<string> => queuedHere
export function settleQueued(ids: readonly string[]): void {
  for (const id of ids) queuedHere.delete(id)
}

/** Set by a press that approves messages together with things that send nothing (a meeting's one Approve). */
let keptByNextPress = false

/**
 * The next countdown is for a press that also approved notes, tasks or profile
 * changes. Undo gives back only the messages, so its countdown says the rest
 * stays approved. Called just before the press, only when it queues a message.
 */
export function nextPressKeepsTheRest(): void {
  keptByNextPress = true
}

/** Set by a press of meeting notices that waited for the meeting's video link. */
let linkByNextPress: 'with' | 'zoom' | 'without' | undefined

/** The next countdown is for meeting notices that waited for the video link: it says whether they go with it. Undefined forgets it. */
export function nextPressLink(link: 'with' | 'zoom' | 'without' | undefined): void {
  linkByNextPress = link
}

/** Messages queued while `asOneNotice` is running, kept back to be told as one. */
let collecting: Queued[] | undefined

/** The countdown for the messages one save queued: one notification for those Platinum sends, with one Undo for all. */
export function notifyQueued(queued: readonly Queued[]): void {
  for (const q of queued) queuedHere.add(q.id)
  if (collecting) {
    collecting.push(...queued)
    return
  }
  const kept = keptByNextPress
  keptByNextPress = false
  const link = linkByNextPress
  linkByNextPress = undefined
  // Only the countdown of the messages Platinum sends: one copied by hand has no Undo of the press.
  countdowns(queued).forEach((c, i) => {
    const first = i === 0 && !queued.find((q) => q.id === c.messageId)?.byHand
    emit({ kind: 'queue', ...c, ...(kept && first ? { kept: true as const } : {}), ...(link && first ? { link } : {}) })
  })
}

/**
 * Runs `work`, which approves several things in several saves (the Inbox's
 * "Approve all", the reminders sent automatically at load), and tells every
 * message it queued as one countdown with one Undo. `work` resolves once its
 * saves have landed.
 */
export async function asOneNotice<T>(work: () => Promise<T>): Promise<T> {
  if (collecting) return work()
  collecting = []
  try {
    return await work()
  } finally {
    const got = collecting
    collecting = undefined
    notifyQueued(got)
  }
}

/** Toast with an Undo skip link after a reminder is skipped. */
export function notifySkipUndo(skipId: string, message: string): void {
  emit({ kind: 'skip_undo', skipId, message })
}

/** A save that failed: what did not happen, with "Try again". It stays until it is pressed or closed. */
export function notifyRetry(message: string, retry: () => void): void {
  emit({ kind: 'retry', message, retry })
}

/** Something was removed and can be put back: what went, with "Undo" for ten seconds. */
export function notifyUndo(message: string, undo: () => void): void {
  emit({ kind: 'undo', message, undo })
}

/** Asked to take down what is showing (someone signed out). A countdown stays: it ends by itself. */
const clearers = new Set<() => void>()
export function onClearNotices(clear: () => void): () => void {
  clearers.add(clear)
  return () => clearers.delete(clear)
}

/** Every notification about the person who was signed in goes: those waiting to be shown, those showing, and what this tab queued. */
export function clearNotices(): void {
  early = []
  queuedHere.clear()
  clearers.forEach((clear) => clear())
}

// Signing out, or someone else signing in (lib/deviceData.ts).
onDeviceCleared(clearNotices)

export function onNotify(listener: Listener, /** This listener draws them on the page (ToastProvider). */ page = false): () => void {
  listeners.add(listener)
  if (page) {
    pages++
    const waiting = early
    early = []
    waiting.filter((w) => Date.now() - w.at < 5000).forEach((w) => listener(w.notice))
  }
  return () => {
    listeners.delete(listener)
    if (page) pages--
  }
}
