// A small invented Zoom, for local work only (ZOOM_FAKE=1 under `npm run dev`).
// It answers the authorize redirect's code exchange, a refresh that rotates,
// and revoke. ZOOM_FAKE_STATE, when set, is one of:
//   refused   the code exchange is refused
//   expired   a refresh is refused as an ended grant
//   500       the token endpoint, and a meeting call, answer 500
//   401       the first meeting call is rejected; the next, after a refresh, works
//   denied    every meeting call is rejected
//   404       an update or delete finds no meeting
//   429       a meeting call is over the daily limit
//   badhost   a create answers with a join link that is not on zoom.us
// Cloud recordings (GET /v2/meetings/{id}/recordings, and the download). With
// none of these set, every meeting has an audio-only M4A of about 40 KB:
//   recording_none    no recording yet (404, Zoom's 3301)
//   recording_large   the audio-only file is 30 MB (too large to fetch)
//   recording_scope   the grant lacks the recordings scope (400, Zoom's 4711)
//   expired           (above) the refresh is refused: the token has ended
// A grant made without the recordings scope ("fake-code") is answered 4711 too.
// Nothing here logs a token, a code or an address.

import { ZOOM_RECORDING_SCOPE, ZOOM_SCOPES } from '../../shared/zoom.js'
import { env } from '../env.js'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let issued = 0
/** Refresh tokens the invented Zoom still accepts. A used one is removed. */
const live = new Set<string>()
/** Meetings this invented account holds. The start URL stays here and is not a join link. */
const meetings = new Map<string, { id: string; topic: string; join: string; start: string }>()
let meetingCalls = 0
/** Refresh and access tokens whose grant includes the recordings scope. */
const recordingGrant = new Set<string>()
/** Every recordings call and download, for tests: method and path only. */
const recordingCalls: { method: string; path: string }[] = []
export const fakeZoomRecordingCalls = () => [...recordingCalls]

/** An invented audio-only M4A: an `ftyp` box, then silence-like filler. About 40 KB (ten seconds to the invented Groq). */
export function fakeM4a(bytes = 40_000): Uint8Array {
  const out = new Uint8Array(bytes)
  out.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20], 0)
  return out
}

/** What the invented account still has. Tests and the preview look here after a cancel. */
export const fakeZoomMeetings = () => [...meetings.values()]

const mode = () => env.zoomFakeState()

function form(init?: RequestInit): URLSearchParams {
  if (init?.body instanceof URLSearchParams) return init.body
  return new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
}

/** The next refresh token. The previous one, if this is a rotation, is already dead. */
function mintRefresh(): string {
  issued += 1
  const token = `fake-zoom-refresh-${issued}`
  live.add(token)
  return token
}

function tokenBody(refresh: string) {
  issued += 1
  const access = `fake-zoom-access-${issued}`
  const withRecordings = recordingGrant.has(refresh)
  if (withRecordings) recordingGrant.add(access)
  return {
    access_token: access,
    token_type: 'bearer',
    refresh_token: refresh,
    expires_in: 3600,
    scope: [...ZOOM_SCOPES, ...(withRecordings ? [ZOOM_RECORDING_SCOPE] : [])].join(' '),
    // Dropped by the parser. Present so a log of the raw answer would show an address.
    email: 'counselor@zoom.example',
    api_url: 'https://api.zoom.us',
  }
}

/**
 * The invented token and revoke endpoints. Any other address is a 404, so a
 * call that was not one of these two is obvious in a test.
 */
function jsonOf(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== 'string' || !init.body.startsWith('{')) return {}
  try {
    return JSON.parse(init.body) as Record<string, unknown>
  } catch {
    return {}
  }
}

const bearer = (init?: RequestInit) => new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? ''

/**
 * A meeting's cloud recordings. The download address carries a made-up
 * secret, so a leak of the raw answer is visible in a test.
 */
function recordingsApi(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase()
  recordingCalls.push({ method, path: url.pathname })
  if (method !== 'GET') return Promise.resolve(json({ message: 'not allowed here' }, 405))
  if (mode() === '500') return Promise.resolve(json({ message: 'server' }, 500))
  if (mode() === 'recording_scope' || !recordingGrant.has(bearer(init))) return Promise.resolve(json({ code: 4711, message: 'Invalid access token, does not contain scopes:[cloud_recording:read:list_recording_files].' }, 400))
  if (url.pathname.startsWith('/rec/download/')) return Promise.resolve(new Response(fakeM4a() as BodyInit, { status: 200, headers: { 'content-type': 'audio/mp4' } }))
  if (mode() === 'recording_none') return Promise.resolve(json({ code: 3301, message: 'This recording does not exist.' }, 404))
  const id = url.pathname.split('/')[3] ?? ''
  const large = mode() === 'recording_large'
  return Promise.resolve(
    json({
      uuid: 'fakeUuid==',
      id: Number(id),
      topic: 'Invented meeting',
      recording_count: 2,
      recording_files: [
        { id: 'file-video', recording_type: 'shared_screen_with_speaker_view', file_type: 'MP4', file_extension: 'MP4', file_size: 120_000_000, status: 'completed', download_url: `https://us02web.zoom.us/rec/download/video-${id}?secret=fakedownloadsecret`, recording_start: '2026-12-04T16:00:05Z', recording_end: '2026-12-04T16:45:00Z' },
        { id: 'file-audio', recording_type: 'audio_only', file_type: 'M4A', file_extension: 'M4A', file_size: large ? 30 * 1024 * 1024 : 40_000, status: 'completed', download_url: `https://us02web.zoom.us/rec/download/audio-${id}?secret=fakedownloadsecret`, recording_start: '2026-12-04T16:00:05Z', recording_end: '2026-12-04T16:45:00Z' },
      ],
    }),
  )
}

/** Create, update and delete. A start URL is in the raw answer so a leak of that answer is visible. */
function meetingApi(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase()
  if (/^\/v2\/meetings\/\d+\/recordings$/.test(url.pathname)) return recordingsApi(url, init)
  const id = url.pathname.split('/').pop() ?? ''
  if (mode() === '500') return Promise.resolve(json({ message: 'server' }, 500))
  if (mode() === '429') return Promise.resolve(json({ message: 'too many' }, 429))
  if (mode() === 'denied') return Promise.resolve(json({ message: 'unauthorized' }, 401))
  if (mode() === '401' && meetingCalls++ === 0) return Promise.resolve(json({ message: 'unauthorized' }, 401))
  if (method === 'POST' && url.pathname === '/v2/users/me/meetings') {
    const made = String(90_000_000_000 + meetings.size + 1)
    const body = jsonOf(init)
    const topic = typeof body.topic === 'string' ? body.topic : ''
    const join = mode() === 'badhost' ? 'https://evil.example/j/1' : `https://us02web.zoom.us/j/${made}?pwd=fakepassword`
    const start = `https://us02web.zoom.us/s/${made}?zak=secretstart`
    meetings.set(made, { id: made, topic, join, start })
    return Promise.resolve(json({ id: Number(made), join_url: join, start_url: start, topic }))
  }
  if (method === 'PATCH' && url.pathname.startsWith('/v2/meetings/')) {
    if (mode() === '404' || !meetings.has(id)) return Promise.resolve(json({ message: 'missing' }, 404))
    const row = meetings.get(id)!
    const topic = jsonOf(init).topic
    if (typeof topic === 'string') row.topic = topic
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  if (method === 'DELETE' && url.pathname.startsWith('/v2/meetings/')) {
    if (mode() === '404' || !meetings.has(id)) return Promise.resolve(json({ message: 'missing' }, 404))
    meetings.delete(id)
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  return Promise.resolve(json({ message: 'not_found' }, 404))
}

export function fakeZoom(url: string, init?: RequestInit): Promise<Response> {
  const parsed = new URL(url)
  const path = parsed.pathname
  if (path.startsWith('/v2/')) return meetingApi(parsed, init)
  if (path.startsWith('/rec/download/')) return recordingsApi(parsed, init)
  const body = form(init)
  if (path === '/oauth/token') {
    if (mode() === '500') return Promise.resolve(json({ error: 'server' }, 500))
    const grant = body.get('grant_type')
    if (grant === 'authorization_code') {
      const code = body.get('code')
      if (mode() === 'refused' || (code !== 'fake-code' && code !== 'fake-code-recordings')) return Promise.resolve(json({ error: 'invalid_grant' }, 400))
      const refresh = mintRefresh()
      if (code === 'fake-code-recordings') recordingGrant.add(refresh)
      return Promise.resolve(json(tokenBody(refresh)))
    }
    if (grant === 'refresh_token') {
      const refresh = body.get('refresh_token') ?? ''
      if (mode() === 'expired' || !live.has(refresh)) return Promise.resolve(json({ error: 'invalid_grant', reason: 'Invalid Token!' }, 400))
      live.delete(refresh)
      const next = mintRefresh()
      if (recordingGrant.has(refresh)) recordingGrant.add(next)
      return Promise.resolve(json(tokenBody(next)))
    }
    return Promise.resolve(json({ error: 'unsupported_grant_type' }, 400))
  }
  if (path === '/oauth/revoke') {
    const token = body.get('token') ?? ''
    live.delete(token)
    return Promise.resolve(json({ status: 'success' }))
  }
  return Promise.resolve(json({ error: 'not_found' }, 404))
}

/** For tests: forget every invented refresh token. */
export function resetFakeZoom(): void {
  live.clear()
  issued = 0
  meetings.clear()
  meetingCalls = 0
  recordingGrant.clear()
  recordingCalls.length = 0
}
