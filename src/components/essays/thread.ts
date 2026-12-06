// The essay's thread, as a list: comments and replies, edits written from
// the essay's versions, and who opened the essay, merged oldest first, the way
// Quip kept a conversation on the document. Pure, so the checks run it
// without a page (scripts/test-essays-integration.ts).
//
// The rules:
//   * a comment with a stretch of text shows the words it is about; one
//     without (0..0, no quote) is a plain message;
//   * an edit is a version. Edits by the same person, one after another with
//     nothing else between, each within EDIT_GAP_MS of the last, are one line;
//     a version whose text is an earlier version's is "restored", an import
//     is "imported", and neither joins another line;
//   * "opened" is one line per other person, at the last time they opened the
//     essay (essay_views). Nobody sees a line for their own opening;
//   * "Seen by": the others whose last opening is at or after the newest item;
//   * for the student: never a kind 'ai' comment, and only counselors' views.
//     The server already leaves both out; this is said again here.
//
// Nothing here writes or changes essay text.

import { diffCounts, wordDiff, type EssayComment, type EssayVersion } from '../../../shared/essays'

/** Edits by one person this close together make one line. */
export const EDIT_GAP_MS = 30 * 60 * 1000

export type ThreadViewer = 'counselor' | 'student'

/** One row of essay_views, as the page reads it. */
export interface EssayView {
  viewerKind: 'counselor' | 'student'
  /** The member (counselor side only; for the student, a key into `people` or nothing). */
  viewerUser?: string
  lastSeenVersionId?: string
  lastSeenAt: string
}

export type EditAuthor = { source: EssayVersion['source']; authorUser?: string }

export type ThreadItem =
  | { kind: 'comment'; id: string; at: string; comment: EssayComment; anchored: boolean; ai: boolean }
  | {
      kind: 'edit'
      id: string
      at: string
      author: EditAuthor
      /** The version before the first of the line (none: the essay's first version). */
      fromVersionId?: string
      toVersionId: string
      versions: number
      added: number
      removed: number
      how: 'edited' | 'restored' | 'imported' | 'started'
    }
  | { kind: 'opened'; id: string; at: string; view: EssayView }

export interface EssayThreadModel {
  items: ThreadItem[]
  /** The others who opened the essay at or after its newest item. */
  seenBy: EssayView[]
}

const authorKey = (v: Pick<EssayVersion, 'source' | 'authorUser' | 'authorStudentId'>) => (v.source === 'student' ? 'student' : `member:${v.authorUser ?? ''}`)
const ms = (iso: string) => Date.parse(iso)

/** Whether `c` is about a stretch of text (an anchored comment), not a plain message. */
export const anchored = (c: Pick<EssayComment, 'startOffset' | 'endOffset' | 'quote'>): boolean => c.endOffset > c.startOffset || c.quote.length > 0

export function essayThread(input: {
  versions: readonly EssayVersion[]
  comments: readonly EssayComment[]
  views: readonly EssayView[]
  viewer: ThreadViewer
  /** The signed-in member (counselor side), so their own opening is not a line. */
  me?: string
}): EssayThreadModel {
  const student = input.viewer === 'student'
  const versions = [...input.versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const comments = input.comments.filter((c) => !(student && c.kind === 'ai'))
  const views = input.views.filter((v) => (student ? v.viewerKind === 'counselor' : !(v.viewerKind === 'counselor' && v.viewerUser !== undefined && v.viewerUser === input.me))).filter((v) => v.lastSeenVersionId)

  type Raw = { at: string; order: number; item: ThreadItem; version?: EssayVersion }
  const raw: Raw[] = []
  versions.forEach((v, i) => {
    const before = versions[i - 1]
    const restored = i > 1 && v.body !== before.body && versions.slice(0, i - 1).some((o) => o.body === v.body)
    const how = v.source === 'import' ? 'imported' : !before ? 'started' : restored ? 'restored' : 'edited'
    const counts = before ? diffCounts(wordDiff(before.body, v.body)) : { added: v.wordCount, removed: 0 }
    raw.push({
      at: v.createdAt,
      order: 0,
      version: v,
      item: { kind: 'edit', id: `edit:${v.id}`, at: v.createdAt, author: { source: v.source, authorUser: v.authorUser }, fromVersionId: before?.id, toVersionId: v.id, versions: 1, ...counts, how },
    })
  })
  for (const c of comments) raw.push({ at: c.createdAt, order: 1, item: { kind: 'comment', id: c.id, at: c.createdAt, comment: c, anchored: anchored(c), ai: c.kind === 'ai' } })
  for (const v of views) raw.push({ at: v.lastSeenAt, order: 2, item: { kind: 'opened', id: `opened:${v.viewerKind}:${v.viewerUser ?? 'student'}`, at: v.lastSeenAt, view: v } })
  raw.sort((a, b) => a.at.localeCompare(b.at) || a.order - b.order)

  const items: ThreadItem[] = []
  let lastVersion: EssayVersion | undefined
  for (const r of raw) {
    const prev = items.at(-1)
    if (r.item.kind === 'edit' && r.version && prev?.kind === 'edit' && lastVersion && r.item.how === 'edited' && prev.how !== 'restored' && prev.how !== 'imported') {
      const sameAuthor = authorKey(lastVersion) === authorKey(r.version)
      if (sameAuthor && ms(r.version.createdAt) - ms(lastVersion.createdAt) <= EDIT_GAP_MS) {
        const from = versions.find((v) => v.id === prev.fromVersionId)
        const counts = from ? diffCounts(wordDiff(from.body, r.version.body)) : { added: r.version.wordCount, removed: 0 }
        items[items.length - 1] = { ...prev, id: prev.id, at: r.item.at, toVersionId: r.version.id, versions: prev.versions + 1, ...counts }
        lastVersion = r.version
        continue
      }
    }
    items.push(r.item)
    if (r.version) lastVersion = r.version
  }

  const newest = [...items].reverse().find((i) => i.kind !== 'opened')
  const seenBy = newest ? views.filter((v) => v.lastSeenAt >= newest.at) : []
  return { items, seenBy }
}

/** "+42 words", "−1 word", "+42 −7 words", or "no change in words". */
export function editWords(e: { added: number; removed: number }): string {
  if (!e.added && !e.removed) return 'no change in words'
  const one = e.added + e.removed === 1
  return [e.added ? `+${e.added}` : '', e.removed ? `−${e.removed}` : ''].filter(Boolean).join(' ') + (one ? ' word' : ' words')
}

const HOW: Record<Extract<ThreadItem, { kind: 'edit' }>['how'], string> = {
  edited: 'edited',
  started: 'started the essay',
  restored: 'restored an earlier version',
  imported: 'imported text',
}

/** "Kevin edited · +42 words", "Ms. Chen restored an earlier version". */
export function editLine(e: Extract<ThreadItem, { kind: 'edit' }>, who: string): string {
  const what = HOW[e.how]
  return e.how === 'restored' ? `${who} ${what}` : `${who} ${what} · ${editWords(e)}`
}

/** "2h ago", "just now", "3 days ago". */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - ms(iso)) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
