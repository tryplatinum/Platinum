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
// Nothing here logs a token, a code or an address.

import { ZOOM_SCOPES } from '../../shared/zoom.js'
import { env } from '../env.js'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let issued = 0
/** Refresh tokens the invented Zoom still accepts. A used one is removed. */
const live = new Set<string>()
/** Meetings this invented account holds. The start URL stays here and is not a join link. */
const meetings = new Map<string, { id: string; topic: string; join: string; start: string }>()
let meetingCalls = 0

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
  return {
    access_token: `fake-zoom-access-${issued}`,
    token_type: 'bearer',
    refresh_token: refresh,
    expires_in: 3600,
    scope: ZOOM_SCOPES.join(' '),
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

/** Create, update and delete. A start URL is in the raw answer so a leak of that answer is visible. */
function meetingApi(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase()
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
  const body = form(init)
  if (path === '/oauth/token') {
    if (mode() === '500') return Promise.resolve(json({ error: 'server' }, 500))
    const grant = body.get('grant_type')
    if (grant === 'authorization_code') {
      if (mode() === 'refused' || body.get('code') !== 'fake-code') return Promise.resolve(json({ error: 'invalid_grant' }, 400))
      return Promise.resolve(json(tokenBody(mintRefresh())))
    }
    if (grant === 'refresh_token') {
      const refresh = body.get('refresh_token') ?? ''
      if (mode() === 'expired' || !live.has(refresh)) return Promise.resolve(json({ error: 'invalid_grant', reason: 'Invalid Token!' }, 400))
      live.delete(refresh)
      return Promise.resolve(json(tokenBody(mintRefresh())))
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
}
