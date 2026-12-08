// The essay backend in memory, for the preview and the offline checks. Kept
// apart from services/essays.ts so it loads without the Supabase client.

import type { EssayComment, EssayVersion, StudentMessage } from '../../shared/essays'
import type { EssayView } from '../components/essays/thread'
import type { EssayBackend } from './essays'

/**
 * The same rules in memory, for the preview and the offline checks: a version
 * is saved only over the version the caller read, a comment is the caller's,
 * and only its author or an owner resolves a member's comment.
 */
export function memoryEssays(options: { ownerIds?: readonly string[]; now?: () => Date } = {}): EssayBackend & { versions: EssayVersion[]; comments: EssayComment[]; messages: StudentMessage[]; current: Map<string, string>; views: (EssayView & { documentId: string })[] } {
  const now = () => (options.now?.() ?? new Date()).toISOString()
  const versions: EssayVersion[] = []
  const comments: EssayComment[] = []
  const messages: StudentMessage[] = []
  const current = new Map<string, string>()
  const views: (EssayView & { documentId: string })[] = []
  return {
    views,
    versions,
    comments,
    messages,
    current,
    async load(_firmId, documentId) {
      return { versions: versions.filter((v) => v.documentId === documentId), comments: comments.filter((c) => c.documentId === documentId), currentVersionId: current.get(documentId), views: views.filter((v) => v.documentId === documentId).map(({ documentId: _d, ...v }) => v) }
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
    async seen(who, documentId, versionId) {
      const mine = views.find((v) => v.documentId === documentId && v.viewerKind === 'counselor' && v.viewerUser === who.userId)
      if (mine) Object.assign(mine, { lastSeenVersionId: versionId, lastSeenAt: now() })
      else views.push({ documentId, viewerKind: 'counselor', viewerUser: who.userId, lastSeenVersionId: versionId, lastSeenAt: now() })
    },
    async setResolved(who, commentId, resolved) {
      const comment = comments.find((c) => c.id === commentId)
      if (!comment) return false
      if (comment.authorUser && comment.authorUser !== who.userId && !(options.ownerIds ?? []).includes(who.userId)) return false
      comment.resolvedAt = resolved ? now() : undefined
      return true
    },
    async threadActivity(_firmId, userId, since) {
      return {
        events: [
          ...versions.filter((v) => v.createdAt >= since).map((v) => ({ documentId: v.documentId, studentId: v.studentId, what: 'version' as const, byStudent: v.source === 'student', authorUser: v.authorUser, createdAt: v.createdAt, source: v.source, wordCount: v.wordCount })),
          ...comments.filter((c) => c.createdAt >= since && c.kind !== 'ai').map((c) => ({ documentId: c.documentId, studentId: c.studentId, what: 'comment' as const, byStudent: c.kind === 'student', authorUser: c.authorUser, createdAt: c.createdAt })),
        ],
        seen: views.filter((v) => v.viewerKind === 'counselor' && v.viewerUser === userId).map((v) => ({ documentId: v.documentId, lastSeenAt: v.lastSeenAt })),
      }
    },
    async changes(_firmId, since) {
      return versions.filter((v) => v.createdAt >= since).map((v) => ({ documentId: v.documentId, studentId: v.studentId, source: v.source, createdAt: v.createdAt }))
    },
    async since(_firmId, documentId, since) {
      return comments.filter((c) => c.documentId === documentId && c.createdAt > since)
    },
    async exportRows(_firmId, studentId) {
      const mine = <T extends { studentId: string }>(rows: T[]) => (studentId ? rows.filter((r) => r.studentId === studentId) : rows)
      return { versions: mine(versions), comments: mine(comments), messages: mine(messages) }
    },
  }
}
