// A failed request's reference, for a person to quote when they report it.
//
// The server gives every response an x-request-id and writes its log lines
// under it (server/log.ts). When the server itself failed (5xx), the sentence a
// screen shows ends with the first eight characters, "(ref 3f9a2c1d)", so the
// line can be found. A refusal a person can act on (4xx: sign in again, too
// large, choose a student) has no reference: it would only be noise there.

/** The short reference for a response, or undefined when there is nothing to report. */
export function requestRef(res: Pick<Response, 'status' | 'headers'>, body?: unknown): string | undefined {
  if (res.status < 500) return undefined
  const fromBody = body && typeof body === 'object' && 'requestId' in body ? (body as { requestId?: unknown }).requestId : undefined
  const id = res.headers.get('x-request-id') ?? (typeof fromBody === 'string' ? fromBody : undefined)
  return id && /^[0-9a-f-]{8,}$/i.test(id) ? id.slice(0, 8) : undefined
}

/** The sentence with the reference added, when the server failed. */
export function withRef(message: string, res: Pick<Response, 'status' | 'headers'>, body?: unknown): string {
  const ref = requestRef(res, body)
  if (!ref || message.includes('(ref ')) return message
  return `${message.replace(/\s+$/, '')} (ref ${ref})`
}
