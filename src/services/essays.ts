// Essay versions and comments, read and written by the browser as the
// signed-in member: row level security decides what they reach (migration
// 20261215000019_essay_core.sql). A new version goes through
// add_essay_version, which refuses to save over a version someone else saved
// since this page read it. Without the tables (the migration not pushed) the
// load answers 'missing' and the editor says so. Nothing here throws, and
// nothing here sends anything outside Platinum.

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

export type EssayState = { versions: EssayVersion[]; comments: EssayComment[]; currentVersionId?: string }
export type NewVersion = { id: string; studentId: string; documentId: string; body: string; wordCount: number; source: 'counselor' | 'import'; expected?: string }
export type SaveAnswer = { kind: 'saved'; version: EssayVersion } | { kind: 'conflict'; currentId?: string } | { kind: 'failed' }
export type NewComment = { id: string; studentId: string; documentId: string; versionId: string; startOffset: number; endOffset: number; quote: string; body: string }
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
}

const VERSION_COLUMNS = 'id, firm_id, student_id, document_id, body, word_count, source, author_user, author_student_id, created_at'
const COMMENT_COLUMNS = 'id, firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user, author_student_id, resolved_at, created_at'
const MESSAGE_COLUMNS = 'id, firm_id, student_id, author_kind, author_user, body, created_at, read_by_student_at, read_by_firm_at'
/** The most versions and comments of one essay the editor reads. */
const PER_ESSAY = 1000
const EXPORT_ROWS = 20_000

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42P01' || e.code === '42883' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

export const databaseEssays: EssayBackend = {
  async load(firmId, documentId) {
    try {
      const [doc, v, c] = await Promise.all([
        supabase.from('documents').select('current_version_id').eq('firm_id', firmId).eq('id', documentId).maybeSingle(),
        supabase.from('essay_versions').select(VERSION_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).order('created_at', { ascending: true }).limit(PER_ESSAY),
        supabase.from('essay_comments').select(COMMENT_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).order('created_at', { ascending: true }).limit(PER_ESSAY),
      ])
      const error = doc.error ?? v.error ?? c.error
      if (error) return tableMissing(error, doc.error ? doc.status : v.error ? v.status : c.status) ? 'missing' : 'failed'
      return {
        versions: fittingRows(essayVersionRow, v.data ?? [], essayVersionFrom),
        comments: fittingRows(essayCommentRow, c.data ?? [], essayCommentFrom),
        currentVersionId: (doc.data as { current_version_id?: string | null } | null)?.current_version_id ?? undefined,
      }
    } catch {
      return 'failed'
    }
  },
  async addVersion(_who, v) {
    try {
      const { data, error } = await supabase.rpc('add_essay_version', {
        p_id: v.id,
        p_document: v.documentId,
        p_body: v.body,
        p_word_count: v.wordCount,
        p_source: v.source,
        p_expected: v.expected ?? null,
      })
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
        })
        .select(COMMENT_COLUMNS)
        .single()
      if (error || !data) return undefined
      return fittingRows(essayCommentRow, [data], essayCommentFrom)[0]
    } catch {
      return undefined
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

/**
 * The same rules in memory, for the preview and the offline checks: a version
 * is saved only over the version the caller read, a comment is the caller's,
 * and only its author or an owner resolves a member's comment.
 */
export function memoryEssays(options: { ownerIds?: readonly string[]; now?: () => Date } = {}): EssayBackend & { versions: EssayVersion[]; comments: EssayComment[]; messages: StudentMessage[]; current: Map<string, string> } {
  const now = () => (options.now?.() ?? new Date()).toISOString()
  const versions: EssayVersion[] = []
  const comments: EssayComment[] = []
  const messages: StudentMessage[] = []
  const current = new Map<string, string>()
  return {
    versions,
    comments,
    messages,
    current,
    async load(_firmId, documentId) {
      return { versions: versions.filter((v) => v.documentId === documentId), comments: comments.filter((c) => c.documentId === documentId), currentVersionId: current.get(documentId) }
    },
    async addVersion(who, v) {
      if (current.get(v.documentId) !== v.expected) return { kind: 'conflict', currentId: current.get(v.documentId) }
      const version: EssayVersion = { id: v.id, studentId: v.studentId, documentId: v.documentId, body: v.body, wordCount: v.wordCount, source: v.source, authorUser: who.userId, createdAt: now() }
      versions.push(version)
      current.set(v.documentId, v.id)
      return { kind: 'saved', version }
    },
    async addComment(who, c) {
      const version = versions.find((v) => v.id === c.versionId && v.documentId === c.documentId)
      if (!version || c.endOffset > version.body.length || c.startOffset > c.endOffset || !c.body.trim()) return undefined
      const comment: EssayComment = { ...c, kind: 'counselor', authorUser: who.userId, createdAt: now() }
      comments.push(comment)
      return comment
    },
    async setResolved(who, commentId, resolved) {
      const comment = comments.find((c) => c.id === commentId)
      if (!comment) return false
      if (comment.authorUser && comment.authorUser !== who.userId && !(options.ownerIds ?? []).includes(who.userId)) return false
      comment.resolvedAt = resolved ? now() : undefined
      return true
    },
    async exportRows(_firmId, studentId) {
      const mine = <T extends { studentId: string }>(rows: T[]) => (studentId ? rows.filter((r) => r.studentId === studentId) : rows)
      return { versions: mine(versions), comments: mine(comments), messages: mine(messages) }
    },
  }
}

let backend: EssayBackend = databaseEssays
export const essayBackend = (): EssayBackend => backend
/** The preview has no database: it puts an in-memory one here. */
export function setEssayBackend(next: EssayBackend): void {
  backend = next
}
