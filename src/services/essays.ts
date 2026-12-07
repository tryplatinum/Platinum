// Essay versions and comments, read and written by the browser as the
// signed-in member: row level security decides what they reach (migration
// 20261215000019_essay_core.sql). A new version goes through
// add_essay_version, which refuses to save over a version someone else saved
// since this page read it. Without the tables (the migration not pushed) the
// load answers 'missing' and the editor says so. Nothing here throws, and
// nothing here sends anything outside Platinum.

import type { EssayView } from '../components/essays/thread'
import type { ThreadEvent } from '../lib/studentActivity'
import { sawSaved } from '../data/versions'
import { supabase } from '../lib/supabase'
import {
  essayCommentFrom,
  essayCommentRow,
  essayVersionFrom,
  essayVersionRow,
  fittingRows,
  studentMessageFrom,
  studentMessageRow,
  type EssayComment,
  type EssayVersion,
  type StudentMessage,
} from '../../shared/essays'

export type EssayState = { versions: EssayVersion[]; comments: EssayComment[]; currentVersionId?: string; /** Who opened the essay last, and when (the thread's "seen" lines). Empty when they cannot be read. */ views?: EssayView[] }
export type NewVersion = { id: string; studentId: string; documentId: string; body: string; wordCount: number; source: 'counselor' | 'import'; expected?: string; /** The editor's document with its marks, kept beside the clean text. */ bodyRich?: unknown }
export type SaveAnswer = { kind: 'saved'; version: EssayVersion } | { kind: 'conflict'; currentId?: string } | { kind: 'failed' }
export type NewComment = { id: string; studentId: string; documentId: string; versionId: string; startOffset: number; endOffset: number; quote: string; body: string; /** For the firm only: never shown to the student. */ counselorOnly?: boolean }
export type EssayExport = { versions: EssayVersion[]; comments: EssayComment[]; messages: StudentMessage[] }

/** Who is writing: the firm and the signed-in member. */
export type Writer = { firmId: string; userId: string }

export interface EssayBackend {
  load(firmId: string, documentId: string): Promise<EssayState | 'missing' | 'failed'>
  addVersion(who: Writer, v: NewVersion): Promise<SaveAnswer>
  addComment(who: Writer, c: NewComment): Promise<EssayComment | undefined>
  setResolved(who: Writer, commentId: string, resolved: boolean): Promise<boolean>
  /** Everything for "Download my data": the firm's, or one student's. Undefined when it cannot be read. */
  exportRows(firmId: string, studentId?: string): Promise<EssayExport | undefined>
  /** The signed-in person has opened the essay at this version (essay_views). Never throws; a failure only loses the "seen" line. */
  seen?(who: Writer, documentId: string, versionId: string | undefined): Promise<void>
  /** Thread events on the firm's essays since `since`, by anyone (AI notes left out), and when `userId` last opened each essay. Undefined when they cannot be read. */
  threadActivity?(firmId: string, userId: string, since: string): Promise<ThreadActivity | undefined>
  /** When the firm's essays were saved since `since`, and by whom: dates only, never text (Today's briefing). Undefined when it cannot be read. */
  changes?(firmId: string, since: string): Promise<EssayChange[] | undefined>
  /** The chat's items newer than `since` (the Chat tab asks while it is open). Undefined when they cannot be read. */
  since?(firmId: string, documentId: string, since: string): Promise<EssayComment[] | undefined>
  /** "Sent to Ms. Alvarez": a name on one version; empty takes it off. False when it was not saved. */
  nameVersion?(versionId: string, name: string): Promise<boolean>
}

export type EssayChange = { documentId: string; studentId: string; source: 'counselor' | 'import' | 'student' | 'google'; createdAt: string }

/** Something someone did on an essay's thread: a version or a comment, who and when. Never text. */
export type { ThreadEvent }
/** The firm's thread events since a time, and when the signed-in member last opened each essay. */
export type ThreadActivity = { events: ThreadEvent[]; seen: { documentId: string; lastSeenAt: string }[] }

const VERSION_COLUMNS = 'id, firm_id, student_id, document_id, body, word_count, source, author_user, author_student_id, created_at'
const COMMENT_COLUMNS = 'id, firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user, author_student_id, resolved_at, created_at, counselor_only'
const VIEW_COLUMNS = 'viewer_kind, viewer_user, last_seen_version_id, last_seen_at'
type ViewRow = { viewer_kind: 'counselor' | 'student'; viewer_user: string | null; last_seen_version_id: string | null; last_seen_at: string }
const viewFrom = (r: ViewRow): EssayView => ({ viewerKind: r.viewer_kind, viewerUser: r.viewer_user ?? undefined, lastSeenVersionId: r.last_seen_version_id ?? undefined, lastSeenAt: r.last_seen_at })
const MESSAGE_COLUMNS = 'id, firm_id, student_id, author_kind, author_user, body, created_at, read_by_student_at, read_by_firm_at'
/** The most versions and comments of one essay the editor reads. */
const PER_ESSAY = 1000
const EXPORT_ROWS = 20_000

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42P01' || e.code === '42883' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

export const databaseEssays: EssayBackend = {
  async nameVersion(versionId, name) {
    try {
      const { error } = await supabase.rpc('name_essay_version', { p_version: versionId, p_name: name })
      return !error
    } catch {
      return false
    }
  },
  async changes(firmId, since) {
    try {
      // No body: who and when only.
      const { data, error } = await supabase.from('essay_versions').select('document_id, student_id, source, created_at').eq('firm_id', firmId).gte('created_at', since).order('created_at', { ascending: false }).limit(EXPORT_ROWS)
      if (error) return undefined
      return ((data ?? []) as { document_id: string; student_id: string; source: EssayChange['source']; created_at: string }[]).map((r) => ({ documentId: r.document_id, studentId: r.student_id, source: r.source, createdAt: r.created_at }))
    } catch {
      return undefined
    }
  },
  async threadActivity(firmId, userId, since) {
    try {
      // Who and when only (and a version's word count): no body, no quote.
      const [v, c, seen] = await Promise.all([
        supabase.from('essay_versions').select('document_id, student_id, source, author_user, word_count, created_at').eq('firm_id', firmId).gte('created_at', since).order('created_at', { ascending: false }).limit(EXPORT_ROWS),
        supabase.from('essay_comments').select('document_id, student_id, kind, author_user, created_at').eq('firm_id', firmId).neq('kind', 'ai').gte('created_at', since).order('created_at', { ascending: false }).limit(EXPORT_ROWS),
        supabase.from('essay_views').select('document_id, last_seen_at').eq('firm_id', firmId).eq('viewer_user', userId).limit(EXPORT_ROWS),
      ])
      if (v.error || c.error || seen.error) return undefined
      type V = { document_id: string; student_id: string; source: string; author_user: string | null; word_count: number | null; created_at: string }
      type C = { document_id: string; student_id: string; kind: string; author_user: string | null; created_at: string }
      return {
        events: [
          ...((v.data ?? []) as V[]).map((r): ThreadEvent => ({ documentId: r.document_id, studentId: r.student_id, what: 'version', byStudent: r.source === 'student', authorUser: r.author_user ?? undefined, createdAt: r.created_at, source: r.source, ...(typeof r.word_count === 'number' ? { wordCount: r.word_count } : {}) })),
          ...((c.data ?? []) as C[]).map((r): ThreadEvent => ({ documentId: r.document_id, studentId: r.student_id, what: 'comment', byStudent: r.kind === 'student', authorUser: r.author_user ?? undefined, createdAt: r.created_at })),
        ],
        seen: ((seen.data ?? []) as { document_id: string; last_seen_at: string }[]).map((r) => ({ documentId: r.document_id, lastSeenAt: r.last_seen_at })),
      }
    } catch {
      return undefined
    }
  },
  async load(firmId, documentId) {
    try {
      const [doc, v, c, seen] = await Promise.all([
        supabase.from('documents').select('current_version_id').eq('firm_id', firmId).eq('id', documentId).maybeSingle(),
        supabase.from('essay_versions').select(VERSION_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).order('created_at', { ascending: true }).limit(PER_ESSAY),
        supabase.from('essay_comments').select(COMMENT_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).order('created_at', { ascending: true }).limit(PER_ESSAY),
        // Without migration 20261215000020 this fails alone: the essay still opens, with no "seen" lines.
        supabase.from('essay_views').select(VIEW_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).limit(PER_ESSAY),
      ])
      const error = doc.error ?? v.error ?? c.error
      if (error) return tableMissing(error, doc.error ? doc.status : v.error ? v.status : c.status) ? 'missing' : 'failed'
      return {
        versions: fittingRows(essayVersionRow, v.data ?? [], essayVersionFrom),
        comments: fittingRows(essayCommentRow, c.data ?? [], essayCommentFrom),
        currentVersionId: (doc.data as { current_version_id?: string | null } | null)?.current_version_id ?? undefined,
        views: seen.error ? [] : ((seen.data ?? []) as ViewRow[]).map(viewFrom),
      }
    } catch {
      return 'failed'
    }
  },
  async addVersion(_who, v) {
    try {
      const plain = { p_id: v.id, p_document: v.documentId, p_body: v.body, p_word_count: v.wordCount, p_source: v.source, p_expected: v.expected ?? null }
      let { data, error } = v.bodyRich ? await supabase.rpc('add_essay_version_rich', { ...plain, p_body_rich: v.bodyRich as never }) : await supabase.rpc('add_essay_version', plain)
      // Before the workspace migration there is no such function: the text is saved as it always was.
      if (error && v.bodyRich && (error.code === 'PGRST202' || error.code === '42883')) ({ data, error } = await supabase.rpc('add_essay_version', plain))
      if (error) return error.code === 'PT409' ? { kind: 'conflict', currentId: (error.details as string | undefined) || undefined } : { kind: 'failed' }
      const answer = (data ?? {}) as { id?: string; created_at?: string; updated_at?: string }
      // The essay's row moved: the page's next save of it (its status, its limit) expects the new time.
      if (answer.updated_at) sawSaved({ documents: { [v.documentId]: answer.updated_at } })
      const { data: row } = await supabase.from('essay_versions').select(VERSION_COLUMNS).eq('id', answer.id ?? v.id).maybeSingle()
      const [version] = fittingRows(essayVersionRow, row ? [row] : [], essayVersionFrom)
      return { kind: 'saved', version: version ?? { id: answer.id ?? v.id, studentId: v.studentId, documentId: v.documentId, body: v.body, wordCount: v.wordCount, source: v.source, createdAt: answer.created_at ?? new Date().toISOString() } }
    } catch {
      return { kind: 'failed' }
    }
  },
  async addComment(who, c) {
    try {
      const { data, error } = await supabase
        .from('essay_comments')
        .insert({
          id: c.id,
          firm_id: who.firmId,
          student_id: c.studentId,
          document_id: c.documentId,
          version_id: c.versionId,
          start_offset: c.startOffset,
          end_offset: c.endOffset,
          quote: c.quote,
          body: c.body,
          kind: 'counselor',
          author_user: who.userId,
          counselor_only: c.counselorOnly === true,
        })
        .select(COMMENT_COLUMNS)
        .single()
      if (error || !data) return undefined
      return fittingRows(essayCommentRow, [data], essayCommentFrom)[0]
    } catch {
      return undefined
    }
  },
  async seen(_who, documentId, versionId) {
    try {
      await supabase.rpc('mark_essay_seen', { p_document: documentId, p_version: versionId ?? null })
    } catch {
      // Only the "seen" line is lost.
    }
  },
  async setResolved(_who, commentId, resolved) {
    try {
      const { error } = await supabase.rpc('set_essay_comment_resolved', { p_comment: commentId, p_resolved: resolved })
      return !error
    } catch {
      return false
    }
  },
  async since(firmId, documentId, since) {
    try {
      const { data, error } = await supabase.from('essay_comments').select(COMMENT_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).gt('created_at', since).order('created_at', { ascending: true }).limit(PER_ESSAY)
      return error ? undefined : fittingRows(essayCommentRow, data ?? [], essayCommentFrom)
    } catch {
      return undefined
    }
  },
  async exportRows(firmId, studentId) {
    try {
      const scoped = <Q extends { eq: (column: string, value: string) => Q }>(query: Q) => (studentId ? query.eq('student_id', studentId) : query)
      const [v, c, m] = await Promise.all([
        scoped(supabase.from('essay_versions').select(VERSION_COLUMNS).eq('firm_id', firmId)).order('created_at', { ascending: true }).limit(EXPORT_ROWS),
        scoped(supabase.from('essay_comments').select(COMMENT_COLUMNS).eq('firm_id', firmId)).order('created_at', { ascending: true }).limit(EXPORT_ROWS),
        scoped(supabase.from('student_messages').select(MESSAGE_COLUMNS).eq('firm_id', firmId)).order('created_at', { ascending: true }).limit(EXPORT_ROWS),
      ])
      if (v.error || c.error || m.error) return undefined
      return {
        versions: fittingRows(essayVersionRow, v.data ?? [], essayVersionFrom),
        comments: fittingRows(essayCommentRow, c.data ?? [], essayCommentFrom),
        messages: fittingRows(studentMessageRow, m.data ?? [], studentMessageFrom),
      }
    } catch {
      return undefined
    }
  },
}

let backend: EssayBackend = databaseEssays
export const essayBackend = (): EssayBackend => backend
/** The preview has no database: it puts an in-memory one here. */
export function setEssayBackend(next: EssayBackend): void {
  backend = next
}

/**
 * The text of an essay's current version, for the Essays tab's feedback;
 * undefined when it has none or the versions cannot be read (the tab then
 * reads the old pasted draft).
 */
export async function currentVersionText(firmId: string | undefined, documentId: string): Promise<{ text: string } | undefined> {
  if (!firmId) return undefined
  const state = await backend.load(firmId, documentId)
  if (state === 'missing' || state === 'failed') return undefined
  const current = state.versions.find((v) => v.id === state.currentVersionId) ?? state.versions.at(-1)
  return current?.body.trim() ? { text: current.body } : undefined
}
