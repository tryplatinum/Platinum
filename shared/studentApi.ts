// The student platform's actions on /api/student: essays, files and the
// conversation with the firm. Shared by the browser (types) and the server
// (validation). The older page, task writes and uploads stay in shared/student.ts.
//
// No action names a firm or a student: both always come from the link or the
// sign-in. Every id a body does carry (an essay, a version, a comment, a file)
// is looked up again inside that student's own rows.
//
// There is no AI anywhere on the student's side. Nothing here asks for,
// returns or stores a model's words, and kind 'ai' comments never leave the server.

import { LINK_KINDS, STORY_BODY_MAX, STORY_TITLE_MAX, essayDoc, type EssayDoc, type LinkGroup, type Review } from './essayWorkspace.js'
import { z } from 'zod'
import { COMMENT_BODY_MAX, COMMENT_QUOTE_MAX, ESSAY_BODY_MAX, STUDENT_MESSAGE_MAX, type EssayComment, type EssayVersion } from './essays.js'

/** Text a person typed: at least one character that is not white space. */
const typed = (max: number) => z.string().max(max).refine((s) => s.trim().length > 0)

/** The actions this file adds. Each is one discriminated case; an unknown key is refused by the front door. */
export const STUDENT_PLATFORM = z.discriminatedUnion('action', [
  z.object({ action: z.literal('essays_list') }),
  z.object({ action: z.literal('essay_get'), essayId: z.uuid() }),
  /** A new version, typed over `baseVersionId` (null: the essay had none). */
  z.object({ action: z.literal('essay_save'), essayId: z.uuid(), body: z.string().max(ESSAY_BODY_MAX), baseVersionId: z.uuid().nullable() }),
  /** A comment on start..end of one version. `quote` must be what the version holds there. */
  z.object({
    action: z.literal('essay_comment'),
    essayId: z.uuid(),
    versionId: z.uuid(),
    start: z.number().int().min(0).max(ESSAY_BODY_MAX),
    end: z.number().int().min(0).max(ESSAY_BODY_MAX),
    quote: z.string().max(COMMENT_QUOTE_MAX),
    body: typed(COMMENT_BODY_MAX),
  }),
  /** A reply in the thread whose first comment is `commentId`. */
  z.object({ action: z.literal('essay_reply'), essayId: z.uuid(), commentId: z.uuid(), body: typed(COMMENT_BODY_MAX) }),
  /** The student opened this essay, at this version (null: it has none yet). For the counselor's "seen" line. */
  z.object({ action: z.literal('essay_seen'), essayId: z.uuid(), versionId: z.uuid().nullable() }),
  /** The Chat tab while it is open: how many items of this essay's chat are newer than `since`. A count only; the page reads the essay again when there are any. */
  z.object({ action: z.literal('essay_thread_since'), essayId: z.uuid(), since: z.iso.datetime({ offset: true }) }),
  z.object({ action: z.literal('files_list') }),
  z.object({ action: z.literal('file_open'), documentId: z.uuid() }),
  z.object({ action: z.literal('messages_list') }),
  z.object({ action: z.literal('message_send'), body: typed(STUDENT_MESSAGE_MAX) }),
  z.object({ action: z.literal('messages_read') }),
  /** The plan page of one shared essay. */
  z.object({ action: z.literal('plan_get'), essayId: z.uuid() }),
  /** The student saves the plan page. `base` is the page as they read it. Nothing reads it with a model until a counselor asks. */
  z.object({ action: z.literal('plan_save'), essayId: z.uuid(), page: essayDoc, base: essayDoc.optional() }),
  /** `I finished this step`: the student's own open step of a shared essay. Calls no model. */
  z.object({ action: z.literal('step_done'), essayId: z.uuid() }),
  /** The reviews sent to the student on one shared essay, with their items. */
  z.object({ action: z.literal('reviews_list'), essayId: z.uuid() }),
  /** The kept stories the student may see. */
  z.object({ action: z.literal('stories_list') }),
  z.object({ action: z.literal('story_add'), title: typed(STORY_TITLE_MAX), body: z.string().max(STORY_BODY_MAX).optional(), bodyRich: essayDoc.optional() }),
  /** A story the student wrote themselves. */
  z.object({ action: z.literal('story_edit'), storyId: z.uuid(), title: typed(STORY_TITLE_MAX).optional(), body: z.string().max(STORY_BODY_MAX).optional(), bodyRich: essayDoc.optional(), updatedAt: z.string().min(10).max(40).optional() }),
  /** What is linked to one of the student's shared essays or visible stories; nothing they may not see. */
  z.object({ action: z.literal('links'), kind: z.enum(LINK_KINDS), id: z.uuid() }),
])

export type StudentPlatformAction = z.infer<typeof STUDENT_PLATFORM>
export const STUDENT_PLATFORM_ACTIONS = ['essays_list', 'essay_get', 'essay_save', 'essay_comment', 'essay_reply', 'essay_seen', 'essay_thread_since', 'files_list', 'file_open', 'messages_list', 'message_send', 'messages_read', 'plan_get', 'plan_save', 'step_done', 'reviews_list', 'stories_list', 'story_add', 'story_edit', 'links'] as const satisfies readonly StudentPlatformAction['action'][]

/** The actions whose body carries a page of writing: these may be as large as an essay's text. */
export const STUDENT_LARGE_ACTIONS: readonly string[] = ['essay_save', 'plan_save', 'story_add', 'story_edit']

/** The body of every action except those is held to the page's older cap; a page of writing needs more room. */
export const STUDENT_BODY_MAX_BYTES = 8_000
/** 30,000 characters of text at up to three bytes each, escaped in JSON, with room for the rest of the body. */
export const STUDENT_ESSAY_BODY_MAX_BYTES = 200_000

// ── Limits ──────────────────────────────────────────────────────────────────

/** One student version of one essay at most this often. */
export const ESSAY_SAVE_GAP_SECONDS = 20
/** Student versions in a day, across every essay. */
export const ESSAY_SAVES_PER_DAY = 200
/** Student comments and replies in a day, across every essay. */
export const ESSAY_COMMENTS_PER_DAY = 100
export const MESSAGES_PER_HOUR = 20
export const MESSAGES_PER_DAY = 100
/** The most versions an essay_get answers with, newest kept. Older ones are counted, not sent. */
export const ESSAY_VERSIONS_SENT = 30
/** …and at most this many characters of their text together (the newest is always sent), so one answer stays small on a phone. */
export const ESSAY_VERSION_CHARS_SENT = 300_000
/** A student's opening of one essay is written at most this often; a sooner one is answered and not written. */
export const ESSAY_SEEN_GAP_SECONDS = 30
/** The most messages messages_list answers with, newest kept. */
export const MESSAGES_SENT = 200

// ── Answers ─────────────────────────────────────────────────────────────────

export type EssayAuthorKind = 'student' | 'counselor' | 'import'

/** One essay on the student's list. */
export interface StudentEssaySummary {
  id: string
  name: string
  /** The college or program it is for, when the counselor named one. */
  target?: string
  prompt?: string
  wordLimit?: number
  /** One of the essay statuses (src/lib/derive.ts ESSAY_STATUS). */
  status: string
  /** Of the current version; 0 when there is none. */
  wordCount: number
  /** When the current version was saved. */
  lastEditedAt?: string
  /** The newer of that and the newest comment by the counselor or the student. */
  lastActivityAt?: string
  /** An open counselor comment newer than the student's own last version. */
  newComments: boolean
}

/**
 * One essay, opened. Versions and comments use the shared shapes, with two
 * changes: `authorUser` is not a member's id but a key into `people` (so no
 * member id reaches the student), and `authorStudentId` is left out.
 */
export interface StudentEssay extends StudentEssaySummary {
  currentVersionId?: string
  versions: EssayVersion[]
  /** How many older versions were not sent (ESSAY_VERSIONS_SENT). */
  olderVersions: number
  /** Kind 'counselor' and 'student' only. */
  comments: EssayComment[]
  /** Key in authorUser → the counselor's name. */
  people: Record<string, string>
  /** When counselors last opened this essay, and at which version: "Your counselor has seen this". `viewerUser` is a key into `people`. */
  views: { viewerKind: 'counselor'; viewerUser?: string; lastSeenVersionId?: string; lastSeenAt: string }[]
  /**
   * Set when the essay is a Google Doc: the doc's own address, which the page
   * shows in a frame. The student writes there, signed in to Google as
   * themselves; Platinum saves no text for them (essay_save is refused), and
   * `versions` are the dated copies Platinum took of the doc.
   */
  doc?: { url: string }
}

/** The plan page of one shared essay, as the student reads it. A story they may not see is plain words in it, never a link. */
export interface StudentPlan {
  essayId: string
  page: EssayDoc
  savedAt?: string
  /** Who saved it last: the student, or a counselor (never which one). */
  savedByKind?: 'counselor' | 'student'
  /** What the assistant built from the page, once a counselor's side has built it. Absent until then. */
  summary?: string
  goal?: string
  builtAt?: string
  /** The points, in order. A point from a story the student may not see carries no story. Never who made or marked a line. */
  points: { id: string; text: string; storyId?: string; state: 'tracked' | 'set_aside'; inDraft: boolean }[]
  /** The essay's open step. `mine`: it is the student's to do, so they may mark it finished. */
  step?: { what: string; mine: boolean; due?: string }
}

/** A kept story the student may see. No author's id, and not where a counselor's story came from. */
export interface StudentStory {
  id: string
  title: string
  body: string
  bodyRich?: EssayDoc
  /** The student wrote it, so they may change it. */
  mine: boolean
  createdAt: string
  updatedAt?: string
}

/** A student's saves of one plan page are at least this far apart. */
export const PLAN_SAVE_GAP_SECONDS = 5
export const STORIES_PER_DAY = 30

/** Said by essay_save for an essay that is a Google Doc: its text is written in the doc. */
export const ESSAY_IN_DOC_CODE = 'essay_in_google_doc'

export interface StudentFile {
  id: string
  name: string
  /** The folder's name, or "Not filed yet". */
  folder: string
  addedOn: string
  /** The student added it (by their link or their sign-in). Otherwise a counselor shared it. */
  mine: boolean
  /** A PDF or a picture opens in the page; anything else downloads. */
  opensInPage: boolean
  /** A Google Doc, Sheet or Slides file a counselor shared: it opens in Google, here. Only its address and title are sent. */
  href?: string
  /** "Google Doc", "Google Sheet", "Google Slides". */
  what?: string
}

export interface StudentThreadMessage {
  id: string
  from: 'student' | 'counselor'
  /** The counselor who wrote it. */
  authorName?: string
  body: string
  createdAt: string
  /** For the student's own message: the firm has read it. For a counselor's: the student has. */
  seen: boolean
}

/**
 * The student's hours left, only while the firm has "Students see hours left"
 * on and the student has an active package or retainer. Minutes left (below
 * zero when over) and whether they are this month's; nothing else about money.
 */
export const STUDENT_HOURS_LEFT = z.strictObject({ leftMinutes: z.number().int(), perMonth: z.boolean() })
export type StudentHoursLeft = z.infer<typeof STUDENT_HOURS_LEFT>

/** Counts only, for the Home tab. */
export interface StudentHomeCounts {
  essaysWithNewComments: number
  unreadMessages: number
  /** The student's open tasks that still wait for a document. */
  filesRequested: number
  /** Left out unless the firm shows students their hours. */
  hoursLeft?: StudentHoursLeft
}

export type StudentPlatformReply =
  | { action: 'essays_list'; data: StudentEssaySummary[] }
  | { action: 'essay_get'; data: StudentEssay }
  | { action: 'essay_save'; data: EssayVersion }
  | { action: 'essay_comment' | 'essay_reply'; data: EssayComment }
  | { action: 'essay_seen'; data: { seenAt: string } }
  | { action: 'essay_thread_since'; data: { newer: number } }
  | { action: 'files_list'; data: StudentFile[] }
  | { action: 'file_open'; data: { url: string; download: boolean; name: string } }
  | { action: 'messages_list'; data: StudentThreadMessage[] }
  | { action: 'message_send'; data: StudentThreadMessage }
  | { action: 'messages_read'; data: { marked: number } }
  | { action: 'plan_get' | 'plan_save' | 'step_done'; data: StudentPlan }
  | { action: 'reviews_list'; data: Review[] }
  | { action: 'stories_list'; data: StudentStory[] }
  | { action: 'story_add' | 'story_edit'; data: StudentStory }
  | { action: 'links'; data: LinkGroup[] }

/** Said by essay_save when another version was saved over the one the text was typed on. `currentVersionId` names it. */
export const ESSAY_CONFLICT_CODE = 'essay_conflict'
