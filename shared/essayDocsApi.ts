// Every call Platinum makes to Google about an essay's doc: read it, write a
// person's change into it, watch for someone else's, make it, share it.
// Nothing here knows about the server: a connection brings its own `fetch`
// and token, so the server (server/google/docs.ts), the offline checks and
// the preview's invented Google all run this same code.
//
// The rules of this file:
//   * a write goes out only through `send`, which passes the write guard
//     (shared/essayWrite.ts) and then builds the request from the very object
//     the guard checked. There is no other way to POST to a doc from here;
//   * the connection is the acting person's own. A connection names the
//     signed-in person and whose connection it is separately, so the guard
//     can refuse a call where they differ;
//   * a write names the revision it was made against. When the doc has moved
//     on, nothing is written and the caller reads again and redoes the
//     difference; a whole-document replace does not exist here;
//   * a share is silent or it is not made;
//   * the only scope is drive.file, which covers a doc Platinum made;
//   * nothing about a doc is logged: no title, no text, no address.

import { docFromGoogle, EssayGoogleError, type GoogleRead } from './essayGoogle.js'
import { ESSAY_DEFAULTS, type DocActor, type DocWrite, type DocsRequest } from './essayWorkspace.js'
import { assertOwnWrite, assertSilentShare } from './essayWrite.js'

export const DOCS_API = 'https://docs.googleapis.com/v1/documents'

export const DRIVE_API = 'https://www.googleapis.com/drive/v3'

/** Something to tell the person. The message is safe to show. */
export class DocsError extends Error {
  constructor(
    readonly code: 'reconnect' | 'google' | 'refused',
    message: string,
    readonly status = 400,
  ) {
    super(message)
    this.name = 'DocsError'
  }
}

/** A Google connection, and the person acting through it. */
export interface DocConnection {
  actor: DocActor
  token: () => Promise<string>
  dropToken: () => void
  /** How a request reaches Google: the server's timed fetch, or the invented Google. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>
}

const BUSY = 'Google Docs is busy. Trying again.'

/** One call to Google on this connection. A token Google no longer takes is asked for again, once. */
async function call(conn: DocConnection, url: string, init: { method: string; body?: unknown }): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const token = await conn.token()
    let res: Response
    try {
      res = await conn.fetch(url, { method: init.method, headers: { authorization: `Bearer ${token}`, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) })
    } catch {
      throw new DocsError('google', 'Google Docs could not be reached. Trying again.', 502)
    }
    if (res.status !== 401) return res
    conn.dropToken()
    if (attempt > 0) throw new DocsError('reconnect', 'Google has ended this connection. Reconnect Google in Settings.', 409)
  }
}

/** What every answer but a good one means to the person. */
function refuse(res: Response): never {
  if (res.status === 429) throw new DocsError('google', BUSY, 429)
  if (res.status === 404) throw new DocsError('refused', 'That doc is no longer in Google Drive, or this Google account cannot open it.', 404)
  if (res.status === 403) throw new DocsError('refused', 'This Google account cannot change that doc.', 403)
  if (res.status >= 500) throw new DocsError('google', BUSY, 502)
  throw new DocsError('google', 'Google Docs gave an answer that could not be used.', 502)
}

const docIdOk = (id: string): boolean => /^[A-Za-z0-9_-]{10,200}$/.test(id)
function docUrl(documentId: string, rest = ''): string {
  if (!docIdOk(documentId)) throw new DocsError('refused', 'That is not a Google Doc.', 400)
  return `${DOCS_API}/${documentId}${rest}`
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** Suggestions inline (the only view whose indexes a write may use) and comments included. */
const READ_PARAMS = new URLSearchParams({ includeTabsContent: 'true', suggestionsViewMode: 'SUGGESTIONS_INLINE', commentsViewMode: 'COMMENTS_VIEW_MODE_INCLUDED' })

export async function readEssayDoc(conn: DocConnection, documentId: string, newId: () => string): Promise<GoogleRead> {
  const res = await call(conn, `${docUrl(documentId)}?${READ_PARAMS}`, { method: 'GET' })
  if (!res.ok) refuse(res)
  try {
    return docFromGoogle(await res.json(), newId)
  } catch (error) {
    if (error instanceof EssayGoogleError) throw new DocsError('google', 'Google Docs gave an answer that could not be used.', 502)
    throw error
  }
}

export interface DocState {
  /** Drive's own counter: it moves whenever anything about the doc changes. */
  version: string
  modifiedAt?: string
  /** Who Google says last changed the doc. */
  modifiedBy?: { email?: string; name?: string }
}

/** The cheapest call that tells whether the doc moved: one Drive read of three fields. */
export async function essayDocState(conn: DocConnection, documentId: string): Promise<DocState> {
  if (!docIdOk(documentId)) throw new DocsError('refused', 'That is not a Google Doc.', 400)
  const res = await call(conn, `${DRIVE_API}/files/${documentId}?${new URLSearchParams({ fields: 'version,modifiedTime,lastModifyingUser(displayName,emailAddress)' })}`, { method: 'GET' })
  if (!res.ok) refuse(res)
  const body = (await res.json().catch(() => undefined)) as { version?: unknown; modifiedTime?: unknown; lastModifyingUser?: { displayName?: unknown; emailAddress?: unknown } } | undefined
  const version = typeof body?.version === 'string' || typeof body?.version === 'number' ? String(body.version) : ''
  if (!version) throw new DocsError('google', 'Google Drive gave an answer that could not be used.', 502)
  const by = body?.lastModifyingUser
  const email = typeof by?.emailAddress === 'string' ? by.emailAddress.trim().toLowerCase() : undefined
  const name = typeof by?.displayName === 'string' ? by.displayName : undefined
  return { version, ...(typeof body?.modifiedTime === 'string' ? { modifiedAt: body.modifiedTime } : {}), ...(email || name ? { modifiedBy: { ...(email ? { email } : {}), ...(name ? { name } : {}) } } : {}) }
}

// ── Writing ──────────────────────────────────────────────────────────────────

export type Sent =
  | { ok: true; revision?: string; replies: unknown[]; suggestionResponses: unknown[] }
  /** The doc moved on since the revision named: nothing was written. Read again and redo the difference. */
  | { ok: false; why: 'moved' }

type BatchWrite = Extract<DocWrite, { requests: DocsRequest[] }>

/**
 * The one way a batch of requests reaches a doc. The guard sees the write
 * first; the body is then built from that same object, so what was checked is
 * what is sent: its requests, and the mode its kind allows.
 */
async function send(conn: DocConnection, documentId: string, write: BatchWrite, requiredRevisionId?: string): Promise<Sent> {
  assertOwnWrite(conn.actor, write)
  const writeMode = write.kind === 'review' ? 'SUGGEST' : write.kind === 'edit' ? write.mode : 'EDIT'
  const writeControl = { ...(requiredRevisionId ? { requiredRevisionId } : {}), ...(writeMode === 'SUGGEST' ? { writeMode } : {}) }
  const res = await call(conn, docUrl(documentId, ':batchUpdate'), { method: 'POST', body: { requests: write.requests, ...(Object.keys(writeControl).length ? { writeControl } : {}) } })
  // Google answers 400 both for a doc that moved on and for a request it cannot place. With a
  // revision named, the caller reads again and redoes the difference either way; a request that
  // is still refused against a fresh read is then a failure and not a loop (see the sync).
  if (res.status === 400 && requiredRevisionId) return { ok: false, why: 'moved' }
  if (!res.ok) refuse(res)
  const body = (await res.json().catch(() => undefined)) as { replies?: unknown; suggestionResponses?: unknown; writeControl?: { requiredRevisionId?: unknown } } | undefined
  const revision = typeof body?.writeControl?.requiredRevisionId === 'string' ? body.writeControl.requiredRevisionId : undefined
  return { ok: true, ...(revision ? { revision } : {}), replies: Array.isArray(body?.replies) ? body.replies : [], suggestionResponses: Array.isArray(body?.suggestionResponses) ? body.suggestionResponses : [] }
}

/** A person's own typing, as edits or (in Suggesting, for someone writing through their own connection) as suggestions. */
export const writeEssayDoc = (conn: DocConnection, documentId: string, input: { requests: DocsRequest[]; mode: 'EDIT' | 'SUGGEST'; revision: string }): Promise<Sent> =>
  send(conn, documentId, { kind: 'edit', requests: input.requests, mode: input.mode }, input.revision)

/** A sent review: its comments and its suggested edits in one request. */
export const writeReview = (conn: DocConnection, documentId: string, input: { requests: DocsRequest[]; revision: string }): Promise<Sent> => send(conn, documentId, { kind: 'review', requests: input.requests, mode: 'SUGGEST' }, input.revision)

/** One comment a person wrote, straight onto the doc. */
export const writeComment = (conn: DocConnection, documentId: string, input: { requests: DocsRequest[]; revision: string }): Promise<Sent> => send(conn, documentId, { kind: 'comment', requests: input.requests }, input.revision)

/** Accept, Reject, Reply, Resolve. These name a thread by its id and not a place, so no revision is needed. */
export const settleInDoc = (conn: DocConnection, documentId: string, requests: DocsRequest[]): Promise<Sent> => send(conn, documentId, { kind: 'settle', requests })

// ── Making and sharing ───────────────────────────────────────────────────────

export interface MadeDoc {
  documentId: string
  url: string
  revision?: string
}

export const essayDocUrl = (documentId: string): string => `https://docs.google.com/document/d/${documentId}/edit`

/**
 * A new doc in the acting counselor's Drive, holding `text` (the essay's
 * current clean text when it is being moved; nothing for a new essay), set in
 * the essay's own type: Times New Roman 12 at line spacing 1.5.
 */
export async function createEssayDoc(conn: DocConnection, input: { title: string; text: string }): Promise<MadeDoc> {
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Essay'
  const text = input.text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  assertOwnWrite(conn.actor, { kind: 'create', title, text })
  const res = await call(conn, DOCS_API, { method: 'POST', body: { title } })
  if (!res.ok) refuse(res)
  const made = (await res.json().catch(() => undefined)) as { documentId?: unknown; revisionId?: unknown } | undefined
  const documentId = typeof made?.documentId === 'string' ? made.documentId : ''
  if (!docIdOk(documentId)) throw new DocsError('google', 'Google Docs gave an answer that could not be used.', 502)
  // A new doc is one empty paragraph at index 1. The text goes in before its newline; the type and
  // the spacing are set over all of it, the newline included, so what is typed next is in them too.
  const end = 1 + text.length + 1
  const requests: DocsRequest[] = [
    ...(text ? [{ insertText: { location: { index: 1 }, text } } satisfies DocsRequest] : []),
    { updateTextStyle: { range: { startIndex: 1, endIndex: end }, textStyle: { weightedFontFamily: { fontFamily: ESSAY_DEFAULTS.font }, fontSize: { magnitude: ESSAY_DEFAULTS.size, unit: 'PT' } }, fields: 'weightedFontFamily,fontSize' } },
    { updateParagraphStyle: { range: { startIndex: 1, endIndex: end }, paragraphStyle: { lineSpacing: Math.round(ESSAY_DEFAULTS.lineSpacing * 100) }, fields: 'lineSpacing' } },
  ]
  try {
    const sent = await send(conn, documentId, { kind: 'edit', requests, mode: 'EDIT' })
    return { documentId, url: essayDocUrl(documentId), ...(sent.ok && sent.revision ? { revision: sent.revision } : {}) }
  } catch (error) {
    // The doc exists but does not hold the essay: it is not left behind in the counselor's Drive.
    await discardEssayDoc(conn, documentId)
    throw error
  }
}

/**
 * Puts a doc Platinum has just made in the trash of the Drive it was made in:
 * one that could not be filled, or that the essay could not be pointed at. It
 * is never called on a doc an essay points at. A failure here is passed over:
 * the caller is already telling the person what went wrong.
 */
export async function discardEssayDoc(conn: DocConnection, documentId: string): Promise<void> {
  try {
    assertOwnWrite(conn.actor, { kind: 'discard' })
    if (!docIdOk(documentId)) return
    await call(conn, `${DRIVE_API}/files/${documentId}?${new URLSearchParams({ fields: 'id' })}`, { method: 'PATCH', body: { trashed: true } })
  } catch {
    // Nothing more to do.
  }
}

/** Why Google would not share, in words for the counselor. */
export const SHARE_REFUSED = 'Google would not share this doc with that address without sending an email, so it was not shared.'

/** Edit access for one address, and no email from Google. If Google refuses, the doc is not shared. */
export async function shareEssayDoc(conn: DocConnection, documentId: string, address: string): Promise<void> {
  const write: DocWrite = { kind: 'share', address: address.trim(), sendNotificationEmail: false }
  assertOwnWrite(conn.actor, write)
  if (!docIdOk(documentId)) throw new DocsError('refused', 'That is not a Google Doc.', 400)
  const url = `${DRIVE_API}/files/${documentId}/permissions?${new URLSearchParams({ sendNotificationEmail: String(write.sendNotificationEmail), fields: 'id' })}`
  assertSilentShare(url)
  const res = await call(conn, url, { method: 'POST', body: { type: 'user', role: 'writer', emailAddress: write.address } })
  if (res.status === 400 || res.status === 403) throw new DocsError('refused', SHARE_REFUSED, 409)
  if (!res.ok) refuse(res)
}

/** Takes one address's access away. An address that had none is not an error. */
export async function unshareEssayDoc(conn: DocConnection, documentId: string, address: string): Promise<void> {
  const wanted = address.trim().toLowerCase()
  assertOwnWrite(conn.actor, { kind: 'unshare', address: wanted })
  if (!docIdOk(documentId)) throw new DocsError('refused', 'That is not a Google Doc.', 400)
  const listed = await call(conn, `${DRIVE_API}/files/${documentId}/permissions?${new URLSearchParams({ fields: 'permissions(id,emailAddress,role)' })}`, { method: 'GET' })
  if (!listed.ok) refuse(listed)
  const body = (await listed.json().catch(() => undefined)) as { permissions?: { id?: unknown; emailAddress?: unknown; role?: unknown }[] } | undefined
  for (const p of body?.permissions ?? []) {
    if (typeof p.id !== 'string' || p.role === 'owner' || typeof p.emailAddress !== 'string' || p.emailAddress.trim().toLowerCase() !== wanted) continue
    const res = await call(conn, `${DRIVE_API}/files/${documentId}/permissions/${encodeURIComponent(p.id)}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404) refuse(res)
  }
}
