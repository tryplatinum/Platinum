// Which addresses may be followed from a link a person saved: a task's
// attachment, a document saved as a link, a Drive file or folder, a handout.
//
// Only https:, http: and mailto: are followed. http: stays because the link
// forms have always taken it (a school page that has no https). Anything else
// (javascript:, data:, vbscript:, file:, an address with no scheme such as
// //example.org) is refused: the screens show its text, not a link. The same
// rule is used when a link is saved, so a refused address is not stored.

const SCHEME = /^(https?|mailto):/i
// Browsers drop tab, line feed and carriage return anywhere in an address, and
// C0 controls and spaces at either end. Do the same before judging it.
const DROPPED = /[\t\n\r]/g
const EDGES = /^[\p{Cc} ]+|[\p{Cc} ]+$/gu
// Anything else that is a control character makes the address unusable.
const CONTROL = /[\p{Cc}\u2028\u2029]/u

export interface SafeUrlOptions {
  /** Allow http: as well as https:. Default true; handouts and Drive pass false. */
  http?: boolean
  /** Allow mailto:. Default true. */
  mailto?: boolean
}

/** The address, normalised, when it may be followed. Undefined when it must not be. */
export function safeHref(raw: unknown, options: SafeUrlOptions = {}): string | undefined {
  if (typeof raw !== 'string') return undefined
  const text = raw.replace(DROPPED, '').replace(EDGES, '')
  if (!text || text.length > 4000 || CONTROL.test(text) || !SCHEME.test(text)) return undefined
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return undefined
  }
  const { http = true, mailto = true } = options
  if (url.protocol === 'mailto:') return mailto && url.pathname ? url.href : undefined
  if (url.protocol === 'https:' || (http && url.protocol === 'http:')) return url.hostname ? url.href : undefined
  return undefined
}

/** True when the address may be followed. */
export const isSafeHref = (raw: unknown, options?: SafeUrlOptions): boolean => safeHref(raw, options) !== undefined

/**
 * Where "Connect Google" may send the browser: Google's consent screen, or
 * (when `origin` is given) this site's own Google callback, which is what the
 * server's invented Google answers with in development.
 */
export const isGoogleConsentUrl = (raw: unknown, origin?: string): boolean => {
  const href = safeHref(raw, { http: Boolean(origin?.startsWith('http://')), mailto: false })
  if (!href) return false
  const url = new URL(href)
  if (url.protocol === 'https:' && url.hostname === 'accounts.google.com') return true
  return Boolean(origin) && url.origin === origin && url.pathname.startsWith('/api/google')
}
