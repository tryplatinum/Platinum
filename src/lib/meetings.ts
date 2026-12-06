// The one way a meeting is made, changed or removed from a screen.
//
// Each of these does the store's change and then keeps the counselor's Google
// Calendar in step (src/lib/calendarSync.ts), so no path can do one without the
// other: the Schedule form, a Google event linked to a student, a meeting the
// assistant proposed and the counselor approved, and anything added later.
// Screens call these and never the store's addMeeting, updateMeeting or
// deleteMeeting (scripts/test-assistant.ts checks that).
//
// The calendar is optional. With it off, or Google unreachable, the meeting is
// saved all the same; calendarSync marks it and the screen offers Retry.

import { provideScheduleMeeting, useStore, type NewMeeting } from '../store/store'
import type { ID, Meeting } from '../types'
import { validateVideoLink } from '../../shared/meetingLinks'
import { chooseMeet, meetLinkComing, removeMeetingFromCalendar, syncMeetingToCalendar } from './calendarSync'
import { removeZoomMeeting, syncZoomMeeting } from './zoomSync'
import { cancelAndNotify, notifyAfterSave, type NotifyPress } from './meetingNotify'

/** What about a meeting is on the calendar. An agenda is not, and neither is its video link. */
const ON_THE_CALENDAR = ['title', 'date', 'time', 'durationMin', 'location'] as const

/** A video link is kept only as validateVideoLink returns it. Anything else is refused with its sentence, before the store changes. */
function checkedLink<T extends { videoLink?: string }>(fields: T): T {
  if (fields.videoLink === undefined) return fields
  const checked = validateVideoLink(fields.videoLink)
  if (!checked.ok) throw new Error(checked.reason)
  return { ...fields, videoLink: checked.link }
}

/**
 * Makes a meeting and puts it on the calendar. `calendar: false` is for a
 * meeting that is not an appointment to keep: one logged after it was held.
 * A meeting made from a Google event already has its event and is not sent back.
 * `meet`: the Schedule dialog's choice, a Google Meet (true) or none (false);
 * left out, the firm's default decides (server/google/calendar.ts).
 */
export function scheduleMeeting(meeting: NewMeeting, options: { calendar?: boolean; meet?: boolean } = {}): ID {
  // The meeting is the signed-in counselor's: their browser alone records it by itself, and their Zoom alone is asked for its recording.
  const account = useStore.getState().account
  const counselorId = account.status === 'ready' ? account.userId : undefined
  const id = useStore.getState().addMeeting(checkedLink({ ...meeting, counselorId }))
  if (options.calendar !== false && !meeting.googleEventId) {
    if (options.meet !== undefined) chooseMeet(id, options.meet)
    void syncMeetingToCalendar(id)
    // A Google Meet the counselor chose is the link. Otherwise, when the firm meets on Zoom, one is made.
    void syncZoomMeeting(id, { create: options.meet !== true })
  }
  return id
}

// The store approves an assistant's meeting through this, and cannot import this file itself.
provideScheduleMeeting(scheduleMeeting)

/** The Zoom meeting is already gone. Take its link off this meeting without asking Zoom again. */
export function forgetZoomLink(id: ID): void {
  useStore.getState().updateMeeting(id, { videoLink: undefined, videoProvider: undefined, videoExternalId: undefined })
}

/** Changes a meeting. When the change names its title, time, length or place, its calendar event follows. An agenda or a video link alone does not. */
export function changeMeeting(id: ID, patch: Partial<Pick<Meeting, 'title' | 'date' | 'time' | 'durationMin' | 'location' | 'agenda' | 'videoLink' | 'videoProvider' | 'videoExternalId'>>): void | Promise<void> {
  const before = useStore.getState().data.meetings.find((m) => m.id === id)
  const clearingZoom = Boolean(before?.videoProvider === 'zoom' && before.videoExternalId && 'videoLink' in patch && !patch.videoLink)
  const apply = () => {
    useStore.getState().updateMeeting(id, checkedLink(patch))
    if (before && before.status === 'scheduled' && ON_THE_CALENDAR.some((key) => key in patch)) void syncMeetingToCalendar(id)
    if (!clearingZoom && before?.videoProvider === 'zoom' && before.videoExternalId && (['title', 'date', 'time', 'durationMin'] as const).some((key) => key in patch)) void syncZoomMeeting(id)
  }
  // Delete the Zoom meeting while the row still says it is ours, then take the link off.
  if (clearingZoom && before) return removeZoomMeeting(before).finally(apply)
  apply()
}

/**
 * After scheduleMeeting or changeMeeting has saved: the notices the counselor
 * ticked in the same dialog, queued as one press (src/lib/meetingNotify.ts).
 * Nothing ticked sends nothing. A wait for a Meet link ends as soon as the
 * calendar request that would bring it has answered without one.
 */
export function notifyAboutMeeting(press: NotifyPress): void {
  void notifyAfterSave({ linkComing: () => meetLinkComing(press.meetingId), ...press })
}

/** Cancels a meeting from its dialog, telling those ticked, and removes its event. */
export function cancelMeeting(meeting: Meeting, press: Omit<NotifyPress, 'meetingId' | 'kind'>) {
  return cancelAndNotify(meeting, press, () => removeMeeting(meeting))
}

/**
 * Removes a meeting, and the event Platinum made for it. `calendar: false` is
 * for a meeting whose event is already gone from Google.
 */
export function removeMeeting(meeting: Pick<Meeting, 'id' | 'googleEventId'> & Partial<Pick<Meeting, 'videoProvider' | 'videoExternalId'>>, options: { calendar?: boolean } = {}): void | Promise<void> {
  const drop = () => {
    useStore.getState().deleteMeeting(meeting.id)
    // The store refuses while a message about the meeting is still on its way, and says so. Its event stays too.
    if (useStore.getState().data.meetings.some((m) => m.id === meeting.id)) return
    if (options.calendar !== false) void removeMeetingFromCalendar(meeting)
  }
  // Delete the Zoom meeting while the row still says Platinum made it, then remove the meeting here.
  if (meeting.videoProvider === 'zoom' && meeting.videoExternalId) return removeZoomMeeting(meeting).finally(drop)
  drop()
}
