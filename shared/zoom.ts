// The Zoom connection, as the browser and the server both speak of it.
// No token is in here. Meeting creation is a later branch.

import { z } from 'zod'

/** User-level granular scopes for the counselor's own meetings. Never the :admin forms. */
export const ZOOM_SCOPES = ['meeting:write:meeting', 'meeting:update:meeting', 'meeting:delete:meeting'] as const

export type ZoomScope = (typeof ZOOM_SCOPES)[number]

/** What Settings → You is told. `zoomLinks` is false unless the server has turned the feature on and can run it. */
export interface ZoomStatus {
  zoomLinks: boolean
  connected: boolean
  reconnect: boolean
  /** When this connection was made. Present only while a row exists. */
  connectedAt?: string
}

export const ZOOM_ENDPOINT = '/api/zoom'

/** What a meeting call answers. `link` is a participant join URL. The host's start URL is never included. */
export interface ZoomMeetingAnswer {
  status: 'made' | 'failed'
  link?: string
  meetingId?: string
  reason?: 'reconnect' | 'gone' | 'limited' | 'zoom' | 'refused'
}

/** A participant join link: https, and a zoom.us host (including a cluster such as us02web.zoom.us). */
export function isZoomJoinUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()
    return url.protocol === 'https:' && (host === 'zoom.us' || host.endsWith('.zoom.us'))
  } catch {
    return false
  }
}

/** Zoom's token answer. Unknown fields (including api_url) are dropped. */
export const zoomTokenReply = z.object({
  access_token: z.string().min(1).max(8192),
  refresh_token: z.string().min(1).max(8192).optional(),
  expires_in: z.number().int().positive().max(86_400),
  scope: z.string().max(2000).optional(),
  token_type: z.string().max(40).optional(),
})

/** Zoom's refusal. The reason is never shown or logged; only `error` is read. */
export const zoomTokenFailure = z.object({
  error: z.string().max(80).optional(),
})
