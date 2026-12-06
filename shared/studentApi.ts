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
  z.object({ action: z.literal('files_list') }),
  z.object({ action: z.literal('file_open'), documentId: z.uuid() }),
  z.object({ action: z.literal('messages_list') }),
  z.object({ action: z.literal('message_send'), body: typed(STUDENT_MESSAGE_MAX) }),
  z.object({ action: z.literal('messages_read') }),
])

export type StudentPlatformAction = z.infer<typeof STUDENT_PLATFORM>
export const STUDENT_PLATFORM_ACTIONS = ['essays_list', 'essay_get', 'essay_save', 'essay_comment', 'essay_reply', 'essay_seen', 'files_list', 'file_open', 'messages_list', 'message_send', 'messages_read'] as const satisfies readonly StudentPlatformAction['action'][]

/** The body of every action except essay_save is held to the page's older cap; an essay's text needs more room. */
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
}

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
  | { action: 'files_list'; data: StudentFile[] }
  | { action: 'file_open'; data: { url: string; download: boolean; name: string } }
  | { action: 'messages_list'; data: StudentThreadMessage[] }
  | { action: 'message_send'; data: StudentThreadMessage }
  | { action: 'messages_read'; data: { marked: number } }

/** Said by essay_save when another version was saved over the one the text was typed on. `currentVersionId` names it. */
export const ESSAY_CONFLICT_CODE = 'essay_conflict'
