// The shape a provider that makes meeting links will have. Nothing implements
// it and nothing imports it yet: Z2 (Zoom) will. Google Meet (Z1) does not need
// it: its link is made on the meeting's own Calendar event, in
// server/google/calendar.ts, and follows that event.
//
// An implementation must never add an invitee and must never ask the provider
// to send a notification or an invitation. It makes, moves or removes the link
// on the counselor's own account and nothing else. A message to a family about
// the meeting goes through approval and the outbox like every other message.
//
// What it returns is stored on the meeting (video_link, video_external_id) and
// shown only to the firm's members. It is never logged: a Zoom link can carry
// a passcode.

import type { VideoProvider } from '../../shared/meetingLinks.js'
import type { Caller } from '../supabase.js'

/** The meeting a link is for: its wall-clock time in the firm's time zone, its length, and a title. */
export interface MeetingLinkRequest {
  date: string
  /** 24h local time, "16:00". */
  time: string
  durationMin: number
  title: string
  timeZone: string
  /** The provider's own id for the meeting, for update and remove. */
  externalId?: string
}

/** What a provider answers. `remove` answers nulls. */
export interface MeetingLinkResult {
  link: string | null
  externalId: string | null
}

export interface MeetingLinkProvider {
  readonly provider: Exclude<VideoProvider, 'manual'>
  create(caller: Extract<Caller, { ok: true }>, meeting: MeetingLinkRequest): Promise<MeetingLinkResult>
  update(caller: Extract<Caller, { ok: true }>, meeting: MeetingLinkRequest & { externalId: string }): Promise<MeetingLinkResult>
  remove(caller: Extract<Caller, { ok: true }>, meeting: MeetingLinkRequest & { externalId: string }): Promise<MeetingLinkResult>
}
