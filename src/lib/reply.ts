// What came back from one of our own routes, checked before anything uses it.
//
// Every route answers `{ ok: true, data }` or `{ ok: false, code, message }`
// (server/http.ts). A body that is not JSON, is cut off, or does not have that
// shape (a proxy's error page, a deploy halfway through) becomes a plain failure
// with one sentence, never an exception from deep inside a screen. Where the
// shared folder has a schema for the data, the data is checked against it too.

import type { z } from 'zod'

/** Said when an answer came back that the app cannot read. */
export const UNREADABLE = 'The server did not answer as expected. Try again.'

export type Checked<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

/** The body as JSON, or undefined when it is not JSON. Never throws. */
export async function bodyOf(res: Response): Promise<unknown> {
  try {
    const text = await res.text()
    return text ? (JSON.parse(text) as unknown) : undefined
  } catch {
    return undefined
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The route's answer, checked. `data` is the schema for `data` when there is one;
 * without it, the shape of `data` is the route's (written in this repository and
 * typed at both ends) and only the envelope is checked.
 */
export function checkReply<T>(body: unknown, data?: z.ZodType<T>): Checked<T> {
  if (!isRecord(body) || typeof body.ok !== 'boolean') return { ok: false, code: 'server', message: UNREADABLE }
  if (body.ok === false) {
    const message = typeof body.message === 'string' && body.message.trim() ? body.message : UNREADABLE
    return { ok: false, code: typeof body.code === 'string' ? body.code : 'server', message }
  }
  if (!data) return { ok: true, data: body.data as T }
  const parsed = data.safeParse(body.data)
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: 'server', message: UNREADABLE }
}

/** `bodyOf` then `checkReply`. */
export async function readReply<T>(res: Response, data?: z.ZodType<T>): Promise<Checked<T>> {
  return checkReply(await bodyOf(res), data)
}
