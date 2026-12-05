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

// ── The countdown ───────────────────────────────────────────────────────────

/** A message the database has just queued. `byHand`: Platinum cannot send on its channel, so it was approved to copy. */
export interface Queued {
  id: string
  sendAfter: string
  byHand?: boolean
}

/** One countdown: the first message, the others it covers, and when the last of them goes. Its Undo cancels them all. */
export interface Countdown {
  messageId: string
  sendAfter: string
  also?: string[]
}

/**
 * The countdowns for the messages one press queued. The ones Platinum sends
 * itself are one notification with one Undo, however many there are. One to be
 * sent by hand has its own: it is not "sending".
 */
export function countdowns(queued: readonly Queued[]): Countdown[] {
  const going = queued.filter((q) => !q.byHand)
  const out: Countdown[] = []
  if (going.length > 0) {
    const last = going.reduce((a, b) => (a.sendAfter > b.sendAfter ? a : b))
    out.push({ messageId: going[0].id, sendAfter: last.sendAfter, ...(going.length > 1 ? { also: going.slice(1).map((q) => q.id) } : {}) })
  }
  for (const q of queued) if (q.byHand) out.push({ messageId: q.id, sendAfter: q.sendAfter })
  return out
}

/** What is said once a press's Undo has given its messages back, when the same press also approved things that stay approved. */
export function undoneLine(kept: boolean): string | undefined {
  return kept ? 'Back as drafts. The rest stays approved.' : undefined
}

/**
 * What a countdown says. `left` is how many of its messages have not been undone.
 * `automatic` names who the reminders go to, since no press of the counselor's queued
 * them and the line is the only sign of what is going: "Sending to Nora in 9s".
 */
export function countdownLine(left: number, seconds: number, automatic?: readonly string[], link?: 'with' | 'zoom' | 'without'): string {
  const line = countdownWords(left, seconds, automatic)
  // Meeting notices that waited for the meeting's video link say whether they go with it.
  if (link === 'with') return `${line}, with the Meet link`
  if (link === 'zoom') return `${line}, with the Zoom link`
  if (link === 'without') return `${line}, without a link`
  return line
}

function countdownWords(left: number, seconds: number, automatic?: readonly string[]): string {
  const s = Math.max(0, seconds)
  const names = automatic?.map((n) => n.trim().split(/\s+/)[0]).filter(Boolean) ?? []
  if (automatic && names.length > 0) {
    const when = s > 0 ? `in ${s}s` : 'now'
    if (names.length === 1) return `Sending to ${names[0]} ${when}`
    const to = names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} others`
    return `Reminders to ${to}, sending ${when}`
  }
  if (left > 1) return s > 0 ? `${left} messages, sending in ${s}s` : `${left} messages, sending now`
  return s > 0 ? `Sending in ${s}s` : 'Sending now'
}

// ── A draft is ready ────────────────────────────────────────────────────────

/** A line worth showing, with the one thing it offers. */
export interface Line {
  message: string
  action: { label: 'Review' | 'View' | 'See why'; to: string }
  alert?: boolean
  ms?: number
}

interface Place {
  pathname: string
  search: string
}

const param = (where: Place, name: string) => new URLSearchParams(where.search).get(name)
const onInbox = (where: Place) => where.pathname === '/app' || where.pathname === '/app/'

/**
 * True when this student's meetings are the page on screen: Meetings with them
 * chosen (or with nobody named, where the page chooses for itself), or their own page.
 */
export const seesReview = (where: Place, studentId: string) => (where.pathname === '/app/meetings' && (param(where, 'student') ?? studentId) === studentId && param(where, 'tab') !== 'calendar') || where.pathname === `/app/students/${studentId}`

/**
 * A meeting's drafts have been written (or could not be). Nothing when the
 * counselor is waiting for them in Log meeting, which opens the review itself,
 * or is already on that review.
 */
export function draftsReadyLine({ ok, firstName, studentId, where, waiting }: { ok: boolean; firstName: string; studentId: string; where: Place; waiting: boolean }): Line | null {
  if (waiting || seesReview(where, studentId)) return null
  const to = `/app/meetings?student=${studentId}`
  return ok ? { message: `Drafts for ${firstName} are ready`, action: { label: 'Review', to } } : { message: `Drafts for ${firstName} could not be written`, action: { label: 'See why', to } }
}

/**
 * The assistant made one or more drafts. Nothing when its panel is open on the
 * thread they arrived in: the cards are there to read.
 */
export function assistantDraftLine({ drafts, panelShowsThem }: { drafts: readonly { about: string; studentId: string }[]; panelShowsThem: boolean }): Line | null {
  if (drafts.length === 0 || panelShowsThem) return null
  const first = drafts[0]
  const same = drafts.every((d) => d.studentId === first.studentId)
  return { message: drafts.length === 1 ? `Draft for ${first.about} is ready` : `${drafts.length} drafts are ready`, action: { label: 'Review', to: same ? `/app?student=${first.studentId}` : '/app' } }
}

/**
 * Reminders that became due as drafts since this device last said so: one line
 * a load. `told` is what was announced before on this device for this firm
 * (null on the first load there, which says nothing: the Inbox count is on the
 * page). Nothing on the Inbox itself. Either way everything due now counts as told.
 */
export function remindersLine({ due, told, where }: { due: readonly string[]; told: readonly string[] | null; where: Place }): { line: Line | null; told: string[] } {
  const fresh = told === null ? [] : due.filter((key) => !told.includes(key))
  const line: Line | null = fresh.length === 0 || onInbox(where) ? null : { message: fresh.length === 1 ? '1 reminder to review' : `${fresh.length} reminders to review`, action: { label: 'Review', to: '/app?tab=send' } }
  return { line, told: [...due] }
}

/**
 * Replies that arrived while the app was open. `before` is the ids already
 * here (null until the firm has loaded: what is there at load is not news).
 * Nothing for a reply the counselor is looking at: its conversation is open.
 */
export function replyLine({ before, now, where, openConversation }: { before: readonly string[] | null; now: readonly { id: string; fromName?: string; fromAddress: string; seenAt?: string; conversation?: string }[]; where: Place; openConversation?: string }): Line | null {
  if (before === null) return null
  const fresh = now.filter((r) => !before.includes(r.id) && !r.seenAt && !(where.pathname === '/app/messages' && r.conversation !== undefined && r.conversation === openConversation))
  if (fresh.length === 0) return null
  if (fresh.length === 1) return { message: `${fresh[0].fromName?.trim() || fresh[0].fromAddress} replied`, action: { label: 'View', to: `/app/messages?message=reply-${fresh[0].id}` } }
  return { message: `${fresh.length} replies`, action: { label: 'View', to: '/app?tab=replies' } }
}

// ── A message has gone ──────────────────────────────────────────────────────

/** What this file needs of an outbox row. */
export interface SentRow {
  id: string
  status: 'queued' | 'cancelled' | 'sending' | 'sent' | 'failed'
  toName: string
  /** `automatic`: queued by "Send reminders automatically", not by a press. */
  trigger?: 'automatic' | 'approved'
  /** Where a text handed to the counselor's phone stands. */
  detail?: string
  /** False on a channel Platinum does not send on (WeChat, LINE): that message is copied by hand and is never "sent". */
  delivers: boolean
}

/** How a message this tab queued has ended, once it has. A text still waiting for the phone has not. */
function outcome(row: SentRow): 'sent' | 'not_sent' | 'not_confirmed' | 'undone' | undefined {
  if (row.status === 'cancelled') return 'undone'
  if (!row.delivers) return row.status === 'queued' ? undefined : 'undone'
  if (row.status === 'sent') return 'sent'
  if (row.status === 'failed') return 'not_sent'
  if (row.status === 'sending' && row.detail === 'phone_unknown') return 'not_confirmed'
  return undefined
}

/**
 * What to say when the outbox has been read again after a send. Only for
 * messages this tab queued (`mine`): not what was already there at load, and
 * not what a teammate queued. `settled` are the ones now finished with, said
 * or not, so they are never said twice.
 *
 * Sent: one passing line, with View. Several at once are one line. Not sent,
 * or not confirmed by the phone: one line in the alert colour that stays.
 * Undone, or copied to send by hand: nothing.
 */
export function sentLines(after: readonly SentRow[], mine: ReadonlySet<string>): { lines: Line[]; settled: string[] } {
  const done = after.filter((row) => mine.has(row.id)).map((row) => ({ row, how: outcome(row) })).filter((x) => x.how !== undefined)
  const sent = done.filter((x) => x.how === 'sent').map((x) => x.row)
  const lost = done.filter((x) => x.how === 'not_sent' || x.how === 'not_confirmed')
  const lines: Line[] = []
  const view = (row: SentRow) => `/app/messages?message=${row.id}`
  if (sent.length === 1) {
    const auto = sent[0].trigger === 'automatic'
    lines.push({ message: auto ? `Reminder sent to ${sent[0].toName} automatically` : `Sent to ${sent[0].toName}`, action: { label: 'View', to: view(sent[0]) }, ms: 4000 })
  } else if (sent.length > 1) {
    const auto = sent.every((row) => row.trigger === 'automatic')
    lines.push({ message: auto ? `${sent.length} reminders sent automatically` : `${sent.length} messages sent`, action: { label: 'View', to: '/app/messages' }, ms: 4000 })
  }
  if (lost.length === 1) {
    const { row, how } = lost[0]
    lines.push({ message: how === 'not_confirmed' ? `Not confirmed to ${row.toName}` : `Not sent to ${row.toName}`, action: { label: 'See why', to: view(row) }, alert: true })
  } else if (lost.length > 1) {
    lines.push({ message: `${lost.length} messages not sent`, action: { label: 'See why', to: '/app/messages?tab=attention' }, alert: true })
  }
  return { lines, settled: done.map((x) => x.row.id) }
}
