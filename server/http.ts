// The one front door every server function goes through.
//
//   export const POST = route({ name: 'ai', method: 'POST', maxBytes: 64_000, limit: { address: 120 } }, async (ctx) => {
//     const caller = await member(ctx, { perUser: 30, unauthorized: 'Sign in again to use AI drafts.' })
//     const body = ctx.body(MY_SCHEMA)            // checked; an unknown key is refused
//     return ok({ ok: true, ... })
//   })
//
// What route() does for every request, before and after the handler:
//
//   * gives it a request id (x-request-id on every response, `requestId` in
//     every error body, and requestId() for logs while it runs);
//   * refuses another method with 405;
//   * counts the caller's address against the route's limit (429);
//   * refuses a body over `maxBytes` with 413, counting the bytes as they
//     arrive, never trusting content-length;
//   * on a JSON route, refuses another content type with 415 and malformed JSON
//     with 400;
//   * checks the query string against `query` (400 on an unknown key);
//   * turns every failure into one shape, { ok: false, code, message, requestId },
//     where the message is always one written for a person: database text, a
//     stack trace or an upstream service's words never reach the caller;
//   * answers MissingSetting (server/env.ts) with 503 naming the settings;
//   * sets cache-control: no-store on everything.
//
// A route keeps its own success shapes, its own error codes and its own words:
// the screens read them. `messages` lets a route keep the code and sentence it
// used before for a refusal the front door now makes.
//
// The helpers below it:
//
//   member(ctx, …)  the signed-in member of a firm (identify()), with the
//                   route's 401 and 403 sentences and a per-user limit.
//   person(ctx, …)  a signed-in person who need not belong to a firm.
//   owner(ctx, …)   member(), refusing a counselor with 403.
//   ctx.body(s)     the parsed body checked against a Zod schema; refuses an
//                   unknown top-level key (a nested object is stripped by Zod).
//   ctx.raw         the parsed JSON before any check.
//   limit(ctx, key, max, window?)  another limit inside a handler (429).
//   HttpError       throw to answer with a given status, code and sentence.
//   personMessage() passes a database sentence on only when it was written
//                   for a person ("Choose a student first."), never Postgres's
//                   own text ("permission denied for table …").
//
// Methods a route does not export are refused by the platform (and by the dev
// server in vite.config.ts) before this file runs; route() refuses them again.

import { randomUUID } from 'node:crypto'
import type { z } from 'zod'
import { MissingSetting } from './env.js'
import { currentRequest, log, setAction, setCaller, withRequest } from './log.js'
import { DEFAULT_WINDOW_SECONDS, addressOf, limited } from './rateLimit.js'
import { authConfigured, identify, serviceConfigured, signedIn, type Caller, type Person } from './supabase.js'

export type Method = 'GET' | 'POST'
export type Member = Extract<Caller, { ok: true }>
export type SignedInPerson = Extract<Person, { ok: true }>

/** The id of the request being handled, for a log line. */
export const requestId = (): string | undefined => currentRequest()?.requestId
/** The route being handled, for a log line. */
export const routeName = (): string | undefined => currentRequest()?.route

/** A refusal with a status, a code the screens read, and a sentence for a person. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string
  /** Extra fields for the error body. Only for a route whose callers read one (the phone's `next`). */
  readonly extra?: Record<string, unknown>
  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

const BASE_HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }

/** A JSON answer. */
export function ok(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...headers } })
}

/** The one error shape. */
export function failure(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return ok({ ok: false, code, message, ...extra, requestId: requestId() }, status)
}

/**
 * A sentence from the database, passed on only when it reads as one written
 * for a person: it starts with a capital and ends with a full stop, and names
 * no table, column, function, role or policy. Postgres's own messages start in
 * lower case ("permission denied for table …", "new row violates …").
 */
export function personMessage(message: string | undefined, fallback: string): string {
  const text = (message ?? '').trim()
  if (!text || text.length > 300) return fallback
  if (!/^[A-Z“"]/.test(text) || !/[.!?”"]$/.test(text)) return fallback
  if (/\b(relation|column|function|role|policy|schema|constraint|violates|syntax|permission denied|row-level security|duplicate key|null value|operator|cast|type \w+ does not)\b/i.test(text)) return fallback
  return text
}

/** Words a route keeps for a refusal the front door makes, so a screen's reading of it does not change. */
export interface Messages {
  tooLarge?: [code: string, message: string]
  badJson?: [code: string, message: string]
  badType?: [code: string, message: string]
  invalid?: [code: string, message: string]
  rateLimited?: [code: string, message: string]
  notConfigured?: [code: string, message: string]
  server?: [code: string, message: string]
}

/** The front door's own words, for a route that sets none. */
export const DEFAULTS: Required<Messages> = {
  tooLarge: ['too_large', 'That request is too large.'],
  badJson: ['bad_request', 'The request was not valid JSON.'],
  badType: ['bad_request', 'The request must be sent as JSON.'],
  invalid: ['bad_request', 'The request was not understood.'],
  rateLimited: ['rate_limited', 'Too many requests. Wait a few minutes and try again.'],
  notConfigured: ['not_configured', 'This is not available on this server.'],
  server: ['server', 'Something went wrong. Please try again.'],
}

export interface RouteSpec {
  /** For logs and for the limit's key. */
  name: string
  method: Method
  /** The largest body this route reads, in bytes. A GET reads none. */
  maxBytes?: number
  /** When only some actions may use all of `maxBytes`: a body that does not parse is still refused with 413 above this. */
  plainMaxBytes?: number
  /**
   * A POST body: `'json'` (the default) must say application/json and parse; `'lenient'` is parsed as JSON
   * whatever its content type says (a caller we do not control); `'ignore'` is counted against `maxBytes` and
   * not parsed (a route that takes no body).
   */
  body?: 'json' | 'lenient' | 'ignore'
  /** Checked against the query string. An unknown key is refused unless `looseQuery`. */
  query?: z.ZodType
  /** Keys a caller outside our control may add to the query (Google's redirect). They are ignored, not refused. */
  looseQuery?: boolean
  /** Requests per address per window, counted before anything else. `key` keeps the counter a route used before. */
  limit?: { address: number; key?: string; window?: number }
  /** What the server must have configured, else 503 naming the settings. */
  needs?: ('auth' | 'service')[]
  /** Turns a route's own error classes into a response. Return undefined for anything else. */
  errors?: (error: unknown) => Response | undefined
  messages?: Messages
}

export interface Ctx {
  request: Request
  requestId: string
  address: string
  /** The parsed JSON body, before any check. Undefined on a GET or a route that reads no body. */
  raw: unknown
  /** The raw text of the body, for a route that reads it itself. */
  text: string
  query: Record<string, string>
  /** The body checked against `schema`. An unknown top-level key (other than `also`) is refused with the route's `invalid` words. */
  body: <T>(schema: z.ZodType<T>, options?: { also?: string[]; stripUnknown?: boolean; invalid?: [code: string, message: string] }) => T
  messages: Required<Messages>
}

/** Reads at most `max` bytes of the body, counting as it arrives. Undefined when there is more. */
async function readCapped(request: Request, max: number): Promise<string | undefined> {
  if (!request.body) return ''
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return undefined
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => undefined)
      return undefined
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** Keys in `raw` that the parsed value does not have: the ones the schema does not know. */
export function unknownKeys(raw: unknown, parsed: unknown, also: string[] = []): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const known = parsed && typeof parsed === 'object' ? new Set(Object.keys(parsed)) : new Set<string>()
  return Object.keys(raw).filter((key) => !known.has(key) && !also.includes(key))
}

/** The settings `needs` names that this server lacks. route() checks them for a whole route; a handler may check them for one action. */
export function missingFor(needs: RouteSpec['needs'] = []): string[] {
  const missing: string[] = []
  if (needs.includes('auth') && !authConfigured()) missing.push('SUPABASE_URL', 'SUPABASE_ANON_KEY')
  if (needs.includes('service') && !serviceConfigured()) missing.push(...(authConfigured() ? [] : ['SUPABASE_URL']), 'SUPABASE_SERVICE_ROLE_KEY')
  return [...new Set(missing)]
}

/** Adds the request id and no-store to a response the handler made. */
function finish(response: Response, id: string): Response {
  const headers = new Headers(response.headers)
  headers.set('x-request-id', id)
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** Wraps a handler in the front door. See the top of this file. */
export function route(spec: RouteSpec, handler: (ctx: Ctx) => Promise<Response>): (request: Request) => Promise<Response> {
  const messages: Required<Messages> = { ...DEFAULTS, ...spec.messages }
  const refuse = ([code, message]: [string, string], status: number, extra?: Record<string, unknown>) => failure(status, code, message, extra)

  return (request: Request) => {
    const id = randomUUID()
    return withRequest({ requestId: id, route: spec.name }, async () => {
      const response = await (async (): Promise<Response> => {
        try {
          if (request.method !== spec.method) {
            const answer = failure(405, 'method_not_allowed', 'This address does not take that kind of request.')
            answer.headers.set('allow', spec.method)
            return answer
          }
          const missing = missingFor(spec.needs)
          if (missing.length) throw new MissingSetting(missing)

          const address = addressOf(request)
          if (spec.limit && (await limited(`${spec.limit.key ?? `${spec.name}-addr`}:${address}`, spec.limit.address, spec.limit.window ?? DEFAULT_WINDOW_SECONDS))) return refuse(messages.rateLimited, 429)

          const url = new URL(request.url)
          const query: Record<string, string> = {}
          for (const [key, value] of url.searchParams) query[key] = value
          setAction(query.action)
          if (spec.query) {
            const parsed = spec.query.safeParse(query)
            if (!parsed.success || (!spec.looseQuery && unknownKeys(query, parsed.data).length)) return refuse(messages.invalid, 400)
          }

          let text = ''
          let raw: unknown
          if (spec.method === 'POST') {
            const kind = spec.body ?? 'json'
            const type = request.headers.get('content-type') ?? ''
            if (kind === 'json' && !/^application\/json\b/i.test(type.trim())) return refuse(messages.badType, 415)
            const read = await readCapped(request, spec.maxBytes ?? (kind === 'ignore' ? 1_024 : 20_000))
            if (read === undefined) return refuse(messages.tooLarge, 413)
            text = read
            if (kind !== 'ignore') {
              try {
                raw = JSON.parse(text)
                if (raw && typeof raw === 'object' && !Array.isArray(raw)) setAction((raw as { action?: unknown }).action)
              } catch {
                if (spec.plainMaxBytes !== undefined && Buffer.byteLength(text) > spec.plainMaxBytes) return refuse(messages.tooLarge, 413)
                return refuse(messages.badJson, 400)
              }
            }
          }

          const ctx: Ctx = {
            request,
            requestId: id,
            address,
            raw,
            text,
            query,
            messages,
            body: (schema, options = {}) => {
              const parsed = schema.safeParse(raw)
              if (!parsed.success) throw new HttpError(400, ...(options.invalid ?? messages.invalid))
              if (!options.stripUnknown && unknownKeys(raw, parsed.data, options.also).length) throw new HttpError(400, ...(options.invalid ?? messages.invalid))
              return parsed.data
            },
          }
          return await handler(ctx)
        } catch (error) {
          if (error instanceof HttpError) return failure(error.status, error.code, error.message, error.extra)
          if (error instanceof MissingSetting) return failure(503, messages.notConfigured[0], error.message)
          const mapped = spec.errors?.(error)
          if (mapped) return mapped
          // The real error stays on the server, scrubbed by log.ts: never a body, a token or an address.
          log.error('unhandled', {}, error)
          return refuse(messages.server, 500)
        }
      })()
      // One line for every request: what was asked, by whom (ids only), how it ended and how long it took.
      const started = currentRequest()?.started ?? Date.now()
      const status = response.status
      log.info('request', { status, ms: Date.now() - started, outcome: status < 400 ? 'ok' : status < 500 ? 'refused' : 'failed' })
      return finish(response, id)
    })
  }
}

/** Counts another limit inside a handler. Throws 429 with the route's words when it is over. */
export async function limit(ctx: Ctx, key: string, max: number, windowSeconds = DEFAULT_WINDOW_SECONDS, words?: [code: string, message: string]): Promise<void> {
  if (await limited(key, max, windowSeconds)) throw new HttpError(429, ...(words ?? ctx.messages.rateLimited))
}

export interface MemberOptions {
  /** Requests per member per window. */
  perUser?: number
  /** The counter's prefix; it keeps the counter the route used before. */
  userKey?: string
  window?: number
  unauthorized?: string
  noFirm?: string
  codes?: { unauthorized?: string; noFirm?: string }
}

/** The signed-in member of a firm. Who they are and their firm come from the verified token, never the body. */
export async function member(ctx: Ctx, options: MemberOptions = {}): Promise<Member> {
  const caller = await identify(ctx.request)
  if (!caller.ok) {
    if (caller.reason === 'no_firm') throw new HttpError(403, options.codes?.noFirm ?? 'no_firm', options.noFirm ?? 'Your account does not belong to a firm yet.')
    throw new HttpError(401, options.codes?.unauthorized ?? 'unauthorized', options.unauthorized ?? 'Sign in again.')
  }
  setCaller(caller.firmId, caller.userId)
  if (options.perUser) await limit(ctx, `${options.userKey ?? `${routeName()}-user`}:${caller.userId}`, options.perUser, options.window)
  return caller
}

/** member(), refusing anyone but an owner of the firm. */
export async function owner(ctx: Ctx, options: MemberOptions & { forbidden?: string } = {}): Promise<Member> {
  const caller = await member(ctx, options)
  if (caller.role !== 'owner') throw new HttpError(403, 'forbidden', options.forbidden ?? 'Only the firm’s owner can do that.')
  return caller
}

/** A signed-in person, who need not belong to a firm (accepting an invitation, a student's own sign-in). */
export async function person(ctx: Ctx, options: { perUser?: number; userKey?: string; window?: number; unauthorized?: string; code?: string } = {}): Promise<SignedInPerson> {
  const who = await signedIn(ctx.request)
  if (!who.ok) throw new HttpError(401, options.code ?? 'unauthorized', options.unauthorized ?? 'Sign in first.')
  setCaller(undefined, who.userId)
  if (options.perUser) await limit(ctx, `${options.userKey ?? `${routeName()}-user`}:${who.userId}`, options.perUser, options.window)
  return who
}
