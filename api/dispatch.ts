// POST /api/dispatch — send this firm's due queued messages.
//
// Who may call it: a signed-in firm member (identify()). The service role does
// the status updates. Nothing outside this path calls a transport.
//
// The request has no body. The front door (server/http.ts) refuses one over a
// kilobyte, limits by address and by person, and shapes every refusal.

import { dispatchFirm } from '../server/dispatch.js'
import { member, ok, route } from '../server/http.js'

export const config = { maxDuration: 60 }

/** The browser calls this after each approval and on a timer: a few a minute. */
const MAX_PER_ADDRESS = 240
const MAX_PER_USER = 120

export const POST = route(
  {
    name: 'dispatch',
    method: 'POST',
    body: 'ignore',
    maxBytes: 1_024,
    limit: { address: MAX_PER_ADDRESS },
    needs: ['auth', 'service'],
    messages: { server: ['server', 'Something went wrong. Try again.'], notConfigured: ['not_configured', 'The server cannot send messages yet.'] },
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, unauthorized: 'Sign in again to send messages.' })
    const summary = await dispatchFirm(caller.firmId)
    return ok({ ok: true, ...summary })
  },
)
