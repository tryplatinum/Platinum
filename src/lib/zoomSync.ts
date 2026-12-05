// Keeping a meeting and the counselor's own Zoom meeting in step, from the browser.
// The server does the talking (api/zoom). This runs after the meeting is saved,
// the same way a Meet link is kept (src/lib/calendarSync.ts).
//
// A meeting never waits on Zoom. If Zoom refuses or cannot be reached the
// meeting stays saved and simply has no link. A reschedule updates the same
// Zoom meeting and never makes a second one. A cancel deletes it.

import type { ZoomMeetingAnswer } from '../../shared/zoom'
import { isZoomJoinUrl } from '../../shared/zoom'
import { validateVideoLink, firmMeets } from '../../shared/meetingLinks'
import { firmVideoNow } from '../services/firmVideo'
import { callZoom, loadZoomStatus, zoomStatusNow } from '../services/zoom'
import { forgetZoomLink } from './meetings'
import { attempt, useStore } from '../store/store'
import type { ID, Meeting } from '../types'
import { oneAtATime } from './oneAtATime'

/** Meetings whose Zoom link has stopped coming. A notice waiting for it stops waiting. */
const settled = new Set<ID>()
/** False once no Zoom link will come for this meeting from the request now under way. */
export const zoomLinkComing = (meetingId: ID) => !settled.has(meetingId)

async function zoomOn(): Promise<boolean> {
  if (!zoomStatusNow()) await loadZoomStatus()
  const status = zoomStatusNow()
  return Boolean(status?.zoomLinks && status.connected && !status.reconnect)
}

async function firmOnZoom(): Promise<boolean> {
  const account = useStore.getState().account
  if (account.status !== 'ready') return false
  const firm = await firmVideoNow(account.firmId)
  return firm !== 'missing' && firmMeets(firm) === 'zoom'
}

/** The latest ask for each meeting. A second press while the first is running is the same piece of work. */
const asked = new Map<ID, { create?: boolean }>()

const put = oneAtATime(async (meetingId: ID): Promise<void> => {
  const options = asked.get(meetingId)
  asked.delete(meetingId)
  try {
    const meeting = () => useStore.getState().data.meetings.find((m) => m.id === meetingId)
    if (!(await zoomOn())) return
    await useStore.getState().whenSaved()
    const current = meeting()
    if (!current) return
    const hasZoom = current.videoProvider === 'zoom' && Boolean(current.videoExternalId)
    const create = options?.create === true && !current.videoLink && (await firmOnZoom())
    if (!hasZoom && !create) return
    const answer = await callZoom<ZoomMeetingAnswer>('meeting_put', { meetingId, ...(create ? { create: true } : {}) })
    await take(meetingId, answer)
  } catch {
    // The meeting is already saved.
  } finally {
    settled.add(meetingId)
  }
})

/** Creates a Zoom meeting when this firm meets on Zoom and this counselor is connected. Never rejects. */
export function syncZoomMeeting(meetingId: ID, options: { create?: boolean } = {}): Promise<void> {
  settled.delete(meetingId)
  asked.set(meetingId, options)
  return put(meetingId).finally(() => undefined)
}

async function take(meetingId: ID, answer: ZoomMeetingAnswer): Promise<void> {
  if (answer.reason === 'gone') {
    await attempt(() => forgetZoomLink(meetingId))
    return
  }
  const meeting = useStore.getState().data.meetings.find((m) => m.id === meetingId)
  const checked = answer.status === 'made' && answer.link ? validateVideoLink(answer.link) : undefined
  const externalId = answer.meetingId
  if (answer.status === 'made' && externalId && meeting && !meeting.videoLink && checked?.ok && isZoomJoinUrl(checked.link)) {
    await attempt(() => useStore.getState().setMeetingCalendar(meetingId, { videoLink: checked.link, videoProvider: 'zoom', videoExternalId: externalId }))
  }
}

/** "Create Zoom link" on a card. Asks even when the firm does not meet on Zoom. Never rejects. */
export async function createZoomLink(meetingId: ID): Promise<ZoomMeetingAnswer> {
  const failed: ZoomMeetingAnswer = { status: 'failed', reason: 'refused' }
  settled.delete(meetingId)
  try {
    if (!(await zoomOn())) return failed
    await useStore.getState().whenSaved()
    const answer = await callZoom<ZoomMeetingAnswer>('meeting_put', { meetingId, create: true })
    await take(meetingId, answer)
    return answer
  } catch {
    return failed
  } finally {
    settled.add(meetingId)
  }
}

/** Deletes the Zoom meeting Platinum made. A missing one is already gone. */
export async function removeZoomMeeting(meeting: Pick<Meeting, 'id' | 'videoProvider' | 'videoExternalId'>): Promise<void> {
  if (meeting.videoProvider !== 'zoom' || !meeting.videoExternalId) return
  if (!(await zoomOn())) return
  try {
    await callZoom<ZoomMeetingAnswer>('meeting_remove', { meetingId: meeting.id })
  } catch {
    // The meeting here is already going, or the link is already cleared.
  }
}
