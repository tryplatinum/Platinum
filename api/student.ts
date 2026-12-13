// The student's page: /api/student. Two ways in, and one page behind both:
//
//   * the link's token in the x-student-token header, as always, or
//   * Authorization: Bearer <Supabase access token> of a student sign-in.
//
//   GET   returns the student's page (see server/studentLink.ts for exactly what).
//   POST  one of three writes: mark a task done or not done, leave a progress
//         note, attach a link to a task. Returns the page again.
//         Or one of the two steps of adding a file (start_upload, finish_upload),
//         which return only what the upload needs.
//         Or one of the student platform's actions (shared/studentApi.ts):
//         essays, files and the conversation with the firm, each answering
//         { ok: true, data } with only what that action returns. The code
//         behind them is server/student/*. A file is listed or opened only
//         when the student added it or a counselor shared it, and never from a
//         folder closed to some members.
//         Or invoice_page: a parent's invoice page, which is not a student's
//         at all (see "A parent's invoice link" below).
//         Or early_access: the landing page's early access form, which is
//         not a student's either (see "The early access form" below).
//
// A student has no login. The token (32 random bytes) is the whole credential.
// Only its SHA-256 hash is stored. An unknown token and a revoked one get the
// same 404. Requests are rate limited by token, by the token's first characters
// and by address, links that open nothing are counted per address, and nothing
// here reveals which limit it was.
//
// A student sign-in is verified with Supabase, then its account is looked up
// with the service role. It is refused when a member has turned it off or the
// student is archived, on every request. After that it runs the very same page,
// write and upload code as the link: nothing more is readable, nothing more is
// writable. Requests are limited by user id and by address. A counselor's
// token has no student account behind it and gets nothing here.
//
// The front door (server/http.ts) caps the body, checks it is JSON and has no
// key the write does not take, and shapes every refusal.
//
// A parent's invoice link: POST { "action": "invoice_page", "secret": "…" }.
// It lives here, and not in a function of its own, because a deployment may
// hold only twelve functions; it shares nothing with the student's page but
// the front door. The secret comes from `/invoice#<secret>` in the invoice
// email: 32 random bytes, base64url. It travels only in this request's body,
// never in a path, a query string or a log, and only its SHA-256 is stored.
// What it opens is server/invoiceLink.ts: one invoice of one family, cut to
// the contract (ParentInvoicePage). An unknown secret, a revoked or expired
// link, an invoice that is a draft or void, and an archived student all get
// the same 404, and so does a secret that is not well formed. No student token
// or sign-in is read for it. Its limits (by address, by the secret, by its
// first characters) and its count of links that open nothing are its own,
// under keys a student link never uses, so neither can lock the other out.
//
// The early access form: POST { "action": "early_access", name, email,
// practice, counselors, website } (shared/earlyAccess.ts). It lives here for
// the same reason as the invoice link (twelve functions at most), and because
// this is the route that already answers people who are not signed in. No
// student token or sign-in is read for it. Its own limit (5 an hour from one
// address, under a key nothing else uses) and its own size cap come first;
// then server/earlyAccess.ts saves the request and emails the founders' inbox.
// Answers:
//   200 { ok: true, saved: true }   saved (whether or not the email went out),
//                                   and also when the hidden field was filled
//   503 not_open                    nowhere to save it yet (no table, no service role)
//   500 save_failed                 it was not saved; try again
//   400, 413, 429                   the front door's refusals, in its own words

import { z } from 'zod'
import { INVOICE_ACTION, InvoiceRequest } from '../shared/billing.js'
import { EARLY_ACCESS_ACTION, EARLY_ACCESS_MAX_BYTES, EARLY_ACCESS_NOT_OPEN, EarlyAccessBody } from '../shared/earlyAccess.js'
import { STUDENT_TOKEN_HEADER } from '../shared/constants.js'
import { STUDENT_TOKEN, STUDENT_UPLOAD, STUDENT_WRITE, type StudentErrorCode } from '../shared/student.js'
import { STUDENT_BODY_MAX_BYTES, STUDENT_ESSAY_BODY_MAX_BYTES, STUDENT_LARGE_ACTIONS, STUDENT_PLATFORM, STUDENT_PLATFORM_ACTIONS, type StudentPlatformAction } from '../shared/studentApi.js'
import { inBackground } from '../server/documentSorting.js'
import { earlyAccess, earlyAccessSeam } from '../server/earlyAccess.js'
import { DEFAULTS, HttpError, failure, limit, missingFor, ok, route, type Ctx, type Messages, type RouteSpec } from '../server/http.js'
import { MissingSetting } from '../server/env.js'
import { hashSecret, invoicePage } from '../server/invoiceLink.js'
import { StudentLinkError, findLink, findStudentAccount, finishStudentUpload, hashToken, startStudentUpload, studentHoursLeft, studentPage, studentWrite, type Link } from '../server/studentLink.js'
import { limited } from '../server/rateLimit.js'
import { log } from '../server/log.js'
import { commentEssay, getEssay, listEssays, replyEssay, seeEssay, threadSince, saveEssay } from '../server/student/essays.js'
import { addStory, editStory, getPlan, listLinks, listReviews, listStories, finishMyStep, savePlan } from '../server/student/workspace.js'
import { firmToday } from '../server/firmTime.js'
import { listFiles, openFile } from '../server/student/files.js'
import { homeCounts } from '../server/student/home.js'
import { listMessages, markRead, postStudentMessage } from '../server/student/messages.js'
import { StudentActionError } from '../server/student/scope.js'
import { authConfigured, serviceConfigured, signedIn } from '../server/supabase.js'

// Long enough for the sorting that carries on after finish_upload has answered.
export const config = { maxDuration: 60 }

const MAX_PER_ADDRESS = 120
const MAX_PER_TOKEN = 60
// Guessing. A link's secret is 32 random bytes, so a guess cannot succeed by
// chance; these stop anyone from trying at volume. Links that do not open are
// counted per address, and secrets that begin alike are counted together
// whatever address they come from.
const MAX_MISSES_PER_ADDRESS = 20
const MISS_WINDOW_SECONDS = 15 * 60
const PREFIX_LENGTH = 8

const notFound = () => new HttpError(404, 'not_found', 'This link does not work. Ask your counselor for a new one.')
const refused = (message: string, status: number, code: StudentErrorCode) => new HttpError(status, code, message)

/** The student behind a sign-in. `code` tells an app which screen to show. */
async function openAccount(ctx: Ctx): Promise<Link> {
  if (!authConfigured()) throw new HttpError(503, 'not_configured', 'Student sign-ins are not set up on this server.')
  const person = await signedIn(ctx.request)
  if (!person.ok) throw refused('Sign in again.', 401, 'unauthorized')
  await limit(ctx, `student-user:${person.userId}`, MAX_PER_TOKEN)
  const account = await findStudentAccount(person.userId)
  if (account === 'off') throw refused('This sign-in has been turned off. Ask your counselor about it.', 403, 'signin_off')
  // No student account: a counselor, or a person who belongs to nothing. Nothing here is theirs.
  if (!account) throw refused('This is not a student sign-in.', 403, 'not_a_student')
  return account
}

/** The link behind this request. */
async function open(ctx: Ctx): Promise<Link> {
  if (!serviceConfigured()) throw new HttpError(503, 'not_configured', 'Student links are not set up on this server.')
  await limit(ctx, `addr:${ctx.address}`, MAX_PER_ADDRESS)
  const headers = ctx.request.headers
  // A link token, when one is sent, is the whole credential, exactly as before. A sign-in is only looked at without one.
  if (headers.get(STUDENT_TOKEN_HEADER) === null && /^Bearer\s+\S/i.test(headers.get('authorization') ?? '')) return openAccount(ctx)
  const token = STUDENT_TOKEN.safeParse(headers.get(STUDENT_TOKEN_HEADER))
  if (!token.success) throw await miss(ctx)
  await limit(ctx, `token:${hashToken(token.data)}`, MAX_PER_TOKEN)
  await limit(ctx, `token-prefix:${token.data.slice(0, PREFIX_LENGTH)}`, MAX_PER_TOKEN)
  const link = await findLink(token.data)
  if (!link) throw await miss(ctx)
  return link
}

/** A link that opens nothing. Counted per address; past the limit the answer is "too many", whatever the link. */
async function miss(ctx: Ctx): Promise<HttpError> {
  if (await limited(`student-miss:${ctx.address}`, MAX_MISSES_PER_ADDRESS, MISS_WINDOW_SECONDS)) return new HttpError(429, ...ctx.messages.rateLimited)
  return notFound()
}

// ── A parent's invoice link ─────────────────────────────────────────────────

const INVOICE_MAX_BYTES = 1_024
const INVOICE_MAX_PER_ADDRESS = 60
const INVOICE_MAX_PER_SECRET = 30
// A secret is 32 random bytes, so a guess cannot succeed by chance; these stop anyone from trying at volume.
const INVOICE_MAX_MISSES_PER_ADDRESS = 20
const INVOICE_MISS_WINDOW_SECONDS = 15 * 60
const INVOICE_PREFIX_LENGTH = 8
/** The one key besides the action. Any value passes here; one that is not a secret is a miss. */
const INVOICE_OPEN = z.object({ action: z.literal(INVOICE_ACTION), secret: z.unknown().optional() })

/** An invoice link that opens nothing. Counted per address, apart from student links; past the limit the answer is "too many", whatever the link. */
async function invoiceMiss(ctx: Ctx): Promise<HttpError> {
  if (await limited(`invoice-miss:${ctx.address}`, INVOICE_MAX_MISSES_PER_ADDRESS, INVOICE_MISS_WINDOW_SECONDS)) return new HttpError(429, ...ctx.messages.rateLimited)
  return new HttpError(404, 'not_found', 'This link does not work. Ask the firm for a new one.')
}

/** A parent's invoice page. A refusal has the front door's own words, as when this had a function of its own. */
async function openInvoice(ctx: Ctx): Promise<Response> {
  const missing = missingFor(['service'])
  if (missing.length) throw new MissingSetting(missing)
  await limit(ctx, `invoice-addr:${ctx.address}`, INVOICE_MAX_PER_ADDRESS)
  if (Buffer.byteLength(ctx.text) > INVOICE_MAX_BYTES) throw new HttpError(413, ...DEFAULTS.tooLarge)
  const sent = ctx.body(INVOICE_OPEN, { invalid: DEFAULTS.invalid })
  const parsed = InvoiceRequest.safeParse(sent)
  if (!parsed.success) throw await invoiceMiss(ctx)
  const { secret } = parsed.data
  await limit(ctx, `invoice-secret:${hashSecret(secret)}`, INVOICE_MAX_PER_SECRET)
  await limit(ctx, `invoice-prefix:${secret.slice(0, INVOICE_PREFIX_LENGTH)}`, INVOICE_MAX_PER_SECRET)
  const page = await invoicePage(secret)
  if (!page) throw await invoiceMiss(ctx)
  return ok({ ok: true, data: page })
}

// ── The early access form ───────────────────────────────────────────────────

/** A person sends one, perhaps again after a typo: a handful an hour from one address. */
const EARLY_ACCESS_MAX_PER_HOUR = 5
const HOUR_SECONDS = 60 * 60

/** The landing page's early access form. Nothing of a student's is read. */
async function openEarlyAccess(ctx: Ctx): Promise<Response> {
  await limit(ctx, `early-access-addr:${ctx.address}`, EARLY_ACCESS_MAX_PER_HOUR, HOUR_SECONDS, DEFAULTS.rateLimited)
  if (Buffer.byteLength(ctx.text) > EARLY_ACCESS_MAX_BYTES) throw new HttpError(413, ...DEFAULTS.tooLarge)
  const body = ctx.body(EarlyAccessBody, { invalid: DEFAULTS.invalid })
  const { answer } = await earlyAccess(body, earlyAccessSeam.deps())
  if (answer === 'saved') return ok({ ok: true, saved: true })
  if (answer === 'not_open') throw new HttpError(503, EARLY_ACCESS_NOT_OPEN, 'Early access requests are not open yet.')
  throw new HttpError(500, 'save_failed', 'Your request was not saved. Please try again.')
}

const MESSAGES: Messages = {
  tooLarge: ['too_large', 'That is too long. Shorten it and try again.'],
  badJson: ['bad_request', 'The request was not valid.'],
  badType: ['bad_request', 'The request was not valid.'],
  invalid: ['bad_request', 'The request was not valid.'],
}

const SPEC: Omit<RouteSpec, 'method'> = {
  name: 'student',
  // essay_save carries an essay's text. Every other body is held to STUDENT_BODY_MAX_BYTES below.
  maxBytes: STUDENT_ESSAY_BODY_MAX_BYTES,
  plainMaxBytes: STUDENT_BODY_MAX_BYTES,
  messages: MESSAGES,
  errors: (error) =>
    error instanceof StudentLinkError ? failure(error.status, 'refused', error.message) : error instanceof StudentActionError ? failure(error.status, error.code, error.message, error.extra) : undefined,
}

type Action<A extends StudentPlatformAction['action']> = Extract<StudentPlatformAction, { action: A }>
type Handlers = { [A in StudentPlatformAction['action']]: (link: Link, body: Action<A>) => Promise<unknown> }

/** The student platform's actions. Firm and student come from `link`; the body names only the student's own essays, comments and files. */
const PLATFORM: Handlers = {
  essays_list: (link) => listEssays(link),
  essay_get: (link, b) => getEssay(link, b.essayId),
  essay_save: (link, b) => saveEssay(link, b),
  essay_comment: (link, b) => commentEssay(link, b),
  essay_reply: (link, b) => replyEssay(link, b),
  essay_seen: (link, b) => seeEssay(link, b),
  essay_thread_since: (link, b) => threadSince(link, b),
  files_list: (link) => listFiles(link),
  file_open: (link, b) => openFile(link, b.documentId),
  messages_list: (link) => listMessages(link),
  message_send: (link, b) => postStudentMessage(link, b.body),
  messages_read: (link) => markRead(link),
  plan_get: (link, b) => getPlan(link, b.essayId),
  plan_save: (link, b) => savePlan(link, b),
  reviews_list: (link, b) => listReviews(link, b.essayId),
  step_done: async (link, b) => finishMyStep(link, b.essayId, await firmToday(link.firmId)),
  stories_list: (link) => listStories(link),
  story_add: (link, b) => addStory(link, b),
  story_edit: (link, b) => editStory(link, b),
  links: (link, b) => listLinks(link, b.kind, b.id),
}
const isPlatform = (action: unknown): action is StudentPlatformAction['action'] => (STUDENT_PLATFORM_ACTIONS as readonly unknown[]).includes(action)

const ACTION = z.object({ action: z.string().max(40) })

export const GET = route({ ...SPEC, method: 'GET', query: z.object({}) }, async (ctx) => {
  const link = await open(ctx)
  const [data, home, hoursLeft] = await Promise.all([
    studentPage(link),
    // Counts for the Home tab. The page opens without them (before the essay tables exist, say).
    homeCounts(link).catch((error: unknown) => {
      log.error('student home counts failed', {}, error)
      return undefined
    }),
    // Only while the firm shows students their hours; the counts and the page go out without it.
    studentHoursLeft(link).catch(() => undefined),
  ])
  return ok({ ok: true, data, ...(home ? { home: hoursLeft ? { ...home, hoursLeft } : home } : {}) })
})

export const POST = route({ ...SPEC, method: 'POST' }, async (ctx) => {
  const action = ACTION.safeParse(ctx.raw).data?.action
  // A parent's invoice link, before anything of a student's is read.
  if (action === INVOICE_ACTION) return openInvoice(ctx)
  // The landing page's early access form, before anything of a student's is read.
  if (action === EARLY_ACCESS_ACTION) return openEarlyAccess(ctx)
  // The older cap for every body but an essay's text, before anything is looked up.
  if (!STUDENT_LARGE_ACTIONS.includes(action ?? '') && Buffer.byteLength(ctx.text) > STUDENT_BODY_MAX_BYTES) throw new HttpError(413, ...ctx.messages.tooLarge)
  const link = await open(ctx)
  if (isPlatform(action)) {
    const body = ctx.body(STUDENT_PLATFORM)
    const run = PLATFORM[body.action] as (link: Link, body: StudentPlatformAction) => Promise<unknown>
    return ok({ ok: true, data: await run(link, body) })
  }
  // Adding a file: two actions that answer with their own small result, never the page.
  if (action === 'start_upload' || action === 'finish_upload') {
    const upload = ctx.body(STUDENT_UPLOAD)
    if (upload.action === 'start_upload') return ok({ ok: true, upload: await startStudentUpload(link, upload) })
    const done = await finishStudentUpload(link, upload.documentId)
    // The student gets their answer now; sorting carries on after the response.
    inBackground(done.sort())
    return ok({ ok: true, added: { name: done.name } })
  }
  const parsed = STUDENT_WRITE.safeParse(ctx.raw)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join('.')
    throw new HttpError(400, 'bad_request', field === 'url' ? 'That does not look like a link. It should start with https://' : 'The request was not valid.')
  }
  await studentWrite(link, ctx.body(STUDENT_WRITE))
  return ok({ ok: true, data: await studentPage(link) })
})
