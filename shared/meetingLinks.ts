// A meeting's video link, and the firm's default way of meeting.
//
// A link is kept only when it is https and at most 2,048 characters (the same
// rule as the check on meetings.video_link). It is for the firm's members: the
// student page, the assistant, the logs and the calendar event never carry it.
//
// Google Meet and Zoom will make links themselves, after a meeting is scheduled
// (Z1 and Z2). Until one can, availableProviders offers nothing and Settings
// lists no Meetings section. 'manual' stays a stored value for a link a meeting
// already has.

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

/** What the firm has connected that could make a link. Nothing reads it yet. */
export interface ProviderStatus {
  googleMeet?: boolean
  zoom?: boolean
}

/**
 * The providers a firm may choose: ones that make a meeting's link after it is
 * scheduled. None yet; Z1 (Meet) and Z2 (Zoom) add theirs. Pasting a link is
 * not a choice: the meeting form takes no link.
 */
export function availableProviders(_status?: ProviderStatus): VideoProvider[] {
  return []
}

/** A meeting with its video fields taken off, for anything that is not the firm's own screens. */
export function withoutVideo<T extends { videoLink?: unknown; videoProvider?: unknown; videoExternalId?: unknown }>(meeting: T): Omit<T, 'videoLink' | 'videoProvider' | 'videoExternalId'> {
  const { videoLink: _link, videoProvider: _provider, videoExternalId: _id, ...rest } = meeting
  return rest
}
