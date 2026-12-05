// What Settings shows about how the firm meets, and when a meeting's link is
// made by Google Meet. Pure, so scripts/test-meeting-links.ts can check it
// without a browser.

import { availableProviders, firmMeets, providerLabel, type FirmVideoDefault, type ProviderStatus } from '../../shared/meetingLinks'
import { wallEnd } from '../../shared/calendar'
import type { GoogleStatus } from '../../shared/google'
import type { Meeting } from '../types'

/** Said under Google Meet in Settings. */
export const MEET_NOTE = 'Each counselor needs Google Calendar connected. If Meet can’t be added, the meeting is saved without a link.'

/** Settings, Meetings: what an owner may choose, and what everyone else reads instead. A stored "Paste a link" reads as None. */
export function meetingSettingView(role: 'owner' | 'counselor', stored: FirmVideoDefault, status?: ProviderStatus) {
  const current = firmMeets(stored)
  const options = (['none', ...availableProviders(status)] as FirmVideoDefault[]).map((value) => ({ value, label: providerLabel(value) }))
  const meet = current === 'google_meet'
  return role === 'owner'
    ? { editable: true as const, options, value: current, current: providerLabel(current), caption: meet ? MEET_NOTE : 'Each new meeting gets its link this way once it is scheduled.' }
    : { editable: false as const, options, value: current, current: providerLabel(current), caption: meet ? `Only the firm’s owner can change this. ${MEET_NOTE}` : 'Only the firm’s owner can change this.' }
}

/** This counselor's Google can add a Meet: the server allows it, and their Calendar is connected and working. */
export const meetReady = (s: GoogleStatus | undefined) => Boolean(s?.available && s.connected && s.calendar && !s.reconnect && s.meetLinks)

/**
 * A new meeting's link is made by Google Meet: the server allows it, this
 * counselor's Calendar is connected, and the firm meets on Google Meet. Then
 * "Also notify" waits for the link.
 */
export const meetActive = (s: GoogleStatus | undefined, firm: FirmVideoDefault | 'missing' | undefined) => meetReady(s) && firm !== undefined && firm !== 'missing' && firmMeets(firm) === 'google_meet'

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

/** The link choices offered: Google Meet only where Meet can be added for this counselor. */
export function linkChoices(s: GoogleStatus | undefined): { value: LinkChoice; label: string }[] {
  return [...(meetReady(s) ? [{ value: 'meet' as const, label: 'Google Meet' }] : []), { value: 'paste', label: 'Paste a link' }, { value: 'none', label: 'No link' }]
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
