// What a parent's invoice page reads: the page POST /api/student answers, as
// its action `invoice_page`, for the secret in their link, `/invoice#<secret>`. No sign-in: the secret is the only
// credential, so it goes in the body of one POST and nowhere else, never in an
// address, a log, storage or an error. No student token or sign-in is sent.
//
// The answer is checked against the contract before the page draws it, and
// anything past the contract is dropped. A refusal is either "this link opens
// nothing" (unknown, revoked, malformed) or "it could not be read just now".
//
// The preview has no server: it sets its own backend with setInvoiceLinkBackend.

import { INVOICE_ACTION, INVOICE_SECRET, InvoiceRequest, ParentInvoicePage } from '../../shared/billing'
import { bodyOf, checkReply } from '../lib/reply'

export type InvoiceLinkRead = { ok: true; page: ParentInvoicePage } | { ok: false; reason: 'not_found' | 'failed' }

export interface InvoiceLinkBackend {
  read(secret: string): Promise<InvoiceLinkRead>
}

/** The student link's function serves the parent's page too: a deployment holds only twelve functions. */
export const INVOICE_ENDPOINT = '/api/student'

/** The secret in a link's fragment ("#abc…" or "abc…"), or undefined when it is not one. */
export function invoiceSecretOf(hash: string): string | undefined {
  const secret = hash.startsWith('#') ? hash.slice(1) : hash
  return INVOICE_SECRET.test(secret) ? secret : undefined
}

/** The route's refusals that mean the link opens nothing: an unknown or revoked secret, or one the server would not take. */
const NOT_FOUND_CODES = new Set(['not_found', 'revoked', 'invalid', 'bad_request'])

export const httpInvoiceLinkBackend: InvoiceLinkBackend = {
  async read(secret) {
    const body = InvoiceRequest.safeParse({ action: INVOICE_ACTION, secret })
    if (!body.success) return { ok: false, reason: 'not_found' }
    let res: Response
    try {
      res = await fetch(INVOICE_ENDPOINT, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body.data),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      return { ok: false, reason: 'failed' }
    }
    const reply = checkReply(await bodyOf(res), ParentInvoicePage)
    if (reply.ok) return { ok: true, page: reply.data }
    if (res.status === 404 || res.status === 410 || (res.status === 400 && NOT_FOUND_CODES.has(reply.code)) || reply.code === 'not_found' || reply.code === 'revoked') return { ok: false, reason: 'not_found' }
    return { ok: false, reason: 'failed' }
  },
}

let backend: InvoiceLinkBackend = httpInvoiceLinkBackend

export function setInvoiceLinkBackend(next: InvoiceLinkBackend): void {
  backend = next
}

/** The parent's page for this secret. A malformed secret is refused here, with no request. Never throws. */
export async function readInvoicePage(secret: string): Promise<InvoiceLinkRead> {
  if (!INVOICE_SECRET.test(secret)) return { ok: false, reason: 'not_found' }
  try {
    const answer = await backend.read(secret)
    if (!answer.ok) return answer
    // A backend set from elsewhere is held to the same contract as the server's answer.
    const page = ParentInvoicePage.safeParse(answer.page)
    return page.success ? { ok: true, page: page.data } : { ok: false, reason: 'failed' }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}
