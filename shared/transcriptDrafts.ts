// Automatic drafting from a ready transcript, as the browser and the server
// both read it (transcripts part 2, phase 4): the three server-run features
// on POST /api/ai, what each takes, and what each answers. The drafting
// itself is server/transcriptDrafts/run.ts.
//
// The answer names the transcript and the meeting and says where drafting
// stands; it never carries transcript text or a draft. The drafts themselves
// are on the meeting (meetings.ai and meetings.recap), read as usual.

import { z } from 'zod'

const id = z.string().regex(/^[0-9a-f-]{36}$/i)

export const TRANSCRIPT_DRAFT_INPUTS = {
  /** Claims and runs one drafting job of the caller's firm: this transcript's, else the oldest. */
  transcriptDraftRun: z.object({ transcriptId: id.optional() }),
  /**
   * Failed, or skipped for the allowance: queued again (then run). With
   * `force` ("Draft again from the transcript", a meeting drafted from notes):
   * run now, adding the transcript's drafts beside the counselor's own.
   */
  transcriptDraftRetry: z.object({ transcriptId: id, force: z.literal(true).optional() }),
  /** "Draft messages too": the recap and parent updates a run left out. */
  transcriptDraftFamily: z.object({ meetingId: id }),
} as const

export type TranscriptDraftFeature = keyof typeof TRANSCRIPT_DRAFT_INPUTS
export const TRANSCRIPT_DRAFT_FEATURES = Object.keys(TRANSCRIPT_DRAFT_INPUTS) as TranscriptDraftFeature[]
export const isTranscriptDraftFeature = (feature: string): feature is TranscriptDraftFeature => (TRANSCRIPT_DRAFT_FEATURES as string[]).includes(feature)

/** Where a meeting_transcripts row's drafting stands (its draft_status). */
export type DraftStatus = 'queued' | 'drafting' | 'ready' | 'failed' | 'skipped_budget'

export interface DraftAnswer {
  /** 'idle': nothing was waiting. */
  state: DraftStatus | 'idle'
  transcriptId?: string
  meetingId?: string
  /** On 'ready': true when drafts were written (false: the counselor's own drafts were left as they are). */
  drafted?: boolean
  /** On 'failed': a short code (draft_error). */
  error?: string
}

/** What a failure code says to a counselor. Never model text. */
export const DRAFT_ERROR_LINE: Record<string, string> = {
  meeting_gone: 'The meeting is no longer there.',
  student_gone: 'The student is no longer there.',
  future: 'The meeting has not happened yet.',
  meeting_changed: 'The meeting kept changing while the drafts were written.',
  refused: 'The assistant declined to draft from this transcript.',
  unreadable_answer: 'The assistant’s answer could not be read.',
  timeout: 'The assistant could not be reached.',
  model_busy: 'The assistant is busy.',
}
export const draftErrorLine = (code: string | undefined): string => (code && DRAFT_ERROR_LINE[code]) || 'Something went wrong while drafting.'
