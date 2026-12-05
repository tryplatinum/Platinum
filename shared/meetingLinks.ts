// A meeting's video link, and the firm's default way of meeting.
//
// A link is kept only when it is https and at most 2,048 characters (the same
// rule as the check on meetings.video_link). It is for the firm's members: the
// student page, the assistant, the logs and the calendar event never carry it.
//
// Google Meet makes the link itself, on the counselor's own Calendar event,
// after a meeting is scheduled, when the server has MEET_LINKS=on (Z1). Zoom
// comes later (Z2). With no provider available, availableProviders offers
// nothing and Settings lists no Meetings section. 'manual' is a link a
// counselor pasted on one meeting ("Add link"); as a firm's default it is read
// as None.

import { safeHref } from './safeUrl.js'

/** Who made a meeting's link. 'manual' is one a counselor pasted. */
export const VIDEO_PROVIDERS = ['manual', 'google_meet', 'zoom'] as const
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number]

/** How a firm's new meetings start: with no link, or with one of the providers. */
export const FIRM_VIDEO_DEFAULTS = ['none', ...VIDEO_PROVIDERS] as const
export type FirmVideoDefault = (typeof FIRM_VIDEO_DEFAULTS)[number]

export const VIDEO_LINK_MAX = 2048

export const isFirmVideoDefault = (value: unknown): value is FirmVideoDefault => typeof value === 'string' && (FIRM_VIDEO_DEFAULTS as readonly string[]).includes(value)

/** Pasted text as a link that may be kept, or the sentence that says why not. */
export function validateVideoLink(raw: string): { ok: true; link: string } | { ok: false; reason: string } {
  const text = raw.trim()
  if (!text) return { ok: false, reason: 'Paste the meeting’s link, or choose No video link.' }
  if (text.length > VIDEO_LINK_MAX) return { ok: false, reason: 'That link is too long. A meeting link is at most 2,048 characters.' }
  const link = safeHref(text, { http: false, mailto: false })
  if (!link) {
    const insecure = safeHref(text, { mailto: false })
    return { ok: false, reason: insecure ? 'Use the link that starts with https://. Platinum keeps only secure meeting links.' : 'That is not a meeting link. Paste the one that starts with https://.' }
  }
  if (link.length > VIDEO_LINK_MAX) return { ok: false, reason: 'That link is too long. A meeting link is at most 2,048 characters.' }
  return { ok: true, link }
}

/** The name a counselor reads for a provider, or for "no link". */
export function providerLabel(provider: FirmVideoDefault): string {
  switch (provider) {
    case 'none':
      return 'None'
    case 'manual':
      return 'Paste a link'
    case 'google_meet':
      return 'Google Meet'
    case 'zoom':
      return 'Zoom'
  }
}

/** What the server can do that could make a link. `googleMeet`: MEET_LINKS=on. */
export interface ProviderStatus {
  googleMeet?: boolean
  zoom?: boolean
}

/**
 * The providers a firm may choose: ones that make a meeting's link after it is
 * scheduled. Google Meet when the server allows it; Zoom when ZOOM_LINKS is on.
 * Pasting a link is not a choice: it is done on one meeting, with "Add link".
 */
export function availableProviders(status?: ProviderStatus): VideoProvider[] {
  const providers: VideoProvider[] = []
  if (status?.googleMeet) providers.push('google_meet')
  if (status?.zoom) providers.push('zoom')
  return providers
}

/** How the firm meets, as Platinum reads it now: a stored "Paste a link" is None. */
export const firmMeets = (value: FirmVideoDefault): FirmVideoDefault => (value === 'manual' ? 'none' : value)

/** A meeting with its video fields taken off, for anything that is not the firm's own screens. */
export function withoutVideo<T extends { videoLink?: unknown; videoProvider?: unknown; videoExternalId?: unknown }>(meeting: T): Omit<T, 'videoLink' | 'videoProvider' | 'videoExternalId'> {
  const { videoLink: _link, videoProvider: _provider, videoExternalId: _id, ...rest } = meeting
  return rest
}
