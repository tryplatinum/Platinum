// The early access form's one way out: POST /api/student, action early_access
// (shared/earlyAccess.ts is the contract both sides read).
//
// The server saves the request in its own table, then emails a notice of it
// to the founders' inbox (server/earlyAccess.ts). This function answers
// `sent: true` only when the server answered that the request was saved; the
// email is the server's business, and a request it saved is safe even when the
// email failed. Nothing is kept in the browser and no third party is called.
//
//   200 { ok: true, saved: true }  → { sent: true }
//   503 not_open (no table yet)    → { sent: false, reason: 'not_open' }
//   anything else: no network, a timeout, any other status, an answer that
//   does not read as saved         → { sent: false, reason: 'failed' }
//
// It never throws. Landing code: it imports only shared/ (Zod), never the
// workspace's store or the Supabase client.

import { EARLY_ACCESS_ACTION, EARLY_ACCESS_COUNSELORS, EARLY_ACCESS_EMAIL, EARLY_ACCESS_LIMITS, EARLY_ACCESS_NOT_OPEN, EarlyAccessSaved, hasNul, type EarlyAccessCounselors } from '../../shared/earlyAccess'

export interface EarlyAccessRequest {
  name: string
  email: string
  practice: string
  /** 'Just me' | '2 to 5' | '6 to 10' | 'More than 10', the contract's four. */
  counselors: EarlyAccessCounselors
  /** The hidden field a person never fills. Sent as typed; the server drops a request that fills it. */
  website: string
}

/** `sent: true` only after the server answered that the request was saved. `not_open`: there is nowhere to save it yet. `failed`: it was not saved; try again. */
export type EarlyAccessResult = { sent: true } | { sent: false; reason: 'not_open' | 'failed' }

/** How long the form waits for the server before it says the request failed. */
export const EARLY_ACCESS_TIMEOUT_MS = 15_000

/** Problems with what was typed, by field. Empty when the request could be sent. The limits are the server's own. */
export function checkEarlyAccess(request: EarlyAccessRequest): Partial<Record<keyof EarlyAccessRequest, string>> {
  const problems: Partial<Record<keyof EarlyAccessRequest, string>> = {}
  const name = request.name.trim()
  const email = request.email.trim()
  const practice = request.practice.trim()
  if (!name || hasNul(name)) problems.name = 'Enter your name.'
  else if (name.length > EARLY_ACCESS_LIMITS.name) problems.name = `Shorten your name to ${EARLY_ACCESS_LIMITS.name} characters or fewer.`
  if (!email) problems.email = 'Enter your work email.'
  else if (email.length > EARLY_ACCESS_LIMITS.email || !EARLY_ACCESS_EMAIL.test(email)) problems.email = 'That does not look like an email address. Check it for a missing @ or dot.'
  if (!practice || hasNul(practice)) problems.practice = 'Enter the name of your practice.'
  else if (practice.length > EARLY_ACCESS_LIMITS.practice) problems.practice = `Shorten the practice name to ${EARLY_ACCESS_LIMITS.practice} characters or fewer.`
  if (!(EARLY_ACCESS_COUNSELORS as readonly string[]).includes(request.counselors)) problems.counselors = 'Choose how many counselors work in your practice.'
  return problems
}

export async function requestEarlyAccess(request: EarlyAccessRequest): Promise<EarlyAccessResult> {
  const failed: EarlyAccessResult = { sent: false, reason: 'failed' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), EARLY_ACCESS_TIMEOUT_MS)
  try {
    const res = await fetch('/api/student', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Exactly the contract's keys: the server refuses any other.
      body: JSON.stringify({
        action: EARLY_ACCESS_ACTION,
        name: request.name,
        email: request.email,
        practice: request.practice,
        counselors: request.counselors,
        // The hidden field, cut to what the server reads, so a filled one is still answered as saved and dropped.
        website: String(request.website ?? '').slice(0, EARLY_ACCESS_LIMITS.website),
      }),
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    })
    const body: unknown = await res.json().catch(() => undefined)
    if (res.ok && EarlyAccessSaved.safeParse(body).success) return { sent: true }
    if (res.status === 503 && (body as { code?: unknown } | undefined)?.code === EARLY_ACCESS_NOT_OPEN) return { sent: false, reason: 'not_open' }
    return failed
  } catch {
    return failed
  } finally {
    clearTimeout(timer)
  }
}
