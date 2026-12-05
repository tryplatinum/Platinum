// Zoom settings, and the one function every request to Zoom goes through.
//
// ZOOM_LINKS must be exactly `on`. The connection also needs ZOOM_CLIENT_ID,
// ZOOM_CLIENT_SECRET and ZOOM_TOKEN_KEY. Without them the feature stays hidden.
//
// ZOOM_FAKE=1 swaps Zoom for a small invented account (fake.ts), for local work
// only. It is refused anywhere but `npm run dev`.
//
// Nothing here logs a URL, a header or a body: they carry tokens and codes.

import { randomBytes } from 'node:crypto'
import { env, platform } from '../env.js'
import { ZOOM_CALL_MS, timedFetch } from '../timeouts.js'
import { fakeZoom } from './fake.js'

export const AUTH_URL = 'https://zoom.us/oauth/authorize'
export const TOKEN_URL = 'https://zoom.us/oauth/token'
export const REVOKE_URL = 'https://zoom.us/oauth/revoke'

export const clientId = () => env.zoomClientId() || (fakeMode() ? 'fake-zoom-client-id' : '')
export const clientSecret = () => env.zoomClientSecret() || (fakeMode() ? 'fake-zoom-client-secret' : '')

/** In fake mode with no real key: a key made when the dev server starts and known to nobody, so a state cannot be forged from outside. */
const fakeKey = randomBytes(32).toString('hex')

/** The key refresh tokens are encrypted with, and state is signed with. */
export const tokenKey = () => env.zoomTokenKey() || (fakeMode() ? fakeKey : '')

/**
 * True when the invented Zoom stands in. Throws when ZOOM_FAKE=1 is set
 * anywhere it must not be: on Vercel, in a production build, or outside the
 * dev server. A deployment with that setting answers nothing.
 */
export function fakeMode(): boolean {
  if (!env.zoomFake()) return false
  if (platform.deployed() || !platform.devServer()) {
    throw new Error('ZOOM_FAKE=1 is only for `npm run dev`. Remove it from this environment.')
  }
  return true
}

/** Whether a Zoom connection can be made at all on this server. The switch is separate (env.zoomLinks). */
export const zoomConfigured = () => fakeMode() || Boolean(env.zoomClientId() && env.zoomClientSecret() && env.zoomTokenKey())

/**
 * The address Zoom sends the person back to. It must be the OAuth redirect URL
 * on the app: ZOOM_REDIRECT_URI when set, otherwise /api/zoom on the address
 * this request came to.
 */
export function redirectUri(request: Request): string {
  return env.zoomRedirectUri() || new URL('/api/zoom', request.url).toString()
}

/** HTTP Basic with the app's client id and secret. Zoom requires it on the token and revoke calls. */
export function basicAuth(): string {
  return `Basic ${Buffer.from(`${clientId()}:${clientSecret()}`, 'utf8').toString('base64')}`
}

/**
 * Every request to Zoom. Tests replace `fetch` to answer without the network;
 * fake mode answers from the invented account. Tokens go in the body, never
 * the query string.
 */
export const zoom = {
  fetch(url: string, init?: RequestInit): Promise<Response> {
    if (fakeMode()) return fakeZoom(url, init)
    return timedFetch(ZOOM_CALL_MS)(url, init)
  },
}
