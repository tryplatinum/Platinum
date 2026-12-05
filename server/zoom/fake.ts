// A small invented Zoom, for local work only (ZOOM_FAKE=1 under `npm run dev`).
// It answers the authorize redirect's code exchange, a refresh that rotates,
// and revoke. ZOOM_FAKE_STATE, when set, is one of:
//   refused  the code exchange is refused
//   expired  a refresh is refused as an ended grant
//   500      the token endpoint answers 500
// Nothing here logs a token, a code or an address.

import { ZOOM_SCOPES } from '../../shared/zoom.js'
import { env } from '../env.js'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

let issued = 0
/** Refresh tokens the invented Zoom still accepts. A used one is removed. */
const live = new Set<string>()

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
export function fakeZoom(url: string, init?: RequestInit): Promise<Response> {
  const path = new URL(url).pathname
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
}
