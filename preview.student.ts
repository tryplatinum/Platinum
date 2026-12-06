// The preview's stand-in for the student platform's actions on /api/student
// (essays, files, messages). PREVIEW ONLY: preview.tsx imports this, and
// nothing under src/ may. It keeps everything in the page and follows the
// server's rules where a screen would show the difference: only shared essays
// (here: every essay of the student but the last), no AI comment, a save over a
// newer version refused, 4,000 characters for a message. Nothing leaves the page.
// Every person here is invented.

import { wordCount, type EssayComment, type EssayVersion } from './shared/essays'
import type { StudentEssay, StudentEssaySummary, StudentFile, StudentHomeCounts, StudentHoursLeft, StudentThreadMessage } from './shared/studentApi'
import type { AppData } from './src/types'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const now = () => new Date().toISOString()

export function previewStudentApi(page: () => AppData, options: { empty?: boolean; hoursLeft?: () => StudentHoursLeft | undefined } = {}) {
  const versions: EssayVersion[] = []
  const comments: EssayComment[] = []
  const current = new Map<string, string>()
  const seeded = new Set<string>()
  const counselor = () => page().firm.counselorName || 'Your counselor'
  const messages: StudentThreadMessage[] = options.empty
    ? []
    : [
        { id: 'm1', from: 'counselor', authorName: counselor(), body: 'Hi! I left two comments on your personal statement. No rush, just have a look before Thursday.', createdAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), seen: true },
        { id: 'm2', from: 'student', body: 'Thanks, I saw them. Should the bus ride go first?', createdAt: new Date(Date.now() - 25 * 3_600_000).toISOString(), seen: true },
        { id: 'm3', from: 'counselor', authorName: counselor(), body: 'Try it both ways and keep the one that sounds more like you.', createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), seen: false },
      ]
  const files: StudentFile[] = options.empty
    ? []
    : [
        { id: 'pf1', name: 'Transcript, junior year', folder: 'Transcripts and grades', addedOn: '2026-11-20', mine: true, opensInPage: true },
        { id: 'pf2', name: 'Activities list template', folder: 'Other', addedOn: '2026-11-28', mine: false, opensInPage: false },
        { id: 'pf3', name: 'Photo of award certificate', folder: 'Not filed yet', addedOn: '2026-12-04', mine: true, opensInPage: true },
      ]

  /** Every essay of the student but the last counts as shared, so the list shows the rule. */
  const essays = () => {
    const all = options.empty ? [] : page().documents.filter((d) => d.kind === 'essay')
    return all.slice(0, Math.max(1, all.length - 1))
  }
  const seed = (documentId: string) => {
    if (seeded.has(documentId)) return
    seeded.add(documentId)
    const doc = page().documents.find((d) => d.id === documentId)
    for (const [i, d] of (doc?.drafts ?? []).entries()) {
      const id = `${documentId}-v${d.n}`
      versions.push({ id, studentId: doc!.studentId, documentId, body: d.text, wordCount: wordCount(d.text), source: i === 0 ? 'student' : 'counselor', authorUser: i === 0 ? undefined : 'p1', createdAt: `${d.savedOn}T16:00:00.000Z` })
      current.set(documentId, id)
    }
    const last = versions.filter((v) => v.documentId === documentId).at(-1)
    const words = last?.body.match(/\S+(\s+\S+){2}/)
    if (last && words?.index !== undefined) {
      const at = { versionId: last.id, startOffset: words.index, endOffset: words.index + words[0].length, quote: words[0].slice(0, 200), documentId, studentId: last.studentId }
      comments.push({ ...at, id: `${last.id}-c1`, body: 'Is this the moment the essay is about?', kind: 'counselor', authorUser: 'p1', createdAt: new Date(Date.now() - 3_600_000).toISOString() })
    }
  }
  const summary = (id: string): StudentEssaySummary => {
    seed(id)
    const doc = page().documents.find((d) => d.id === id)!
    const v = versions.find((x) => x.id === current.get(id))
    const lastOwn = versions.filter((x) => x.documentId === id && x.source === 'student').at(-1)?.createdAt ?? ''
    return {
      id,
      name: doc.name,
      target: doc.target,
      prompt: doc.essayPrompt,
      wordLimit: doc.wordLimit,
      status: doc.status ?? 'drafting',
      wordCount: v?.wordCount ?? 0,
      lastEditedAt: v?.createdAt,
      lastActivityAt: [v?.createdAt ?? '', ...comments.filter((c) => c.documentId === id && c.kind !== 'ai').map((c) => c.createdAt)].sort().at(-1) || undefined,
      newComments: comments.some((c) => c.documentId === id && c.kind === 'counselor' && !c.resolvedAt && c.createdAt > lastOwn),
    }
  }
  const home = (): StudentHomeCounts => ({
    essaysWithNewComments: essays().filter((e) => summary(e.id).newComments).length,
    unreadMessages: messages.filter((m) => m.from === 'counselor' && !m.seen).length,
    filesRequested: options.empty ? 0 : 1,
    ...(options.hoursLeft?.() ? { hoursLeft: options.hoursLeft()! } : {}),
  })
  const shared = (id: unknown) => essays().some((e) => e.id === id)
  const notFound = () => json({ ok: false, code: 'not_found', message: 'That essay is not on your list. Refresh the page.' }, 404)

  return (url: string, init?: RequestInit): Response | undefined => {
    if (!url.includes('/api/student')) return undefined
    if ((init?.method ?? 'GET').toUpperCase() === 'GET') return json({ ok: true, data: page(), home: home() })
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    switch (body.action) {
      case 'essays_list':
        return json({ ok: true, data: essays().map((e) => summary(e.id)) })
      case 'essay_get': {
        if (!shared(body.essayId)) return notFound()
        const id = String(body.essayId)
        const data: StudentEssay = { ...summary(id), currentVersionId: current.get(id), versions: versions.filter((v) => v.documentId === id), olderVersions: 0, comments: comments.filter((c) => c.documentId === id), people: { p1: counselor() }, views: current.get(id) ? [{ viewerKind: 'counselor', viewerUser: 'p1', lastSeenVersionId: current.get(id), lastSeenAt: new Date(Date.now() - 1_800_000).toISOString() }] : [] }
        return json({ ok: true, data })
      }
      case 'essay_save': {
        if (!shared(body.essayId)) return notFound()
        const id = String(body.essayId)
        if ((current.get(id) ?? null) !== body.baseVersionId) return json({ ok: false, code: 'essay_conflict', message: 'A newer version was saved. Your text is not saved yet.', currentVersionId: current.get(id) ?? null }, 409)
        const text = String(body.body)
        const version: EssayVersion = { id: crypto.randomUUID(), studentId: page().students[0].id, documentId: id, body: text, wordCount: wordCount(text), source: 'student', createdAt: now() }
        versions.push(version)
        current.set(id, version.id)
        return json({ ok: true, data: version })
      }
      case 'essay_comment':
      case 'essay_reply': {
        if (!shared(body.essayId)) return notFound()
        const root = body.action === 'essay_reply' ? comments.find((c) => c.id === body.commentId) : undefined
        if (body.action === 'essay_reply' && !root) return notFound()
        const comment: EssayComment = root
          ? { id: crypto.randomUUID(), studentId: root.studentId, documentId: root.documentId, versionId: root.versionId, startOffset: root.startOffset, endOffset: root.endOffset, quote: root.quote, body: String(body.body).trim(), kind: 'student', createdAt: now() }
          : { id: crypto.randomUUID(), studentId: page().students[0].id, documentId: String(body.essayId), versionId: String(body.versionId), startOffset: Number(body.start), endOffset: Number(body.end), quote: String(body.quote), body: String(body.body).trim(), kind: 'student', createdAt: now() }
        comments.push(comment)
        return json({ ok: true, data: comment })
      }
      case 'essay_seen':
        return shared(body.essayId) ? json({ ok: true, data: { seenAt: now() } }) : notFound()
      case 'files_list':
        return json({ ok: true, data: files })
      case 'file_open':
        return json({ ok: false, code: 'not_found', message: 'Files do not open in the preview.' }, 404)
      case 'messages_list':
        return json({ ok: true, data: messages })
      case 'message_send': {
        const text = String(body.body ?? '')
        if (!text.trim() || text.length > 4000) return json({ ok: false, code: 'bad_request', message: 'The request was not valid.' }, 400)
        const made: StudentThreadMessage = { id: crypto.randomUUID(), from: 'student', body: text, createdAt: now(), seen: false }
        messages.push(made)
        return json({ ok: true, data: made })
      }
      case 'messages_read': {
        let marked = 0
        for (const m of messages) {
          if (m.from !== 'counselor' || m.seen) continue
          m.seen = true
          marked++
        }
        return json({ ok: true, data: { marked } })
      }
      default:
        return json({ ok: true, data: page() })
    }
  }
}
