// An essay and its Google Doc, for a signed-in member: where the essay is
// kept, reading it, writing the member's own change into it, watching for
// someone else's, making the doc, sharing it, and keeping Platinum's own dated
// copy of the text.
//
// Every call to Google here is made on the caller's own Google connection
// (server/google/docs.ts and its guard). A doc lives in the Drive of the
// counselor who made it, and under drive.file only that counselor's
// connection can open it, so another member of the firm reads Platinum's last
// copy and does not write. Nobody's connection is ever borrowed.
//
// The essay row is read as the caller first, so row level security decides
// who may see it; the service role writes only after that read. Nothing about
// a doc is logged.

import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { ESSAY_BODY_MAX, wordCount } from '../../shared/essays.js'
import { cleanText, docFromText, essayDoc, type DocsRequest, type EssayDoc, type EssayDocAnswer, type Kept, type NotDocWhy } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'
import { env } from '../env.js'
import { GoogleError, connectionStatus, googleAvailable } from '../google/connection.js'
import { DocsError, createEssayDoc, discardEssayDoc, docConnection, essayDocState, essayDocUrl, readEssayDoc, shareEssayDoc, unshareEssayDoc, writeEssayDoc, type DocConnection, type DocState } from '../google/docs.js'
import type { Member } from '../http.js'
import { followDoc } from './reviews.js'

type Db = SupabaseClient<Database>

export class EssayDocError extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'database' | 'reconnect' | 'busy',
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

interface Row {
  id: string
  firm_id: string
  student_id: string
  name: string
  drive_file_id: string | null
  drive_url: string | null
  google_doc_owner: string | null
  google_doc_shared_with?: string | null
  /** The database has no Google columns yet: the essay stays in Platinum and no doc is made for it. */
  legacy?: true
  current_version_id: string | null
  updated_at: string
}

const COLUMNS = 'id, firm_id, student_id, kind, name, drive_file_id, drive_url, google_doc_owner, google_doc_shared_with, current_version_id, updated_at'

let ids = 0
/** Block ids for a read. They only have to differ inside one document: the page keeps its own. */
const newId = () => `r${Date.now().toString(36)}${(ids++).toString(36)}`

async function rowOf(caller: Member, documentId: string): Promise<Row> {
  const { data, error } = await caller.client.from('documents').select(COLUMNS).eq('firm_id', caller.firmId).eq('id', documentId).maybeSingle()
  if (error) {
    // Before the migration there are no Google columns: the essay is kept in Platinum.
    const old = await caller.client.from('documents').select('id, firm_id, student_id, kind, name, current_version_id, updated_at').eq('firm_id', caller.firmId).eq('id', documentId).maybeSingle()
    if (old.error) throw new EssayDocError('database', 'The essay could not be read.', 500)
    const row = old.data as (Omit<Row, 'drive_file_id' | 'drive_url' | 'google_doc_owner'> & { kind: string }) | null
    if (!row || row.kind !== 'essay' || !row.student_id) throw new EssayDocError('not_found', 'That essay was not found.', 404)
    return { ...row, drive_file_id: null, drive_url: null, google_doc_owner: null, legacy: true }
  }
  const row = data as (Row & { kind: string }) | null
  if (!row || row.kind !== 'essay' || !row.student_id) throw new EssayDocError('not_found', 'That essay was not found.', 404)
  return row
}

const hasDoc = (row: Row): row is Row & { drive_file_id: string; google_doc_owner: string } => !!row.drive_file_id && !!row.google_doc_owner

/** Platinum's own latest copy as the editor's document: the saved document when there is one, else its text. */
async function lastCopy(caller: Member, row: Row): Promise<EssayDoc> {
  if (!row.current_version_id) return docFromText('', newId)
  const { data } = await caller.client.from('essay_versions').select('body, body_rich').eq('firm_id', caller.firmId).eq('id', row.current_version_id).maybeSingle()
  const version = data as { body: string; body_rich: unknown } | null
  const rich = version?.body_rich ? essayDoc.safeParse(version.body_rich) : undefined
  // The saved document is only used while it still says what the clean text says.
  if (rich?.success && cleanText(rich.data) === (version?.body ?? '')) return rich.data
  return docFromText(version?.body ?? '', newId)
}

/** Why the caller cannot keep this essay as a Google Doc; undefined when they can. */
async function whyNotDoc(caller: Member, row?: Row): Promise<NotDocWhy | undefined> {
  if (!env.essayDocs() || !googleAvailable()) return 'off'
  if (row?.legacy) return 'setup'
  try {
    const status = await connectionStatus(caller)
    return status.connected && status.drive && !status.reconnect ? undefined : 'connect'
  } catch {
    return 'connect'
  }
}

async function movable(caller: Member, row: Row): Promise<{ canMove: boolean; whyNot?: NotDocWhy }> {
  const why = await whyNotDoc(caller, row)
  return why ? { canMove: false, whyNot: why } : { canMove: true }
}

const connOf = (caller: Member): DocConnection => docConnection({ userId: caller.userId }, { userId: caller.userId, firmId: caller.firmId })

function told(error: unknown): never {
  if (error instanceof GoogleError || error instanceof DocsError) {
    if (error.code === 'reconnect' || error.code === 'not_connected') throw new EssayDocError('reconnect', 'Reconnect Google', 424)
    if (error.status === 429 || error.code === 'google') throw new EssayDocError('busy', error.message, 503)
    throw new EssayDocError('refused', error.message, error.status === 404 ? 404 : 409)
  }
  throw error
}

// ── Platinum's own copy ──────────────────────────────────────────────────────

/** Who wrote the doc last, as Platinum knows people: the caller, the essay's student, or nobody. */
async function authorOf(caller: Member, service: Db, row: Row, state: DocState | undefined): Promise<{ author_user: string | null; author_student_id: string | null }> {
  const nobody = { author_user: null, author_student_id: null }
  const email = state?.modifiedBy?.email
  if (!email) return nobody
  try {
    const mine = await connectionStatus(caller)
    if (mine.address && mine.address.trim().toLowerCase() === email) return { author_user: caller.userId, author_student_id: null }
  } catch {
    return nobody
  }
  const { data } = await service.from('students').select('email').eq('firm_id', row.firm_id).eq('id', row.student_id).maybeSingle()
  const student = (data as { email: string | null } | null)?.email?.trim().toLowerCase()
  return student && student === email ? { author_user: null, author_student_id: row.student_id } : nobody
}

/** The least time between two dated copies made while the doc is being written or watched. */
export const COPY_EVERY_MS = 120_000

/**
 * Keeps a dated copy of the doc's text as an essay version, when the text has
 * changed since the last copy. Nothing changed makes nothing; two copies at
 * once make one, because only the copy that moves the essay's current version
 * from the one it read is kept.
 */
export async function copyEssayDoc(caller: Member, service: Db, row: Row, doc: EssayDoc, state?: DocState, options: { spaced?: boolean; now?: number } = {}): Promise<EssayDocAnswer['row']> {
  const body = cleanText(doc)
  if (body.length > ESSAY_BODY_MAX) return undefined
  let last: string | undefined
  if (row.current_version_id) {
    const { data, error } = await service.from('essay_versions').select('body, created_at').eq('firm_id', row.firm_id).eq('id', row.current_version_id).maybeSingle()
    if (error) return undefined
    const version = data as { body: string; created_at?: string } | null
    last = version?.body
    // While someone is writing, a copy is kept every couple of minutes, not at every pause in their typing.
    // The page asks once more when the writing has settled, and that read is not spaced.
    if (options.spaced && version?.created_at && (options.now ?? Date.now()) - new Date(version.created_at).getTime() < COPY_EVERY_MS) return undefined
  }
  if (last === body || (last === undefined && body === '')) return undefined
  const author = await authorOf(caller, service, row, state)
  const { data: made, error } = await service
    .from('essay_versions')
    .insert({ firm_id: row.firm_id, student_id: row.student_id, document_id: row.id, body, word_count: wordCount(body), source: 'google', ...author } as never)
    .select('id')
    .single()
  const versionId = (made as { id: string } | null)?.id
  if (error || !versionId) return undefined
  const patch = { current_version_id: versionId, google_doc_revision: doc.revision ?? null, google_doc_checked_at: new Date().toISOString(), ...(state?.modifiedAt ? { drive_modified_at: state.modifiedAt } : {}) }
  const moved = service.from('documents').update(patch as never).eq('firm_id', row.firm_id).eq('id', row.id)
  const { data: after } = await (row.current_version_id ? moved.eq('current_version_id', row.current_version_id) : moved.is('current_version_id', null)).select('updated_at')
  const updatedAt = (after as { updated_at: string }[] | null)?.[0]?.updated_at
  if (!updatedAt) {
    // Someone else's copy got there first: theirs is the version, this one goes.
    await service.from('essay_versions').delete().eq('firm_id', row.firm_id).eq('id', versionId)
    return undefined
  }
  return { currentVersionId: versionId, updatedAt }
}

// ── Today's check ────────────────────────────────────────────────────────────

/** How many docs one check looks at. */
export const CHECK_MAX = 20
const CHECK_AT_ONCE = 4

type CheckRow = Row & { drive_file_id: string; drive_modified_at?: string | null }

/** What a check needs from outside, so its rules can be tried offline. */
export interface CheckDeps {
  state(row: CheckRow): Promise<DocState>
  /** Reads the doc and keeps a dated copy when its text changed. True when a copy was kept. */
  copy(row: CheckRow, state: DocState): Promise<boolean>
  /** Marks the doc as looked at now, so the next check starts with others. */
  stamp(row: CheckRow, state?: DocState): Promise<void>
  /** True for a failure that means the person's Google connection is gone: nothing more is tried. */
  gone(error: unknown): boolean
}

const sameTime = (a: string | null | undefined, b: string | undefined) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime()

/**
 * Looks at each doc once. One cheap call says whether it changed since
 * Platinum last looked; only a changed doc is read. A doc that fails is marked
 * as looked at and passed over, so one broken doc never keeps the rest waiting.
 */
export async function checkDocs(rows: CheckRow[], deps: CheckDeps): Promise<{ checked: number; copied: number }> {
  let checked = 0
  let copied = 0
  let stop = false
  const one = async (row: CheckRow) => {
    if (stop) return
    try {
      const state = await deps.state(row)
      if (sameTime(row.drive_modified_at, state.modifiedAt)) await deps.stamp(row)
      else if (await deps.copy(row, state)) copied++
      else await deps.stamp(row, state)
      checked++
    } catch (error) {
      if (deps.gone(error)) stop = true
      else await deps.stamp(row).catch(() => {})
    }
  }
  for (let i = 0; i < rows.length && !stop; i += CHECK_AT_ONCE) await Promise.all(rows.slice(i, i + CHECK_AT_ONCE).map(one))
  return { checked, copied }
}

/**
 * Today's check: the caller's own docs that Platinum has gone longest without
 * looking at, at most CHECK_MAX, each on the caller's own Google connection. A
 * doc in someone else's Drive is theirs to check.
 */
export async function essayDocsCheck(caller: Member, service: Db): Promise<{ checked: number; copied: number }> {
  const none = { checked: 0, copied: 0 }
  if (!env.essayDocs() || !googleAvailable()) return none
  const { data, error } = await caller.client
    .from('documents')
    .select(`${COLUMNS}, drive_modified_at` as never)
    .eq('firm_id', caller.firmId)
    .eq('kind', 'essay')
    .eq('google_doc_owner' as never, caller.userId as never)
    .not('drive_file_id', 'is', null)
    .not('student_id', 'is', null)
    .order('google_doc_checked_at' as never, { ascending: true, nullsFirst: true })
    .limit(CHECK_MAX)
  // Before the migration there are no docs to check.
  if (error) return none
  const rows = ((data ?? []) as unknown as CheckRow[]).filter(hasDoc)
  if (rows.length === 0) return none
  const conn = connOf(caller)
  const stamp = async (row: CheckRow, state?: DocState) => {
    await service
      .from('documents')
      .update({ google_doc_checked_at: new Date().toISOString(), ...(state?.modifiedAt ? { drive_modified_at: state.modifiedAt } : {}) } as never)
      .eq('firm_id', row.firm_id)
      .eq('id', row.id)
  }
  return checkDocs(rows, {
    state: (row) => essayDocState(conn, row.drive_file_id),
    copy: async (row, state) => Boolean(await copyEssayDoc(caller, service, row, (await readEssayDoc(conn, row.drive_file_id, newId)).doc, state)),
    stamp,
    gone: (e) => (e instanceof GoogleError || e instanceof DocsError) && (e.code === 'reconnect' || e.code === 'not_connected'),
  })
}

// ── The actions ──────────────────────────────────────────────────────────────

/**
 * The essay as the page should show it. With `version` (Drive's counter from
 * the last answer) this is the watch: one cheap call, and the doc is read only
 * when it moved.
 */
export async function essayDocRead(caller: Member, service: Db, input: { documentId: string; version?: string }): Promise<EssayDocAnswer> {
  const row = await rowOf(caller, input.documentId)
  if (!hasDoc(row)) return { kept: { where: 'platinum', ...(await movable(caller, row)) }, doc: await lastCopy(caller, row) }
  const url = row.drive_url ?? essayDocUrl(row.drive_file_id)
  const fromCopy = async (why: 'not_yours' | 'reconnect' | 'off' | 'gone'): Promise<EssayDocAnswer> => ({ kept: { where: 'google', url, write: false, why }, doc: await lastCopy(caller, row) })
  if (!env.essayDocs() || !googleAvailable()) return fromCopy('off')
  if (row.google_doc_owner !== caller.userId) return fromCopy('not_yours')
  const conn = connOf(caller)
  try {
    const state = await essayDocState(conn, row.drive_file_id)
    const kept: Kept = { where: 'google', url, write: true, ...(row.google_doc_shared_with ? { sharedWith: row.google_doc_shared_with } : {}) }
    if (input.version && input.version === state.version) return { kept, version: state.version }
    const read = await readEssayDoc(conn, row.drive_file_id, newId)
    const copied = await copyEssayDoc(caller, service, row, read.doc, state, { spaced: Boolean(input.version) })
    // The doc's comments and suggested edits, brought into the essay's review items. Never in the way of the read.
    await followDoc({ firmId: caller.firmId, userId: caller.userId, client: caller.client, service }, { id: row.id, student_id: row.student_id! }, read)
    const mine = (await connectionStatus(caller)).address?.trim().toLowerCase()
    const other = state.modifiedBy && state.modifiedBy.email !== mine ? (state.modifiedBy.name ?? 'Someone') : undefined
    return { kept, doc: read.doc, threads: read.threads, version: state.version, ...(other ? { changedBy: other } : {}), ...(copied ? { row: copied } : {}) }
  } catch (error) {
    if ((error instanceof GoogleError || error instanceof DocsError) && (error.code === 'reconnect' || error.code === 'not_connected')) {
      // While the essay is open the editor keeps what it shows: the last copy can be minutes older than the doc.
      if (input.version) return { kept: { where: 'google', url, write: false, why: 'reconnect' } }
      return fromCopy('reconnect')
    }
    // The doc is in the trash or no longer this person's to open: the essay still opens, from Platinum's last copy.
    if (!input.version && (error instanceof GoogleError || error instanceof DocsError) && (error.status === 403 || error.status === 404)) return fromCopy('gone')
    return told(error)
  }
}

const range = z.strictObject({ startIndex: z.number().int().min(1), endIndex: z.number().int().min(1) })
const dimension = z.strictObject({ magnitude: z.number().min(0).max(720), unit: z.literal('PT') })
const rgb = z.strictObject({ red: z.number().min(0).max(1), green: z.number().min(0).max(1), blue: z.number().min(0).max(1) })
const textStyle = z.strictObject({
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strikethrough: z.boolean().optional(),
  backgroundColor: z.union([z.strictObject({ color: z.strictObject({ rgbColor: rgb }) }), z.strictObject({})]).optional(),
  link: z.strictObject({ url: z.string().min(1).max(2000) }).optional(),
  weightedFontFamily: z.strictObject({ fontFamily: z.string().min(1).max(80) }).optional(),
  fontSize: z.strictObject({ magnitude: z.number().min(1).max(400), unit: z.literal('PT') }).optional(),
})
const paragraphStyle = z.strictObject({
  namedStyleType: z.enum(['NORMAL_TEXT', 'TITLE', 'HEADING_1']).optional(),
  alignment: z.enum(['START', 'CENTER', 'END', 'JUSTIFIED']).optional(),
  lineSpacing: z.number().min(50).max(400).optional(),
  spaceBelow: dimension.optional(),
  indentFirstLine: dimension.optional(),
  indentStart: dimension.optional(),
})
/** A field mask naming only what the editor itself sets: a style it never reads cannot be cleared through it. */
const mask = (names: readonly string[]) => z.string().max(200).refine((value) => value.length > 0 && value.split(',').every((name) => names.includes(name)), 'A field the editor does not set.')
const textFields = mask(['bold', 'italic', 'underline', 'strikethrough', 'backgroundColor', 'link', 'weightedFontFamily', 'fontSize'])
const paragraphFields = mask(['namedStyleType', 'alignment', 'lineSpacing', 'spaceBelow', 'indentFirstLine', 'indentStart'])
/** The six requests a person's own editing may become, each in its exact shape: nothing else is passed on to Google. */
export const editRequest = z.union([
  z.strictObject({ insertText: z.strictObject({ location: z.strictObject({ index: z.number().int().min(1) }), text: z.string().min(1).max(ESSAY_BODY_MAX) }) }),
  z.strictObject({ deleteContentRange: z.strictObject({ range }) }),
  z.strictObject({ updateTextStyle: z.strictObject({ range, textStyle, fields: textFields }) }),
  z.strictObject({ updateParagraphStyle: z.strictObject({ range, paragraphStyle, fields: paragraphFields }) }),
  z.strictObject({ createParagraphBullets: z.strictObject({ range, bulletPreset: z.enum(['BULLET_DISC_CIRCLE_SQUARE', 'NUMBERED_DECIMAL_ALPHA_ROMAN']) }) }),
  z.strictObject({ deleteParagraphBullets: z.strictObject({ range }) }),
])
export const EDIT_REQUESTS_MAX = 1200

/**
 * Writes the caller's own change into the doc, against the revision the
 * difference was made from, and answers the doc as it is afterwards. When the
 * doc had moved on nothing is written: `moved` is true and the fresh read is
 * what the page redoes its difference against.
 */
export async function essayDocWrite(caller: Member, service: Db, input: { documentId: string; revision: string; requests: DocsRequest[] }): Promise<EssayDocAnswer & { moved: boolean }> {
  if (!env.essayDocs()) throw new EssayDocError('refused', 'Google Docs are not switched on.', 409)
  const row = await rowOf(caller, input.documentId)
  if (!hasDoc(row)) throw new EssayDocError('refused', 'This essay is kept in Platinum.', 409)
  if (row.google_doc_owner !== caller.userId) throw new EssayDocError('refused', 'This doc is in another counselor’s Google Drive. Open it in Google Docs to write in it.', 403)
  const conn = connOf(caller)
  try {
    const sent = await writeEssayDoc(conn, row.drive_file_id, { requests: input.requests, mode: 'EDIT', revision: input.revision })
    const [state, read] = await Promise.all([essayDocState(conn, row.drive_file_id), readEssayDoc(conn, row.drive_file_id, newId)])
    const copied = await copyEssayDoc(caller, service, row, read.doc, state, { spaced: true })
    return { moved: !sent.ok, kept: { where: 'google', url: row.drive_url ?? essayDocUrl(row.drive_file_id), write: true, ...(row.google_doc_shared_with ? { sharedWith: row.google_doc_shared_with } : {}) }, doc: read.doc, threads: read.threads, version: state.version, ...(copied ? { row: copied } : {}) }
  } catch (error) {
    return told(error)
  }
}

/**
 * Makes the essay's Google Doc in the caller's Drive: empty for a new essay,
 * holding the current clean text for one being moved. An essay that already
 * has a doc keeps it.
 */
export async function essayDocMake(caller: Member, service: Db, input: { documentId: string }): Promise<EssayDocAnswer> {
  const row = await rowOf(caller, input.documentId)
  if (hasDoc(row)) return essayDocRead(caller, service, input)
  if (row.legacy) throw new EssayDocError('refused', 'Essays are kept in Platinum here for now.', 409)
  const why = await whyNotDoc(caller, row)
  if (why) throw new EssayDocError('refused', why === 'off' ? 'Google Docs are not switched on.' : 'Connect Google Drive in Settings to keep an essay as a Google Doc.', 409)
  const { data: who } = await caller.client.from('students').select('first_name, last_name').eq('firm_id', caller.firmId).eq('id', row.student_id).maybeSingle()
  const student = who as { first_name: string; last_name: string } | null
  if (!student) throw new EssayDocError('not_found', 'That essay was not found.', 404)
  const text = cleanText(await lastCopy(caller, row))
  try {
    const conn = connOf(caller)
    const made = await createEssayDoc(conn, { title: `${`${student.first_name} ${student.last_name}`.trim()}: ${row.name}`, text })
    // Only an essay that still has no doc takes this one: two presses at once keep one doc on the row.
    const { data, error } = await service
      .from('documents')
      .update({ drive_file_id: made.documentId, drive_url: made.url, google_doc_owner: caller.userId, google_doc_revision: made.revision ?? null, google_doc_checked_at: new Date().toISOString() } as never)
      .eq('firm_id', row.firm_id)
      .eq('id', row.id)
      .is('drive_file_id', null)
      .select('updated_at')
    // The essay does not point at this doc (the write failed, or another press got there first): it is
    // not left in the counselor's Drive. The essay then reads as whatever it now is.
    if (error || (data ?? []).length === 0) await discardEssayDoc(conn, made.documentId)
    if (error) throw new EssayDocError('database', 'The essay could not be moved to a Google Doc. Try again.', 500)
    const answer = await essayDocRead(caller, service, input)
    const updatedAt = (data as { updated_at: string }[] | null)?.[0]?.updated_at
    return { ...answer, ...(answer.row || !updatedAt || !row.current_version_id ? {} : { row: { currentVersionId: row.current_version_id, updatedAt } }) }
  } catch (error) {
    if (error instanceof EssayDocError) throw error
    return told(error)
  }
}

const address = z.email().max(320)

/** Shares the doc with one address as an editor, silently. If Google refuses, it is not shared and the reason is told. */
export async function essayDocShare(caller: Member, service: Db, input: { documentId: string; address: string; share: boolean }): Promise<{ shared: boolean }> {
  // To stop, the address may be left out: the one the doc was shared with is what loses its access.
  const typed = input.address.trim()
  const to = typed || input.share ? address.safeParse(typed) : { success: true as const, data: '' }
  if (!to.success) throw new EssayDocError('refused', 'That is not an email address.', 400)
  const row = await rowOf(caller, input.documentId)
  if (!hasDoc(row)) throw new EssayDocError('refused', 'This essay is kept in Platinum.', 409)
  if (!env.essayDocs() || !googleAvailable()) throw new EssayDocError('refused', 'Google Docs are not switched on, so this doc’s sharing cannot be changed from here.', 409)
  if (row.google_doc_owner !== caller.userId) throw new EssayDocError('refused', 'Only the counselor whose Google Drive holds this doc can share it or stop sharing it.', 403)
  const conn = connOf(caller)
  const remember = async (value: string | null) => {
    const { error } = await service.from('documents').update({ google_doc_shared_with: value } as never).eq('firm_id', row.firm_id).eq('id', row.id)
    return !error
  }
  const was = row.google_doc_shared_with?.trim().toLowerCase() || undefined
  const now = to.data.trim().toLowerCase()
  try {
    if (input.share) {
      await shareEssayDoc(conn, row.drive_file_id, to.data)
      // The address is kept so that stopping takes this same address's access away. If it cannot be kept, the share is taken back.
      if (!(await remember(now))) {
        await unshareEssayDoc(conn, row.drive_file_id, now)
        throw new EssayDocError('database', 'The doc could not be shared. Try again.', 500)
      }
      // A different address from last time: the old one no longer has the doc.
      if (was && was !== now) await unshareEssayDoc(conn, row.drive_file_id, was)
      return { shared: true }
    }
    // Stopping takes away the access of the address it was shared with, whatever is typed now, and of the one typed.
    for (const one of new Set([was, now].filter((a): a is string => Boolean(a)))) await unshareEssayDoc(conn, row.drive_file_id, one)
    await remember(null)
    return { shared: false }
  } catch (error) {
    if (error instanceof EssayDocError) throw error
    return told(error)
  }
}
