// The landing page's early access form: what the browser sends and what the
// server answers. Read by src/services/earlyAccess.ts (the form) and by
// api/student.ts and server/earlyAccess.ts (the server), so the two cannot
// drift apart. Zod only: no server or workspace code, so the landing page's
// chunk can import it.
//
//   POST /api/student { action: 'early_access', name, email, practice, counselors, website }
//
// The table early_access_requests holds the same limits (migration
// 20261215000030).

import { z } from 'zod'

export const EARLY_ACCESS_ACTION = 'early_access'

/** The number of counselors, as the form offers it. The table checks the same four. */
export const EARLY_ACCESS_COUNSELORS = ['Just me', '2 to 5', '6 to 10', 'More than 10'] as const
export type EarlyAccessCounselors = (typeof EARLY_ACCESS_COUNSELORS)[number]

/** The longest each field may be, in characters, after trimming. */
export const EARLY_ACCESS_LIMITS = { name: 120, email: 254, practice: 160, website: 200 } as const

/** The largest body the server reads for this action, in bytes. Every field at its limit, in Chinese, fits. */
export const EARLY_ACCESS_MAX_BYTES = 4_096

/** One plain address: something, an @, something with a dot. */
export const EARLY_ACCESS_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

const text = (max: number) => z.string().trim().min(1).max(max)

/** The body, checked on the server. `website` is the hidden field a person never fills. */
export const EarlyAccessBody = z.object({
  action: z.literal(EARLY_ACCESS_ACTION),
  name: text(EARLY_ACCESS_LIMITS.name),
  email: text(EARLY_ACCESS_LIMITS.email).regex(EARLY_ACCESS_EMAIL),
  practice: text(EARLY_ACCESS_LIMITS.practice),
  counselors: z.enum(EARLY_ACCESS_COUNSELORS),
  website: z.string().max(EARLY_ACCESS_LIMITS.website),
})
export type EarlyAccessBody = z.infer<typeof EarlyAccessBody>

/** The server's answer when the request was saved (and when the hidden field was filled: the same answer, nothing kept). */
export const EarlyAccessSaved = z.object({ ok: z.literal(true), saved: z.literal(true) })

/** The error code that means there is nowhere to save a request on this server yet. */
export const EARLY_ACCESS_NOT_OPEN = 'not_open'
