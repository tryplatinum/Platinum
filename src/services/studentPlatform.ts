// The student platform's actions from the browser: essays, files and the
// conversation, through /api/student (shared/studentApi.ts). The link's token
// or the student's own session proves who they are; the server decides
// everything else. No AI is called from here, or from any student screen.
//
// Also here: `studentEssayBackend`, the EssayBackend that lets A's essay editor core
//     (components/essays/session.ts) run for a student: it saves through
// essay_save and comments through essay_comment / essay_reply, and refuses to
// resolve (a student cannot). The Home counts are in studentHome.ts.

import { STUDENT_ENDPOINT } from '../../shared/constants'
import { ESSAY_CONFLICT_CODE, ESSAY_IN_DOC_CODE, type StudentEssay, type StudentEssaySummary, type StudentFile, type StudentPlatformAction, type StudentPlatformReply, type StudentThreadMessage } from '../../shared/studentApi'
import type { EssayComment, EssayVersion } from '../../shared/essays'
import { withRef } from '../lib/requestRef'
import { bodyOf, checkReply } from '../lib/reply'
import type { EssayBackend, SaveAnswer } from './essays'
import { StudentPageError, studentHeaders } from './studentLink'

// A reply that names two actions (`plan_get | plan_save`) answers either of them.
type DataOf<A extends StudentPlatformAction['action']> = StudentPlatformReply extends infer R ? (R extends { action: infer X; data: infer D } ? (A extends X ? D : never) : never) : never

/** A refusal from one action, with the code and any extra fields the server sent (essay_conflict's currentVersionId). */
export class StudentActionFailure extends StudentPageError {
  /** The server's code for this refusal (essay_conflict, too_soon, rate_limited, not_found, …). */
  action?: string
  extra: Record<string, unknown>
  constructor(message: string, code: string | undefined, status: number | undefined, extra: Record<string, unknown> = {}) {
    super(message, code as StudentPageError['code'], status)
    this.action = code
    this.extra = extra
  }
}

/** One action. `token`: the link's, or undefined for the signed-in student's own session. */
export async function studentAction<A extends StudentPlatformAction['action']>(token: string | undefined, body: Extract<StudentPlatformAction, { action: A }>): Promise<DataOf<A>> {
  const who = await studentHeaders(token)
  let res: Response
  try {
    res = await fetch(STUDENT_ENDPOINT, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', ...who }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new StudentActionFailure('There is no connection right now. Try again in a moment.', undefined, undefined)
  }
  const raw = await bodyOf(res)
  const reply = checkReply<DataOf<A>>(raw)
  if (!reply.ok) {
    const extra = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
    throw new StudentActionFailure(withRef(reply.message, res), reply.code, res.status, extra)
  }
  return reply.data
}

// ── Lists ───────────────────────────────────────────────────────────────────

export const listStudentEssays = (token: string | undefined): Promise<StudentEssaySummary[]> => studentAction(token, { action: 'essays_list' })
export const listStudentFiles = (token: string | undefined): Promise<StudentFile[]> => studentAction(token, { action: 'files_list' })
export const openStudentFile = (token: string | undefined, documentId: string) => studentAction(token, { action: 'file_open', documentId })
export const listStudentMessages = (token: string | undefined): Promise<StudentThreadMessage[]> => studentAction(token, { action: 'messages_list' })
export const sendStudentMessage = (token: string | undefined, body: string): Promise<StudentThreadMessage> => studentAction(token, { action: 'message_send', body })
export const markStudentMessagesRead = (token: string | undefined) => studentAction(token, { action: 'messages_read' })

// ── The essay editor, for a student ─────────────────────────────────────────

/** What the editor shows around the text: the essay's prompt, limit and status, and the counselors' names. Filled by `load`. */
export type StudentEssayMeta = Omit<StudentEssay, 'versions' | 'comments' | 'views'>

export interface StudentEssayBackend extends EssayBackend {
  meta(documentId: string): StudentEssayMeta | undefined
}

/**
 * The essay editor core's backend, for a student. `token` is the link's, or
 * undefined when signed in. A reply is told from a new comment by its place: a
 * comment on the very stretch of a thread the student can see goes to that
 * thread (essay_reply), anything else is a new comment (essay_comment).
 */
const movedListeners = new Set<(essayId: string) => void>()
/** Told when a save is refused because the essay now lives in a Google Doc. Answers the way to stop listening. */
export function onEssayMovedToDoc(told: (essayId: string) => void): () => void {
  movedListeners.add(told)
  return () => void movedListeners.delete(told)
}

export function studentEssayBackend(token: string | undefined, call: typeof studentAction = studentAction): StudentEssayBackend {
  const metas = new Map<string, StudentEssayMeta>()
  const seen = new Map<string, EssayComment[]>()
  const anchor = (c: Pick<EssayComment, 'versionId' | 'startOffset' | 'endOffset' | 'quote'>) => `${c.versionId}:${c.startOffset}:${c.endOffset}:${c.quote}`
  return {
    meta: (documentId) => metas.get(documentId),
    async load(_firmId, documentId) {
      try {
        const essay = await call(token, { action: 'essay_get', essayId: documentId })
        const { versions, comments, views, ...meta } = essay
        metas.set(documentId, meta)
        seen.set(documentId, comments)
        return { versions, comments, currentVersionId: essay.currentVersionId, views: views ?? [] }
      } catch (e) {
        return e instanceof StudentPageError && e.status === 404 ? 'missing' : 'failed'
      }
    },
    // A count first, which is light; the essay is read again only when something is new.
    async since(_firmId, documentId, since) {
      try {
        const { newer } = await call(token, { action: 'essay_thread_since', essayId: documentId, since })
        if (!newer) return []
        const essay = await call(token, { action: 'essay_get', essayId: documentId })
        const { versions: _v, comments, views: _w, ...meta } = essay
        metas.set(documentId, meta)
        seen.set(documentId, comments)
        return comments.filter((c) => c.createdAt > since)
      } catch {
        return undefined
      }
    },
    async addVersion(_who, v): Promise<SaveAnswer> {
      try {
        const version: EssayVersion = await call(token, { action: 'essay_save', essayId: v.documentId, body: v.body, baseVersionId: v.expected ?? null })
        return { kind: 'saved', version }
      } catch (e) {
        if (e instanceof StudentActionFailure && e.action === ESSAY_CONFLICT_CODE) {
          const current = e.extra.currentVersionId
          return { kind: 'conflict', currentId: typeof current === 'string' ? current : undefined }
        }
        // The counselor moved the essay to a Google Doc while it was open here: the page says so (it cannot be saved here any more).
        if (e instanceof StudentActionFailure && e.action === ESSAY_IN_DOC_CODE) movedListeners.forEach((told) => told(v.documentId))
        return { kind: 'failed' }
      }
    },
    async addComment(_who, c) {
      // A firm-only note is a counselor's; a student never writes one.
      if (c.counselorOnly) return undefined
      try {
        const known = seen.get(c.documentId) ?? []
        // A message on the thread (no words chosen) is always a new comment, never a reply.
        const message = c.startOffset === 0 && c.endOffset === 0 && c.quote === ''
        const root = message ? undefined : [...known].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).find((k) => anchor(k) === anchor(c))
        const made = root
          ? await call(token, { action: 'essay_reply', essayId: c.documentId, commentId: root.id, body: c.body })
          : await call(token, { action: 'essay_comment', essayId: c.documentId, versionId: c.versionId, start: c.startOffset, end: c.endOffset, quote: c.quote, body: c.body })
        seen.set(c.documentId, [...known, made])
        return made
      } catch {
        return undefined
      }
    },
    async seen(_who, documentId, versionId) {
      try {
        await call(token, { action: 'essay_seen', essayId: documentId, versionId: versionId ?? null })
      } catch {
        // Only the counselor's "seen" line is lost.
      }
    },
    // A student cannot resolve a comment.
    setResolved: async () => false,
    exportRows: async () => undefined,
  }
}
