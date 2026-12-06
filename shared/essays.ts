// Essays and the student's conversation with the firm, as the browser and the
// server both read them: the rows (migration 20261215000019_essay_core.sql),
// their app shapes, and the pure rules on essay text (counting words, a word
// diff, where a comment sits in a later version).
//
// Nothing here writes or changes essay text. A diff and an anchor only point
// at words a person wrote.

import { z } from 'zod'

/** The longest essay text the database keeps. */
export const ESSAY_BODY_MAX = 30_000
/** The quoted words a comment keeps of the stretch it is about. */
export const COMMENT_QUOTE_MAX = 200
export const COMMENT_BODY_MAX = 2_000
export const STUDENT_MESSAGE_MAX = 4_000

export const ESSAY_VERSION_SOURCES = ['counselor', 'import', 'student', 'google'] as const
export const ESSAY_COMMENT_KINDS = ['counselor', 'ai', 'student'] as const
export const STUDENT_MESSAGE_AUTHORS = ['student', 'counselor'] as const

const stamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)))

// ── Rows ────────────────────────────────────────────────────────────────────

export const essayVersionRow = z.looseObject({
  id: z.string(),
  firm_id: z.string(),
  student_id: z.string(),
  document_id: z.string(),
  body: z.string().max(ESSAY_BODY_MAX),
  word_count: z.number().int().nonnegative(),
  source: z.enum(ESSAY_VERSION_SOURCES),
  author_user: z.string().nullable(),
  author_student_id: z.string().nullable(),
  created_at: stamp,
})

export const essayCommentRow = z.looseObject({
  id: z.string(),
  firm_id: z.string(),
  student_id: z.string(),
  document_id: z.string(),
  version_id: z.string(),
  start_offset: z.number().int().nonnegative(),
  end_offset: z.number().int().nonnegative(),
  quote: z.string().max(COMMENT_QUOTE_MAX),
  body: z.string().min(1).max(COMMENT_BODY_MAX),
  kind: z.enum(ESSAY_COMMENT_KINDS),
  author_user: z.string().nullable(),
  author_student_id: z.string().nullable(),
  resolved_at: stamp.nullable(),
  created_at: stamp,
  /** A counselor's note for the firm only; never sent to the student. Absent on rows read before the column existed. */
  counselor_only: z.boolean().optional(),
})

export const studentMessageRow = z.looseObject({
  id: z.string(),
  firm_id: z.string(),
  student_id: z.string(),
  author_kind: z.enum(STUDENT_MESSAGE_AUTHORS),
  author_user: z.string().nullable(),
  body: z.string().min(1).max(STUDENT_MESSAGE_MAX),
  created_at: stamp,
  read_by_student_at: stamp.nullable(),
  read_by_firm_at: stamp.nullable(),
})

export type EssayVersionRow = z.infer<typeof essayVersionRow>
export type EssayCommentRow = z.infer<typeof essayCommentRow>
export type StudentMessageRow = z.infer<typeof studentMessageRow>

// ── App shapes ──────────────────────────────────────────────────────────────

export interface EssayVersion {
  id: string
  studentId: string
  documentId: string
  body: string
  wordCount: number
  source: (typeof ESSAY_VERSION_SOURCES)[number]
  /** The member who saved it. Empty for a student's version, or once that member is gone. */
  authorUser?: string
  authorStudentId?: string
  createdAt: string
}

export interface EssayComment {
  id: string
  studentId: string
  documentId: string
  versionId: string
  startOffset: number
  endOffset: number
  quote: string
  body: string
  kind: (typeof ESSAY_COMMENT_KINDS)[number]
  authorUser?: string
  authorStudentId?: string
  resolvedAt?: string
  createdAt: string
  /** True for a counselor's note the firm keeps to itself (an angle saved from the AI tab). Never shown to the student or put in anything sent. */
  counselorOnly?: boolean
}

export interface StudentMessage {
  id: string
  studentId: string
  authorKind: (typeof STUDENT_MESSAGE_AUTHORS)[number]
  authorUser?: string
  body: string
  createdAt: string
  readByStudentAt?: string
  readByFirmAt?: string
}

const u = <T>(value: T | null | undefined): T | undefined => value ?? undefined

export const essayVersionFrom = (r: EssayVersionRow): EssayVersion => ({
  id: r.id,
  studentId: r.student_id,
  documentId: r.document_id,
  body: r.body,
  wordCount: r.word_count,
  source: r.source,
  authorUser: u(r.author_user),
  authorStudentId: u(r.author_student_id),
  createdAt: r.created_at,
})

export const essayCommentFrom = (r: EssayCommentRow): EssayComment => ({
  id: r.id,
  studentId: r.student_id,
  documentId: r.document_id,
  versionId: r.version_id,
  startOffset: r.start_offset,
  endOffset: r.end_offset,
  quote: r.quote,
  body: r.body,
  kind: r.kind,
  authorUser: u(r.author_user),
  authorStudentId: u(r.author_student_id),
  resolvedAt: u(r.resolved_at),
  createdAt: r.created_at,
  ...(r.counselor_only ? { counselorOnly: true } : {}),
})

export const studentMessageFrom = (r: StudentMessageRow): StudentMessage => ({
  id: r.id,
  studentId: r.student_id,
  authorKind: r.author_kind,
  authorUser: u(r.author_user),
  body: r.body,
  createdAt: r.created_at,
  readByStudentAt: u(r.read_by_student_at),
  readByFirmAt: u(r.read_by_firm_at),
})

/** The rows of `schema` among `rows`, mapped; a row that does not fit is left out. */
export function fittingRows<R, T>(schema: z.ZodType<R>, rows: readonly unknown[], map: (row: R) => T): T[] {
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row)
    return parsed.success ? [map(parsed.data)] : []
  })
}

// ── Words ───────────────────────────────────────────────────────────────────

/** Words as most essay limits count them: runs of anything but white space. */
export function wordCount(text: string | undefined): number {
  return text?.trim() ? text.trim().split(/\s+/).length : 0
}

export type DiffPart = { kind: 'same' | 'added' | 'removed'; text: string }

/** Each word with the white space after it, so the parts put back together are the text. Leading white space is its own token. */
function tokens(text: string): string[] {
  return text.match(/^\s+|\S+\s*/g) ?? []
}
const wordOf = (token: string) => token.trim()

/** Above this many word pairs in the changed middle, the middle is shown as removed then added, not word by word. */
const DIFF_CELLS_MAX = 4_000_000

/**
 * A word-level diff from `a` to `b`. Words are compared without the white
 * space after them; each part keeps the white space of the text it came from
 * (removed parts from `a`, the rest from `b`), so joining the same and added
 * parts gives `b` back, and the same and removed parts give `a`.
 */
export function wordDiff(a: string, b: string): DiffPart[] {
  const x = tokens(a)
  const y = tokens(b)
  let head = 0
  while (head < x.length && head < y.length && wordOf(x[head]) === wordOf(y[head])) head++
  let tail = 0
  while (tail < x.length - head && tail < y.length - head && wordOf(x[x.length - 1 - tail]) === wordOf(y[y.length - 1 - tail])) tail++
  const xm = x.slice(head, x.length - tail)
  const ym = y.slice(head, y.length - tail)

  const raw: DiffPart[] = []
  for (const t of y.slice(0, head)) raw.push({ kind: 'same', text: t })
  if (xm.length * ym.length > DIFF_CELLS_MAX) {
    for (const t of xm) raw.push({ kind: 'removed', text: t })
    for (const t of ym) raw.push({ kind: 'added', text: t })
  } else {
    // Longest common subsequence of the middle, filled from the end.
    const n = xm.length
    const m = ym.length
    const width = m + 1
    const lcs = new Uint32Array((n + 1) * width)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] = wordOf(xm[i]) === wordOf(ym[j]) ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (wordOf(xm[i]) === wordOf(ym[j])) {
        raw.push({ kind: 'same', text: ym[j] })
        i++
        j++
      } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
        raw.push({ kind: 'removed', text: xm[i++] })
      } else {
        raw.push({ kind: 'added', text: ym[j++] })
      }
    }
    while (i < n) raw.push({ kind: 'removed', text: xm[i++] })
    while (j < m) raw.push({ kind: 'added', text: ym[j++] })
  }
  for (const t of y.slice(y.length - tail)) raw.push({ kind: 'same', text: t })

  // Neighbouring parts of one kind become one part.
  const parts: DiffPart[] = []
  for (const part of raw) {
    const last = parts.at(-1)
    if (last && last.kind === part.kind) last.text += part.text
    else parts.push({ ...part })
  }
  return parts
}

/** How many words a diff adds and removes. */
export function diffCounts(parts: readonly DiffPart[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const p of parts) {
    if (p.kind === 'added') added += wordCount(p.text)
    if (p.kind === 'removed') removed += wordCount(p.text)
  }
  return { added, removed }
}

// ── Where a comment sits ────────────────────────────────────────────────────

/** The quote a comment keeps of the stretch start..end of `text`: its first COMMENT_QUOTE_MAX characters. */
export function quoteOf(text: string, start: number, end: number): string {
  return text.slice(start, end).slice(0, COMMENT_QUOTE_MAX)
}

export type Anchor = { start: number; end: number } | 'changed'

/**
 * Where a comment's stretch is in `text`, which may be a later version than
 * the one it was written on. On its own version, or wherever the text still
 * holds the quote at the same place, it is where it was. Otherwise the quote
 * is looked for, and the place nearest the old one is taken. When the quote
 * is no longer in the text, 'changed'.
 */
export function anchorIn(text: string, comment: Pick<EssayComment, 'startOffset' | 'endOffset' | 'quote'>): Anchor {
  const { startOffset: start, endOffset: end, quote } = comment
  const length = Math.max(end - start, quote.length)
  if (!quote) return start <= text.length ? { start, end: Math.min(end, text.length) } : 'changed'
  if (text.startsWith(quote, start)) return { start, end: Math.min(start + length, text.length) }
  let best = -1
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    if (best === -1 || Math.abs(at - start) < Math.abs(best - start)) best = at
  }
  return best === -1 ? 'changed' : { start: best, end: Math.min(best + length, text.length) }
}

/**
 * Comments grouped into threads: a reply is a comment on the same version
 * with the same stretch and quote. The first comment is the thread's root;
 * a thread is resolved when its root is. Oldest first, within and between.
 */
export function commentThreads<C extends Pick<EssayComment, 'versionId' | 'startOffset' | 'endOffset' | 'quote' | 'createdAt'>>(comments: readonly C[]): C[][] {
  const threads = new Map<string, C[]>()
  for (const c of [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const key = `${c.versionId}:${c.startOffset}:${c.endOffset}:${c.quote}`
    const list = threads.get(key)
    if (list) list.push(c)
    else threads.set(key, [c])
  }
  return [...threads.values()]
}
