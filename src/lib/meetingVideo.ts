// What the meeting form and Settings show about a meeting's video link. Pure,
// so scripts/test-meeting-links.ts can check them without a browser.

import { availableProviders, providerLabel, type FirmVideoDefault, type ProviderStatus, type VideoProvider } from '../../shared/meetingLinks'
import type { FirmVideo } from '../services/firmVideo'
import type { Meeting } from '../types'

export type VideoChoice = 'none' | 'paste'

/**
 * How the form starts. A meeting being rescheduled keeps what it has. A new
 * one follows the firm's default: "Paste a link" opens an empty box, anything
 * else (or a firm whose default cannot be read) starts with no link.
 */
export function videoChoiceFor(meeting: Pick<Meeting, 'videoLink'> | undefined, firmDefault: FirmVideo | undefined): { choice: VideoChoice; link: string } {
  if (meeting) return meeting.videoLink ? { choice: 'paste', link: meeting.videoLink } : { choice: 'none', link: '' }
  return firmDefault === 'manual' ? { choice: 'paste', link: '' } : { choice: 'none', link: '' }
}

/** The provider to store with a link: the one it came with if it is unchanged, otherwise a pasted one. */
export function providerFor(link: string, meeting: Pick<Meeting, 'videoLink' | 'videoProvider'> | undefined): VideoProvider {
  return meeting?.videoLink === link && meeting.videoProvider ? meeting.videoProvider : 'manual'
}

/** Settings, Meetings: what an owner may choose, and what everyone else reads instead. */
export function meetingSettingView(role: 'owner' | 'counselor', current: FirmVideoDefault, status?: ProviderStatus) {
  const options = (['none', ...availableProviders(status)] as FirmVideoDefault[]).map((value) => ({ value, label: providerLabel(value) }))
  return role === 'owner'
    ? { editable: true as const, options, current: providerLabel(current), caption: 'New meetings start this way. A counselor can change it for one meeting.' }
    : { editable: false as const, options, current: providerLabel(current), caption: 'Only the firm’s owner can change this.' }
}
