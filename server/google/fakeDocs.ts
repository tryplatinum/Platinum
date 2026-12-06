// An invented Google Docs, for offline tests and the browser preview. It holds
// documents in memory and answers the same REST calls the real code makes:
// creating a doc, reading it with indexes and a revision, batchUpdate (with
// suggestions, comments and the revision check), and Drive's files.get and
// permissions for the docs it holds. fakeDrive.ts hands it those calls; the
// rest of the invented Google stays there.
//
// It is a pure module: no Node imports, no file system, no process, no Buffer,
// so the browser preview can load it as it is. Only `Response`, `Headers` and
// `URL`, which a browser and Node both have.
//
// The model: a body is a list of paragraphs and tables. A paragraph is a list
// of characters (UTF-16 code units, as the Docs API counts), each with its text
// style, its suggestion marks and the comments anchored on it; the last one is
// the paragraph's newline. A table is opaque: no request may touch it, which is
// what lets the editor's "locked block" be tested.
//
// Nothing about a doc's content is logged. `calls()` keeps the method, the
// address, who called and the answer's status, never a body.

import type { DocsParagraphStyle, DocsRequest, DocsTextStyle } from '../../shared/essayWorkspace.js'

/** The counselor the invented Drive's own access tokens stand for: the same address as FAKE_ADDRESS in fakeDrive.ts, which this pure module cannot import. */
export const FAKE_DOCS_COUNSELOR = 'sample.counselor@example.com'
const COUNSELOR_NAME = 'Sample Counselor'
const DEFAULT_TOKENS = ['fake-access-token', 'fake-access-token-narrow']
const DOC_MIME = 'application/vnd.google-apps.document'

export interface Who {
  emailAddress: string
  displayName: string
}
export type BulletPreset = 'BULLET_DISC_CIRCLE_SQUARE' | 'NUMBERED_DECIMAL_ALPHA_ROMAN'
export type WriteMode = 'EDIT' | 'SUGGEST'

/** A seeded paragraph: plain text, or runs with styles, a paragraph style and a bullet. */
export type SeedParagraph = string | { runs: { text: string; textStyle?: DocsTextStyle }[]; paragraphStyle?: DocsParagraphStyle; bullet?: BulletPreset }

interface Ch {
  /** One UTF-16 code unit. */
  c: string
  s: DocsTextStyle
  ins?: string[]
  del?: string[]
  /** Comment ids anchored on this character, so an anchor moves with the text. */
  cm?: string[]
}
interface ParaStyle {
  namedStyleType: string
  alignment: string
  lineSpacing: number
  spaceBelow: { magnitude: number; unit: 'PT' }
  indentFirstLine: { magnitude: number; unit: 'PT' }
  indentStart: { magnitude: number; unit: 'PT' }
}
interface Para {
  kind: 'paragraph'
  style: ParaStyle
  bullet?: { listId: string; nestingLevel: number }
  chars: Ch[]
}
interface Table {
  kind: 'table'
  cells: string[][]
}
type El = Para | Table
interface Post {
  postId: string
  author: Who
  content: string
  createTime: string
  commentAction?: 'RESOLVE' | 'REOPEN'
  suggestionAction?: 'ACCEPT' | 'REJECT'
}
interface Comment {
  commentId: string
  /** The key of its anchor in the tab's commentAnchors: Google keeps the two apart. */
  anchorId: string
  quotedText: string
  resolved: boolean
  /** The first post is the comment itself; the rest are replies. */
  posts: Post[]
}
interface Suggestion {
  suggestionId: string
  author: Who
  createdTime: string
  /** Replies only: the head post is the suggestion itself, made at read time. */
  posts: Post[]
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED'
  /** What it said when it was settled, since its characters no longer carry its marks. */
  settledSummary?: string
}
interface Permission {
  id: string
  emailAddress: string
  role: 'writer' | 'commenter' | 'reader'
}
export interface FakeDocState {
  documentId: string
  title: string
  owner: Who
  ownerPermissionId: string
  permissions: Permission[]
  revision: string
  version: number
  modifiedTime: string
  lastModifyingUser: Who
  body: El[]
  lists: Record<string, 'bullet' | 'number'>
  comments: Comment[]
  suggestions: Suggestion[]
}
export interface FakeDocsCall {
  method: string
  url: string
  who: string | undefined
  status: number
}
export interface FakeDocsShare {
  documentId: string
  emailAddress: string
  role: string
  /** `sendNotificationEmail=false` was on the request: Google would send no notice. */
  silent: boolean
  by: string
  refused: boolean
}

const DEFAULT_PARA: ParaStyle = { namedStyleType: 'NORMAL_TEXT', alignment: 'START', lineSpacing: 100, spaceBelow: { magnitude: 0, unit: 'PT' }, indentFirstLine: { magnitude: 0, unit: 'PT' }, indentStart: { magnitude: 0, unit: 'PT' } }
const TEXT_FIELDS = ['bold', 'italic', 'underline', 'strikethrough', 'backgroundColor', 'link', 'weightedFontFamily', 'fontSize'] as const
const PARA_FIELDS = ['namedStyleType', 'alignment', 'lineSpacing', 'spaceBelow', 'indentFirstLine', 'indentStart'] as const
const NAMED_STYLES = ['NORMAL_TEXT', 'TITLE', 'SUBTITLE', 'HEADING_1', 'HEADING_2', 'HEADING_3', 'HEADING_4', 'HEADING_5', 'HEADING_6']
const ALIGNMENTS = ['START', 'CENTER', 'END', 'JUSTIFIED']

// ── State ───────────────────────────────────────────────────────────────────

let docs = new Map<string, FakeDocState>()
let people = new Map<string, Who>()
let names = new Map<string, string>()
let callLog: (FakeDocsCall & { at: number })[] = []
let shareLog: FakeDocsShare[] = []
let failing: ('429' | '500' | 'expired')[] = []
let refusedShares = new Set<string>()
let serial = 0
let lastTime = 0

/** Start the invented Docs again: no docs, only the counselor's own tokens. */
export function resetFakeDocs(): void {
  docs = new Map()
  people = new Map(DEFAULT_TOKENS.map((t) => [t, { emailAddress: FAKE_DOCS_COUNSELOR, displayName: COUNSELOR_NAME }]))
  names = new Map([[FAKE_DOCS_COUNSELOR, COUNSELOR_NAME]])
  callLog = []
  shareLog = []
  failing = []
  refusedShares = new Set()
  serial = 0
  lastTime = 0
}
resetFakeDocs()

const next = () => ++serial
const lower = (s: string) => s.trim().toLowerCase()
/** A clock that never stands still, so two writes in one millisecond still have different times. */
function clock(): string {
  lastTime = Math.max(Date.now(), lastTime + 1)
  return new Date(lastTime).toISOString()
}
const whoByEmail = (email: string): Who => ({ emailAddress: email, displayName: names.get(lower(email)) ?? email })

/** One 32-bit FNV-1a pass, from a given start, so two starts make two independent halves. */
function fnv(text: string, basis: number): number {
  let h = basis
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}
/** A person's Google user id, `users/` and digits, always the same for the same address. A post names no address, only this. */
function userOf(email: string): string {
  const key = lower(email)
  return `users/${String(fnv(key, 0x811c9dc5)).padStart(10, '0')}${String(fnv(key, 0x9e3779b9)).padStart(10, '0')}`
}
const newRevision = () => `ALfake${next().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
const clone = <T>(v: T): T => structuredClone(v)

/** JSON with sorted keys, so two equal styles always make the same run key. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}
const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined)

// ── Indexes ─────────────────────────────────────────────────────────────────

interface Slot {
  el: El
  at: number
  start: number
  end: number
}
type ParaSlot = Slot & { el: Para }

/** A table's length as Google counts it: one for the table, one per row, one per cell, the cell's paragraph, and one to close. */
function tableLength(t: Table): number {
  let n = 1
  for (const row of t.cells) {
    n += 1
    for (const cell of row) n += 1 + cell.length + 1
  }
  return n + 1
}

/** Where each element sits. The section break holds index 0, so the body starts at 1. */
function layout(doc: FakeDocState): Slot[] {
  let pos = 1
  return doc.body.map((el, at) => {
    const start = pos
    pos += el.kind === 'paragraph' ? el.chars.length : tableLength(el)
    return { el, at, start, end: pos }
  })
}
const bodyEnd = (L: Slot[]) => L[L.length - 1]!.end
const paraAt = (L: Slot[], i: number): ParaSlot | undefined => L.find((s): s is ParaSlot => s.el.kind === 'paragraph' && s.start <= i && i < s.end)
function charAt(L: Slot[], i: number): Ch | undefined {
  const p = paraAt(L, i)
  return p?.el.chars[i - p.start]
}

class BatchError extends Error {}

const isHigh = (c: string | undefined) => c !== undefined && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdbff
const isLow = (c: string | undefined) => c !== undefined && c.charCodeAt(0) >= 0xdc00 && c.charCodeAt(0) <= 0xdfff
/** An index between the two halves of an emoji is refused, as Google refuses it. */
function checkNotSplit(L: Slot[], i: number): void {
  if (isHigh(charAt(L, i - 1)?.c) && isLow(charAt(L, i)?.c)) throw new BatchError(`Index ${i} is inside a surrogate pair.`)
}

function int(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw new BatchError(`${what} must be an integer.`)
  return v
}

/**
 * A range a request may use. No range may overlap a table. A deletion also
 * may not take the doc's final newline, nor the newline just before a table
 * (that would pull the paragraph into the table): that is what "touches" means.
 */
function checkRange(L: Slot[], range: unknown, kind: 'delete' | 'style'): { a: number; b: number } {
  const r = obj(range)
  const a = int(r?.startIndex, 'range.startIndex')
  const b = int(r?.endIndex, 'range.endIndex')
  const end = bodyEnd(L)
  if (a < 1) throw new BatchError('The range must start at index 1 or later.')
  if (a >= b) throw new BatchError('The range must not be empty.')
  if (b > end) throw new BatchError(`Index ${b} must be less than or equal to the end index of the referenced segment, ${end}.`)
  if (kind === 'delete' && b > end - 1) throw new BatchError('The range cannot include the newline character at the end of the segment.')
  for (const s of L) {
    if (s.el.kind !== 'table') continue
    if (a < s.end && s.start < b) throw new BatchError('The range cannot cut across a table.')
    if (kind === 'delete' && a <= s.start - 1 && s.start - 1 < b) throw new BatchError('The range cannot delete the newline before a table.')
  }
  checkNotSplit(L, a)
  checkNotSplit(L, b)
  return { a, b }
}

// ── Edits on a document ─────────────────────────────────────────────────────

/**
 * Takes out [a, b). The joined paragraph keeps the style of the first
 * paragraph that still has characters before `a`; when the range starts at a
 * paragraph's start, that paragraph is gone and the one holding `b` keeps its own.
 */
function deleteSpan(doc: FakeDocState, a: number, b: number): void {
  const L = layout(doc)
  const first = paraAt(L, a)
  const last = paraAt(L, b)
  if (!first || !last) throw new BatchError('The range is not inside the body.')
  const holder = a > first.start ? first.el : last.el
  const merged: Para = { kind: 'paragraph', style: clone(holder.style), ...(holder.bullet ? { bullet: clone(holder.bullet) } : {}), chars: [...first.el.chars.slice(0, a - first.start), ...last.el.chars.slice(b - last.start)] }
  doc.body.splice(first.at, last.at - first.at + 1, merged)
}

/** Puts characters in before index `i`. A newline among them splits the paragraph, and each part keeps the paragraph's style and bullet. */
function insertChars(doc: FakeDocState, i: number, chars: Ch[]): void {
  const L = layout(doc)
  const p = paraAt(L, i)
  if (!p) throw new BatchError(`Index ${i} is not inside a paragraph.`)
  const o = i - p.start
  const all = [...p.el.chars.slice(0, o), ...chars, ...p.el.chars.slice(o)]
  const parts: Para[] = []
  let current: Ch[] = []
  for (const ch of all) {
    current.push(ch)
    if (ch.c === '\n') {
      parts.push({ kind: 'paragraph', style: clone(p.el.style), ...(p.el.bullet ? { bullet: clone(p.el.bullet) } : {}), chars: current })
      current = []
    }
  }
  doc.body.splice(p.at, 1, ...parts)
}

/** Contiguous index spans of the characters that match, earliest first. */
function spansWhere(doc: FakeDocState, match: (ch: Ch) => boolean): [number, number][] {
  const spans: [number, number][] = []
  for (const s of layout(doc)) {
    if (s.el.kind !== 'paragraph') continue
    s.el.chars.forEach((ch, k) => {
      if (!match(ch)) return
      const i = s.start + k
      const prev = spans[spans.length - 1]
      if (prev && prev[1] === i) prev[1] = i + 1
      else spans.push([i, i + 1])
    })
  }
  return spans
}
function removeWhere(doc: FakeDocState, match: (ch: Ch) => boolean): void {
  for (const [a, b] of spansWhere(doc, match).reverse()) deleteSpan(doc, a, b)
}
function eachChar(doc: FakeDocState, visit: (ch: Ch) => void): void {
  for (const el of doc.body) if (el.kind === 'paragraph') el.chars.forEach(visit)
}

function setTextStyle(style: DocsTextStyle, given: Record<string, unknown>, field: (typeof TEXT_FIELDS)[number]): void {
  const value = given[field]
  const target = style as Record<string, unknown>
  if (value === undefined || value === null) delete target[field]
  else if (field === 'bold' || field === 'italic' || field === 'underline' || field === 'strikethrough') {
    if (typeof value !== 'boolean') throw new BatchError(`textStyle.${field} must be true or false.`)
    target[field] = value
  } else {
    const o = obj(value)
    if (!o) throw new BatchError(`textStyle.${field} must be an object.`)
    // An empty background colour is how a highlight is taken off.
    if (Object.keys(o).length === 0) delete target[field]
    else target[field] = clone(o)
  }
}

function setParaStyle(style: ParaStyle, given: Record<string, unknown>, field: (typeof PARA_FIELDS)[number]): void {
  const value = given[field]
  if (value === undefined || value === null) {
    ;(style as unknown as Record<string, unknown>)[field] = clone(DEFAULT_PARA[field])
    return
  }
  if (field === 'namedStyleType' || field === 'alignment') {
    if (typeof value !== 'string' || !(field === 'namedStyleType' ? NAMED_STYLES : ALIGNMENTS).includes(value)) throw new BatchError(`paragraphStyle.${field} is not a value Google knows.`)
    style[field] = value
  } else if (field === 'lineSpacing') {
    if (typeof value !== 'number' || value <= 0) throw new BatchError('paragraphStyle.lineSpacing must be a positive number.')
    style.lineSpacing = value
  } else {
    const o = obj(value)
    if (!o || typeof o.magnitude !== 'number' || o.unit !== 'PT') throw new BatchError(`paragraphStyle.${field} must be a dimension in PT.`)
    style[field] = { magnitude: o.magnitude, unit: 'PT' }
  }
}

function maskOf<T extends string>(fields: unknown, known: readonly T[]): T[] {
  if (typeof fields !== 'string' || !fields.trim()) throw new BatchError('fields is required.')
  const out = new Set<T>()
  for (const raw of fields.split(',')) {
    const top = raw.trim().split('.')[0]!
    if (top === '*') known.forEach((k) => out.add(k))
    else if ((known as readonly string[]).includes(top)) out.add(top as T)
    else throw new BatchError(`Invalid field in mask: ${top}.`)
  }
  return [...out]
}

const overlapping = (L: Slot[], a: number, b: number) => L.filter((s): s is ParaSlot => s.el.kind === 'paragraph' && s.start < b && a < s.end)

interface Ctx {
  doc: FakeDocState
  who: Who
  mode: WriteMode
  now: string
  /** Suggestion ids made in this batch: text requests next to one of them share it. */
  batchIds: Set<string>
  /** What the request being applied made, accepted and rejected; reset for each request. */
  created: string[]
  accepted: string[]
  rejected: string[]
}

function suggestionNear(ctx: Ctx, L: Slot[], from: number, to: number): string {
  for (let i = from; i <= to; i++) {
    const ch = charAt(L, i)
    const found = [...(ch?.ins ?? []), ...(ch?.del ?? [])].find((id) => ctx.batchIds.has(id))
    if (found) return found
  }
  const id = `suggest.fake${next().toString(36)}`
  ctx.batchIds.add(id)
  ctx.created.push(id)
  ctx.doc.suggestions.push({ suggestionId: id, author: clone(ctx.who), createdTime: ctx.now, posts: [], status: 'OPEN' })
  return id
}

/** A plain description of each open suggestion that still has characters, built from them as they are now. */
function openSummaries(doc: FakeDocState): Map<string, string> {
  const open = new Set(doc.suggestions.filter((s) => s.status === 'OPEN').map((s) => s.suggestionId))
  const text = new Map<string, { ins: string; del: string }>()
  const at = (id: string) => text.get(id) ?? (text.set(id, { ins: '', del: '' }), text.get(id)!)
  eachChar(doc, (ch) => {
    for (const id of ch.ins ?? []) if (open.has(id)) at(id).ins += ch.c
    for (const id of ch.del ?? []) if (open.has(id)) at(id).del += ch.c
  })
  const out = new Map<string, string>()
  for (const [id, { ins, del }] of text) out.set(id, ins && del ? `Replace: "${del}" with "${ins}"` : ins ? `Add: "${ins}"` : `Delete: "${del}"`)
  return out
}

/** Accepting takes out what was suggested for deletion; rejecting takes out what was suggested for insertion. The thread stays, settled, so a reader can tell how it ended. */
function settle(ctx: Ctx, id: unknown, accept: boolean): void {
  const { doc } = ctx
  const thread = doc.suggestions.find((s) => s.suggestionId === id && s.status === 'OPEN')
  if (typeof id !== 'string' || !thread) throw new BatchError('No open suggestion has that id.')
  thread.settledSummary = openSummaries(doc).get(id) ?? ''
  removeWhere(doc, (ch) => (accept ? ch.del : ch.ins)?.includes(id) === true)
  const mark = accept ? 'ins' : 'del'
  eachChar(doc, (ch) => {
    const left = ch[mark]?.filter((x) => x !== id)
    if (left?.length) ch[mark] = left
    else delete ch[mark]
  })
  thread.status = accept ? 'ACCEPTED' : 'REJECTED'
  ;(accept ? ctx.accepted : ctx.rejected).push(id)
}

function applyOne(ctx: Ctx, request: unknown): Record<string, unknown> {
  const r = obj(request)
  const keys = r ? Object.keys(r) : []
  if (!r || keys.length !== 1) throw new BatchError('Each request must hold exactly one kind of request.')
  const kind = keys[0]!
  const body = obj(r[kind])
  if (!body) throw new BatchError(`${kind} must be an object.`)
  const { doc } = ctx
  const L = layout(doc)
  const style = ['updateTextStyle', 'updateParagraphStyle', 'createParagraphBullets', 'deleteParagraphBullets'].includes(kind)
  if (style && ctx.mode === 'SUGGEST') throw new BatchError(`${kind} is not taken in SUGGEST mode.`)

  switch (kind) {
    case 'insertText': {
      const i = int(obj(body.location)?.index, 'location.index')
      const text = body.text
      if (typeof text !== 'string' || text === '') throw new BatchError('text must not be empty.')
      const end = bodyEnd(L)
      if (i < 1 || i >= end) throw new BatchError(`Index ${i} must be less than the end index of the referenced segment, ${end}.`)
      if (!paraAt(L, i)) throw new BatchError(`Index ${i} is inside a table.`)
      checkNotSplit(L, i)
      const p = paraAt(L, i)!
      const o = i - p.start
      // Text takes the style of the character before it, or at a paragraph's start the one after.
      const from = o > 0 ? p.el.chars[o - 1]! : p.el.chars[o]!
      const before = charAt(L, i - 1)
      const after = charAt(L, i)
      // Text typed inside a comment's anchor is inside the anchor.
      const cm = (before?.cm ?? []).filter((id) => after?.cm?.includes(id))
      const mark = ctx.mode === 'SUGGEST' ? suggestionNear(ctx, L, i - 1, i) : undefined
      const chars: Ch[] = text.split('').map((c) => ({ c, s: clone(from.s), ...(mark ? { ins: [mark] } : {}), ...(cm.length ? { cm: [...cm] } : {}) }))
      insertChars(doc, i, chars)
      return {}
    }
    case 'deleteContentRange': {
      const { a, b } = checkRange(L, body.range, 'delete')
      if (ctx.mode === 'EDIT') {
        deleteSpan(doc, a, b)
        return {}
      }
      // A suggested deletion leaves the text in, marked. Text the caller had suggested inserting goes outright, as in Google.
      const id = suggestionNear(ctx, L, a - 1, b)
      const mine = new Set(doc.suggestions.filter((s) => s.status === 'OPEN' && lower(s.author.emailAddress) === lower(ctx.who.emailAddress)).map((s) => s.suggestionId))
      const marked = new Set<Ch>()
      for (let i = a; i < b; i++) {
        const ch = charAt(L, i)!
        if (ch.ins?.some((x) => mine.has(x))) marked.add(ch)
        else if (!ch.del?.includes(id)) ch.del = [...(ch.del ?? []), id]
      }
      removeWhere(doc, (ch) => marked.has(ch))
      return {}
    }
    case 'updateTextStyle': {
      const { a, b } = checkRange(L, body.range, 'style')
      const given = obj(body.textStyle)
      if (!given) throw new BatchError('textStyle is required.')
      const mask = maskOf(body.fields, TEXT_FIELDS)
      for (let i = a; i < b; i++) {
        const ch = charAt(L, i)!
        for (const f of mask) setTextStyle(ch.s, given, f)
      }
      return {}
    }
    case 'updateParagraphStyle': {
      const { a, b } = checkRange(L, body.range, 'style')
      const given = obj(body.paragraphStyle)
      if (!given) throw new BatchError('paragraphStyle is required.')
      const mask = maskOf(body.fields, PARA_FIELDS)
      for (const s of overlapping(L, a, b)) for (const f of mask) setParaStyle(s.el.style, given, f)
      return {}
    }
    case 'createParagraphBullets': {
      const { a, b } = checkRange(L, body.range, 'style')
      const preset = body.bulletPreset
      if (preset !== 'BULLET_DISC_CIRCLE_SQUARE' && preset !== 'NUMBERED_DECIMAL_ALPHA_ROMAN') throw new BatchError('bulletPreset is not one Platinum uses.')
      const listId = `kix.fakelist${next().toString(36)}`
      doc.lists[listId] = preset === 'NUMBERED_DECIMAL_ALPHA_ROMAN' ? 'number' : 'bullet'
      for (const s of overlapping(L, a, b)) s.el.bullet = { listId, nestingLevel: 0 }
      return {}
    }
    case 'deleteParagraphBullets': {
      const { a, b } = checkRange(L, body.range, 'style')
      for (const s of overlapping(L, a, b)) delete s.el.bullet
      return {}
    }
    case 'insertComment': {
      const { a, b } = checkRange(L, body.range, 'style')
      if (typeof body.content !== 'string' || !body.content.trim()) throw new BatchError('content must not be empty.')
      const commentId = `AAAAfake${next().toString(36)}`
      let quotedText = ''
      for (let i = a; i < b; i++) {
        const ch = charAt(L, i)!
        quotedText += ch.c
        ch.cm = [...(ch.cm ?? []), commentId]
      }
      const comment: Comment = { commentId, anchorId: `kix.fakeanchor${next().toString(36)}`, quotedText, resolved: false, posts: [{ postId: commentId, author: clone(ctx.who), content: body.content, createTime: ctx.now }] }
      doc.comments.push(comment)
      return { insertComment: { commentThread: renderComment(comment, ctx.who) } }
    }
    case 'addCommentReply': {
      // A reply goes on a comment's thread or a suggestion's, named by exactly one of the two ids.
      const commentId = body.commentId
      const suggestionId = body.suggestionId
      if ((commentId === undefined) === (suggestionId === undefined)) throw new BatchError('Give commentId or suggestionId, exactly one.')
      const post = obj(body.post)
      const commentAction = post?.commentAction
      const suggestionAction = post?.suggestionAction
      if (commentAction !== undefined && commentAction !== 'RESOLVE' && commentAction !== 'REOPEN') throw new BatchError('commentAction must be RESOLVE or REOPEN.')
      if (suggestionAction !== undefined && suggestionAction !== 'ACCEPT' && suggestionAction !== 'REJECT') throw new BatchError('suggestionAction must be ACCEPT or REJECT.')
      if (post?.content !== undefined && typeof post.content !== 'string') throw new BatchError('post.content must be text.')
      const content = typeof post?.content === 'string' ? post.content : ''
      if (!content.trim() && !commentAction && !suggestionAction) throw new BatchError('A reply needs content or an action.')
      const reply: Post = { postId: `AAAAfake${next().toString(36)}`, author: clone(ctx.who), content, createTime: ctx.now }
      if (commentId !== undefined) {
        const thread = doc.comments.find((c) => c.commentId === commentId)
        if (!thread) throw new BatchError('No comment has that id.')
        if (suggestionAction) throw new BatchError('suggestionAction is for a suggestion thread.')
        if (commentAction) {
          reply.commentAction = commentAction
          thread.resolved = commentAction === 'RESOLVE'
        }
        thread.posts.push(reply)
      } else {
        const thread = doc.suggestions.find((s) => s.suggestionId === suggestionId)
        if (!thread) throw new BatchError('No suggestion has that id.')
        if (commentAction) throw new BatchError('commentAction is for a comment thread.')
        if (suggestionAction) {
          reply.suggestionAction = suggestionAction
          settle(ctx, suggestionId, suggestionAction === 'ACCEPT')
        }
        thread.posts.push(reply)
      }
      return { addCommentReply: { post: renderPost(reply, ctx.who) } }
    }
    case 'acceptSuggestion':
    case 'rejectSuggestion': {
      settle(ctx, body.suggestionId, kind === 'acceptSuggestion')
      return {}
    }
    default:
      throw new BatchError(`Unknown request type ${kind}.`)
  }
}

/** What one request did to suggestions, as Google's SuggestionResponse names it. */
export interface FakeSuggestionResponse {
  createdSuggestionIds: string[]
  updatedSummarySuggestionIds: string[]
  deletedSuggestionIds: string[]
  acceptedSuggestionIds: string[]
  rejectedSuggestionIds: string[]
}

interface BatchDone {
  doc: FakeDocState
  replies: Record<string, unknown>[]
  suggestionResponses: FakeSuggestionResponse[]
  commentUpdateState: 'NO_UPDATES_REQUESTED' | 'ALL_SAVED'
}

/** Applies a batch to a copy and keeps it only if every request held. */
function runBatch(doc: FakeDocState, who: Who, requests: unknown, mode: WriteMode): BatchDone | { error: string } {
  if (!Array.isArray(requests) || requests.length === 0) return { error: 'requests must be a non-empty list.' }
  const ctx: Ctx = { doc: clone(doc), who, mode, now: clock(), batchIds: new Set(), created: [], accepted: [], rejected: [] }
  const replies: Record<string, unknown>[] = []
  const suggestionResponses: FakeSuggestionResponse[] = []
  let threadRequests = false
  for (const [n, request] of requests.entries()) {
    const kind = Object.keys(obj(request) ?? {})[0] ?? 'request'
    if (kind === 'insertComment' || kind === 'addCommentReply') threadRequests = true
    const before = openSummaries(ctx.doc)
    ctx.created = []
    ctx.accepted = []
    ctx.rejected = []
    try {
      replies.push(applyOne(ctx, request))
    } catch (error) {
      if (!(error instanceof BatchError)) throw error
      return { error: `Invalid requests[${n}].${kind}: ${error.message}` }
    }
    // A suggestion whose every character is gone is no longer open: it is deleted, unless this request settled it.
    const after = openSummaries(ctx.doc)
    const settled = new Set([...ctx.accepted, ...ctx.rejected])
    const created = ctx.created.filter((id) => after.has(id))
    const deleted = [...before.keys()].filter((id) => !after.has(id) && !settled.has(id))
    const dead = new Set([...deleted, ...ctx.created.filter((id) => !after.has(id))])
    ctx.doc.suggestions = ctx.doc.suggestions.filter((s) => !dead.has(s.suggestionId))
    suggestionResponses.push({
      createdSuggestionIds: created,
      updatedSummarySuggestionIds: [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id)),
      deletedSuggestionIds: deleted,
      acceptedSuggestionIds: [...ctx.accepted],
      rejectedSuggestionIds: [...ctx.rejected],
    })
  }
  const next = touch(ctx.doc, who, ctx.now)
  docs.set(next.documentId, next)
  return { doc: next, replies, suggestionResponses, commentUpdateState: threadRequests ? 'ALL_SAVED' : 'NO_UPDATES_REQUESTED' }
}

function touch(doc: FakeDocState, who: Who | undefined, now = clock()): FakeDocState {
  doc.revision = newRevision()
  doc.version += 1
  doc.modifiedTime = now
  if (who) doc.lastModifyingUser = clone(who)
  return doc
}

// ── What a read shows ───────────────────────────────────────────────────────

function renderParagraph(p: Para, start: number) {
  const elements: unknown[] = []
  let i = 0
  const key = (ch: Ch) => canon([ch.s, ch.ins ?? [], ch.del ?? []])
  while (i < p.chars.length) {
    let j = i + 1
    while (j < p.chars.length && key(p.chars[j]!) === key(p.chars[i]!)) j++
    const first = p.chars[i]!
    elements.push({
      startIndex: start + i,
      endIndex: start + j,
      textRun: { content: p.chars.slice(i, j).map((c) => c.c).join(''), textStyle: clone(first.s), ...(first.ins ? { suggestedInsertionIds: [...first.ins] } : {}), ...(first.del ? { suggestedDeletionIds: [...first.del] } : {}) },
    })
    i = j
  }
  return { startIndex: start, endIndex: start + p.chars.length, paragraph: { elements, paragraphStyle: clone(p.style), ...(p.bullet ? { bullet: clone(p.bullet) } : {}) } }
}

function renderTable(t: Table, start: number) {
  let pos = start + 1
  const tableRows = t.cells.map((row) => {
    const rowStart = pos++
    const tableCells = row.map((cell) => {
      const cellStart = pos++
      const text = `${cell}\n`
      const p = renderParagraph({ kind: 'paragraph', style: clone(DEFAULT_PARA), chars: text.split('').map((c) => ({ c, s: {} })) }, pos)
      pos += text.length
      return { startIndex: cellStart, endIndex: pos, content: [p] }
    })
    return { startIndex: rowStart, endIndex: pos, tableCells }
  })
  return { startIndex: start, endIndex: pos + 1, table: { rows: t.cells.length, columns: t.cells[0]?.length ?? 0, tableRows } }
}

function renderLists(doc: FakeDocState) {
  const levels = {
    number: [{ glyphType: 'DECIMAL', glyphFormat: '%0.', startNumber: 1 }, { glyphType: 'ALPHA', glyphFormat: '%1.', startNumber: 1 }, { glyphType: 'ROMAN', glyphFormat: '%2.', startNumber: 1 }],
    bullet: [{ glyphSymbol: '●', glyphFormat: '%0' }, { glyphSymbol: '○', glyphFormat: '%1' }, { glyphSymbol: '■', glyphFormat: '%2' }],
  }
  return Object.fromEntries(Object.entries(doc.lists).map(([id, kind]) => [id, { listProperties: { nestingLevels: clone(levels[kind]) } }]))
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** A post as Google gives it: the author by display name and user id, never an address, and `me` when they are the one reading. */
function renderPost(p: Post, reader: Who) {
  return {
    postId: p.postId,
    content: p.content,
    contentHtml: escapeHtml(p.content),
    author: { displayName: p.author.displayName, me: lower(p.author.emailAddress) === lower(reader.emailAddress), anonymous: false, user: userOf(p.author.emailAddress) },
    createTime: p.createTime,
    // Posts are never edited here, so a post was last updated when it was made.
    updateTime: p.createTime,
    ...(p.commentAction ? { commentAction: p.commentAction } : {}),
    ...(p.suggestionAction ? { suggestionAction: p.suggestionAction } : {}),
  }
}

function renderComment(c: Comment, reader: Who) {
  const [head, ...replies] = c.posts
  return { commentId: c.commentId, anchorId: c.anchorId, headPost: renderPost(head!, reader), replies: replies.map((p) => renderPost(p, reader)), status: c.resolved ? 'RESOLVED' : 'OPEN', plainTextQuote: c.quotedText }
}

function renderSuggestion(s: Suggestion, summaries: Map<string, string>, reader: Who) {
  const summaryText = s.status === 'OPEN' ? (summaries.get(s.suggestionId) ?? '') : (s.settledSummary ?? '')
  // The head post is the suggestion itself, by whoever made it; it has no words of its own.
  const head: Post = { postId: s.suggestionId, author: s.author, content: '', createTime: s.createdTime }
  return { suggestionId: s.suggestionId, headPost: renderPost(head, reader), replies: s.posts.map((p) => renderPost(p, reader)), status: s.status, summaryText, summaryHtml: escapeHtml(summaryText) }
}

function render(doc: FakeDocState, tabs: boolean, withComments: boolean, reader: Who) {
  const L = layout(doc)
  const content: unknown[] = [{ startIndex: 0, endIndex: 1, sectionBreak: { sectionStyle: { columnSeparatorStyle: 'NONE', contentDirection: 'LEFT_TO_RIGHT', sectionType: 'CONTINUOUS' } } }]
  for (const s of L) content.push(s.el.kind === 'paragraph' ? renderParagraph(s.el, s.start) : renderTable(s.el, s.start))
  const body = { content }
  const lists = renderLists(doc)
  const base = { documentId: doc.documentId, title: doc.title, revisionId: doc.revision }
  if (!withComments) return tabs ? { ...base, tabs: [{ tabProperties: { tabId: 't.0', title: 'Tab 1', index: 0 }, documentTab: { body, lists } }] } : { ...base, body, lists }
  // An anchor is wherever its characters are now; one whose every character is gone has no ranges, and its thread stays.
  const commentAnchors = Object.fromEntries(
    doc.comments.map((c) => [c.anchorId, { anchorId: c.anchorId, ranges: spansWhere(doc, (ch) => ch.cm?.includes(c.commentId) === true).map(([startIndex, endIndex]) => ({ startIndex, endIndex, tabId: 't.0' })) }]),
  )
  const summaries = openSummaries(doc)
  const comments = doc.comments.map((c) => renderComment(c, reader))
  const suggestions = doc.suggestions.map((s) => renderSuggestion(s, summaries, reader))
  // The comments view needs includeTabsContent, so the anchors always have a tab to sit in.
  return { ...base, tabs: [{ tabProperties: { tabId: 't.0', title: 'Tab 1', index: 0 }, documentTab: { body, lists, commentAnchors } }], comments, suggestions }
}

/** The doc's text with open suggestions not yet accepted: suggested insertions left out, suggested deletions kept. Tables add nothing. */
function plainText(doc: FakeDocState): string {
  let out = ''
  for (const el of doc.body) if (el.kind === 'paragraph') out += el.chars.filter((ch) => !ch.ins).map((ch) => ch.c).join('')
  return out.replace(/\n$/, '')
}

// ── Making a doc ────────────────────────────────────────────────────────────

const newDocId = () => `1FakeDoc${String(next()).padStart(36, '0')}`

function blankDoc(id: string, title: string, owner: Who): FakeDocState {
  const now = clock()
  return {
    documentId: id,
    title,
    owner: clone(owner),
    ownerPermissionId: String(1_000_000_000_000_000 + next()),
    permissions: [],
    revision: newRevision(),
    version: 1,
    modifiedTime: now,
    lastModifyingUser: clone(owner),
    body: [{ kind: 'paragraph', style: clone(DEFAULT_PARA), chars: [{ c: '\n', s: {} }] }],
    lists: {},
    comments: [],
    suggestions: [],
  }
}

function seedParagraphs(doc: FakeDocState, paragraphs: SeedParagraph[]): void {
  if (paragraphs.length === 0) return
  let lastList: { preset: BulletPreset; id: string } | undefined
  doc.body = paragraphs.map((p) => {
    const shape = typeof p === 'string' ? { runs: [{ text: p }] } : p
    const chars: Ch[] = []
    for (const run of shape.runs) {
      if (run.text.includes('\n')) throw new Error('A seeded paragraph holds no newline: give each paragraph on its own.')
      for (const c of run.text.split('')) chars.push({ c, s: clone(run.textStyle ?? {}) })
    }
    const lastStyle = chars[chars.length - 1]?.s ?? {}
    chars.push({ c: '\n', s: clone(lastStyle) })
    const style = clone(DEFAULT_PARA)
    for (const f of PARA_FIELDS) if (shape.paragraphStyle?.[f] !== undefined) setParaStyle(style, shape.paragraphStyle as Record<string, unknown>, f)
    const para: Para = { kind: 'paragraph', style, chars }
    if (shape.bullet) {
      // Seeded paragraphs in a row with the same bullet are one list.
      if (lastList?.preset !== shape.bullet) {
        lastList = { preset: shape.bullet, id: `kix.fakelist${next().toString(36)}` }
        doc.lists[lastList.id] = shape.bullet === 'NUMBERED_DECIMAL_ALPHA_ROMAN' ? 'number' : 'bullet'
      }
      para.bullet = { listId: lastList.id, nestingLevel: 0 }
    } else lastList = undefined
    return para
  })
}

// ── HTTP ────────────────────────────────────────────────────────────────────

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const googleError = (code: number, status: string, message: string) => json({ error: { code, message, status } }, code)
const unauthenticated = () => json({ error: { code: 401, message: 'Invalid Credentials', status: 'UNAUTHENTICATED' } }, 401)
const docsNotFound = () => googleError(404, 'NOT_FOUND', 'Requested entity was not found.')
const driveNotFound = (id: string) => json({ error: { code: 404, message: `File not found: ${id}.`, errors: [{ reason: 'notFound' }] } }, 404)

function roleOf(doc: FakeDocState, who: Who): 'owner' | Permission['role'] | undefined {
  if (lower(doc.owner.emailAddress) === lower(who.emailAddress)) return 'owner'
  return doc.permissions.find((p) => lower(p.emailAddress) === lower(who.emailAddress))?.role
}

function parseBody(init: RequestInit | undefined): { ok: true; value: unknown } | { ok: false } {
  const raw = init?.body
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: {} }
  if (typeof raw !== 'string') return { ok: false }
  try {
    return { ok: true, value: JSON.parse(raw) as unknown }
  } catch {
    return { ok: false }
  }
}

function driveMeta(doc: FakeDocState, who: Who) {
  const role = roleOf(doc, who)
  return {
    id: doc.documentId,
    name: doc.title,
    mimeType: DOC_MIME,
    version: String(doc.version),
    modifiedTime: doc.modifiedTime,
    lastModifyingUser: { displayName: doc.lastModifyingUser.displayName, emailAddress: doc.lastModifyingUser.emailAddress },
    webViewLink: `https://docs.google.com/document/d/${doc.documentId}/edit`,
    capabilities: { canEdit: role === 'owner' || role === 'writer' },
  }
}

function docsRoute(at: URL, method: string, body: unknown, who: Who): Response {
  if (at.pathname === '/v1/documents' && method === 'POST') {
    const title = obj(body)?.title
    const doc = blankDoc(newDocId(), typeof title === 'string' && title.trim() ? title : 'Untitled document', who)
    docs.set(doc.documentId, doc)
    return json(render(doc, false, false, who))
  }
  const m = at.pathname.match(/^\/v1\/documents\/([^/:]+)(:batchUpdate)?$/)
  const doc = m ? docs.get(decodeURIComponent(m[1]!)) : undefined
  if (!m || !doc) return docsNotFound()
  const role = roleOf(doc, who)
  if (!role) return googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission')

  if (!m[2] && method === 'GET') {
    const q = at.searchParams
    const tabs = q.get('includeTabsContent') === 'true'
    const withComments = q.get('commentsViewMode') === 'COMMENTS_VIEW_MODE_INCLUDED'
    if (withComments && !(tabs && q.get('suggestionsViewMode') === 'SUGGESTIONS_INLINE')) return googleError(400, 'INVALID_ARGUMENT', 'commentsViewMode needs suggestionsViewMode=SUGGESTIONS_INLINE and includeTabsContent=true.')
    return json(render(doc, tabs, withComments, who))
  }
  if (m[2] && method === 'POST') {
    if (role !== 'owner' && role !== 'writer') return googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission')
    const b = obj(body)
    const control = obj(b?.writeControl) ?? {}
    const required = control.requiredRevisionId
    const target = control.targetRevisionId
    if (required !== undefined && target !== undefined) return googleError(400, 'INVALID_ARGUMENT', 'Give requiredRevisionId or targetRevisionId, not both.')
    const asked = required ?? target
    if (asked !== undefined && asked !== doc.revision) return googleError(400, 'FAILED_PRECONDITION', 'The document was changed after the required revision.')
    const mode = control.writeMode ?? 'EDIT'
    if (mode !== 'EDIT' && mode !== 'SUGGEST') return googleError(400, 'INVALID_ARGUMENT', 'writeMode must be EDIT or SUGGEST.')
    const done = runBatch(doc, who, b?.requests, mode)
    if ('error' in done) return googleError(400, 'INVALID_ARGUMENT', done.error)
    return json({ documentId: doc.documentId, replies: done.replies, writeControl: { requiredRevisionId: done.doc.revision }, suggestionResponses: done.suggestionResponses, commentUpdateState: done.commentUpdateState })
  }
  return docsNotFound()
}

function driveRoute(at: URL, method: string, body: unknown, who: Who, doc: FakeDocState, permissions: boolean, permissionId: string | undefined): Response {
  const role = roleOf(doc, who)
  if (!role) return driveNotFound(doc.documentId)
  if (!permissions && method === 'PATCH' && (body as { trashed?: unknown } | null)?.trashed === true) {
    if (role !== 'owner') return json({ error: { code: 403, message: 'The user does not have sufficient permissions for this file.', errors: [{ reason: 'insufficientFilePermissions' }] } }, 403)
    docs.delete(doc.documentId)
    return json({ id: doc.documentId })
  }
  if (!permissions) return method === 'GET' ? json(driveMeta(doc, who)) : driveNotFound(doc.documentId)
  const forbidden = () => json({ error: { code: 403, message: 'The user does not have sufficient permissions for this file.', errors: [{ reason: 'insufficientFilePermissions' }] } }, 403)
  const ownerPermission = { id: doc.ownerPermissionId, type: 'user', role: 'owner', emailAddress: doc.owner.emailAddress }

  if (!permissionId && method === 'GET') return json({ permissions: [ownerPermission, ...doc.permissions.map((p) => ({ id: p.id, type: 'user', role: p.role, emailAddress: p.emailAddress }))] })
  if (!permissionId && method === 'POST') {
    if (role !== 'owner' && role !== 'writer') return forbidden()
    const b = obj(body)
    const email = typeof b?.emailAddress === 'string' ? b.emailAddress.trim() : ''
    const asked = b?.role
    if (b?.type !== 'user' || !email || (asked !== 'writer' && asked !== 'commenter' && asked !== 'reader')) return json({ error: { code: 400, message: 'A user permission needs an email address and a role.', errors: [{ reason: 'invalid' }] } }, 400)
    const silent = at.searchParams.get('sendNotificationEmail') === 'false'
    const record = { documentId: doc.documentId, emailAddress: email, role: asked, silent, by: who.emailAddress }
    if (refusedShares.has(lower(email))) {
      shareLog.push({ ...record, refused: true })
      return json({ error: { code: 400, message: 'Sharing is not allowed with this address.', errors: [{ reason: 'cannotShareOutsideDomain' }] } }, 400)
    }
    shareLog.push({ ...record, refused: false })
    if (lower(email) === lower(doc.owner.emailAddress)) return json(ownerPermission)
    const updated = clone(doc)
    let p = updated.permissions.find((x) => lower(x.emailAddress) === lower(email))
    if (p) p.role = asked
    else {
      p = { id: String(1_000_000_000_000_000 + next()), emailAddress: email, role: asked }
      updated.permissions.push(p)
    }
    docs.set(doc.documentId, updated)
    return json({ id: p.id, type: 'user', role: p.role, emailAddress: p.emailAddress })
  }
  if (permissionId && method === 'DELETE') {
    if (role !== 'owner' && role !== 'writer') return forbidden()
    if (permissionId === doc.ownerPermissionId) return json({ error: { code: 403, message: 'The owner of a file cannot be removed.', errors: [{ reason: 'cannotRemoveOwner' }] } }, 403)
    if (!doc.permissions.some((p) => p.id === permissionId)) return json({ error: { code: 404, message: `Permission not found: ${permissionId}.`, errors: [{ reason: 'notFound' }] } }, 404)
    const updated = clone(doc)
    updated.permissions = updated.permissions.filter((p) => p.id !== permissionId)
    docs.set(doc.documentId, updated)
    return new Response(null, { status: 204 })
  }
  return driveNotFound(doc.documentId)
}

/**
 * Answers a Docs call, or a Drive call on a doc held here, the way Google
 * would. Anything else is not its business: `undefined`, and fakeDrive.ts
 * answers it as before. `revoked` says the grant was revoked (fakeDrive's
 * GOOGLE_FAKE_STATE "expired"); the engine itself never reads a file.
 */
export function answerFakeDocs(url: string, init?: RequestInit, revoked: () => boolean = () => false): Response | undefined {
  let at: URL
  try {
    at = new URL(url)
  } catch {
    return undefined
  }
  const method = (init?.method ?? 'GET').toUpperCase()
  const isDocs = at.hostname === 'docs.googleapis.com'
  const drive = at.hostname === 'www.googleapis.com' ? at.pathname.match(/^\/drive\/v3\/files\/([^/]+)(\/permissions(?:\/([^/]+))?)?$/) : null
  const driveDoc = drive ? docs.get(decodeURIComponent(drive[1]!)) : undefined
  if (!isDocs && !driveDoc) return undefined

  const token = new Headers(init?.headers).get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  const who = token ? people.get(token) : undefined
  const answer = ((): Response => {
    const failure = failing.shift()
    if (failure === '429') return json({ error: { code: 429, message: 'Quota exceeded.', status: 'RESOURCE_EXHAUSTED' } }, 429, { 'retry-after': '1' })
    if (failure === '500') return googleError(500, 'INTERNAL', 'Internal error encountered.')
    if (failure === 'expired' || !who || revoked()) return unauthenticated()
    const body = parseBody(init)
    if (!body.ok) return googleError(400, 'INVALID_ARGUMENT', 'The request body is not JSON.')
    if (isDocs) return docsRoute(at, method, body.value, who)
    return driveRoute(at, method, body.value, who, driveDoc!, Boolean(drive![2]), drive![3] ? decodeURIComponent(drive![3]) : undefined)
  })()
  callLog.push({ method, url, who: who?.emailAddress, status: answer.status, at: Date.now() })
  return answer
}

// ── Hooks for tests and the preview ─────────────────────────────────────────

function mustGet(documentId: string): FakeDocState {
  const doc = docs.get(documentId)
  if (!doc) throw new Error(`No invented doc ${documentId}.`)
  return doc
}

export const fakeDocs = {
  /** Lets a token stand for someone. The invented Drive's own tokens already stand for the sample counselor. */
  person(token: string, who: Who): void {
    people.set(token, { ...who })
    names.set(lower(who.emailAddress), who.displayName)
  },

  /** Makes a doc directly, as if its owner had written it. Shares given here are already in place and made no call. */
  seed(input: { id?: string; title: string; owner: string; paragraphs: SeedParagraph[]; sharedWith?: string[] }): string {
    const doc = blankDoc(input.id ?? newDocId(), input.title, whoByEmail(input.owner))
    seedParagraphs(doc, input.paragraphs)
    doc.permissions = (input.sharedWith ?? []).map((emailAddress) => ({ id: String(1_000_000_000_000_000 + next()), emailAddress, role: 'writer' as const }))
    docs.set(doc.documentId, doc)
    return doc.documentId
  },

  /** Someone else changes the doc between reads: the revision moves and they are the last to modify it. Throws if Google would refuse the batch. */
  other(documentId: string, who: Who, requests: DocsRequest[] | unknown[], writeMode: WriteMode = 'EDIT'): { replies: Record<string, unknown>[]; suggestionResponses: FakeSuggestionResponse[] } {
    names.set(lower(who.emailAddress), who.displayName)
    const done = runBatch(mustGet(documentId), { ...who }, requests, writeMode)
    if ('error' in done) throw new Error(done.error)
    return { replies: done.replies, suggestionResponses: done.suggestionResponses }
  },

  /** The Google user id a post's author carries for this address, `users/` and digits. */
  userOf: (emailAddress: string): string => userOf(emailAddress),

  /** Puts a 2 by 2 table after the given paragraph (counted from 0 among paragraphs). A paragraph always follows a table, as in Google. */
  addTable(documentId: string, afterParagraph: number): void {
    const doc = clone(mustGet(documentId))
    const paras = doc.body.map((el, at) => ({ el, at })).filter((x) => x.el.kind === 'paragraph')
    const after = paras[afterParagraph]
    if (!after) throw new Error(`The doc has no paragraph ${afterParagraph}.`)
    const table: Table = { kind: 'table', cells: [['Draft', 'Words'], ['3', '650']] }
    const needsParagraph = doc.body[after.at + 1]?.kind !== 'paragraph'
    doc.body.splice(after.at + 1, 0, table, ...(needsParagraph ? [{ kind: 'paragraph' as const, style: clone(DEFAULT_PARA), chars: [{ c: '\n', s: {} }] }] : []))
    docs.set(documentId, touch(doc, undefined))
  },

  /** The next call(s) fail: 429 with retry-after 1, a 500, or 401 as for an expired token. */
  failNext(kind: '429' | '500' | 'expired', times = 1): void {
    for (let i = 0; i < times; i++) failing.push(kind)
  },

  /** A share to this address is refused, as Google refuses one outside a domain that allows it. */
  refuseShare(emailAddress: string): void {
    refusedShares.add(lower(emailAddress))
  },

  calls: (): FakeDocsCall[] => callLog.map(({ method, url, who, status }) => ({ method, url, who, status })),
  shares: (): FakeDocsShare[] => shareLog.map((s) => ({ ...s })),
  text: (documentId: string): string => plainText(mustGet(documentId)),
  raw: (documentId: string): FakeDocState => clone(mustGet(documentId)),

  /** Calls this person made in the last 60 seconds: reads are GETs, writes everything else. */
  counts(who: string | Who): { reads: number; writes: number } {
    const email = lower(typeof who === 'string' ? who : who.emailAddress)
    const since = Date.now() - 60_000
    const mine = callLog.filter((c) => c.at > since && c.who !== undefined && lower(c.who) === email)
    return { reads: mine.filter((c) => c.method === 'GET').length, writes: mine.filter((c) => c.method !== 'GET').length }
  },
}
