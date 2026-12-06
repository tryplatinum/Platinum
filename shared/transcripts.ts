// Meeting transcripts, as the browser and the server both read them: the row
// (migration 20261215000021_meeting_transcripts.sql), the one standard shape
// every source becomes, and the recording consent on a student.
//
// Nothing here records, uploads or transcribes. Audio never appears here: a
// transcript is text and timed segments only.

import { z } from 'zod'

/** The longest transcript text the database keeps. */
export const TRANSCRIPT_BODY_MAX = 400_000
/** Most parts of at most 10 minutes one transcript is made of (about 4 hours at most in all). */
export const TRANSCRIPT_PARTS_MAX = 100
export const TRANSCRIPT_SECONDS_MAX = 4 * 60 * 60
/** The private bucket audio and transcript files wait in until a transcript is saved. */
export const RECORDINGS_BUCKET = 'recordings'
/** One object in that bucket, at most. */
export const RECORDING_OBJECT_BYTES = 25 * 1024 * 1024
/** What a firm's waiting audio may total before the server refuses another upload. */
export const FIRM_RECORDINGS_BYTES = 500 * 1024 * 1024

export const TRANSCRIPT_SOURCES = ['recorder', 'upload_audio', 'upload_text', 'zoom_cloud', 'meet_drive', 'paste'] as const
export const TRANSCRIPT_STATUSES = ['recording', 'uploading', 'transcribing', 'ready', 'failed', 'cancelled', 'replaced'] as const
export const TRANSCRIPT_CAPTURES = ['mic', 'mic_and_tab'] as const
export const TRANSCRIPT_ERRORS = ['groq_failed', 'too_large', 'no_audio', 'consent', 'expired', 'unreadable'] as const
export const RECORDING_CONSENT_METHODS = ['written', 'verbal', 'email'] as const
/** Who agreed: a parent or a guardian (one of the student's parents rows), or the student, 18 or over. */
export const RECORDING_CONSENT_PARTIES = ['parent', 'guardian', 'student_adult'] as const

export type TranscriptSource = (typeof TRANSCRIPT_SOURCES)[number]
export type TranscriptStatus = (typeof TRANSCRIPT_STATUSES)[number]
export type TranscriptCapture = (typeof TRANSCRIPT_CAPTURES)[number]
export type RecordingConsentMethod = (typeof RECORDING_CONSENT_METHODS)[number]
export type RecordingConsentParty = (typeof RECORDING_CONSENT_PARTIES)[number]

const stamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)))

/** One stretch of speech, in seconds from the start of the meeting. */
export const transcriptSegment = z.strictObject({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  speaker: z.string().max(200).nullable(),
  text: z.string().max(TRANSCRIPT_BODY_MAX),
})
export type TranscriptSegment = z.infer<typeof transcriptSegment>

/** What every source becomes: the recorder, an uploaded file, Zoom, Meet, or pasted notes. */
export const standardTranscript = z.strictObject({
  text: z.string().max(TRANSCRIPT_BODY_MAX),
  segments: z.array(transcriptSegment),
  language: z.string().max(20).nullable(),
  seconds: z.number().int().min(0).max(TRANSCRIPT_SECONDS_MAX).nullable(),
})
export type StandardTranscript = z.infer<typeof standardTranscript>

// ── The row ─────────────────────────────────────────────────────────────────

/** Where automatic drafting stands, and "what was agreed", read with the summaries (never `condensed`). Not in TRANSCRIPT_COLUMNS, so the download works before migration 22. */
export const DRAFT_COLUMNS = 'draft_status, drafted_at, draft_error, agreements'

/** The columns a member reads. `parts` (the server's own bookkeeping) is left out. */
export const TRANSCRIPT_COLUMNS = 'id, firm_id, student_id, meeting_id, source, status, capture, language, body, segments, audio_seconds, consent_ticked, created_by, created_at, ready_at, failed_at, error_code'

export const meetingTranscriptRow = z.looseObject({
  id: z.string(),
  firm_id: z.string(),
  student_id: z.string(),
  meeting_id: z.string(),
  source: z.enum(TRANSCRIPT_SOURCES),
  status: z.enum(TRANSCRIPT_STATUSES),
  capture: z.enum(TRANSCRIPT_CAPTURES).nullable(),
  language: z.string().nullable(),
  body: z.string().max(TRANSCRIPT_BODY_MAX).nullable(),
  segments: z.array(transcriptSegment).nullable(),
  audio_seconds: z.number().int().nullable(),
  consent_ticked: z.boolean(),
  created_by: z.string().nullable(),
  created_at: stamp,
  ready_at: stamp.nullable(),
  failed_at: stamp.nullable(),
  error_code: z.enum(TRANSCRIPT_ERRORS).nullable(),
  // Automatic drafting (part 2). Absent when the summary was read without them (before migration 22).
  draft_status: z.enum(['queued', 'drafting', 'ready', 'failed', 'skipped_budget']).nullable().optional(),
  drafted_at: stamp.nullable().optional(),
  draft_error: z.string().max(40).nullable().optional(),
  // "What was agreed" (part 2, phase 5): checked when read; a list that does not read is left out.
  agreements: z.unknown().optional(),
})

export interface MeetingTranscript {
  id: string
  studentId: string
  meetingId: string
  source: TranscriptSource
  status: TranscriptStatus
  capture?: TranscriptCapture
  language?: string
  body?: string
  segments: TranscriptSegment[]
  audioSeconds?: number
  consentTicked: boolean
  createdBy?: string
  createdAt: string
  readyAt?: string
  failedAt?: string
  errorCode?: (typeof TRANSCRIPT_ERRORS)[number]
  /** Automatic drafting from this transcript: where it stands. Absent: never queued. */
  draftStatus?: 'queued' | 'drafting' | 'ready' | 'failed' | 'skipped_budget'
  /** The claim time while drafting; the finish time once ready. */
  draftedAt?: string
  /** On a failure, a short code (shared/transcriptDrafts.ts draftErrorLine). */
  draftError?: string
  /** "What was agreed", once drafting listed it. For the firm's members only. */
  agreements?: TranscriptAgreement[]
}

export function meetingTranscriptFrom(row: z.infer<typeof meetingTranscriptRow>): MeetingTranscript {
  return {
    id: row.id,
    studentId: row.student_id,
    meetingId: row.meeting_id,
    source: row.source,
    status: row.status,
    capture: row.capture ?? undefined,
    language: row.language ?? undefined,
    body: row.body ?? undefined,
    segments: row.segments ?? [],
    audioSeconds: row.audio_seconds ?? undefined,
    consentTicked: row.consent_ticked,
    createdBy: row.created_by ?? undefined,
    createdAt: row.created_at,
    readyAt: row.ready_at ?? undefined,
    failedAt: row.failed_at ?? undefined,
    errorCode: row.error_code ?? undefined,
    ...(row.draft_status ? { draftStatus: row.draft_status } : {}),
    ...(row.drafted_at ? { draftedAt: row.drafted_at } : {}),
    ...(row.draft_error ? { draftError: row.draft_error } : {}),
    ...agreementsOf(row.agreements),
  }
}

function agreementsOf(value: unknown): { agreements?: TranscriptAgreement[] } {
  if (value === null || value === undefined) return {}
  const parsed = transcriptAgreements.safeParse(value)
  return parsed.success && parsed.data.length ? { agreements: parsed.data } : {}
}

/** Rows that read as a transcript; a row that does not is left out rather than failing the rest. */
export function transcriptsFromRows(rows: readonly unknown[]): MeetingTranscript[] {
  const out: MeetingTranscript[] = []
  for (const row of rows) {
    const parsed = meetingTranscriptRow.safeParse(row)
    if (parsed.success) out.push(meetingTranscriptFrom(parsed.data))
  }
  return out
}

// ── Part 2: drafting from a transcript, and "what was agreed" ───────────────
// (migration 20261215000022_transcript_drafts.sql). Written by the server
// only; members of the firm read them. Never shown to a student or a family.

/** Where automatic drafting from a ready transcript stands. Null: never queued. */
export const DRAFT_STATUSES = ['queued', 'drafting', 'ready', 'failed', 'skipped_budget'] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]
/** The longest notes condensed from a long transcript the database keeps. */
export const CONDENSED_MAX = 40_000
/** Most "what was agreed" lines one transcript holds. */
export const AGREEMENTS_MAX = 40
export const AGREEMENT_WHO = ['student', 'parent', 'counselor', 'other'] as const
export type AgreementWho = (typeof AGREEMENT_WHO)[number]

/**
 * One line of "what was agreed", as the database checks it
 * (transcript_agreements_valid): who, what, by when, decided or still open,
 * where in the transcript, and a short quote from it. A key the row leaves out
 * reads as null.
 */
export const transcriptAgreement = z.strictObject({
  who: z.enum(AGREEMENT_WHO),
  name: z.string().max(200).nullish(),
  what: z.string().trim().min(1).max(300),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  decided: z.boolean(),
  at_seconds: z.number().int().min(0).max(TRANSCRIPT_SECONDS_MAX).nullish(),
  quote: z.string().trim().min(1).max(200),
})
export type TranscriptAgreement = z.infer<typeof transcriptAgreement>
export const transcriptAgreements = z.array(transcriptAgreement).max(AGREEMENTS_MAX)

/** What "Download my data" reads for agreements: never the transcript's text. */
export const AGREEMENT_COLUMNS = 'id, student_id, meeting_id, agreements'

export interface MeetingAgreements {
  transcriptId: string
  studentId: string
  meetingId: string
  items: TranscriptAgreement[]
}

/** Rows with a readable agreements list; a row that does not read is left out rather than failing the rest. */
export function agreementsFromRows(rows: readonly unknown[]): MeetingAgreements[] {
  const row = z.looseObject({ id: z.string(), student_id: z.string(), meeting_id: z.string(), agreements: transcriptAgreements })
  const out: MeetingAgreements[] = []
  for (const r of rows) {
    const parsed = row.safeParse(r)
    if (parsed.success && parsed.data.agreements.length) out.push({ transcriptId: parsed.data.id, studentId: parsed.data.student_id, meetingId: parsed.data.meeting_id, items: parsed.data.agreements })
  }
  return out
}

// ── Recording consent on a student ──────────────────────────────────────────

export interface RecordingConsent {
  at?: string
  /** The member who recorded it. Set by the database, never sent. */
  by?: string
  method?: RecordingConsentMethod
  /** Who agreed. Always set with consent on record. */
  party?: RecordingConsentParty
  /** The parent or guardian who agreed; empty for the student at 18 or over, or once that parent is deleted. */
  parentId?: string
  optOut: boolean
}

/** The party a parents row gives: a Guardian is 'guardian', a Mother or Father 'parent'. */
export const consentPartyOf = (relationship: string): RecordingConsentParty => (relationship === 'Guardian' ? 'guardian' : 'parent')

/** Recording arms, and audio is transcribed, only with consent on record and no opt-out. */
export const recordingAllowed = (consent: RecordingConsent | undefined): boolean => Boolean(consent && consent.at && consent.method && !consent.optOut)
