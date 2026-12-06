// A counselor's Zoom connection: connect, status, disconnect, and a fresh
// access token for a later feature. Nothing here creates a meeting.
//
// The row lives in zoom_connections, which only the service role can touch.
// Every read and write is filtered by the user id of a caller that api/zoom.ts
// has already verified, so one person can never reach another's connection.
// The refresh token is stored encrypted and is decrypted only in memory, to
// ask Zoom for an access token. Neither token, nor the authorization code, is
// ever returned, logged or put in an error message.

import { ZOOM_RECORDING_SCOPE, ZOOM_SCOPES, zoomTokenFailure, zoomTokenReply, type ZoomStatus } from '../../shared/zoom.js'
import { serviceClient, serviceConfigured, type Caller } from '../supabase.js'
import { log } from '../log.js'
import { env, platform } from '../env.js'
import { AUTH_URL, REVOKE_URL, TOKEN_URL, basicAuth, clientId, fakeMode, redirectUri, tokenKey, zoom, zoomConfigured } from './config.js'
import { STATE_SECONDS, decryptToken, encryptToken, newNonce, signState, verifyState } from './secrets.js'

type SignedIn = Extract<Caller, { ok: true }>

/** Whose Zoom connection, and for which firm. A connection is only ever used for the firm it was made in. */
export interface Who {
  userId: string
  firmId: string
}

/** Something to tell the person. The message is safe to show. */
export class ZoomError extends Error {
  code: 'zoom_off' | 'recordings_off' | 'not_available' | 'not_connected' | 'reconnect' | 'zoom' | 'refused'
  status: number
  constructor(code: ZoomError['code'], message: string, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** The one answer while ZOOM_LINKS is not exactly on. */
export const ZOOM_OFF = { code: 'zoom_off' as const, message: 'Zoom is not turned on.', status: 404 }

/** The one answer to a recordings action while ZOOM_RECORDINGS or RECORDING is not exactly on. */
export const RECORDINGS_OFF = { code: 'recordings_off' as const, message: 'Fetching Zoom recordings is not turned on.', status: 404 }

/** Cloud recordings can be fetched on this server: both switches on. */
export const recordingsOn = () => env.zoomRecordings() && env.recording()

export const RECONNECT_MESSAGE = 'Zoom has ended this connection. Reconnect Zoom in Settings.'

/** How long Zoom has to answer a revocation before the local delete goes ahead without it. */
export const REVOKE_TIMEOUT_MS = 5_000

const off = () => new ZoomError(ZOOM_OFF.code, ZOOM_OFF.message, ZOOM_OFF.status)

/** The feature is on, the server can run it, and the service role can read a connection. */
export const zoomAvailable = () => env.zoomLinks() && zoomConfigured() && serviceConfigured()

function requireOn(): void {
  if (!env.zoomLinks()) throw off()
  if (!zoomAvailable()) throw new ZoomError('not_available', 'Zoom is not set up on this server.', 503)
}

const connections = () => serviceClient().from('zoom_connections')

async function rowOf(userId: string) {
  const { data, error } = await connections().select('firm_id, user_id, refresh_token_encrypted, scopes, connected_at, last_error').eq('user_id', userId).maybeSingle()
  if (error) throw new Error('reading the Zoom connection failed')
  return data
}

const none = (zoomLinks: boolean): ZoomStatus => ({ zoomLinks, connected: false, reconnect: false, ...(recordingsOn() ? { recordingsAvailable: true, recordings: 'off' as const } : {}) })

function statusOf(row: { scopes: string[]; connected_at: string; last_error: string | null }): ZoomStatus {
  return {
    zoomLinks: true,
    connected: true,
    reconnect: row.last_error === 'reconnect',
    connectedAt: new Date(row.connected_at).toISOString(),
    ...(recordingsOn() ? { recordingsAvailable: true, recordings: row.scopes.includes(ZOOM_RECORDING_SCOPE) ? (row.last_error === 'reconnect' ? ('reconnect' as const) : ('on' as const)) : ('off' as const) } : {}),
  }
}

/** This person's "Fetch my Zoom cloud recordings" as stored: off (no connection, or no recordings scope), on, or reconnect. */
export async function recordingsState(who: Who): Promise<'off' | 'on' | 'reconnect'> {
  const row = await rowOf(who.userId)
  if (!row || row.firm_id !== who.firmId || !row.scopes.includes(ZOOM_RECORDING_SCOPE)) return 'off'
  return row.last_error === 'reconnect' ? 'reconnect' : 'on'
}

/**
 * "Fetch my Zoom cloud recordings" off: the scope is dropped from the stored
 * list, so nothing is looked for again. Zoom itself keeps the permission until
 * the counselor reconnects or disconnects (said on screen).
 */
export async function recordingsOff(caller: SignedIn): Promise<ZoomStatus> {
  requireOn()
  const row = await rowOf(caller.userId)
  if (!row || row.firm_id !== caller.firmId) return none(true)
  const scopes = row.scopes.filter((s) => s !== ZOOM_RECORDING_SCOPE)
  const { error } = await connections().update({ scopes }).eq('user_id', caller.userId).eq('firm_id', caller.firmId)
  if (error) throw new Error('saving the Zoom connection failed')
  return statusOf({ ...row, scopes })
}

export async function connectionStatus(caller: SignedIn): Promise<ZoomStatus> {
  requireOn()
  const row = await rowOf(caller.userId)
  if (!row || row.firm_id !== caller.firmId) return none(true)
  return statusOf(row)
}

// ── Connect ─────────────────────────────────────────────────────────────────

export const STATE_COOKIE = 'zoom_state'

const cookie = (request: Request, value: string, maxAge: number) =>
  `${STATE_COOKIE}=${value}; Path=/api/zoom; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(request.url).protocol === 'https:' || platform.onVercel() ? '; Secure' : ''}`

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}

/**
 * Zoom's consent screen for this person, and the cookie that ties the answer
 * to this browser. The consent asks only for the three meeting scopes, and the
 * recordings scope as well when the counselor turned on "Fetch my Zoom cloud
 * recordings" (and the server fetches them at all).
 */
export function startConnect(caller: SignedIn, request: Request, options: { recordings?: boolean } = {}): { url: string; setCookie: string } {
  requireOn()
  const recordings = options.recordings === true
  if (recordings && !recordingsOn()) throw new ZoomError(RECORDINGS_OFF.code, RECORDINGS_OFF.message, RECORDINGS_OFF.status)
  const nonce = newNonce()
  const state = signState({ userId: caller.userId, firmId: caller.firmId, gmail: false, recordings }, nonce, tokenKey())
  const back = redirectUri(request)
  const scopes: string[] = recordings ? [...ZOOM_SCOPES, ZOOM_RECORDING_SCOPE] : [...ZOOM_SCOPES]
  const url = fakeMode()
    ? `${back}?${new URLSearchParams({ code: recordings ? 'fake-code-recordings' : 'fake-code', state })}`
    : `${AUTH_URL}?${new URLSearchParams({
        response_type: 'code',
        client_id: clientId(),
        redirect_uri: back,
        // Required scopes for this attempt only. No optional scopes, and no
        // include_granted_scopes, so an older broader grant is not kept.
        scope: scopes.join(' '),
        state,
      })}`
  return { url, setCookie: cookie(request, nonce, STATE_SECONDS) }
}

export const clearStateCookie = (request: Request) => cookie(request, '', 0)

/**
 * Zoom sends the person back here. There is no signed-in request (it is a
 * plain page load), so who it is comes from `state` alone: signed by us, ten
 * minutes old at most, and matching the cookie this browser was given when it
 * started. Membership is checked again before the code is exchanged. Anything
 * else is refused before Zoom is asked anything.
 */
export async function finishConnect(request: Request): Promise<{ outcome: 'connected' | 'no_recordings' | 'failed'; clearCookie: string }> {
  const clearCookie = clearStateCookie(request)
  const done = (outcome: 'connected' | 'no_recordings' | 'failed') => ({ outcome, clearCookie })
  if (!env.zoomLinks() || !zoomAvailable()) return done('failed')
  const params = new URL(request.url).searchParams
  const claims = verifyState(params.get('state'), readCookie(request, STATE_COOKIE), tokenKey())
  if (!claims) return done('failed')
  if (params.get('error')) return done('failed')
  const code = params.get('code')
  if (!code || code.length > 2000) return done('failed')

  const member = await serviceClient().from('firm_members').select('user_id').eq('user_id', claims.userId).eq('firm_id', claims.firmId).maybeSingle()
  if (member.error || !member.data) return done('failed')

  let exchanged: Response
  try {
    exchanged = await zoom.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: basicAuth(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(request) }),
    })
  } catch {
    return done('failed')
  }
  if (!exchanged.ok) return done('failed')
  const tokens = zoomTokenReply.safeParse(await exchanged.json().catch(() => undefined))
  if (!tokens.success || !tokens.data.refresh_token) return done('failed')
  const granted = tokens.data.scope?.split(/\s+/).filter(Boolean) ?? []
  const scopes: string[] = ZOOM_SCOPES.filter((scope) => granted.includes(scope))
  if (scopes.length !== ZOOM_SCOPES.length) return done('failed')
  // The recordings scope is kept only when it was asked for this time and Zoom granted it.
  const recordings = claims.recordings === true && recordingsOn()
  if (recordings && granted.includes(ZOOM_RECORDING_SCOPE)) scopes.push(ZOOM_RECORDING_SCOPE)

  const { error } = await connections().upsert(
    {
      user_id: claims.userId,
      firm_id: claims.firmId,
      scopes: [...scopes],
      refresh_token_encrypted: encryptToken(tokens.data.refresh_token, claims.userId, tokenKey()),
      connected_at: new Date().toISOString(),
      last_error: null,
    },
    { onConflict: 'firm_id,user_id' },
  )
  if (error) {
    log.error('zoom connection not saved', {})
    return done('failed')
  }
  cached.delete(claims.userId)
  return done(recordings && !scopes.includes(ZOOM_RECORDING_SCOPE) ? 'no_recordings' : 'connected')
}

// ── Disconnect ──────────────────────────────────────────────────────────────

/** Revokes the grant at Zoom, then deletes the row. The row goes even when Zoom cannot be reached. */
export async function disconnect(caller: SignedIn): Promise<ZoomStatus> {
  requireOn()
  const row = await rowOf(caller.userId)
  if (row && row.firm_id === caller.firmId) {
    await revokeAtZoom(row.refresh_token_encrypted, caller.userId)
    const { error } = await connections().delete().eq('user_id', caller.userId).eq('firm_id', caller.firmId)
    if (error) throw new Error('deleting the Zoom connection failed')
    cached.delete(caller.userId)
  }
  return none(true)
}

/**
 * The same for a member who is being removed from the firm, or is leaving: the
 * grant is revoked at Zoom when it can be, and the row is deleted. Never
 * throws. The caller has already checked who is asking.
 */
export async function disconnectMember(who: Who): Promise<void> {
  cached.delete(who.userId)
  try {
    if (!zoomAvailable()) return
    const row = await rowOf(who.userId)
    if (!row || row.firm_id !== who.firmId) return
    await revokeAtZoom(row.refresh_token_encrypted, who.userId)
    await connections().delete().eq('user_id', who.userId).eq('firm_id', who.firmId)
  } catch {
    // The row could not be read, or Zoom could not be asked. Removing the member deletes the row in any case.
  }
}

/**
 * Asks Zoom to revoke the grant. The documented revoke parameter is an access
 * token, so the refresh token is exchanged first and that access token is what
 * is revoked. Never throws and never waits longer than REVOKE_TIMEOUT_MS, so a
 * slow or unreachable Zoom cannot keep the row from being deleted.
 */
async function revokeAtZoom(stored: string, userId: string): Promise<void> {
  try {
    const refresh = decryptToken(stored, userId, tokenKey())
    const refreshed = await zoom.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: basicAuth(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }),
      signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
    })
    const tokens = refreshed.ok ? zoomTokenReply.safeParse(await refreshed.json().catch(() => undefined)) : undefined
    if (!tokens?.success) return
    await zoom.fetch(REVOKE_URL, {
      method: 'POST',
      headers: { authorization: basicAuth(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: tokens.data.access_token }),
      signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
    })
  } catch {
    // Already revoked, unreadable, made with another key, or Zoom is slow or unreachable.
  }
}

// ── Access tokens ───────────────────────────────────────────────────────────

/** Access tokens, in this instance's memory only, until a minute before they expire. */
const cached = new Map<string, { token: string; until: number; connectedAt: string }>()

/** For tests, and for one retry after Zoom rejects an access token. */
export const forgetAccessTokens = () => cached.clear()

/** Zoom rejected the grant after a fresh access token. The next status read says reconnect. */
export async function markReconnect(who: Who): Promise<void> {
  cached.delete(who.userId)
  try {
    await connections().update({ last_error: 'reconnect' }).eq('user_id', who.userId).eq('firm_id', who.firmId)
  } catch {
    // The row stays as it was. The next meeting call asks again.
  }
}

/**
 * A fresh access token for one user in one firm. Zoom rotates the refresh
 * token on each refresh; the new one is stored before this returns. When Zoom
 * says the grant is expired or revoked, that is recorded on the row and a
 * ZoomError with code 'reconnect' is thrown.
 *
 * The connection row is read every time, before the cache is trusted. A token
 * is only asked of Zoom for someone who is still a member of that firm.
 * A meeting call uses it. A 401 from Zoom drops the cached token and asks again.
 */
export async function accessTokenFor(who: Who): Promise<string> {
  requireOn()
  const { userId } = who
  const row = await rowOf(userId)
  if (!row || row.firm_id !== who.firmId) {
    cached.delete(userId)
    throw new ZoomError('not_connected', 'Connect Zoom in Settings first.', 409)
  }
  if (row.last_error === 'reconnect') throw new ZoomError('reconnect', RECONNECT_MESSAGE, 409)
  if (ZOOM_SCOPES.some((scope) => !row.scopes.includes(scope))) throw new ZoomError('reconnect', RECONNECT_MESSAGE, 409)

  const hit = cached.get(userId)
  if (hit && hit.until > Date.now() && hit.connectedAt === row.connected_at) return hit.token

  const member = await serviceClient().from('firm_members').select('user_id').eq('user_id', userId).eq('firm_id', who.firmId).maybeSingle()
  if (member.error) throw new Error('reading the membership failed')
  if (!member.data) throw new ZoomError('not_connected', 'Connect Zoom in Settings first.', 409)

  let refresh: string
  try {
    refresh = decryptToken(row.refresh_token_encrypted, userId, tokenKey())
  } catch {
    await connections().update({ last_error: 'reconnect' }).eq('user_id', userId).eq('firm_id', who.firmId)
    throw new ZoomError('reconnect', RECONNECT_MESSAGE, 409)
  }

  let res: Response
  try {
    res = await zoom.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { authorization: basicAuth(), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }),
    })
  } catch {
    throw new ZoomError('zoom', 'Zoom could not be reached. Try again in a moment.', 502)
  }
  const body: unknown = await res.json().catch(() => undefined)
  if (!res.ok) {
    const failure = zoomTokenFailure.safeParse(body)
    if (res.status >= 500) throw new ZoomError('zoom', 'Zoom could not be reached. Try again in a moment.', 502)
    if (failure.success && failure.data.error === 'invalid_grant') {
      await connections().update({ last_error: 'reconnect' }).eq('user_id', userId).eq('firm_id', who.firmId)
      cached.delete(userId)
      throw new ZoomError('reconnect', RECONNECT_MESSAGE, 409)
    }
    throw new ZoomError('zoom', 'Zoom could not be reached. Try again in a moment.', 502)
  }
  const tokens = zoomTokenReply.safeParse(body)
  if (!tokens.success) throw new ZoomError('zoom', 'Zoom gave an answer that could not be read. Try again in a moment.', 502)
  if (tokens.data.refresh_token && tokens.data.refresh_token !== refresh) {
    const { error } = await connections().update({ refresh_token_encrypted: encryptToken(tokens.data.refresh_token, userId, tokenKey()), last_error: null }).eq('user_id', userId).eq('firm_id', who.firmId)
    if (error) throw new Error('saving the Zoom connection failed')
  }
  const until = Date.now() + (tokens.data.expires_in - 60) * 1000
  cached.set(userId, { token: tokens.data.access_token, until, connectedAt: row.connected_at })
  return tokens.data.access_token
}
