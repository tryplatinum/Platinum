// The one way the server writes a log line.
//
//   log.error('event not written', { action }, error)
//   log.info('request', { status: 200, ms: 41 })
//
// Every line is one JSON object on one line:
//
//   { "level": "error", "event": "event not written", "route": "documents", "action": "upload",
//     "requestId": "…", "firmId": "…", "userId": "…", "ms": 41, "error": "…", "code": "23505" }
//
// What a line may hold is decided by rule, not by care at each call site:
//
//   * The route, action, request id, firm id and user id come from the request
//     being handled (server/http.ts puts them here); a caller cannot add them.
//   * Other fields are kept only when their name is in FIELDS, and a value is
//     kept only when it is a number, a boolean, or a short plain token
//     (letters, digits and . _ : / -) that is not a link. Anything else is dropped, so a name, an
//     address, a phone number, a message body, notes or a prompt cannot ride in
//     a field by accident.
//   * An error is reduced to its code, its status and its message, and the
//     message goes through scrub(): email addresses, phone numbers, bearer
//     tokens, JWTs, API keys, everything in a link after its host, long hex or base64 runs, quoted values and the
//     "Key (column)=(value)" part of a database error are replaced. A
//     PostgREST error's `details` and `hint`, which can quote row values, are
//     never read.
//
// This file is the only place under api/ and server/ that calls console.*.

import { AsyncLocalStorage } from 'node:async_hooks'

export interface RequestContext {
  requestId: string
  route: string
  action?: string
  firmId?: string
  userId?: string
  started: number
}

const store = new AsyncLocalStorage<RequestContext>()

/** Runs `work` as one request: every log line inside it carries the request's route, id, action and caller. */
export function withRequest<T>(context: Omit<RequestContext, 'started'>, work: () => T): T {
  return store.run({ ...context, started: Date.now() }, work)
}

/** The request being handled, if any. */
export const currentRequest = (): RequestContext | undefined => store.getStore()

/** Records who is asking, once they are known. Only ids: never a name or an address. */
export function setCaller(firmId: string | undefined, userId: string | undefined): void {
  const context = store.getStore()
  if (!context) return
  if (firmId && TOKEN.test(firmId)) context.firmId = firmId
  if (userId && TOKEN.test(userId)) context.userId = userId
}

/** Records the action a route was asked for ("upload", "claim"), when it is a plain word. */
export function setAction(action: unknown): void {
  const context = store.getStore()
  if (context && typeof action === 'string' && ACTION.test(action)) context.action = action
}

const ACTION = /^[a-z][a-z0-9_]{0,40}$/
/** A short plain token: an id, a code, a status word, a setting's name. */
const TOKEN = /^[A-Za-z0-9._:/-]{1,80}$/

/** The only field names a line may carry besides the request's own. */
const FIELDS = new Set([
  'status',
  'outcome',
  'ms',
  'code',
  'count',
  'kind',
  'step',
  'tool',
  'round',
  'tokensIn',
  'tokensOut',
  'modelMs',
  'toolMs',
  'tools',
  'setting',
  'transport',
  'channel',
  'outboxId',
  'jobId',
  'documentId',
  'providerMessageId',
  'to',
  'bodyLength',
  'attempt',
  'timeoutMs',
  // A request the model's API refused (server/claude.ts requestHint): the error type, the parameter path it named,
  // which of a fixed list of words its message held, and its request id. Never the message's text.
  'errorType',
  'param',
  'hint',
  'requestRef',
  // The morning summary (server/dailyBrief/run.ts): counts only.
  'facts',
  'lines',
  'dropped',
  'unmatched',
  'writes',
])

/** Fields whose value has been masked already by the caller's own rule (a recipient through maskRecipient). */
const MASKED = new Set(['to'])

type Value = string | number | boolean | null | undefined
export type Fields = Record<string, Value | readonly string[]>

function keep(name: string, value: Value | readonly string[]): Value | string[] | undefined {
  if (!FIELDS.has(name)) return undefined
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    const list = value.filter((item): item is string => typeof item === 'string' && TOKEN.test(item)).slice(0, 20)
    return list.length ? list : undefined
  }
  if (typeof value !== 'string') return undefined
  // maskRecipient's shapes only: "n…@example.com" (first letter and domain) or "…0147" (last four digits).
  if (MASKED.has(name)) return /^[^\s@…]?…@[A-Za-z0-9.-]{1,80}$|^…\d{0,4}$/.test(value) ? value : undefined
  // A link is never a token: a meeting link can carry a passcode in its path.
  return TOKEN.test(value) && !value.includes('://') ? value : undefined
}

/**
 * Takes out of free text everything that could name or reach a person, or open
 * an account. What is left is the shape of the message ("upload row failed:
 * duplicate key value violates unique constraint "documents_path_key"").
 */
export function scrub(text: string): string {
  return (
    text
      // A database error's "Key (column)=(value)" quotes the row.
      .replace(/(Key \([^)]*\)=)\([^)]*\)/gi, '$1(…)')
      .replace(/(Failing row contains )\(.*?\)/gi, '$1(…)')
      // Tokens and keys before anything that might split them.
      .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [token]')
      .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]+)?/g, '[jwt]')
      .replace(/\bsk-ant-[A-Za-z0-9_-]+/g, '[key]')
      .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[key]')
      .replace(/\bGOCSPX-[A-Za-z0-9_-]+/g, '[key]')
      .replace(/\b1\/\/[A-Za-z0-9_-]{10,}/g, '[token]')
      .replace(/\bya29\.[A-Za-z0-9_.-]+/g, '[token]')
      .replace(/-----BEGIN [A-Z ]+-----[\s\S]*?(-----END [A-Z ]+-----|$)/g, '[key]')
      // A link may carry a token or a meeting's passcode anywhere after its host: only the host is kept.
      .replace(/\bhttps?:\/\/[^\s"'<>)]+/gi, (url) => `${/^https?:\/\/[^/?#]*/i.exec(url)?.[0] ?? 'https://'}/…`)
      // People.
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .replace(/(?<![\w-])\+?\d[\d\s().-]{6,}\d(?![\w-])/g, (run) => (run.replace(/\D/g, '').length >= 7 ? '[number]' : run))
      // Long runs that look like secrets or ids of things that are not ours to show.
      .replace(/\b[0-9a-f]{32,}\b/gi, '[hex]')
      .replace(/\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}={0,2}/g, '[long]')
      // A quoted value: kept only when it is a database identifier ("documents_path_key").
      .replace(/"([^"]{0,200})"/g, (all, inner: string) => (/^[a-z_][a-z0-9_.]{0,62}$/.test(inner) ? all : '"…"'))
      .replace(/'([^']{0,200})'/g, (all, inner: string) => (/^[a-z_][a-z0-9_.]{0,62}$/.test(inner) ? all : "'…'"))
      // eslint-disable-next-line no-control-regex -- control characters are what this removes
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .slice(0, 300)
  )
}

/** The parts of an error a line may carry. Never `details`, `hint`, a stack or the object itself. */
export function errorFields(error: unknown): { error: string; code?: string; status?: number } {
  if (error === undefined || error === null) return { error: 'unknown' }
  if (typeof error === 'string') return { error: scrub(error) }
  if (typeof error !== 'object') return { error: 'unknown' }
  const e = error as { message?: unknown; code?: unknown; status?: unknown; name?: unknown }
  const out: { error: string; code?: string; status?: number } = { error: typeof e.message === 'string' && e.message ? scrub(e.message) : 'unknown' }
  if ((typeof e.code === 'string' || typeof e.code === 'number') && TOKEN.test(String(e.code))) out.code = String(e.code)
  if (typeof e.status === 'number' && Number.isFinite(e.status)) out.status = e.status
  return out
}

type Level = 'debug' | 'info' | 'warn' | 'error'

/** The line as it will be written, for checks. */
export function line(level: Level, event: string, fields: Fields = {}, error?: unknown): Record<string, unknown> {
  const context = store.getStore()
  const out: Record<string, unknown> = { level, event: scrub(event).slice(0, 120) }
  if (context) {
    out.route = context.route
    if (context.action) out.action = context.action
    out.requestId = context.requestId
    if (context.firmId) out.firmId = context.firmId
    if (context.userId) out.userId = context.userId
  }
  for (const [name, value] of Object.entries(fields)) {
    const kept = keep(name, value)
    if (kept !== undefined) out[name] = kept
  }
  if (error !== undefined) Object.assign(out, errorFields(error))
  return out
}

function write(level: Level, event: string, fields?: Fields, error?: unknown): void {
  const text = JSON.stringify(line(level, event, fields, error))
  if (level === 'error') console.error(text)
  else if (level === 'warn') console.warn(text)
  else if (level === 'debug') console.debug(text)
  else console.log(text)
}

export const log = {
  debug: (event: string, fields?: Fields) => write('debug', event, fields),
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields, error?: unknown) => write('warn', event, fields, error),
  error: (event: string, fields?: Fields, error?: unknown) => write('error', event, fields, error),
}
