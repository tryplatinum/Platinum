// The essay workspace's contracts: the editor's document, the plan, stories,
// links, reviews, the queue, and the signatures of the pure functions the
// sync and the build rest on. The browser and the server both read this file;
// nothing here touches the network, the database or the editor library.
//
// The rules these types carry:
//   * the essay is a Google Doc, and Platinum writes into it only what the
//     signed-in person just did (see `DocWrite` and shared/essayWrite.ts);
//   * the assistant never writes essay text, a comment or a suggested edit;
//   * the Plan tab is built only from the plan page a person saved;
//   * every link between two documents is a row or a foreign key.

import { z } from 'zod'

// ── The editor's document ────────────────────────────────────────────────────
// One shape for an essay, a story's text and the plan page. It is plain data:
// the editor library's own document is converted to and from it at the edge
// (src/components/essays/editor/convert.ts), so the difference, the merge and
// the clean text never depend on the library.

export const ESSAY_FONTS = ['Times New Roman', 'Georgia', 'Garamond', 'Arial', 'Calibri', 'Verdana'] as const
export const HIGHLIGHTS = ['yellow', 'green', 'pink', 'blue'] as const
export const PARAGRAPH_STYLES = ['normal', 'title', 'heading'] as const
export const ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const
export const LINE_SPACINGS = [1, 1.15, 1.5, 2] as const
/** One step of Indent more / Indent less, and of Tab at the start of a paragraph, in points. */
export const INDENT_STEP_PT = 36

/** A new essay: Times New Roman 12, line spacing 1.5, left aligned. */
export const ESSAY_DEFAULTS = { font: 'Times New Roman', size: 12, lineSpacing: 1.5, align: 'left' } as const

/** How the id of a comment Platinum holds starts, so its anchor is told from one that is in the doc. */
export const HELD_COMMENT = 'held-'

export const suggestionMark = z.object({
  /** Google's suggestion id once it is in the doc; a local id while Platinum holds it. */
  id: z.string().min(1).max(200),
  kind: z.enum(['insert', 'delete']),
  /** A display name. Never a member id on the student's side. */
  who: z.string().max(120).optional(),
  at: z.string().max(40).optional(),
  /** Held in Platinum and not yet written to the doc. Only counselors ever receive a held mark. */
  held: z.boolean().optional(),
})
export type SuggestionMark = z.infer<typeof suggestionMark>

export const run = z.object({
  text: z.string(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  highlight: z.enum(HIGHLIGHTS).optional(),
  link: z.string().max(2000).optional(),
  /** Absent: the essay's own font and size. */
  font: z.string().max(80).optional(),
  size: z.number().min(1).max(400).optional(),
  /** Ids of the comments anchored on these characters. */
  comments: z.array(z.string().max(200)).max(50).optional(),
  suggestion: suggestionMark.optional(),
  /** A note block's source line on the plan page: "From the Nov 30 meeting". Plan page only. */
  note: z.string().max(200).optional(),
})
export type Run = z.infer<typeof run>

/** Where a block sat in the Google Doc at the revision it was read at. UTF-16 code units, as the Docs API counts. `end` is past the paragraph's own newline. */
export const docSpan = z.object({ start: z.number().int().min(0), end: z.number().int().min(0) })
export type DocSpan = z.infer<typeof docSpan>

export const paragraphBlock = z.object({
  type: z.literal('paragraph'),
  /** Stable while the essay is open, so a block can be followed through an edit and a merge. Never sent to Google. */
  id: z.string().min(1).max(80),
  style: z.enum(PARAGRAPH_STYLES).default('normal'),
  align: z.enum(ALIGNMENTS).default('left'),
  lineSpacing: z.number().min(0.5).max(4).default(1.5),
  spaceAfter: z.boolean().default(false),
  /** Points. */
  indentFirstLine: z.number().min(0).max(720).default(0),
  indentStart: z.number().min(0).max(720).default(0),
  list: z.enum(['bullet', 'number']).optional(),
  /** A note block the assistant added to the plan page: where it came from. Plan page only. */
  noteSource: z.string().max(200).optional(),
  /** `She lit up`: the counselor's mark that the student had the most energy here. Plan page only, never sent to Google, never shown to the student. */
  lit: z.boolean().optional(),
  runs: z.array(run),
  at: docSpan.optional(),
})
export type ParagraphBlock = z.infer<typeof paragraphBlock>

/** Anything in the doc the editor does not handle: shown as "Edit this part in Google Docs" and never changed. */
export const lockedBlock = z.object({
  type: z.literal('locked'),
  id: z.string().min(1).max(80),
  what: z.enum(['table', 'image', 'footnote', 'break', 'other']),
  at: docSpan.optional(),
})
export type LockedBlock = z.infer<typeof lockedBlock>

export const block = z.discriminatedUnion('type', [paragraphBlock, lockedBlock])
export type Block = z.infer<typeof block>

export const essayDoc = z.object({
  blocks: z.array(block).max(2000),
  /** Google's revision id at the read. Absent for an essay kept in Platinum. */
  revision: z.string().max(400).optional(),
  /**
   * What a run with no font or size of its own is drawn in: the doc's own
   * normal text style. Absent for an essay kept in Platinum, which is drawn
   * in ESSAY_DEFAULTS.
   */
  defaults: z.object({ font: z.string().max(80), size: z.number().min(1).max(400) }).optional(),
})
export type EssayDoc = z.infer<typeof essayDoc>

export const emptyParagraph = (id: string): ParagraphBlock => ({ type: 'paragraph', id, style: 'normal', align: 'left', lineSpacing: ESSAY_DEFAULTS.lineSpacing, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [] })

/** A paragraph's text as typed, suggestions and all. */
export const blockText = (b: Block): string => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : '')

/**
 * The clean text of a document: what the essay says today. An open insertion
 * is left out (it is not in the essay until someone accepts it) and an open
 * deletion is still in (it is in the essay until someone accepts it). A locked
 * block contributes nothing. Paragraphs are joined by one newline.
 *
 * The echo guard, the scan, the word difference, the count and `Copy for the
 * application` all read this, so it is the one definition.
 */
export function cleanText(doc: EssayDoc): string {
  const lines: string[] = []
  for (const b of doc.blocks) {
    if (b.type !== 'paragraph') continue
    lines.push(b.runs.filter((r) => r.suggestion?.kind !== 'insert').map((r) => r.text).join(''))
  }
  return lines.join('\n').replace(/\n+$/, '')
}

/** Plain text to a document: one paragraph a line, the essay's defaults. `newId` gives each block its id. */
export function docFromText(text: string, newId: () => string): EssayDoc {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return { blocks: lines.map((line) => ({ ...emptyParagraph(newId()), runs: line ? [{ text: line }] : [] })) }
}

// ── Writes to a Google Doc ───────────────────────────────────────────────────
// A subset of the Docs API's batchUpdate requests: the only ones Platinum ever
// sends. Field names are Google's own, so a request goes out as it is.

export type DocsRange = { startIndex: number; endIndex: number }
export type DocsColor = { color: { rgbColor: { red: number; green: number; blue: number } } }
export type DocsTextStyle = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  backgroundColor?: DocsColor | Record<string, never>
  link?: { url: string }
  weightedFontFamily?: { fontFamily: string }
  fontSize?: { magnitude: number; unit: 'PT' }
}
export type DocsParagraphStyle = {
  namedStyleType?: 'NORMAL_TEXT' | 'TITLE' | 'HEADING_1'
  alignment?: 'START' | 'CENTER' | 'END' | 'JUSTIFIED'
  /** A percentage of normal: 150 is 1.5. */
  lineSpacing?: number
  spaceBelow?: { magnitude: number; unit: 'PT' }
  indentFirstLine?: { magnitude: number; unit: 'PT' }
  indentStart?: { magnitude: number; unit: 'PT' }
}
export type DocsRequest =
  | { insertText: { location: { index: number }; text: string } }
  | { deleteContentRange: { range: DocsRange } }
  | { updateTextStyle: { range: DocsRange; textStyle: DocsTextStyle; fields: string } }
  | { updateParagraphStyle: { range: DocsRange; paragraphStyle: DocsParagraphStyle; fields: string } }
  | { createParagraphBullets: { range: DocsRange; bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' | 'NUMBERED_DECIMAL_ALPHA_ROMAN' } }
  | { deleteParagraphBullets: { range: DocsRange } }
  | { insertComment: { range: DocsRange; content: string } }
  | { addCommentReply: { commentId: string; post: { content?: string; commentAction?: 'RESOLVE' | 'REOPEN' } } }
  | { acceptSuggestion: { suggestionId: string } }
  | { rejectSuggestion: { suggestionId: string } }

export const HIGHLIGHT_RGB: Record<(typeof HIGHLIGHTS)[number], { red: number; green: number; blue: number }> = {
  yellow: { red: 1, green: 0.95, blue: 0.6 },
  green: { red: 0.78, green: 0.93, blue: 0.8 },
  pink: { red: 0.99, green: 0.82, blue: 0.88 },
  blue: { red: 0.8, green: 0.88, blue: 0.98 },
}
/** Space after a paragraph, when it is on, in points. */
export const SPACE_AFTER_PT = 8

/**
 * WORKER A. The difference between the doc as last read and the editor now,
 * as the smallest ordered list of write requests.
 *
 *   * `read` is the document as Google returned it: every block has `at`.
 *   * `now` is the editor's document. A block that was in `read` keeps its
 *     id; a new block has an id `read` does not know and no `at`.
 *   * Only characters and styles that differ are written. An unchanged block
 *     makes no request. A locked block is never inside any request's range,
 *     and is never deleted or moved even if `now` leaves it out.
 *   * Requests are ordered from the end of the doc to the start, so the
 *     indexes of earlier requests stay true as later ones are applied.
 *   * Runs carrying a suggestion or a held mark are not content to write:
 *     see `writable` in shared/essayDiff.ts.
 *   * Never a whole-document replace.
 */
export type WriteRequests = (read: EssayDoc, now: EssayDoc) => DocsRequest[]

/**
 * WORKER B. What came in from the doc, merged with what this person has typed
 * and not yet sent.
 *
 *   * `base` is the doc as last read, `mine` the editor now (same ids as
 *     `base` for blocks that were there), `theirs` a fresh read whose block
 *     ids are new and mean nothing: the function matches `theirs` to `base`
 *     by content and position and carries the old ids over.
 *   * A block I have not touched since `base` is replaced by theirs.
 *   * A block only I changed stays mine.
 *   * A block both changed is a conflict: the result keeps mine in the
 *     document and reports both, and nothing is lost.
 *   * The block holding the caret (`caretBlockId`) is never replaced under
 *     the caret: if they changed it and I did not, it is still reported in
 *     `incoming` and held back in `deferred` until the caret leaves.
 *   * A block they deleted and I did not touch goes; one I changed stays and
 *     is reported as a conflict with `theirs` absent.
 *   * Locked blocks follow `theirs` always.
 *   * The result's blocks carry `theirs`' `at` where the block is theirs or
 *     unchanged, so the next difference is made against the new read.
 */
export type MergeIncoming = (input: { base: EssayDoc; mine: EssayDoc; theirs: EssayDoc; caretBlockId?: string }) => MergeResult
export interface MergeResult {
  doc: EssayDoc
  /** Ids of blocks that now show someone else's change: drawn with a brief accent edge. */
  incoming: string[]
  /** Blocks both changed. The document holds `mine`; the person picks. */
  conflicts: { blockId: string; mine: Block; theirs?: Block }[]
  /** Blocks whose incoming change waits because the caret is in them. */
  deferred: { blockId: string; theirs: Block }[]
  /** The read to make the next difference against: `theirs`, with ids carried over. */
  read: EssayDoc
}

// ── Who may write ────────────────────────────────────────────────────────────

/** One write to a doc or to Drive, as the guard sees it. */
export type DocWrite =
  | { kind: 'edit'; requests: DocsRequest[]; mode: 'EDIT' | 'SUGGEST' }
  /** A sent review: comments, and edits that go out as suggestions and never as direct edits. */
  | { kind: 'review'; requests: DocsRequest[]; mode: 'SUGGEST' }
  /** One comment a person wrote themselves, straight onto the doc (a student's, or a counselor's reply flow). */
  | { kind: 'comment'; requests: DocsRequest[] }
  | { kind: 'settle'; requests: DocsRequest[] }
  | { kind: 'create'; title: string; text: string }
  | { kind: 'share'; address: string; sendNotificationEmail: boolean }
  | { kind: 'unshare'; address: string }
  /** A doc Platinum has just made and could not finish or point the essay at goes to the trash of the Drive it was made in. */
  | { kind: 'discard' }

export interface DocActor {
  /** Who is signed in and pressed the key. */
  person: { kind: 'member'; userId: string } | { kind: 'student'; studentId: string }
  /** Whose Google connection the call would go out on. */
  connection: { kind: 'member'; userId: string } | { kind: 'student'; studentId: string }
  /** Where the content came from. Anything but the person's own hands is refused. */
  origin: 'person' | 'assistant' | 'system'
}

// ── Stages, limits and progress ──────────────────────────────────────────────

export const ESSAY_STAGES = ['not_started', 'planning', 'drafting', 'revising', 'final'] as const
export type EssayStage = (typeof ESSAY_STAGES)[number]
export const STAGE_LABEL: Record<EssayStage, string> = { not_started: 'Not started', planning: 'Planning', drafting: 'Drafting', revising: 'Revising', final: 'Final' }

export const PROMPT_KINDS = ['personal_statement', 'why_college', 'why_major', 'community', 'activity', 'challenge', 'intellectual_interest', 'background', 'short_answer', 'other'] as const
export type PromptKind = (typeof PROMPT_KINDS)[number]
export const PROMPT_KIND_LABEL: Record<PromptKind, string> = {
  personal_statement: 'Personal statement',
  why_college: 'Why this college',
  why_major: 'Why this major',
  community: 'Community',
  activity: 'Activity',
  challenge: 'Challenge',
  intellectual_interest: 'Intellectual interest',
  background: 'Background',
  short_answer: 'Short answer',
  other: 'Other',
}

export const LIMIT_UNITS = ['words', 'characters'] as const
export type LimitUnit = (typeof LIMIT_UNITS)[number]
export interface EssayLimit {
  unit: LimitUnit
  /** Absent: no limit, and the tracker reads "412 words". */
  max?: number
}

// ── Stories ──────────────────────────────────────────────────────────────────

export const STORY_SOURCES = ['meeting', 'profile', 'counselor', 'student'] as const
export const STORY_TITLE_MAX = 120
export const STORY_BODY_MAX = 6000

export const story = z.object({
  id: z.string(),
  studentId: z.string(),
  title: z.string().max(STORY_TITLE_MAX),
  body: z.string().max(STORY_BODY_MAX),
  bodyRich: essayDoc.optional(),
  source: z.enum(STORY_SOURCES),
  /** The meeting it came from, when `source` is `meeting`. */
  meetingId: z.string().optional(),
  /** "Nov 30 meeting", "Activities list", "Added by Maya": worked out where it is read. */
  sourceLabel: z.string().max(80).optional(),
  status: z.enum(['suggested', 'kept']),
  studentCanSee: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
})
export type Story = z.infer<typeof story>

// ── The plan ─────────────────────────────────────────────────────────────────

export const PLAN_BODY_MAX = 12_000
export const POINT_TEXT_MAX = 120
export const POINT_WORDS_MAX = 8
export const POINTS_MIN = 3
export const POINTS_MAX = 7
export const SUMMARY_MAX = 400
export const GOAL_MAX = 240

export const planPoint = z.object({
  id: z.string(),
  text: z.string().min(1).max(POINT_TEXT_MAX),
  /** The story this point comes from: a link to it. */
  storyId: z.string().optional(),
  state: z.enum(['tracked', 'set_aside']),
  /** Who made the line. A counselor's line is never changed by a build. */
  madeBy: z.enum(['assistant', 'counselor']),
  order: z.number().int(),
  inDraft: z.boolean(),
  /** Who set the mark. A counselor's mark is never changed by a build or a scan. */
  markedBy: z.enum(['assistant', 'counselor']),
  /** The version the mark was checked against. */
  checkedVersionId: z.string().optional(),
})
export type PlanPoint = z.infer<typeof planPoint>

export const nextStep = z.object({
  id: z.string().optional(),
  what: z.string().min(1).max(200),
  whose: z.enum(['student', 'counselor']),
  /** YYYY-MM-DD. */
  due: z.string().optional(),
  done: z.boolean().default(false),
})
export type NextStep = z.infer<typeof nextStep>

export const essayPlan = z.object({
  essayId: z.string(),
  /** The page as a person wrote it. */
  page: essayDoc,
  pageText: z.string().max(PLAN_BODY_MAX),
  savedAt: z.string().optional(),
  /** A display name. */
  savedBy: z.string().optional(),
  savedByKind: z.enum(['counselor', 'student']).optional(),
  /** What the assistant built from the page. Absent until a build. */
  summary: z.string().max(SUMMARY_MAX).optional(),
  goal: z.string().max(GOAL_MAX).optional(),
  builtAt: z.string().optional(),
  /** True when the page was saved after the last build. */
  changedSinceBuild: z.boolean(),
  /** Why the last build made nothing, when it did. */
  buildProblem: z.enum(['failed', 'allowance']).optional(),
  points: z.array(planPoint),
  step: nextStep.optional(),
  /** When the marks were last checked against the draft. */
  checkedAt: z.string().optional(),
})
export type EssayPlan = z.infer<typeof essayPlan>

export const planProgress = (points: readonly Pick<PlanPoint, 'state' | 'inDraft'>[]): { done: number; total: number } => {
  const tracked = points.filter((p) => p.state === 'tracked')
  return { done: tracked.filter((p) => p.inDraft).length, total: tracked.length }
}

/** What the model returns for a build. Structured output only: no field holds text for the essay. */
export const buildOutput = z.object({
  summary: z.string(),
  goal: z.string(),
  points: z.array(
    z.object({
      text: z.string(),
      state: z.enum(['tracked', 'set_aside']),
      /** The words of the plan page this point came from, copied exactly. A point without them is dropped. */
      source: z.string(),
      storyId: z.string().nullable().optional(),
      /** For a tracked point: does the draft cover it. */
      inDraft: z.boolean().nullable().optional(),
    }),
  ),
  step: z.object({ what: z.string(), whose: z.enum(['student', 'counselor']), due: z.string().nullable().optional(), source: z.string() }).nullable().optional(),
})
export type BuildOutput = z.infer<typeof buildOutput>

/**
 * WORKER D. The code after the build's model call. It trusts nothing in
 * `output`.
 *
 *   * `output` is parsed with `buildOutput`; anything else is a failed build.
 *   * A point whose `source` is not found on the page (white space and case
 *     ignored) is dropped. So is a step whose `source` is not found.
 *   * A point over POINT_WORDS_MAX words, or empty, is dropped; at most
 *     POINTS_MAX are kept, in the model's order.
 *   * A `storyId` that is not one of `stories` is removed from the point.
 *   * Every field passes the echo guard against `essays` (the student's essay
 *     texts): a field that repeats essay text is dropped, and a summary or a
 *     goal that does becomes empty.
 *   * A line a counselor made, renamed, removed or marked is never changed,
 *     re-added or re-marked: `existing` lines with `madeBy: 'counselor'` come
 *     back untouched; `removed` holds the text of lines a counselor removed,
 *     and a new point with the same text (case and space ignored) is dropped;
 *     a line with `markedBy: 'counselor'` keeps its mark.
 *   * Assistant-made lines are replaced by the new build, but a new point
 *     whose text equals an existing assistant line's keeps that line's id.
 *   * Fewer than one kept point, with no summary, is a failed build.
 */
export type ApplyBuild = (input: {
  pageText: string
  stories: readonly { id: string; title: string }[]
  existing: readonly PlanPoint[]
  removed: readonly string[]
  essays: readonly string[]
  output: unknown
  versionId?: string
  newId: () => string
}) => BuildResult
export type BuildResult =
  | { ok: true; summary: string; goal: string; points: PlanPoint[]; step?: Omit<NextStep, 'id' | 'done'>; dropped: { text: string; why: 'no_source' | 'too_long' | 'echo' | 'removed' | 'over_max' }[] }
  | { ok: false; why: 'shape' | 'empty' }

// ── Links ────────────────────────────────────────────────────────────────────

export const LINK_KINDS = ['essay', 'story'] as const
export type LinkKind = (typeof LINK_KINDS)[number]
export const LINK_RELATIONS = ['uses', 'started_from', 'related'] as const
export type LinkRelation = (typeof LINK_RELATIONS)[number]

export const LINK_GROUPS = ['Uses', 'Used in', 'Started from', 'Starting point for', 'Same kind of prompt', 'Related', 'College', 'From meeting'] as const
export type LinkGroupName = (typeof LINK_GROUPS)[number]

export const linkTarget = z.object({
  kind: z.enum(['essay', 'story', 'college', 'meeting']),
  id: z.string(),
  title: z.string(),
  /** A caption after the title: an essay's stage, or "In the draft" / "Planned" for a story's use. */
  note: z.string().optional(),
  /** The free link's row, when a person can remove it. */
  linkId: z.string().optional(),
})
export type LinkTarget = z.infer<typeof linkTarget>
export const linkGroup = z.object({ name: z.enum(LINK_GROUPS), items: z.array(linkTarget) })
export type LinkGroup = z.infer<typeof linkGroup>
export const linkCount = (groups: readonly LinkGroup[]): number => groups.reduce((n, g) => n + g.items.length, 0)

// ── Reviews ──────────────────────────────────────────────────────────────────

export const REVIEW_ITEM_STATES = ['open', 'replied', 'resolved', 'accepted', 'rejected', 'text_changed'] as const
export type ReviewItemState = (typeof REVIEW_ITEM_STATES)[number]
export const REVIEW_LINE_MAX = 300
export const REVIEW_TEXT_MAX = 2000

export const reviewItem = z.object({
  id: z.string(),
  essayId: z.string(),
  /** The review it went out in. Absent: not sent yet. */
  reviewId: z.string().optional(),
  /** Held in Platinum, or written to the doc. */
  where: z.enum(['held', 'doc']),
  kind: z.enum(['comment', 'suggestion']),
  /** Google's comment or suggestion id once written. */
  googleId: z.string().optional(),
  /** A display name. */
  author: z.string().optional(),
  authorKind: z.enum(['counselor', 'student', 'other']),
  /** The words of the essay it is about. */
  quote: z.string().max(REVIEW_TEXT_MAX),
  /** A few words before the quote, to find the same words twice in one essay. */
  before: z.string().max(80).default(''),
  /** A comment's text. */
  comment: z.string().max(REVIEW_TEXT_MAX).optional(),
  /** A suggested edit: the words to put in place of `quote`. Empty: remove them. */
  replacement: z.string().max(REVIEW_TEXT_MAX).optional(),
  replies: z.array(z.object({ author: z.string().optional(), authorKind: z.enum(['counselor', 'student', 'other']), body: z.string(), at: z.string() })).default([]),
  state: z.enum(REVIEW_ITEM_STATES),
  settledBy: z.string().optional(),
  settledAt: z.string().optional(),
  createdAt: z.string(),
})
export type ReviewItem = z.infer<typeof reviewItem>

export const HANDLED_STATES: readonly ReviewItemState[] = ['replied', 'resolved', 'accepted', 'rejected']
export const reviewHandled = (items: readonly Pick<ReviewItem, 'state'>[]): { done: number; total: number } => {
  const sent = items.filter((i) => i.state !== 'text_changed')
  return { done: sent.filter((i) => HANDLED_STATES.includes(i.state)).length, total: sent.length }
}

export const review = z.object({
  id: z.string(),
  essayId: z.string(),
  /** A display name. */
  sentBy: z.string(),
  line: z.string().max(REVIEW_LINE_MAX).optional(),
  sentAt: z.string(),
  items: z.array(reviewItem),
})
export type Review = z.infer<typeof review>

/** A comment thread or a suggestion as the doc holds it at a read. */
export interface DocThread {
  googleId: string
  kind: 'comment' | 'suggestion'
  /** Google names an author by a display name and an id, never an address. */
  authorName?: string
  /** `users/{id}`. */
  authorUser?: string
  /** Google says the author is the person whose connection made the read. */
  authorIsReader?: boolean
  /** Kept for a caller that knows the address some other way. */
  authorEmail?: string
  quote: string
  before: string
  comment?: string
  replacement?: string
  resolved: boolean
  replies: { authorEmail?: string; authorName?: string; authorUser?: string; authorIsReader?: boolean; body: string; at: string }[]
  createdAt?: string
}

/**
 * WORKER C, part one. Review items brought up to date from the doc.
 *
 *   * A thread in the doc with no item is new: an item with `where: 'doc'`.
 *     One made by the counselor directly in Google Docs counts as already
 *     sent (the caller attaches it to no review); one by the student or
 *     anyone else is an open item.
 *   * A comment that gained a reply from someone other than its author is
 *     `replied`; one marked resolved is `resolved`; reopened, `open` again.
 *   * A suggestion that is gone: if its replacement text is now in the essay
 *     where the quote was (or, for a removal, the quote is gone), `accepted`;
 *     otherwise `rejected`.
 *   * A comment that is gone from the doc is `resolved`.
 *   * Held items and `text_changed` items are never touched.
 *   * Nothing is ever deleted.
 */
export type FollowReviewItems = (input: { items: readonly ReviewItem[]; threads: readonly DocThread[]; text: string; who: (email: string | undefined) => { name?: string; kind: 'counselor' | 'student' | 'other' }; now: string; newId: () => string }) => {
  add: ReviewItem[]
  change: { id: string; state: ReviewItemState; replies?: ReviewItem['replies']; settledBy?: string; settledAt?: string }[]
}

/**
 * WORKER C, part two. A held item checked against the doc as it is now.
 * It fits only when its `quote` is found exactly once given `before`, inside
 * one paragraph or across paragraphs that are all still there, and not inside
 * a locked block. The answer is the range to write it at.
 */
export type PlaceHeldItem = (item: Pick<ReviewItem, 'quote' | 'before'>, doc: EssayDoc) => { fits: true; range: DocsRange } | { fits: false }

// ── The queue ────────────────────────────────────────────────────────────────

export const QUEUE_GROUPS = ['read', 'answer', 'nudge'] as const
export type QueueGroup = (typeof QUEUE_GROUPS)[number]
export interface QueueItem {
  group: QueueGroup
  essayId: string
  studentId: string
  studentName: string
  essayName: string
  /** Line 1 after the student's name: "New draft last night · 84 words changed". */
  line: string
  /** The third column: "due Jan 5", "asked 2 days ago". */
  when?: string
  whenLate?: boolean
  action: 'read' | 'reply' | 'remind' | 'set_step'
}

// ── Where a person is ────────────────────────────────────────────────────────
// Everything about a person's place sits in the address.

export const RAIL_TABS = ['chat', 'plan', 'assistant'] as const
export type RailTab = (typeof RAIL_TABS)[number]
export const MIDDLE_DOCS = ['draft', 'plan'] as const
export type MiddleDoc = (typeof MIDDLE_DOCS)[number]

/** `?peek=story:<id>` or `?peek=essay:<id>`. A bare id is a student, as before. */
export function readPeek(value: string | null | undefined): { kind: 'student' | 'essay' | 'story'; id: string } | undefined {
  if (!value) return undefined
  const [kind, id] = value.includes(':') ? [value.slice(0, value.indexOf(':')), value.slice(value.indexOf(':') + 1)] : ['student', value]
  if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return undefined
  return kind === 'student' || kind === 'essay' || kind === 'story' ? { kind, id } : undefined
}
export const peekValue = (kind: 'essay' | 'story', id: string): string => `${kind}:${id}`

/** `?compare=<fromVersionId>..<toVersionId>`. */
export function readCompare(value: string | null | undefined): { from: string; to: string } | undefined {
  const m = /^([A-Za-z0-9-]{1,80})\.\.([A-Za-z0-9-]{1,80})$/.exec(value ?? '')
  return m ? { from: m[1], to: m[2] } : undefined
}
export const compareValue = (from: string, to: string): string => `${from}..${to}`

/** Carried in router state by a link from one document to another: "Back to Personal statement". */
export interface CameFrom {
  label: string
  to: string
}

// ── The stage, in one place ──────────────────────────────────────────────────
// PR 81's status values, mapped. No status column is added: Not started and
// Planning are worked out from whether there is text and a plan page.
//
//   no text, no plan page                    → Not started
//   no text, a plan page with content        → Planning
//   final, submitted                         → Final
//   revising, waiting_on_student             → Revising
//   not_started, drafting, needs_feedback    → Drafting   (there is text)

export function essayStage(essay: { status?: string | null; hasText: boolean; hasPlan: boolean }): EssayStage {
  if (essay.status === 'final' || essay.status === 'submitted') return 'final'
  if (!essay.hasText) return essay.hasPlan ? 'planning' : 'not_started'
  return essay.status === 'revising' || essay.status === 'waiting_on_student' ? 'revising' : 'drafting'
}

/** Whose turn the status says it is, when it says. */
export const turnOf = (status: string | null | undefined): 'student' | 'counselor' | undefined => (status === 'waiting_on_student' ? 'student' : status === 'needs_feedback' ? 'counselor' : undefined)

// ── What is in the doc, and what is only held here ───────────────────────────

/**
 * The document as the Google Doc holds it: held marks taken off. A held
 * insertion is not in the doc, so its run goes; a held deletion's words are
 * still in the doc, so the run stays as plain text; a held comment's anchor
 * goes and its words stay. Adjacent runs that end up
 * alike are joined. The difference (Worker A) and the merge (Worker B) both
 * compare this, never the held marks.
 */
export function withoutHeld(doc: EssayDoc): EssayDoc {
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      if (b.type !== 'paragraph') return b
      const runs: Run[] = []
      for (const r of b.runs) {
        if (r.suggestion?.held && r.suggestion.kind === 'insert') continue
        const { suggestion, comments, ...rest } = r
        // A held comment's anchor is Platinum's own too: only the doc's comments stay.
        const inDoc = comments?.filter((id) => !id.startsWith(HELD_COMMENT))
        const next: Run = { ...rest, ...(inDoc?.length ? { comments: inDoc } : {}), ...(suggestion && !suggestion.held ? { suggestion } : {}) }
        const last = runs.at(-1)
        if (last && sameMarks(last, next)) runs[runs.length - 1] = { ...last, text: last.text + next.text }
        else if (next.text) runs.push(next)
      }
      return { ...b, runs }
    }),
  }
}

/** Two runs that differ only in their text. */
export function sameMarks(a: Run, b: Run): boolean {
  const key = (r: Run) => JSON.stringify([r.bold ?? false, r.italic ?? false, r.underline ?? false, r.strike ?? false, r.highlight ?? '', r.link ?? '', r.font ?? '', r.size ?? 0, [...(r.comments ?? [])].sort(), r.suggestion ? [r.suggestion.id, r.suggestion.kind, r.suggestion.held ?? false] : null, r.note ?? ''])
  return key(a) === key(b)
}

// ── One essay's facts, for the lists ─────────────────────────────────────────
// What the student's Essays tab, the queue and the Plan tab are worked out
// from (src/lib/essayProgress.ts, essayQueue.ts, essayPattern.ts). The server
// gathers these; the pure functions only read them.

export interface EssayVersionFact {
  id: string
  /** ISO date and time. */
  createdAt: string
  authorKind: 'counselor' | 'student' | 'other'
  /** In the essay's unit of count (words, or characters when the limit is in characters). */
  count: number
  /** Words added and cut against the version before. */
  added: number
  cut: number
  name?: string
}

export interface EssayFacts {
  id: string
  studentId: string
  /** The student's first name: "Waiting on Maya". */
  studentFirstName: string
  studentName: string
  name: string
  prompt?: string
  promptKind?: PromptKind
  collegeId?: string
  /** The college's name, or "Common App" and the like from the essay's target. */
  forName?: string
  status?: string
  limit: EssayLimit
  /** YYYY-MM-DD: the essay's own deadline, else its college's. */
  deadline?: string
  /** Words (or characters) in the current clean text. */
  count: number
  hasPlan: boolean
  /** Absent: no built plan. */
  plan?: { done: number; total: number }
  step?: NextStep
  /** Oldest first. */
  versions: EssayVersionFact[]
  /** When the plan page was last saved, for "Notes added Dec 2". */
  planSavedAt?: string
  /** The essay this one was started from. */
  startedFrom?: { id: string; name: string }
  /** When this counselor last opened it, and the version they saw. */
  seenAt?: string
  seenVersionId?: string
  /** A student's chat message with no reply after it. */
  question?: { body: string; at: string }
  /** A review the student finished that the counselor has not opened the essay since. */
  reviewFinished?: { at: string; handled: number; total: number }
  /** A step the student marked finished that the counselor has not opened the essay since. */
  stepFinishedAt?: string
  shared: boolean
}

/**
 * The part of an essay's facts only the server knows (server/essays/facts.ts).
 * The browser adds what the store holds: the names, the college, the status,
 * the limit's number, whether it is shared (src/lib/essayFacts.ts).
 */
export type EssayServerFacts = Pick<EssayFacts, 'id' | 'promptKind' | 'count' | 'hasPlan' | 'plan' | 'step' | 'versions' | 'planSavedAt' | 'startedFrom' | 'seenAt' | 'seenVersionId' | 'question' | 'reviewFinished' | 'stepFinishedAt'> & {
  limitUnit: 'words' | 'characters'
  /** YYYY-MM-DD: the essay's own deadline, when it has one. */
  deadline?: string
}

/** Why an essay needs the counselor: the accent dot's tooltip. */
export type NeedsYou = 'new_draft' | 'question' | 'review_finished' | 'step_finished'
export const NEEDS_YOU_LABEL: Record<NeedsYou, string> = { new_draft: 'New draft', question: 'Question in chat', review_finished: 'Review finished', step_finished: 'Step finished' }

// ── Where an essay is kept ───────────────────────────────────────────────────
// The editor is the same wherever the essay is kept; this is what the page is
// told about the place (server/essays/doc.ts answers it).

export type NotDocWhy = 'off' | 'setup' | 'connect'

/** Why an essay is not a Google Doc, in the words the essay's page uses. */
export const NOT_DOC_LINE: Record<NotDocWhy, string> = {
  off: 'Google Docs are switched off for this Platinum, so this essay is kept in Platinum.',
  setup: 'Google Docs are not set up for this Platinum yet, so this essay is kept in Platinum.',
  connect: 'Your Google Drive is not connected, so this essay is kept in Platinum. Connect Google in Settings, then choose More, Move to Google Doc.',
}

export type Kept =
  /**
   * In Platinum, as dated versions. `canMove`: the switch is on and the caller's Google is connected.
   * `whyNot`, when it cannot move: `off` the firm's Platinum has Google Docs switched off, `setup` the
   * database is not ready for them yet, `connect` the caller's own Google Drive is not connected.
   */
  | { where: 'platinum'; canMove: boolean; whyNot?: NotDocWhy }
  /** A Google Doc the caller's own connection writes. */
  | { where: 'google'; url: string; write: true; /** The address the doc was last shared with through Platinum. */ sharedWith?: string }
  /** A Google Doc the caller's connection cannot write: read from Platinum's last copy. */
  | { where: 'google'; url: string; write: false; /** `gone`: Google answers that the doc is not there or not this person's to open (trashed, or its sharing changed). */ why: 'not_yours' | 'reconnect' | 'off' | 'gone' }

export interface EssayDocAnswer {
  kept: Kept
  /** Absent when the caller's known version is still the doc's: nothing to show again. */
  doc?: EssayDoc
  threads?: DocThread[]
  /** Drive's counter, to send back with the next watch. */
  version?: string
  /** Who Google says changed the doc last, when it was not the caller. */
  changedBy?: string
  /** The essay row after a copy was kept, so the page's other saves know the row moved. */
  row?: { currentVersionId: string; updatedAt: string }
}
