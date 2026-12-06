// /api/zoom: a counselor's own Zoom connection.
//
//   POST { action }   status, connect, disconnect, meeting_put, meeting_remove,
//                     recordings_off, recordings_check. Each goes through identify().
//   GET  ?code=&state=  where Zoom sends the person back after consent. It is a
//                       plain page load, trusted only for its signed state and
//                       only in the browser that started it.
//
// Every action is refused with one fixed error while ZOOM_LINKS is not on. The
// recordings actions (and connect asking for recordings) are refused with
// another fixed error while ZOOM_RECORDINGS or RECORDING is not on.
// No token, code or address is logged or returned.

import { z } from 'zod'
import { HttpError, failure, member, ok, route, type Ctx, type Member } from '../server/http.js'
import { limited } from '../server/rateLimit.js'
import { log } from '../server/log.js'
import { env } from '../server/env.js'
import { ZOOM_OFF, ZoomError, clearStateCookie, connectionStatus, disconnect, finishConnect, recordingsOff, startConnect } from '../server/zoom/connection.js'
import { putZoomMeeting, removeZoomMeeting } from '../server/zoom/meetings.js'
import { CHECKS_PER_PERSON, checkRecordings, requireRecordingsOn } from '../server/zoom/recordings.js'
import { serviceClient, serviceConfigured } from '../server/supabase.js'

export const config = { maxDuration: 60 }

/** Requests per person per five minutes. Connecting is rare. */
const MAX_PER_USER = 60
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 120
const MAX_BODY_BYTES = 4_000

const off = () => new ZoomError(ZOOM_OFF.code, ZOOM_OFF.message, ZOOM_OFF.status)

type Answer = { data: unknown; headers?: Record<string, string> }

const checked = <T,>(ctx: Ctx, shape: z.ZodType<T>): T => ctx.body(shape, { also: ['action'], invalid: ['refused', 'That request was not understood.'] })
const NOTHING = z.object({})
const MEETING = z.object({ meetingId: z.string().uuid() })
const MEETING_PUT = MEETING.extend({ create: z.literal(true).optional() })
const CONNECT = z.object({ recordings: z.literal(true).optional() })

const ACTIONS: Record<string, (caller: Member, ctx: Ctx) => Promise<Answer>> = {
  /** Whether Zoom is on, and this person's connection. Never a token. */
  status: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await connectionStatus(caller) }
  },
  /** Zoom's consent screen, and the cookie that ties the answer to this browser. */
  connect: async (caller, ctx) => {
    const input = checked(ctx, CONNECT)
    const { url, setCookie } = startConnect(caller, ctx.request, { recordings: input.recordings === true })
    return { data: { url }, headers: { 'set-cookie': setCookie } }
  },
  /** Revokes the grant at Zoom, then deletes the row. */
  disconnect: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await disconnect(caller) }
  },
  /** Creates or updates the Zoom meeting for one of the caller's meetings. The meeting in Platinum is already saved. */
  meeting_put: async (caller, ctx) => {
    const input = checked(ctx, MEETING_PUT)
    return { data: await putZoomMeeting(caller, input.meetingId, input.create === true) }
  },
  /** "Fetch my Zoom cloud recordings" off: the recordings scope is dropped from the stored connection. */
  recordings_off: async (caller, ctx) => {
    checked(ctx, NOTHING)
    requireRecordingsOn()
    return { data: await recordingsOff(caller) }
  },
  /**
   * Looks for the caller's cloud recordings of the firm's Zoom meetings that
   * ended in the last 48 hours (each at most every 10 minutes), fetches at most
   * one, and says where each stands. Only GET is sent to Zoom. Past 20 checks in
   * 10 minutes, the answer comes from Platinum's own rows and Zoom is not asked.
   */
  recordings_check: async (caller, ctx) => {
    const started = Date.now()
    checked(ctx, NOTHING)
    requireRecordingsOn()
    if (!serviceConfigured()) throw new ZoomError('not_available', 'Zoom is not set up on this server.', 503)
    const ask = !(await limited(`zoomrec-user:${caller.userId}`, CHECKS_PER_PERSON, 600))
    return { data: await checkRecordings(serviceClient(), { userId: caller.userId, firmId: caller.firmId }, { started, ask }) }
  },
  /** Deletes the Zoom meeting Platinum made. A meeting that is not one of ours is refused. */
  meeting_remove: async (caller, ctx) => {
    const input = checked(ctx, MEETING)
    return { data: await removeZoomMeeting(caller, input.meetingId) }
  },
}

export const POST = route(
  {
    name: 'zoom',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => {
      if (error instanceof ZoomError) return failure(error.status, error.code, error.message)
      return undefined
    },
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'zoom', unauthorized: 'Sign in again to use Zoom.' })
    const name = (ctx.raw as { action?: unknown } | null)?.action
    if (typeof name !== 'string' || !Object.hasOwn(ACTIONS, name)) throw new HttpError(400, 'bad_request', 'Unknown action.')
    // One fixed error for every action while the switch is off, after we know who is asking.
    if (!env.zoomLinks()) throw off()
    const answer = await ACTIONS[name](caller, ctx)
    return ok({ ok: true, data: answer.data }, 200, answer.headers)
  },
)

/**
 * Zoom's redirect. Always answers with a redirect back to Settings, with one
 * word about how it went. While the switch is off, the same fixed error as POST.
 */
export const GET = route(
  {
    name: 'zoom-return',
    method: 'GET',
    query: z.object({ code: z.string().max(2048).optional(), state: z.string().max(4096).optional(), error: z.string().max(200).optional() }),
    looseQuery: true,
  },
  async (ctx) => {
    const request = ctx.request
    if (!env.zoomLinks()) return failure(ZOOM_OFF.status, ZOOM_OFF.code, ZOOM_OFF.message)
    const back = (outcome: string, headers: Record<string, string> = {}) =>
      new Response(null, { status: 302, headers: { location: new URL(`/app/settings?section=connectors&zoom=${outcome}`, request.url).toString(), 'cache-control': 'no-store', ...headers } })
    const clear = { 'set-cookie': clearStateCookie(request) }
    if (await limited(`addr:${ctx.address}`, MAX_PER_ADDRESS)) return back('failed', clear)
    try {
      const { outcome } = await finishConnect(request)
      return back(outcome, clear)
    } catch (error) {
      log.error('zoom connection not finished', {}, error)
      return back('failed', clear)
    }
  },
)
