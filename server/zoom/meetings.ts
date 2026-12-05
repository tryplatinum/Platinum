// A counselor's own Zoom meetings: create, update and delete. Nothing here
// emails anyone. The only things kept are the participant join URL and the
// meeting id. The host's start URL is never stored, returned or logged.
//
// A failure does not throw to the route: the meeting in Platinum is already
// saved, and it simply has no link. 401 refreshes the access token once; a
// second 401 marks the connection reconnect.

import type { Caller } from '../supabase.js'
import { isZoomJoinUrl, type ZoomMeetingAnswer } from '../../shared/zoom.js'
import { ZoomError, accessTokenFor, forgetAccessTokens, markReconnect, type Who } from './connection.js'
import { zoom } from './config.js'
import type { MeetingLinkProvider, MeetingLinkRequest } from '../meetingLinks/types.js'

type SignedIn = Extract<Caller, { ok: true }>

const API = 'https://api.zoom.us/v2'

/** Delete query that asks Zoom to email nobody: not the host, and not registrants. */
export const QUIET_DELETE = 'schedule_for_reminder=false&cancel_meeting_reminder=false'

/**
 * What we send to create or update. The topic is the counselor's title only.
 * No registrants, invitees, alternative hosts, or an email setting. Waiting
 * room on, join before host off, registration off (approval_type 2).
 */
export function meetingBody(meeting: MeetingLinkRequest): Record<string, unknown> {
  return {
    topic: meeting.title.trim().slice(0, 200) || 'Meeting',
    type: 2,
    start_time: `${meeting.date}T${meeting.time}:00`,
    duration: meeting.durationMin,
    timezone: meeting.timeZone,
    agenda: '',
    settings: { waiting_room: true, join_before_host: false, approval_type: 2 },
  }
}

/** A Zoom meeting id is digits only, so it cannot change the request path. */
function zoomPath(id: string): string | undefined {
  return /^\d{1,20}$/.test(id) ? id : undefined
}

async function call(who: Who, path: string, init: RequestInit): Promise<Response> {
  const send = async () => {
    const token = await accessTokenFor(who)
    return zoom.fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } })
  }
  let res = await send()
  if (res.status !== 401) return res
  forgetAccessTokens()
  res = await send()
  if (res.status === 401) await markReconnect(who)
  return res
}

function failed(status: number): ZoomMeetingAnswer {
  if (status === 401) return { status: 'failed', reason: 'reconnect' }
  if (status === 404) return { status: 'failed', reason: 'gone' }
  if (status === 429) return { status: 'failed', reason: 'limited' }
  return { status: 'failed', reason: 'zoom' }
}

/** Reads a join URL off Zoom's answer and drops everything else, including start_url. */
function made(body: unknown, fallback?: { link: string; meetingId: string }): ZoomMeetingAnswer {
  const row = body && typeof body === 'object' ? (body as { id?: unknown; join_url?: unknown }) : {}
  const meetingId = row.id === undefined || row.id === null ? fallback?.meetingId : String(row.id)
  const link = typeof row.join_url === 'string' && isZoomJoinUrl(row.join_url) ? row.join_url : fallback?.link
  if (!meetingId || !link || !isZoomJoinUrl(link)) return { status: 'failed', reason: 'zoom' }
  return { status: 'made', link, meetingId }
}

async function readMeeting(caller: SignedIn, meetingId: string) {
  const { data, error } = await caller.client.from('meetings').select('id, title, date, time, duration_min, video_link, video_provider, video_external_id').eq('firm_id', caller.firmId).eq('id', meetingId).maybeSingle()
  if (error || !data) return undefined
  return data
}

async function timeZone(caller: SignedIn): Promise<string | undefined> {
  const { data, error } = await caller.client.from('firms').select('time_zone').eq('id', caller.firmId).maybeSingle()
  if (error || !data?.time_zone) return undefined
  return data.time_zone
}

function requestOf(row: { title: string; date: string; time: string; duration_min: number }, zone: string, externalId?: string): MeetingLinkRequest {
  return { title: row.title, date: row.date, time: row.time.slice(0, 5), durationMin: row.duration_min, timeZone: zone, ...(externalId ? { externalId } : {}) }
}

/** Creates or, when this meeting already has a Zoom id, updates that same meeting. */
export async function putZoomMeeting(caller: SignedIn, meetingId: string, create: boolean): Promise<ZoomMeetingAnswer> {
  const row = await readMeeting(caller, meetingId)
  if (!row) return { status: 'failed', reason: 'refused' }
  const zone = await timeZone(caller)
  if (!zone) return { status: 'failed', reason: 'zoom' }
  const existing = row.video_provider === 'zoom' && row.video_external_id ? zoomPath(row.video_external_id) : undefined
  const who = { userId: caller.userId, firmId: caller.firmId }
  try {
    if (existing) {
      const res = await call(who, `/meetings/${existing}`, { method: 'PATCH', body: JSON.stringify(meetingBody(requestOf(row, zone, existing))) })
      if (res.status === 204) {
        const link = row.video_link && isZoomJoinUrl(row.video_link) ? row.video_link : undefined
        return link ? { status: 'made', link, meetingId: existing } : { status: 'failed', reason: 'zoom' }
      }
      if (!res.ok) return failed(res.status)
      return made(await res.json().catch(() => undefined), row.video_link && isZoomJoinUrl(row.video_link) ? { link: row.video_link, meetingId: existing } : undefined)
    }
    if (!create) return { status: 'failed', reason: 'refused' }
    const res = await call(who, '/users/me/meetings', { method: 'POST', body: JSON.stringify(meetingBody(requestOf(row, zone))) })
    if (!res.ok) return failed(res.status)
    return made(await res.json().catch(() => undefined))
  } catch (error) {
    return { status: 'failed', reason: error instanceof ZoomError && error.code === 'reconnect' ? 'reconnect' : 'zoom' }
  }
}

/** Deletes the Zoom meeting Platinum made for this one. Anything else is refused before Zoom is called. */
export async function removeZoomMeeting(caller: SignedIn, meetingId: string): Promise<ZoomMeetingAnswer> {
  const row = await readMeeting(caller, meetingId)
  const zoomId = row?.video_provider === 'zoom' && row.video_external_id ? zoomPath(row.video_external_id) : undefined
  if (!zoomId) return { status: 'failed', reason: 'refused' }
  const who = { userId: caller.userId, firmId: caller.firmId }
  try {
    const res = await call(who, `/meetings/${zoomId}?${QUIET_DELETE}`, { method: 'DELETE' })
    if (res.status === 204) return { status: 'made' }
    return failed(res.status)
  } catch (error) {
    return { status: 'failed', reason: error instanceof ZoomError && error.code === 'reconnect' ? 'reconnect' : 'zoom' }
  }
}

export const zoomMeetings: MeetingLinkProvider = {
  provider: 'zoom',
  async create(caller, meeting) {
    const answer = await createDirect(caller, meeting)
    return { link: answer.link ?? null, externalId: answer.meetingId ?? null }
  },
  async update(caller, meeting) {
    const answer = await updateDirect(caller, meeting)
    return { link: answer.link ?? null, externalId: answer.meetingId ?? null }
  },
  async remove(caller, meeting) {
    await removeDirect(caller, meeting.externalId)
    return { link: null, externalId: null }
  },
}

async function createDirect(caller: SignedIn, meeting: MeetingLinkRequest): Promise<ZoomMeetingAnswer> {
  const who = { userId: caller.userId, firmId: caller.firmId }
  try {
    const res = await call(who, '/users/me/meetings', { method: 'POST', body: JSON.stringify(meetingBody(meeting)) })
    if (!res.ok) return failed(res.status)
    return made(await res.json().catch(() => undefined))
  } catch {
    return { status: 'failed', reason: 'zoom' }
  }
}

async function updateDirect(caller: SignedIn, meeting: MeetingLinkRequest & { externalId: string }): Promise<ZoomMeetingAnswer> {
  const who = { userId: caller.userId, firmId: caller.firmId }
  try {
    const res = await call(who, `/meetings/${meeting.externalId}`, { method: 'PATCH', body: JSON.stringify(meetingBody(meeting)) })
    if (res.status === 204) return { status: 'made', meetingId: meeting.externalId }
    if (!res.ok) return failed(res.status)
    return made(await res.json().catch(() => undefined), { link: '', meetingId: meeting.externalId })
  } catch {
    return { status: 'failed', reason: 'zoom' }
  }
}

async function removeDirect(caller: SignedIn, externalId: string): Promise<void> {
  const who = { userId: caller.userId, firmId: caller.firmId }
  try {
    await call(who, `/meetings/${externalId}?${QUIET_DELETE}`, { method: 'DELETE' })
  } catch {
    // The meeting in Platinum is already going. Zoom can be cleaned up later.
  }
}
