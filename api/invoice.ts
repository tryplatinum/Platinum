// A parent's invoice page: POST /api/invoice with { "secret": "…" }.
//
// The secret comes from `/invoice#<secret>` in the invoice email: 32 random
// bytes, base64url. It travels only in this request's body, never in a path,
// a query string or a log, and only its SHA-256 is stored. What it opens is
// server/invoiceLink.ts: one invoice of one family, cut to the contract
// (ParentInvoicePage). An unknown secret, a revoked link, an invoice that is
// a draft or void, and an archived student all get the same 404.
//
// Requests are limited by address, by the secret and by its first characters,
// and links that open nothing are counted per address, as for a student link
// (api/student.ts). A secret that is not well formed is one of those links,
// counted and answered alike. Nothing here says which limit it was.
//
// The front door (server/http.ts) caps the body, checks it is JSON and has no
// other key, and shapes every refusal.

import { z } from 'zod'
import { InvoiceRequest } from '../shared/billing.js'
import { HttpError, limit, ok, route, type Ctx } from '../server/http.js'
import { hashSecret, invoicePage } from '../server/invoiceLink.js'
import { limited } from '../server/rateLimit.js'

const MAX_PER_ADDRESS = 60
const MAX_PER_SECRET = 30
// Guessing. A secret is 32 random bytes, so a guess cannot succeed by chance;
// these stop anyone from trying at volume.
const MAX_MISSES_PER_ADDRESS = 20
const MISS_WINDOW_SECONDS = 15 * 60
const PREFIX_LENGTH = 8

/** A link that opens nothing. Counted per address; past the limit the answer is "too many", whatever the link. */
async function miss(ctx: Ctx): Promise<HttpError> {
  if (await limited(`invoice-miss:${ctx.address}`, MAX_MISSES_PER_ADDRESS, MISS_WINDOW_SECONDS)) return new HttpError(429, ...ctx.messages.rateLimited)
  return new HttpError(404, 'not_found', 'This link does not work. Ask the firm for a new one.')
}

export const POST = route(
  {
    name: 'invoice',
    method: 'POST',
    maxBytes: 1_024,
    limit: { address: MAX_PER_ADDRESS },
    needs: ['service'],
  },
  async (ctx) => {
    // Any value for the one key passes the front door; one that is not a secret is a miss, as for a student link.
    const sent = ctx.body(z.object({ secret: z.unknown().optional() }))
    const parsed = InvoiceRequest.safeParse(sent)
    if (!parsed.success) throw await miss(ctx)
    const { secret } = parsed.data
    await limit(ctx, `invoice-secret:${hashSecret(secret)}`, MAX_PER_SECRET)
    await limit(ctx, `invoice-prefix:${secret.slice(0, PREFIX_LENGTH)}`, MAX_PER_SECRET)
    const page = await invoicePage(secret)
    if (!page) throw await miss(ctx)
    return ok({ ok: true, data: page })
  },
)
