// /api/google: a counselor's Google connection and their Drive.
//
//   POST { action, ... }   for signed-in members of a firm. The same caller
//                          check and rate limits as /api/documents: the request
//                          carries Authorization: Bearer <Supabase access token>,
//                          verified with Supabase on every call.
//   GET  ?code=&state=     where Google sends the person back after consent.
//                          It is a plain page load with no Authorization header,
//                          so it is trusted only for what its signed `state`
//                          says, and only in the browser that started it.
//
// Each action's body is checked against its own schema before anything runs:
// an unknown action or an unknown key is refused.
//
// This file is only the HTTP handler. What each action does lives in
// server/google/. No token ever leaves the server: not in an answer, a log or
// an error message. Nothing here logs file names, folder names or addresses.

import { z } from 'zod'
import { calendarEventsInput, calendarPutInput, calendarRemoveInput } from '../shared/calendar.js'
import { browseInput, connectInput, folderInput, foldersInput, importInput, linkInput, syncInput } from '../shared/google.js'
import { suggestCalendarEntries } from '../server/billingCalendar.js'
import { FileError } from '../server/documentSorting.js'
import { putEvent, readCalendar, removeEvent } from '../server/google/calendar.js'
import { GoogleError, calendarOff, pickerTokenFor, clearStateCookie, connectionStatus, disconnect, finishConnect, repliesOff, scopesOf, startConnect } from '../server/google/connection.js'
import { checkReplies } from '../server/google/replies.js'
import { browseDrive } from '../server/google/drive.js'
import { importDriveFile, importRemovedAgain, linkFolder, listFolders, syncFolder, unlinkFolder } from '../server/google/driveFiles.js'
import { DRIVE_CHECK_MAX, driveCheck, savePdfCopy, updateCopy } from '../server/google/driveCheck.js'
import { HttpError, failure, member, ok, route, type Ctx, type Member } from '../server/http.js'
import { limited } from '../server/rateLimit.js'
import { log } from '../server/log.js'

export const config = { maxDuration: 60 }

/** Requests per person per five minutes. A long sync is a few calls a minute. */
const MAX_PER_USER = 120
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 240
const MAX_BODY_BYTES = 20_000

type Answer = { data: unknown; headers?: Record<string, string> }

/** The body, checked against the action's shape. A body that does not fit, or has a key the action does not take, is refused with nothing echoed back. */
const checked = <T,>(ctx: Ctx, shape: z.ZodType<T>): T => ctx.body(shape, { also: ['action'], invalid: ['refused', 'That request was not understood.'] })
const NOTHING = z.object({})
const driveCheckInput = z.object({ ids: z.array(z.uuid()).min(1).max(DRIVE_CHECK_MAX) })
const driveDocInput = z.object({ documentId: z.uuid(), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })

/** One function per action. Each gets the verified caller and the request's front door. */
const ACTIONS: Record<string, (caller: Member, ctx: Ctx) => Promise<Answer>> = {
  /** The connected address and what it may do. Never a token. */
  status: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await connectionStatus(caller) }
  },
  /** A short-lived access token so the browser can open the Google Picker. Never a refresh token. */
  picker: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: { token: await pickerTokenFor({ userId: caller.userId, firmId: caller.firmId }) } }
  },
  /** The address of Google's consent screen, and the cookie that ties the answer to this browser. */
  connect: async (caller, ctx) => {
    // What is already on stays on: a new consent replaces the grant, so it is asked for again.
    const { url, setCookie } = startConnect(caller, ctx.request, { ...checked(ctx, connectInput), keep: await scopesOf(caller) })
    return { data: { url }, headers: { 'set-cookie': setCookie } }
  },
  /** Revokes the grant at Google, then deletes our row. */
  disconnect: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await disconnect(caller) }
  },
  /** One page of the Drive panel, live from Google. Not saved. */
  browse: async (caller, ctx) => ({ data: await browseDrive({ userId: caller.userId, firmId: caller.firmId }, checked(ctx, browseInput)) }),
  /** Copies one picked file into storage. It then waits for the counselor like an upload. */
  import: async (caller, ctx) => ({ data: await importDriveFile(caller, checked(ctx, importInput)) }),
  folders: async (caller, ctx) => ({ data: await listFolders(caller, checked(ctx, foldersInput).studentId) }),
  link: async (caller, ctx) => ({ data: await linkFolder(caller, checked(ctx, linkInput)) }),
  unlink: async (caller, ctx) => ({ data: await unlinkFolder(caller, checked(ctx, folderInput).id) }),
  /** One bounded batch of a linked folder's sync. The browser calls again while `more` is true. */
  sync: async (caller, ctx) => ({ data: await syncFolder(caller, checked(ctx, syncInput)) }),
  /** The counselor's own events in a range, read live for the screen. Not saved. */
  calendar_events: async (caller, ctx) => ({ data: await readCalendar(caller, checked(ctx, calendarEventsInput)) }),
  /** Makes or updates the one event for a meeting. No guests, no notifications. With MEET_LINKS=on it may answer the meeting's Meet link. */
  calendar_put: async (caller, ctx) => {
    const input = checked(ctx, calendarPutInput)
    return { data: await putEvent(caller, ctx.request, input.meetingId, { meet: input.meet }) }
  },
  /** Removes the event Platinum made for a meeting. An event it did not make is left alone. */
  calendar_remove: async (caller, ctx) => ({ data: await removeEvent(caller, checked(ctx, calendarRemoveInput)) }),
  /** Billing's suggestions from the caller's own calendar: makes their to_confirm entries and answers only how many. No event's title, place or time is answered. */
  billing_suggestions: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await suggestCalendarEntries(caller) }
  },
  /** Stops using the calendar. Meetings are untouched. */
  calendar_off: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await calendarOff(caller) }
  },
  /** Stops showing replies. Replies already stored stay in their threads. */
  replies_off: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await repliesOff(caller) }
  },
  /**
   * Looks for replies in the caller's own conversations: the ones Platinum started from their Gmail, and nothing
   * else in the mailbox. Answers only how many were added. Does nothing unless the server and the counselor both turned it on.
   */
  replies_check: async (caller, ctx) => {
    checked(ctx, NOTHING)
    return { data: await checkReplies(caller) }
  },
  /** How these documents of one student stand against Drive, through the caller's own connection only. Writes drive_state; answers the rows. */
  drive_check: async (caller, ctx) => ({ data: await driveCheck(caller, checked(ctx, driveCheckInput)) }),
  /** "Update the copy from Drive": the stored copy's bytes are replaced in the same row. The caller's own connection only. */
  drive_update: async (caller, ctx) => ({ data: await updateCopy(caller, checked(ctx, driveDocInput)) }),
  /** "Save a PDF copy" of a Google Doc, Sheet or Slides file kept in Drive: a separate stored file in the same folder. */
  drive_pdf: async (caller, ctx) => ({ data: await savePdfCopy(caller, checked(ctx, driveDocInput)) }),
  /** Forgets which files were deleted here, so the next sync imports them again. */
  import_removed: async (caller, ctx) => ({ data: await importRemovedAgain(caller, checked(ctx, folderInput).id) }),
}

export const POST = route(
  {
    name: 'google',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => {
      if (error instanceof GoogleError) return failure(error.status, error.code, error.message)
      if (error instanceof FileError) return failure(error.status, 'refused', error.message)
      return undefined
    },
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'google', unauthorized: 'Sign in again to use Google Drive.' })
    const name = (ctx.raw as { action?: unknown } | null)?.action
    // Only the actions listed: never a property every object has ("constructor", "toString").
    if (typeof name !== 'string' || !Object.hasOwn(ACTIONS, name)) throw new HttpError(400, 'bad_request', 'Unknown action.')
    const answer = await ACTIONS[name](caller, ctx)
    return ok({ ok: true, data: answer.data }, 200, answer.headers)
  },
)

/**
 * Google's redirect. Always answers with a redirect back to the app, with one word about how it went.
 * Google decides which other parameters it adds (scope, authuser, prompt, hd, iss), so the ones read
 * here are checked and the rest are ignored rather than refused.
 */
export const GET = route(
  {
    name: 'google-return',
    method: 'GET',
    query: z.object({ code: z.string().max(2048).optional(), state: z.string().max(4096).optional(), error: z.string().max(200).optional() }),
    looseQuery: true,
  },
  async (ctx) => {
    const request = ctx.request
    const back = (outcome: string, headers: Record<string, string> = {}) =>
      new Response(null, { status: 302, headers: { location: new URL(`/app?google=${outcome}`, request.url).toString(), 'cache-control': 'no-store', ...headers } })
    // However it ends, the one-time cookie is cleared, so its state cannot be used again.
    const clear = { 'set-cookie': clearStateCookie(request) }
    if (await limited(`addr:${ctx.address}`, MAX_PER_ADDRESS)) return back('failed', clear)
    try {
      const { outcome } = await finishConnect(request)
      return back(outcome, clear)
    } catch (error) {
      log.error('google connection not finished', {}, error)
      return back('failed', clear)
    }
  },
)
