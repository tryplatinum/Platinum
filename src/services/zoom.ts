// The browser side of Zoom: talks to /api/zoom as the signed-in person.
// No token is ever here. The server keeps them.

import { useSyncExternalStore } from 'react'
import { ZOOM_ENDPOINT, type ZoomStatus } from '../../shared/zoom'
import { isZoomConsentUrl } from '../../shared/safeUrl'
import { accessToken } from '../store/session'
import { useStore } from '../store/store'
import { withRef } from '../lib/requestRef'
import { readReply } from '../lib/reply'

/** A failure with a message fit to show. `code` is 'reconnect' when Zoom has ended the connection. */
export class ZoomFailure extends Error {
  code: string
  status: number
  constructor(message: string, code = 'failed', status = 0) {
    super(message)
    this.code = code
    this.status = status
  }
}

async function post(token: string, body: string): Promise<Response> {
  try {
    return await fetch(ZOOM_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body, signal: AbortSignal.timeout(30_000) })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new ZoomFailure('The server took too long to answer. Please try again.')
    throw new ZoomFailure('There is no connection to the server.')
  }
}

/** One action of api/zoom.ts, as the signed-in person. */
export async function callZoom<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const token = await accessToken()
  if (!token) throw new ZoomFailure('Sign in again to use Zoom.', 'unauthorized', 401)
  const payload = JSON.stringify({ action, ...body })
  let res = await post(token, payload)
  if (res.status === 401) {
    const fresh = await accessToken(true)
    if (fresh) res = await post(fresh, payload)
  }
  if (!res.headers.get('content-type')?.includes('application/json')) throw new ZoomFailure('The server did not answer as expected. Please try again.', 'not_available', 404)
  const reply = await readReply<T>(res)
  if (!reply.ok) {
    if (reply.code === 'reconnect' && status?.connected && !status.reconnect) setStatus({ ...status, reconnect: true })
    throw new ZoomFailure(withRef(reply.message, res), reply.code, res.status)
  }
  return reply.data
}

const HIDDEN: ZoomStatus = { zoomLinks: false, connected: false, reconnect: false }

let status: ZoomStatus | undefined
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()

function setStatus(next: ZoomStatus): void {
  status = next
  for (const listener of listeners) listener()
}

/** Keeps every screen on the status an action just returned. */
export const takeZoomStatus = setStatus

/** The connection as last heard, outside React. */
export const zoomStatusNow = () => status

/** Asks the server. A server with Zoom turned off, or no server functions, hides the block. */
export function loadZoomStatus(force = false): Promise<void> {
  if (loading && !force) return loading
  loading = callZoom<ZoomStatus>('status').then(setStatus, () => setStatus(HIDDEN))
  return loading
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let heldFor: string | undefined

/** The connection as last heard. Undefined until the server has answered once; asks on first use. */
export function useZoomStatus(): ZoomStatus | undefined {
  const me = useStore((s) => (s.account.status === 'ready' ? s.account.userId : undefined))
  if (me !== heldFor) {
    heldFor = me
    status = undefined
    loading = undefined
  }
  const value = useSyncExternalStore(subscribe, () => status)
  if (me && !loading) void loadZoomStatus()
  return value
}

/** Sends the person to Zoom's consent screen. They come back to Settings. */
export async function startZoomConnect(): Promise<void> {
  const { url } = await callZoom<{ url: string }>('connect')
  if (!isZoomConsentUrl(url, window.location.origin)) throw new ZoomFailure('Zoom could not be reached. Try again.')
  const next = new URL(url)
  // The preview stays on this page. A real consent screen, or the dev server's callback, loads.
  if (next.origin === window.location.origin && next.pathname.startsWith('/app/')) {
    const go = (window as unknown as { __go?: (to: string) => void }).__go
    if (typeof go === 'function') {
      go(`${next.pathname}${next.search}`)
      await loadZoomStatus(true)
      return
    }
  }
  window.location.assign(url)
}
