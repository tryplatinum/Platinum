// What a parent's private invoice link opens, for POST /api/student with the
// action invoice_page (api/student.ts). A parent has no sign-in: the secret in
// `/invoice#<secret>` is the whole credential, as a student link's token is
// (server/studentLink.ts), though the two share no limit and no lookup. That
// makes this file the boundary for parents:
//
//   * the secret is never stored or logged: only its SHA-256 is sent to the
//     database, as the argument of invoice_page(), which only the service
//     role may call;
//   * invoice_page() answers one invoice of one family, or null for an
//     unknown or revoked link, for an invoice that is a draft or void, and
//     for an archived student;
//   * the answer is parsed with ParentInvoicePage before it goes anywhere, so
//     a field the contract does not name is dropped, and an answer that does
//     not fit it is an error, never a page;
//   * the secret is made here too, by the dispatcher as it sends the invoice's
//     email (newInvoiceLink): only its hash is kept, through
//     invoice_link_for_send(), and the secret goes only into the text handed
//     to the transport.

import { createHash, randomBytes } from 'node:crypto'
import { INVOICE_SECRET, ParentInvoicePage } from '../shared/billing.js'
import { serviceClient } from './supabase.js'

/** SHA-256 of the secret, in hex. The raw secret is never written down. */
export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex')

/** invoice_page() and invoice_link_for_send() are not in src/lib/database.types.ts until `npm run db:types` runs after the billing migration. */
type Rpc = {
  rpc(fn: 'invoice_page', args: { p_secret_hash: string }): PromiseLike<{ data: unknown; error: { code?: string } | null }>
  rpc(fn: 'invoice_link_for_send', args: { p_outbox_id: string; p_secret_hash: string }): PromiseLike<{ data: unknown; error: { code?: string } | null }>
}

/**
 * A new link for the invoice whose email is the outbox row `outboxId`, made
 * as that row is sent: 32 random bytes, base64url. The database keeps only
 * its hash and revokes the invoice's earlier links, and refuses unless the row
 * is that approved invoice's message and is being sent. Returns the secret,
 * for the text handed to the transport only. Throws when it is refused or
 * the database cannot be reached, so the message fails rather than going out
 * with no working link.
 */
export async function newInvoiceLink(outboxId: string): Promise<string> {
  const secret = randomBytes(32).toString('base64url')
  if (!INVOICE_SECRET.test(secret)) throw new Error('invoice link could not be made')
  const { data, error } = await (serviceClient() as unknown as Rpc).rpc('invoice_link_for_send', { p_outbox_id: outboxId, p_secret_hash: hashSecret(secret) })
  if (error) throw Object.assign(new Error('invoice link could not be saved'), { code: error.code })
  if (data !== true) throw new Error('This invoice is no longer approved, so its link was not made.')
  return secret
}

/** The page a secret opens, or undefined when it opens nothing. Throws when the database cannot be read or answers outside the contract. */
export async function invoicePage(secret: string): Promise<ParentInvoicePage | undefined> {
  const { data, error } = await (serviceClient() as unknown as Rpc).rpc('invoice_page', { p_secret_hash: hashSecret(secret) })
  // Only the code travels on: a database message is never passed to a log or a caller from here.
  if (error) throw Object.assign(new Error('invoice page lookup failed'), { code: error.code })
  if (data === null || data === undefined) return undefined
  const page = ParentInvoicePage.safeParse(data)
  if (!page.success) throw new Error('invoice page did not fit the contract')
  return page.data
}
