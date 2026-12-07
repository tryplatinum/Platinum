// The preview's stand-in for the student platform's actions on /api/student
// (essays, files, messages). PREVIEW ONLY: preview.tsx imports this, and
// nothing under src/ may. It keeps everything in the page and follows the
// server's rules where a screen would show the difference: only shared essays
// (here: every essay of the student but the last), no AI comment, a save over a
// newer version refused, 4,000 characters for a message. Nothing leaves the page.
// Every person here is invented.

import { wordCount, type EssayComment, type EssayVersion } from './shared/essays'
import type { EssayDoc, Review } from './shared/essayWorkspace'
import type { StudentEssay, StudentEssaySummary, StudentFile, StudentHomeCounts, StudentHoursLeft, StudentPlan, StudentStory, StudentThreadMessage } from './shared/studentApi'
import type { AppData } from './src/types'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const now = () => new Date().toISOString()

export function previewStudentApi(page: () => AppData, options: { empty?: boolean; hoursLeft?: () => StudentHoursLeft | undefined; /** The address of an essay's Google Doc, for an essay that is one. */ docOf?: (essayId: string) => string | undefined } = {}) {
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
        { id: 'pf4', name: 'Activities list, working copy', folder: 'Activities and resume', addedOn: '2026-12-03', mine: false, opensInPage: false, href: 'https://docs.google.com/document/d/preview-live/edit', what: 'Google Doc' },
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
  const plans = new Map<string, StudentPlan>()
  const stories: StudentStory[] = options.empty
    ? []
    : [
        { id: '00000000-0000-4000-8000-0000000000a1', title: 'Rebuilding the software team', body: 'Half the programmers graduated at once. I wrote the onboarding notes and paired every new member with someone for their first month.', mine: false, createdAt: '2026-11-12T17:00:00.000Z' },
        { id: '00000000-0000-4000-8000-0000000000a2', title: 'The match that froze', body: 'A null pointer in the autonomous routine stopped the robot in front of four hundred people. I found the line that night.', mine: true, createdAt: '2026-11-27T17:00:00.000Z' },
      ]
  // One sent review per essay with text, as the server would answer it: its card is a row of the chat with the review's id.
  const reviewOf = (id: string): Review | undefined => {
    seed(id)
    const text = versions.find((x) => x.id === current.get(id))?.body ?? ''
    const words = text.match(/\S+(\s+\S+){3}/g) ?? []
    if (options.empty || words.length < 12) return undefined
    const rid = `${id}-review`
    const sentAt = '2026-12-04T17:20:00.000Z'
    const item = (n: number, more: Partial<Review['items'][number]>): Review['items'][number] => ({ id: `${rid}-${n}`, essayId: id, reviewId: rid, where: 'doc', kind: 'comment', author: counselor(), authorKind: 'counselor', quote: words[n * 3], before: '', replies: [], state: 'open', createdAt: sentAt, ...more })
    return {
      id: rid,
      essayId: id,
      sentBy: counselor(),
      line: 'Look these over before Thursday.',
      sentAt,
      items: [
        item(0, { comment: 'Is this the moment the essay is about? Start closer to it.', state: 'resolved' }),
        item(1, { comment: 'What did you see? Show this.' }),
        item(2, { kind: 'suggestion', replacement: words[6].split(/\s+/).slice(0, 2).join(' ') }),
        item(3, { comment: 'So what? Say why this mattered to you.', state: 'replied', replies: [{ authorKind: 'student', body: 'Because it was the first thing I fixed on my own.', at: '2026-12-05T02:10:00.000Z' }] }),
      ],
    }
  }
  const reviewCard = (id: string): EssayComment[] => {
    const r = reviewOf(id)
    return r ? [{ id: r.id, studentId: page().students[0].id, documentId: id, versionId: current.get(id) ?? '', startOffset: 0, endOffset: 0, quote: '', body: r.line ?? '', kind: 'counselor', authorUser: 'p1', createdAt: r.sentAt }] : []
  }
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
        const data: StudentEssay = { ...summary(id), currentVersionId: current.get(id), versions: versions.filter((v) => v.documentId === id), olderVersions: 0, comments: [...comments.filter((c) => c.documentId === id), ...reviewCard(id)].sort((x, y) => x.createdAt.localeCompare(y.createdAt)), people: { p1: counselor() }, views: current.get(id) ? [{ viewerKind: 'counselor', viewerUser: 'p1', lastSeenVersionId: current.get(id), lastSeenAt: new Date(Date.now() - 1_800_000).toISOString() }] : [] }
        const docUrl = options.docOf?.(id)
        return json({ ok: true, data: docUrl ? { ...data, doc: { url: docUrl } } : data })
      }
      case 'essay_save': {
        if (!shared(body.essayId)) return notFound()
        const id = String(body.essayId)
        if (options.docOf?.(id)) return json({ ok: false, code: 'essay_in_google_doc', message: 'This essay is written in its Google Doc. Open it there.' }, 409)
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
      case 'essay_thread_since':
        return shared(body.essayId) ? json({ ok: true, data: { newer: comments.filter((c) => c.documentId === body.essayId && c.createdAt > String(body.since)).length } }) : notFound()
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
      // The plan page and the stories: what the server would answer, kept in the page.
      case 'plan_get': {
        if (!shared(body.essayId)) return notFound()
        return json({ ok: true, data: plans.get(String(body.essayId)) ?? { essayId: String(body.essayId), page: { blocks: [] }, points: [] } })
      }
      case 'reviews_list': {
        if (!shared(body.essayId)) return notFound()
        const r = reviewOf(String(body.essayId))
        return json({ ok: true, data: r ? [r] : [] })
      }
      case 'step_done': {
        if (!shared(body.essayId)) return notFound()
        const plan = plans.get(String(body.essayId)) ?? { essayId: String(body.essayId), page: { blocks: [] }, points: [] }
        const { step: _done, ...rest } = plan
        plans.set(rest.essayId, rest)
        return json({ ok: true, data: rest })
      }
      case 'plan_save': {
        if (!shared(body.essayId)) return notFound()
        const saved = { essayId: String(body.essayId), page: body.page as EssayDoc, savedAt: new Date().toISOString(), savedByKind: 'student' as const, points: [] }
        plans.set(saved.essayId, saved)
        return json({ ok: true, data: saved })
      }
      case 'stories_list':
        return json({ ok: true, data: stories })
      case 'story_add': {
        const made: StudentStory = { id: crypto.randomUUID(), title: String(body.title), body: String(body.body ?? ''), mine: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
        stories.push(made)
        return json({ ok: true, data: made })
      }
      case 'story_edit': {
        const story = stories.find((x) => x.id === body.storyId)
        if (!story) return json({ ok: false, code: 'not_found', message: 'That story is not on your list. Refresh the page.' }, 404)
        if (!story.mine) return json({ ok: false, code: 'refused', message: 'Your counselor wrote this story. Ask them to change it.' }, 403)
        if (typeof body.title === 'string') story.title = body.title
        if (typeof body.body === 'string') story.body = body.body
        story.updatedAt = new Date().toISOString()
        return json({ ok: true, data: story })
      }
      case 'links':
        return json({ ok: true, data: [] })
      default:
        return json({ ok: true, data: page() })
    }
  }
}
