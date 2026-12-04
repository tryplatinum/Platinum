// /api/phone: texts from a counselor's own iPhone.
//
//   POST { action, ... }
//
// Three kinds of caller, told apart by the action:
//
//   * the phone ("claim", "report"), with Authorization: Bearer <device key>.
//     The key is hashed and looked up; the server stores only the hash. A
//     hand-built Apple Shortcut depends on the exact shape of these answers,
//     so they are flat objects and "claim" always has `next`. The Shortcut's
//     request is read as JSON whatever its content type says, and a key it
//     adds is dropped rather than refused, so a working Shortcut keeps working.
//   * the setup page ("pair"), with a setup code and no sign-in. Limited
//     tightly by address, because a setup code is short.
//   * the signed-in counselor (everything else), checked the same way as
//     /api/google: Authorization: Bearer <Supabase access token>, verified
//     with Supabase on every call. Each body is checked against its schema and
//     an unknown key is refused.
//
// This file is only the HTTP handler. What each action does lives in
// server/phoneGateway/. Nothing here sends a text: the phone does, after it
// claims a job the dispatcher made. No answer but `connect` holds a device
// key, and nothing logs a key, a number or message text.

import { z } from 'zod'
import { cancelInput, connectInput, numberInput, pairInput, reportInput, resolveInput } from '../shared/phoneGateway.js'
import { PhoneError } from '../server/phoneGateway/config.js'
import { cancelWaiting, connectPhone, disconnectPhone, pairWithCode, phoneStatus, resolveUnknown, saveOwnNumber, sendTest, wakeNow } from '../server/phoneGateway/counselor.js'
import { claimNext, deviceForKey, pairAgainBody, report } from '../server/phoneGateway/device.js'
import { HttpError, failure, limit, member, ok, route, type Ctx, type Member } from '../server/http.js'
import { limited } from '../server/rateLimit.js'

export const config = { maxDuration: 60 }

/** Requests per address per five minutes, counted before any key or sign-in is checked. */
const MAX_PER_ADDRESS = 240
/** Requests per counselor per five minutes. */
const MAX_PER_USER = 120
/** Requests per phone per five minutes. The Shortcut loops, so a burst is a few calls per text. */
const MAX_PER_DEVICE = 120
/** Setup codes tried per address per fifteen minutes. A code is short, so guessing is held back hard. */
const MAX_PAIRS = 10
const MAX_BODY_BYTES = 10_000

const NOTHING = z.object({})

/** The body, checked against the action's shape. A body that does not fit is refused with nothing echoed back. */
const checked = <T,>(ctx: Ctx, shape: z.ZodType<T>): T => ctx.body(shape, { also: ['action'], invalid: ['refused', 'That request was not understood.'] })

/** What the signed-in counselor may ask for. Each answers with the phone's status as it now is, except `connect`. */
const COUNSELOR: Record<string, (caller: Member, ctx: Ctx) => Promise<unknown>> = {
  status: (caller, ctx) => {
    checked(ctx, NOTHING)
    return phoneStatus(caller)
  },
  /** The one answer that holds a device key, and it holds it once. */
  connect: (caller, ctx) => connectPhone(caller, checked(ctx, connectInput)),
  number: async (caller, ctx) => {
    await saveOwnNumber(caller, checked(ctx, numberInput).phone)
    return phoneStatus(caller)
  },
  test: async (caller, ctx) => {
    checked(ctx, NOTHING)
    await sendTest(caller)
    return phoneStatus(caller)
  },
  wake: async (caller, ctx) => {
    checked(ctx, NOTHING)
    await wakeNow(caller)
    return phoneStatus(caller)
  },
  disconnect: async (caller, ctx) => {
    checked(ctx, NOTHING)
    await disconnectPhone(caller)
    return phoneStatus(caller)
  },
  resolve: async (caller, ctx) => {
    await resolveUnknown(caller, checked(ctx, resolveInput))
    return phoneStatus(caller)
  },
  cancel: async (caller, ctx) => {
    await cancelWaiting(caller, checked(ctx, cancelInput).outboxId)
    return phoneStatus(caller)
  },
}

async function fromPhone(action: 'claim' | 'report', ctx: Ctx): Promise<Response> {
  const device = await deviceForKey(ctx.request)
  // Unknown, revoked, and expired keys get the same answer, and a Shortcut that reads `next` stops.
  if (device === 'pair_again') return ok(pairAgainBody(), 401)
  if (await limited(`phone:${device.id}`, MAX_PER_DEVICE)) return ok({ next: 'none' }, 429)
  if (action === 'claim') return ok(await claimNext(device))
  // A key the Shortcut adds is dropped, not refused: the Shortcut was built by hand and is not ours to change.
  const parsed = reportInput.safeParse(ctx.raw)
  if (!parsed.success) return ok({ ok: false }, 400)
  return (await report(device, parsed.data)) ? ok({ ok: true }) : ok({ ok: false }, 409)
}

export const POST = route(
  {
    name: 'phone',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    // The Shortcut's content type is whatever Shortcuts sends; the browser's actions check it below.
    body: 'lenient',
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth', 'service'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => (error instanceof PhoneError ? failure(error.status, 'refused', error.message) : undefined),
  },
  async (ctx) => {
    const name = (ctx.raw as { action?: unknown } | null)?.action
    const action = typeof name === 'string' ? name : ''
    try {
      if (action === 'claim' || action === 'report') return await fromPhone(action, ctx)

      // Everything else comes from a page in the browser, which always says it sends JSON.
      if (!/^application\/json\b/i.test((ctx.request.headers.get('content-type') ?? '').trim())) throw new HttpError(415, 'bad_request', 'The request must be sent as JSON.')
      if (action === 'pair') {
        await limit(ctx, `phone-pair:${ctx.address}`, MAX_PAIRS, 900)
        return ok({ ok: true, data: await pairWithCode(checked(ctx, pairInput).code) })
      }

      const handler = Object.hasOwn(COUNSELOR, action) ? COUNSELOR[action] : undefined
      if (!handler) throw new HttpError(400, 'bad_request', 'Unknown action.')
      const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'phone-user', unauthorized: 'Sign in again to set up your phone.' })
      return ok({ ok: true, data: await handler(caller, ctx) })
    } catch (error) {
      // The phone is always answered with a flat object it can read.
      if (action === 'claim' && !(error instanceof HttpError)) {
        console.error(`[phone] ${ctx.requestId}:`, error instanceof Error ? error.message : 'unknown')
        return ok({ next: 'none' }, 500)
      }
      throw error
    }
  },
)
