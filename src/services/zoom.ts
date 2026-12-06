// The browser side of Zoom: talks to /api/zoom as the signed-in person.
// No token is ever here. The server keeps them.

import { useEffect, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { ZOOM_ENDPOINT, type ZoomRecordingMeeting, type ZoomRecordingsAnswer, type ZoomStatus } from '../../shared/zoom'
import { isZoomConsentUrl } from '../../shared/safeUrl'
import { accessToken } from '../store/session'
import { useStore } from '../store/store'
import { withRef } from '../lib/requestRef'
import { readReply } from '../lib/reply'
import { driveTranscription, loadRecordingStatus } from './recorder'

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

/**
 * Sends the person to Zoom's consent screen. They come back to Settings. A
 * reconnect keeps "Fetch my Zoom cloud recordings" when it is on.
 */
export async function startZoomConnect(options: { recordings?: boolean } = {}): Promise<void> {
  const recordings = options.recordings === true || (status?.recordingsAvailable === true && status.recordings !== undefined && status.recordings !== 'off')
  const { url } = await callZoom<{ url: string }>('connect', recordings ? { recordings: true } : {})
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

// ── Cloud recordings (ZOOM_RECORDINGS) ──────────────────────────────────────

/** "Fetch my Zoom cloud recordings" on: Zoom's consent screen again, asking for the recordings scope as well. */
export async function startZoomRecordingsConnect(): Promise<void> {
  await startZoomConnect({ recordings: true })
}

/** "Fetch my Zoom cloud recordings" off. */
export async function stopZoomRecordings(): Promise<void> {
  setStatus(await callZoom<ZoomStatus>('recordings_off'))
}

/** Where each recent Zoom meeting's recording stands, as last heard. */
export const useZoomRecordings = create<{ byMeeting: Record<string, ZoomRecordingMeeting> }>(() => ({ byMeeting: {} }))

/** The browser asks at most this often; the server asks Zoom about one meeting at most every 10 minutes anyway. */
const CHECK_EVERY_MS = 60_000
let lastCheck = 0
let checking: Promise<void> | undefined

/**
 * Looks for recordings of Zoom meetings that ended (app load, Today, Meetings).
 * Does nothing unless this counselor turned "Fetch my Zoom cloud recordings" on.
 * A fetched recording is carried on to its transcript from here.
 */
export function checkZoomRecordings(force = false): Promise<void> {
  if (checking) return checking
  if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return Promise.resolve()
  checking = (async () => {
    try {
      // Recording off on the server (the default): Zoom is not even asked about.
      if (!(await loadRecordingStatus()).on) return
      await loadZoomStatus()
      if (!status?.recordingsAvailable || !status.connected || status.recordings !== 'on') return
      lastCheck = Date.now()
      const answer = await callZoom<ZoomRecordingsAnswer>('recordings_check')
      useZoomRecordings.setState({ byMeeting: Object.fromEntries(answer.meetings.map((m) => [m.meetingId, m])) })
      if (answer.recordings !== status.recordings && status) setStatus({ ...status, recordings: answer.recordings })
      for (const id of answer.fetched) void driveTranscription(id)
    } catch {
      // Quiet: the next app load or screen tries again.
    } finally {
      checking = undefined
    }
  })()
  return checking
}

/** On opening a screen (Today, Meetings) and on app load: one look for recordings of meetings that ended. */
export function useZoomRecordingsCheck(): void {
  useEffect(() => {
    void checkZoomRecordings()
  }, [])
}
