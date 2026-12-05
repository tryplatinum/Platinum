// What Settings shows about how the firm meets, and when a meeting's link is
// made by Google Meet. Pure, so scripts/test-meeting-links.ts can check it
// without a browser.

import { availableProviders, firmMeets, providerLabel, type FirmVideoDefault, type ProviderStatus } from '../../shared/meetingLinks'
import { wallEnd } from '../../shared/calendar'
import type { GoogleStatus } from '../../shared/google'
import type { ZoomStatus } from '../../shared/zoom'
import type { Meeting } from '../types'

/** Said under Google Meet in Settings. */
export const MEET_NOTE = 'Each counselor needs Google Calendar connected. If Meet can’t be added, the meeting is saved without a link.'

/** Said under Zoom in Settings. */
export const ZOOM_NOTE = 'Each counselor needs Zoom connected in Settings → Connectors. Free Zoom accounts end meetings with other people after 40 minutes.'

/** Settings, Meetings: what an owner may choose, and what everyone else reads instead. A stored "Paste a link" reads as None. */
export function meetingSettingView(role: 'owner' | 'counselor', stored: FirmVideoDefault, status?: ProviderStatus) {
  const current = firmMeets(stored)
  const options = (['none', ...availableProviders(status)] as FirmVideoDefault[]).map((value) => ({ value, label: providerLabel(value) }))
  const note = current === 'google_meet' ? MEET_NOTE : current === 'zoom' ? ZOOM_NOTE : undefined
  return role === 'owner'
    ? { editable: true as const, options, value: current, current: providerLabel(current), caption: note ?? 'Each new meeting gets its link this way once it is scheduled.' }
    : { editable: false as const, options, value: current, current: providerLabel(current), caption: note ? `Only the firm’s owner can change this. ${note}` : 'Only the firm’s owner can change this.' }
}

/** This counselor's Google can add a Meet: the server allows it, and their Calendar is connected and working. */
export const meetReady = (s: GoogleStatus | undefined) => Boolean(s?.available && s.connected && s.calendar && !s.reconnect && s.meetLinks)

/**
 * A new meeting's link is made by Google Meet: the server allows it, this
 * counselor's Calendar is connected, and the firm meets on Google Meet. Then
 * "Also notify" waits for the link.
 */
export const meetActive = (s: GoogleStatus | undefined, firm: FirmVideoDefault | 'missing' | undefined) => meetReady(s) && firm !== undefined && firm !== 'missing' && firmMeets(firm) === 'google_meet'

/** This counselor's Zoom can make a meeting: the server allows it, and their account is connected and working. */
export const zoomReady = (s: ZoomStatus | undefined) => Boolean(s?.zoomLinks && s.connected && !s.reconnect)

/** A new meeting's link is made on Zoom: the server allows it, this counselor is connected, and the firm meets on Zoom. Then "Also notify" waits for the link. */
export const zoomActive = (s: ZoomStatus | undefined, firm: FirmVideoDefault | 'missing' | undefined) => zoomReady(s) && firm !== undefined && firm !== 'missing' && firmMeets(firm) === 'zoom'

/** "Create Zoom link" is offered on a meeting that has none. */
export const zoomOffered = (s: ZoomStatus | undefined) => zoomReady(s)

/** The firm meets on Zoom and this counselor has not connected it. The card points them at Settings. */
export const zoomNeedsConnect = (s: ZoomStatus | undefined, firm: FirmVideoDefault | 'missing' | undefined) => Boolean(s?.zoomLinks && !s.connected && firm !== undefined && firm !== 'missing' && firmMeets(firm) === 'zoom')

/** "Create Meet link" is offered: Meet can be added here, and the meeting's event is Platinum's own (not one made in Google and linked). */
export const meetOffered = (s: GoogleStatus | undefined, meeting: Pick<Meeting, 'googleSync'>) => meetReady(s) && meeting.googleSync !== 'linked'

/** Where a meeting is, as the Schedule dialog offers it. */
export const MEETING_PLACES = ['Online', 'In-person'] as const

/** The places to offer: the two, and a place saved before ("Zoom", a room), so a reschedule keeps it unless it is changed. */
export function placeOptions(saved?: string): string[] {
  const kept = saved?.trim()
  return kept && !(MEETING_PLACES as readonly string[]).includes(kept) ? [...MEETING_PLACES, kept] : [...MEETING_PLACES]
}

/** A new Online meeting's link in the Schedule dialog: made by Google Meet, pasted, or none. */
export type LinkChoice = 'meet' | 'paste' | 'none'

/** Why Google Meet cannot be added for this counselor right now, in a sentence; undefined when it can, or while Google's status is still being read. */
export function meetUnavailable(s: GoogleStatus | undefined): string | undefined {
  if (!s || meetReady(s)) return undefined
  if (!s.available) return 'Google isn’t set up on this server, so Meet can’t be added.'
  if (!s.meetLinks) return 'Google Meet links aren’t turned on for Platinum yet.'
  if (!s.connected) return 'Connect Google in Settings → Connectors to use Meet.'
  if (s.reconnect) return 'Reconnect Google in Settings → Connectors to use Meet.'
  return 'Turn on Google Calendar in Settings → Connectors to use Meet.'
}

/** The link choices: Google Meet always listed, and greyed out where Meet cannot be added for this counselor; Paste a link; No link. */
export function linkChoices(s: GoogleStatus | undefined): { value: LinkChoice; label: string; disabled: boolean }[] {
  return [
    { value: 'meet', label: 'Google Meet', disabled: !meetReady(s) },
    { value: 'paste', label: 'Paste a link', disabled: false },
    { value: 'none', label: 'No link', disabled: false },
  ]
}

/** The choice the dialog starts with: Google Meet when the firm meets on it and Meet can be added here, otherwise no link. */
export const defaultLinkChoice = (s: GoogleStatus | undefined, firm: FirmVideoDefault | 'missing' | undefined): LinkChoice => (meetActive(s, firm) ? 'meet' : 'none')

/** A scheduled meeting that has not ended yet, on the wall clock of this device. Only these offer Add link, Create Meet link and Remove link. */
export function meetingAhead(meeting: Pick<Meeting, 'status' | 'date' | 'time' | 'durationMin'>, now = new Date()): boolean {
  if (meeting.status !== 'scheduled') return false
  const end = wallEnd(meeting.date, meeting.time, meeting.durationMin)
  const pad = (n: number) => String(n).padStart(2, '0')
  const here = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
  return `${end.date}T${end.time}` > here
}
