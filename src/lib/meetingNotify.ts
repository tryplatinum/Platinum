// "Also notify" in the Schedule, Reschedule and Cancel dialogs: who can be told,
// what each is sent, and the order of things once the counselor presses.
//
// Pressing Schedule (or Save, or Cancel this meeting) with people ticked is the
// approval of those messages. Nothing is sent to anyone who was not ticked.
// Each message goes through the store's sendMessage, so it is queued by
// queue_message, held 10 seconds with one Undo for the press, and approved by
// the counselor in Activity, like every other message.
//
// The order on a press:
//   1. The meeting is saved as always (and its calendar event follows). A save
//      that fails queues nothing.
//   2. A link provider that makes the link itself (Google Meet) may need a
//      moment: with someone ticked and no link yet, the notices wait up to
//      8 seconds for it, and less when Google has already answered without
//      one. Otherwise nothing waits.
//   3. The text is written with the link, or with no link line.
//   4. A notice still inside its hold for the same meeting and person is undone
//      first, then one message per ticked person is queued, as one press.

import { noticeText, timeZoneName, type NoticeKind } from '../../shared/meetingNotice'
import { attempt, useStore } from '../store/store'
import type { Channel, ID, Language, Meeting, OutboxMessage, Student } from '../types'
import { fullName } from './derive'
import { deliveryReason } from './delivery'
import { studentLanguage, zhGiven } from './language'
import { isZoomJoinUrl } from '../../shared/zoom'
import { notify, nextPressLink } from './notify'

/** How long notices wait for a link a provider is still making. */
export const LINK_WAIT_MS = 8000

/** One person who could be told: the student, or one of their parents. */
export interface NoticeRow {
  /** 'student', or 'parent:<id>'. One message per key per press. */
  key: string
  toKind: 'student' | 'parent'
  parentId?: ID
  name: string
  channel: Channel
  language: Language
  /** Why Platinum cannot send to them; the row is shown and cannot be ticked. */
  reason?: string
  /** Ticked when the dialog opens. */
  ticked: boolean
}

/**
 * Who a notice about this student's meeting can go to. The student is ticked
 * at first for a new or moved meeting; parents never are; for a cancellation
 * nobody is. Someone Platinum cannot send to is never ticked.
 */
export function noticeRows(student: Student, kind: NoticeKind): NoticeRow[] {
  const channel = student.preferredChannel ?? 'text'
  const studentReason = deliveryReason(channel, student)
  const rows: NoticeRow[] = [{ key: 'student', toKind: 'student', name: fullName(student), channel, language: studentLanguage(student), reason: studentReason, ticked: kind !== 'cancelled' && !studentReason }]
  for (const p of student.parents) {
    rows.push({ key: `parent:${p.id}`, toKind: 'parent', parentId: p.id, name: p.name, channel: p.channel, language: p.language, reason: deliveryReason(p.channel, p), ticked: false })
  }
  return rows
}

/** Whether a reschedule changes what a notice would say: the day, the time or the length. */
export const timeChanged = (before: Pick<Meeting, 'date' | 'time' | 'durationMin'>, after: Pick<Meeting, 'date' | 'time' | 'durationMin'>): boolean =>
  before.date !== after.date || before.time !== after.time || before.durationMin !== after.durationMin

export interface NoticeContext {
  kind: NoticeKind
  counselorName: string
  /** The firm's time zone, as stored ("America/Los_Angeles"). */
  zone: string | undefined
  /** The meeting will be recorded: the notice says so in one line. */
  recorded?: boolean
}

/** The exact text one person is sent, in their language. `linkPending` is for the dialog's preview only. */
export function noticeBody(row: Pick<NoticeRow, 'toKind' | 'language'>, student: Student, meeting: Pick<Meeting, 'date' | 'time' | 'durationMin' | 'videoLink'>, context: NoticeContext, linkPending: boolean | 'zoom' = false): string {
  const language = row.language
  return noticeText({
    kind: context.kind,
    recipient: row.toKind,
    language,
    counselorName: context.counselorName,
    studentFirstName: language === 'en' ? student.firstName : zhGiven(student),
    date: meeting.date,
    time: meeting.time,
    timeZoneName: timeZoneName(context.zone, language),
    durationMinutes: meeting.durationMin,
    link: meeting.videoLink,
    linkPending: meeting.videoLink ? false : linkPending,
    recorded: context.recorded,
  })
}

/** The rows a press acts on: ticked, sendable, and each person once. */
export function chosenRows(rows: readonly NoticeRow[], ticked: ReadonlySet<string>): NoticeRow[] {
  const seen = new Set<string>()
  return rows.filter((r) => ticked.has(r.key) && !r.reason && !seen.has(r.key) && Boolean(seen.add(r.key)))
}

export interface Clock {
  now: () => number
  sleep: (ms: number) => Promise<void>
}

const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) }

/** Waits up to `limitMs` for `read` to give a link, looking every `everyMs`, and no longer once `coming` says none will. Undefined when none came. */
export async function waitForLink(read: () => string | undefined, limitMs = LINK_WAIT_MS, clock: Clock = realClock, everyMs = 250, coming: () => boolean = () => true): Promise<string | undefined> {
  const until = clock.now() + limitMs
  for (;;) {
    const link = read()
    if (link) return link
    if (clock.now() >= until || !coming()) return read()
    await clock.sleep(Math.min(everyMs, Math.max(0, until - clock.now())))
  }
}

/** A notice for the same meeting and person still inside its 10 seconds: undone before its replacement is queued. */
export function heldNotices(outbox: readonly OutboxMessage[], meetingId: ID, row: Pick<NoticeRow, 'toKind' | 'parentId'>, now = Date.now()): OutboxMessage[] {
  return outbox.filter(
    (m) => m.kind === 'meeting_notice' && m.meetingId === meetingId && m.status === 'queued' && Date.parse(m.sendAfter) > now && m.toKind === row.toKind && (row.toKind === 'student' || m.parentId === row.parentId),
  )
}

export interface NotifyPress {
  meetingId: ID
  kind: NoticeKind
  rows: readonly NoticeRow[]
  ticked: ReadonlySet<string>
  zone: string | undefined
  /** A provider that adds the meeting's link by itself is on (Google Meet). Pasting a link is not one. */
  providerActive: boolean
  /** Recording will start by itself for this meeting: the notice says so. */
  recorded?: boolean
  /** False once the provider has answered without a link (meetLinkComing in src/lib/calendarSync.ts), so the notices stop waiting. */
  linkComing?: () => boolean
  clock?: Clock
  limitMs?: number
}

export type NotifyResult = { ok: true; queued: ID[]; link?: 'with' | 'zoom' | 'without' } | { ok: false; reason: string }

/**
 * Steps 2 to 4 above, for a meeting that is already saved. Resolves once the
 * messages are queued (or could not be). Nothing ticked queues nothing.
 */
export async function notifyMeeting(press: NotifyPress): Promise<NotifyResult> {
  const chosen = chosenRows(press.rows, press.ticked)
  if (chosen.length === 0) return { ok: true, queued: [] }
  const store = useStore.getState
  const meetingNow = () => store().data.meetings.find((m) => m.id === press.meetingId)
  const first = meetingNow()
  if (!first) return { ok: false, reason: 'The meeting is no longer there.' }

  let link: 'with' | 'zoom' | 'without' | undefined
  if (press.kind !== 'cancelled' && !first.videoLink && press.providerActive) {
    const got = await waitForLink(() => meetingNow()?.videoLink, press.limitMs ?? LINK_WAIT_MS, press.clock ?? realClock, 250, press.linkComing)
    link = got ? (isZoomJoinUrl(got) ? 'zoom' : 'with') : 'without'
  }
  const meeting = meetingNow() ?? first
  const student = store().data.students.find((s) => s.id === meeting.studentId)
  if (!student) return { ok: false, reason: 'The student is no longer there.' }
  const context: NoticeContext = { kind: press.kind, counselorName: store().data.firm.counselorName, zone: press.zone, recorded: press.recorded }

  // Never two notices about one meeting to one person inside the same 10 seconds: the earlier one is undone.
  for (const row of chosen) {
    for (const old of heldNotices(store().data.outbox, meeting.id, row)) {
      try {
        await store().cancelQueued(old.id)
      } catch {
        // Its hold ended while this ran: it has gone, and the new one follows it.
      }
    }
  }

  if (link) nextPressLink(link)
  const ids: ID[] = []
  const saved = await attempt(() =>
    store().together(() => {
      for (const row of chosen) {
        ids.push(
          store().sendMessage({
            studentId: student.id,
            toKind: row.toKind,
            toName: row.name,
            parentId: row.parentId,
            channel: row.channel,
            language: row.language,
            kind: 'meeting_notice',
            body: noticeBody(row, student, meeting, context),
            trigger: 'approved',
            meetingId: meeting.id,
          }),
        )
      }
    }),
  )
  if (!saved.ok) {
    nextPressLink(undefined)
    return { ok: false, reason: saved.reason }
  }
  return { ok: true, queued: ids, link }
}

/**
 * Cancels a meeting, telling those ticked. Their notices are queued while the
 * meeting still exists (queue_message needs it), then the meeting is deleted.
 * Any earlier notice about it still inside its 10 seconds is undone first: it
 * would announce a meeting that is gone. If the meeting cannot be deleted, the
 * cancellation notices are undone too, so nothing says it was cancelled.
 */
export async function cancelAndNotify(meeting: Meeting, press: Omit<NotifyPress, 'meetingId' | 'kind'>, remove: () => void): Promise<{ ok: true } | { ok: false; reason: string }> {
  const store = useStore.getState
  for (const old of store().data.outbox.filter((m) => m.kind === 'meeting_notice' && m.meetingId === meeting.id && m.status === 'queued' && Date.parse(m.sendAfter) > Date.now())) {
    try {
      await store().cancelQueued(old.id)
    } catch {
      // Already on its way: nothing more to do here.
    }
  }
  const told = await notifyMeeting({ ...press, meetingId: meeting.id, kind: 'cancelled' })
  if (!told.ok) return { ok: false, reason: `Nothing was cancelled, because the notices could not be queued. ${told.reason}` }
  const removed = await attempt(remove)
  // The store also refuses, with its own sentence, while a recap or an update from this meeting is still on its way.
  const gone = !store().data.meetings.some((m) => m.id === meeting.id)
  if (removed.ok && gone) return { ok: true }
  for (const id of told.queued) {
    try {
      await store().cancelQueued(id)
    } catch {
      // Not queued after all.
    }
  }
  return { ok: false, reason: removed.ok ? 'The meeting was not cancelled, and nobody was told.' : `The meeting was not cancelled, and nobody was told. ${removed.reason}` }
}

/** After the dialog has closed: says so when the meeting was saved and its notices were not. */
export async function notifyAfterSave(press: NotifyPress): Promise<NotifyResult> {
  const result = await notifyMeeting(press)
  if (!result.ok) notify(`The meeting is saved. The notices were not sent: ${result.reason}`, { alert: true })
  return result
}
