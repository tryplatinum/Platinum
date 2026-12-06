// A student's essays: the list, one essay opened, a new version, a comment and
// a reply. Service role, always filtered by the link's firm and student (see
// scope.ts).
//
// Which essays: the student's own documents of kind 'essay' that a counselor
// shared with them (documents.shared_with_student, set only through
// set_document_shared) and that are not in a folder closed to some members.
// An essay that is not shared answers exactly like one that does not exist.
//
// What of an essay: its text and versions, and the comments of kind
// 'counselor' and 'student'. Never a kind 'ai' comment, never a member's id
// (authors are given by name through `people`), never the legacy pasted drafts
// or the assistant's feedback.
//
// Saving: a new version with source 'student' and author_student_id, made
// current only when the essay's current version is still the one the text was
// typed over. The check and the move are one conditional update; if it moves
// nothing, the version just written is removed again and the student is told
// which version is there now. Limits: one save per essay every
// ESSAY_SAVE_GAP_SECONDS, ESSAY_SAVES_PER_DAY a day.
//
// Platinum never writes essay text: every body saved here is what the student sent.

import { randomUUID } from 'node:crypto'
import { essayCommentFrom, essayCommentRow, essayVersionFrom, essayVersionRow, fittingRows, quoteOf, wordCount, type EssayComment, type EssayVersion } from '../../shared/essays.js'
import { ESSAY_COMMENTS_PER_DAY, ESSAY_CONFLICT_CODE, ESSAY_IN_DOC_CODE, ESSAY_SAVE_GAP_SECONDS, ESSAY_SAVES_PER_DAY, ESSAY_SEEN_GAP_SECONDS, ESSAY_VERSION_CHARS_SENT, ESSAY_VERSIONS_SENT, type StudentEssay, type StudentEssaySummary } from '../../shared/studentApi.js'
import { essayDocUrl } from '../../shared/essayDocsApi.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'
import { StudentActionError, countOf, failed, firstName, foldersOf, hoursAgo, inOpenFolder, mine, secondsAgo, studentActivity, type Db } from './scope.js'

const VERSION_COLUMNS = 'id, firm_id, student_id, document_id, body, word_count, source, author_user, author_student_id, created_at'
const COMMENT_COLUMNS = 'id, firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user, author_student_id, resolved_at, created_at'
/** The comment kinds a student ever sees. 'ai' is not one of them. */
const SHOWN_KINDS = ['counselor', 'student'] as const
const LIST_MAX = 200
const COMMENTS_MAX = 1000
/** A student's saves of one essay within this long make one line in Activity. */
const ACTIVITY_GAP_HOURS = 1

const notFound = () => new StudentActionError(404, 'not_found', 'That essay is not on your list. Refresh the page.')

interface EssayRow {
  id: string
  name: string
  target: string | null
  essay_prompt: string | null
  word_limit: number | null
  status: string | null
  type_id: string | null
  current_version_id: string | null
}
const ESSAY_COLUMNS = 'id, name, target, essay_prompt, word_limit, status, type_id, current_version_id'

/** The student's shared essays, in open folders. */
export async function sharedEssays(db: Db, link: Link, essayId?: string): Promise<EssayRow[]> {
  let query = mine(link, db.from('documents').select(ESSAY_COLUMNS)).eq('kind', 'essay').eq('shared_with_student', true)
  if (essayId) query = query.eq('id', essayId)
  const [essays, folders] = await Promise.all([query.order('seq').limit(LIST_MAX), foldersOf(db, link.firmId)])
  if (essays.error) throw failed('student essays read', essays.error)
  return ((essays.data ?? []) as EssayRow[]).filter((e) => inOpenFolder(e.type_id, folders))
}

/** One shared essay, or the same 404 whether it is missing, another student's, unshared, or in a closed folder. */
async function sharedEssay(db: Db, link: Link, essayId: string): Promise<EssayRow> {
  const [essay] = await sharedEssays(db, link, essayId)
  if (!essay) throw notFound()
  return essay
}

/**
 * The essay's Google Doc, when it is one: only its address, never who owns it
 * or which revision Platinum last read. Before the essay workspace's migration
 * the columns are not there, and every essay is kept in Platinum.
 */
async function docOf(db: Db, link: Link, essayId: string): Promise<{ url: string } | undefined> {
  const { data, error } = await mine(link, db.from('documents').select('drive_file_id, google_doc_owner' as never)).eq('id', essayId).maybeSingle()
  if (error) return undefined
  const row = data as { drive_file_id?: string | null; google_doc_owner?: string | null } | null
  if (!row?.drive_file_id || !row.google_doc_owner || !/^[\w-]{10,200}$/.test(row.drive_file_id)) return undefined
  return { url: essayDocUrl(row.drive_file_id) }
}

/**
 * Essays with an open counselor comment newer than the student's own last
 * version of it, and the newest comment on each essay by the counselor or the
 * student (never an AI note), for the list's "last activity".
 */
async function withNewComments(db: Db, link: Link, essayIds: string[]): Promise<Set<string> & { lastComment?: Map<string, string> }> {
  if (essayIds.length === 0) return new Set()
  const [comments, own] = await Promise.all([
    mine(link, db.from('essay_comments').select('document_id, created_at, kind, resolved_at')).in('kind', ['counselor', 'student']).not('counselor_only', 'is', true).in('document_id', essayIds).order('created_at', { ascending: false }).limit(COMMENTS_MAX),
    mine(link, db.from('essay_versions').select('document_id, created_at')).eq('source', 'student').in('document_id', essayIds).order('created_at', { ascending: false }).limit(COMMENTS_MAX),
  ])
  if (comments.error) throw failed('student essay comments read', comments.error)
  if (own.error) throw failed('student essay versions read', own.error)
  const lastOwn = new Map<string, string>()
  for (const v of own.data ?? []) if (!lastOwn.has(v.document_id) || v.created_at > lastOwn.get(v.document_id)!) lastOwn.set(v.document_id, v.created_at)
  const rows = (comments.data ?? []) as { document_id: string; created_at: string; kind: string; resolved_at: string | null }[]
  const lastComment = new Map<string, string>()
  for (const c of rows) if (c.created_at > (lastComment.get(c.document_id) ?? '')) lastComment.set(c.document_id, c.created_at)
  const fresh: Set<string> & { lastComment?: Map<string, string> } = new Set(rows.filter((c) => c.kind === 'counselor' && !c.resolved_at && c.created_at > (lastOwn.get(c.document_id) ?? '')).map((c) => c.document_id))
  fresh.lastComment = lastComment
  return fresh
}

const later = (a?: string, b?: string) => (a && b ? (a > b ? a : b) : (a ?? b))

const summary = (e: EssayRow, current: { word_count: number; created_at: string } | undefined, fresh: Set<string> & { lastComment?: Map<string, string> }): StudentEssaySummary => ({
  id: e.id,
  name: e.name,
  target: e.target ?? undefined,
  prompt: e.essay_prompt ?? undefined,
  wordLimit: e.word_limit ?? undefined,
  status: e.status ?? 'not_started',
  wordCount: current?.word_count ?? 0,
  lastEditedAt: current?.created_at,
  lastActivityAt: later(current?.created_at, fresh.lastComment?.get(e.id)),
  newComments: fresh.has(e.id),
})

export async function listEssays(link: Link): Promise<StudentEssaySummary[]> {
  const db = serviceClient()
  const essays = await sharedEssays(db, link)
  const currentIds = essays.map((e) => e.current_version_id).filter((id): id is string => Boolean(id))
  const [current, fresh] = await Promise.all([
    currentIds.length ? mine(link, db.from('essay_versions').select('id, word_count, created_at')).in('id', currentIds) : Promise.resolve({ data: [], error: null }),
    withNewComments(
      db,
      link,
      essays.map((e) => e.id),
    ),
  ])
  if (current.error) throw failed('student essay versions read', current.error)
  const byId = new Map((current.data ?? []).map((v) => [v.id, v]))
  return essays.map((e) => summary(e, e.current_version_id ? byId.get(e.current_version_id) : undefined, fresh))
}

/** Counts for Home. */
export async function essaysWithNewComments(link: Link): Promise<number> {
  const db = serviceClient()
  const essays = await sharedEssays(db, link)
  return (
    await withNewComments(
      db,
      link,
      essays.map((e) => e.id),
    )
  ).size
}

/** Member ids become p1, p2, … with their names; anyone unknown is "Your counselor". */
async function people(db: Db, link: Link, ids: string[]): Promise<{ key: (id: string | null | undefined) => string | undefined; names: Record<string, string> }> {
  const unique = [...new Set(ids)]
  const names: Record<string, string> = {}
  const keys = new Map<string, string>()
  if (unique.length) {
    const { data, error } = await db.from('firm_members').select('user_id, display_name').eq('firm_id', link.firmId).in('user_id', unique)
    if (error) throw failed('student essay people read', error)
    const named = new Map((data ?? []).map((m) => [m.user_id, m.display_name?.trim() || 'Your counselor']))
    unique.forEach((id, i) => {
      keys.set(id, `p${i + 1}`)
      names[`p${i + 1}`] = named.get(id) ?? 'Your counselor'
    })
  }
  return { key: (id) => (id ? keys.get(id) : undefined), names }
}

const clean = <T extends { authorStudentId?: string }>(row: T): T => {
  const copy = { ...row }
  delete copy.authorStudentId
  return copy
}

export async function getEssay(link: Link, essayId: string): Promise<StudentEssay> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, essayId)
  const [versions, total, comments, fresh, views, doc] = await Promise.all([
    mine(link, db.from('essay_versions').select(VERSION_COLUMNS)).eq('document_id', essay.id).order('created_at', { ascending: false }).limit(ESSAY_VERSIONS_SENT),
    mine(link, db.from('essay_versions').select('id', { count: 'exact', head: true })).eq('document_id', essay.id),
    mine(link, db.from('essay_comments').select(`${COMMENT_COLUMNS}, counselor_only`)).eq('document_id', essay.id).in('kind', [...SHOWN_KINDS]).not('counselor_only', 'is', true).order('created_at', { ascending: true }).limit(COMMENTS_MAX),
    withNewComments(db, link, [essay.id]),
    // Counselors' openings only. Without migration 20261215000020 there are none, and the essay still opens.
    mine(link, db.from('essay_views').select('viewer_user, last_seen_version_id, last_seen_at')).eq('document_id', essay.id).eq('viewer_kind', 'counselor').limit(COMMENTS_MAX),
    docOf(db, link, essay.id),
  ])
  if (versions.error) throw failed('student essay versions read', versions.error)
  if (comments.error) throw failed('student essay comments read', comments.error)
  // Newest first: keep versions while their text fits the answer's budget; the newest always goes.
  let chars = 0
  const fitting = fittingRows(essayVersionRow, versions.data ?? [], essayVersionFrom).filter((v, i) => {
    chars += v.body.length
    return i === 0 || chars <= ESSAY_VERSION_CHARS_SENT
  })
  const versionList = fitting.reverse()
  // The query asked for two kinds and no firm-only notes; the filter here makes sure, whatever the query did.
  const commentList = fittingRows(essayCommentRow, comments.data ?? [], essayCommentFrom).filter((c) => (SHOWN_KINDS as readonly string[]).includes(c.kind) && !c.counselorOnly)
  type ViewRow = { viewer_user: string | null; last_seen_version_id: string | null; last_seen_at: string }
  const viewRows = views.error ? [] : ((views.data ?? []) as ViewRow[])
  const who = await people(db, link, [...versionList.map((v) => v.authorUser), ...commentList.map((c) => c.authorUser), ...viewRows.map((v) => v.viewer_user)].filter((id): id is string => Boolean(id)))
  const current = versionList.find((v) => v.id === essay.current_version_id)
  return {
    ...summary(essay, current ? { word_count: current.wordCount, created_at: current.createdAt } : undefined, fresh),
    currentVersionId: essay.current_version_id ?? undefined,
    versions: versionList.map((v) => clean({ ...v, authorUser: who.key(v.authorUser) })),
    olderVersions: Math.max(0, countOf(total, 'student essay version count') - versionList.length),
    comments: commentList.map((c) => clean({ ...c, authorUser: who.key(c.authorUser) })),
    people: who.names,
    views: viewRows.map((v) => ({ viewerKind: 'counselor' as const, viewerUser: who.key(v.viewer_user), lastSeenVersionId: v.last_seen_version_id ?? undefined, lastSeenAt: v.last_seen_at })),
    ...(doc ? { doc } : {}),
  }
}

/** How many items of a shared essay's chat are newer than `since`: the kinds a student is shown, never a firm-only note. A count, no text. */
export async function threadSince(link: Link, input: { essayId: string; since: string }): Promise<{ newer: number }> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, input.essayId)
  const newer = await mine(link, db.from('essay_comments').select('id', { count: 'exact', head: true })).eq('document_id', essay.id).in('kind', [...SHOWN_KINDS]).not('counselor_only', 'is', true).gt('created_at', input.since)
  return { newer: countOf(newer, 'student essay thread count') }
}

/**
 * The student opened a shared essay at `versionId`. One row per student and
 * essay, written at most every ESSAY_SEEN_GAP_SECONDS; a sooner call is
 * answered with the time already there. A version of another essay is refused.
 */
export async function seeEssay(link: Link, input: { essayId: string; versionId: string | null }): Promise<{ seenAt: string }> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, input.essayId)
  if (input.versionId) {
    const version = await mine(link, db.from('essay_versions').select('id')).eq('id', input.versionId).eq('document_id', essay.id).maybeSingle()
    if (version.error) throw failed('student essay version read', version.error)
    if (!version.data) throw new StudentActionError(404, 'not_found', 'That version is not on this essay. Refresh the page.')
  }
  const had = await mine(link, db.from('essay_views').select('id, last_seen_version_id, last_seen_at')).eq('document_id', essay.id).eq('viewer_kind', 'student').maybeSingle()
  if (had.error) throw failed('student essay view read', had.error)
  const now = new Date().toISOString()
  if (had.data && had.data.last_seen_at > secondsAgo(ESSAY_SEEN_GAP_SECONDS) && had.data.last_seen_version_id === input.versionId) return { seenAt: had.data.last_seen_at }
  const write = had.data
    ? await db.from('essay_views').update({ last_seen_version_id: input.versionId, last_seen_at: now }).eq('id', had.data.id).eq('firm_id', link.firmId).eq('student_id', link.studentId)
    : await db.from('essay_views').insert({ firm_id: link.firmId, student_id: link.studentId, document_id: essay.id, viewer_kind: 'student', viewer_user: null, viewer_student_id: link.studentId, last_seen_version_id: input.versionId, last_seen_at: now })
  if (write.error) throw failed('student essay view write', write.error)
  return { seenAt: now }
}

/** A new version from the student. Refused with ESSAY_CONFLICT_CODE when the essay's current version is not `baseVersionId`. */
export async function saveEssay(link: Link, input: { essayId: string; body: string; baseVersionId: string | null }): Promise<EssayVersion> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, input.essayId)
  const conflict = (current: string | null) => new StudentActionError(409, ESSAY_CONFLICT_CODE, 'A newer version was saved. Your text is not saved yet.', { currentVersionId: current })
  // A Google Doc essay's text is written in the doc, by the student signed in to Google. A second copy typed here would part from it.
  if (await docOf(db, link, essay.id)) throw new StudentActionError(409, ESSAY_IN_DOC_CODE, 'This essay is written in its Google Doc. Open it there.')
  if ((essay.current_version_id ?? null) !== input.baseVersionId) throw conflict(essay.current_version_id)

  const [last, today] = await Promise.all([
    mine(link, db.from('essay_versions').select('created_at')).eq('document_id', essay.id).eq('source', 'student').order('created_at', { ascending: false }).limit(1),
    mine(link, db.from('essay_versions').select('id', { count: 'exact', head: true })).eq('source', 'student').gte('created_at', hoursAgo(24)),
  ])
  if (last.error) throw failed('student essay last save read', last.error)
  const lastAt = last.data?.[0]?.created_at
  if (lastAt && lastAt > secondsAgo(ESSAY_SAVE_GAP_SECONDS)) throw new StudentActionError(429, 'too_soon', 'Saved a moment ago. It saves again in a few seconds.')
  if (countOf(today, 'student essay save count') >= ESSAY_SAVES_PER_DAY) throw new StudentActionError(429, 'rate_limited', `You have saved ${ESSAY_SAVES_PER_DAY} versions today, which is the limit. Your text is kept on this device; it saves again tomorrow.`)

  const id = randomUUID()
  const made = await db
    .from('essay_versions')
    .insert({ id, firm_id: link.firmId, student_id: link.studentId, document_id: essay.id, body: input.body, word_count: wordCount(input.body), source: 'student', author_user: null, author_student_id: link.studentId })
    .select(VERSION_COLUMNS)
    .single()
  if (made.error) throw failed('student essay version write', made.error)

  // Current only if nobody saved since: the condition and the change are one statement.
  let move = db.from('documents').update({ current_version_id: id }).eq('id', essay.id).eq('firm_id', link.firmId).eq('student_id', link.studentId)
  move = input.baseVersionId === null ? move.is('current_version_id', null) : move.eq('current_version_id', input.baseVersionId)
  const moved = await move.select('id, current_version_id')
  if (moved.error || (moved.data ?? []).length === 0) {
    await db.from('essay_versions').delete().eq('id', id).eq('firm_id', link.firmId).eq('student_id', link.studentId)
    if (moved.error) throw failed('student essay current version move', moved.error)
    const now = await db.from('documents').select('current_version_id').eq('id', essay.id).eq('firm_id', link.firmId).maybeSingle()
    throw conflict(now.data?.current_version_id ?? null)
  }

  // One line for a sitting, not one per autosave. The essay's name only, never its words.
  if (!lastAt || lastAt < hoursAgo(ACTIVITY_GAP_HOURS)) await studentActivity(db, link, `${await firstName(db, link)} saved a new version of “${essay.name}”`)
  const [version] = fittingRows(essayVersionRow, [made.data], essayVersionFrom)
  if (!version) throw new Error('student essay version did not read back')
  return clean({ ...version, authorUser: undefined })
}

/** A student's comment on start..end of one version of a shared essay. */
export async function commentEssay(link: Link, input: { essayId: string; versionId: string; start: number; end: number; quote: string; body: string }): Promise<EssayComment> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, input.essayId)
  const version = await mine(link, db.from('essay_versions').select('id, body')).eq('id', input.versionId).eq('document_id', essay.id).maybeSingle()
  if (version.error) throw failed('student essay version read', version.error)
  if (!version.data) throw new StudentActionError(404, 'not_found', 'That version is not on this essay. Refresh the page.')
  const text = version.data.body
  // 0..0 with no quote is a message on the essay's thread, about no words in particular.
  const message = input.start === 0 && input.end === 0 && input.quote === ''
  if (!message && (input.start >= input.end || input.end > text.length)) throw new StudentActionError(400, 'bad_request', 'Select some words in the essay first.')
  if (quoteOf(text, input.start, input.end) !== input.quote) throw new StudentActionError(409, 'changed', 'The essay changed. Select the words again.')
  return addComment(db, link, essay.id, { versionId: version.data.id, start: input.start, end: input.end, quote: input.quote, body: input.body })
}

/** A reply: a comment on the same stretch of the same version as the thread's first comment, which must be one the student can see. */
export async function replyEssay(link: Link, input: { essayId: string; commentId: string; body: string }): Promise<EssayComment> {
  const db = serviceClient()
  const essay = await sharedEssay(db, link, input.essayId)
  const root = await mine(link, db.from('essay_comments').select('id, version_id, start_offset, end_offset, quote, kind, counselor_only')).eq('id', input.commentId).eq('document_id', essay.id).in('kind', [...SHOWN_KINDS]).not('counselor_only', 'is', true).maybeSingle()
  if (root.error) throw failed('student essay comment read', root.error)
  if (!root.data || !(SHOWN_KINDS as readonly string[]).includes(root.data.kind) || root.data.counselor_only === true) throw new StudentActionError(404, 'not_found', 'That comment is not on this essay. Refresh the page.')
  return addComment(db, link, essay.id, { versionId: root.data.version_id, start: root.data.start_offset, end: root.data.end_offset, quote: root.data.quote, body: input.body })
}

async function addComment(db: Db, link: Link, essayId: string, c: { versionId: string; start: number; end: number; quote: string; body: string }): Promise<EssayComment> {
  const today = await mine(link, db.from('essay_comments').select('id', { count: 'exact', head: true })).eq('kind', 'student').gte('created_at', hoursAgo(24))
  if (countOf(today, 'student comment count') >= ESSAY_COMMENTS_PER_DAY) throw new StudentActionError(429, 'rate_limited', `You have left ${ESSAY_COMMENTS_PER_DAY} comments today, which is the limit. Add the rest tomorrow.`)
  const made = await db
    .from('essay_comments')
    .insert({ firm_id: link.firmId, student_id: link.studentId, document_id: essayId, version_id: c.versionId, start_offset: c.start, end_offset: c.end, quote: c.quote, body: c.body.trim(), kind: 'student', author_user: null, author_student_id: link.studentId, resolved_at: null })
    .select(COMMENT_COLUMNS)
    .single()
  if (made.error) throw failed('student comment write', made.error)
  const [comment] = fittingRows(essayCommentRow, [made.data], essayCommentFrom)
  if (!comment) throw new Error('student comment did not read back')
  return clean({ ...comment, authorUser: undefined })
}
