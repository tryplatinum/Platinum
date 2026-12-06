// What the empty assistant panel suggests. These
// are fixed sentences: nothing is asked of a model to make them, and choosing
// one only puts it in the box.
//
// Every suggestion is a question the assistant has a tool to answer. Each is
// listed with that tool, and scripts/test-assistant.ts checks that the tool
// exists and may be used in the thread the suggestion appears in, so a
// suggestion can never promise something the assistant cannot look up.

/** A suggestion, and the tool that answers it. */
export interface Suggestion {
  ask: string
  tool: string
}

const q = (ask: string, tool: string): Suggestion => ({ ask, tool })

// The general thread starts from the same three on every page: one that reads
// the Inbox, one that reads the caseload, and one that drafts. A newcomer sees
// what the assistant is for before learning what each page is for.
const GENERAL: readonly Suggestion[] = [
  q('What do I have to review?', 'list_pending_review'),
  q('Who is falling behind?', 'list_students_needing_attention'),
  q('Draft a reminder to a parent about the next task due', 'propose_message'),
]

/** What a student's page knows that changes its suggestions. */
export interface StudentPromptContext {
  /** The student has a ready meeting transcript: the transcript questions are offered. */
  transcripts?: boolean
  /** The name of the parent the transcript question asks about (the primary parent). */
  parentName?: string
}

/** For a student's own thread. `firstName` is the student the page is about. */
export const studentSuggestions = (firstName: string, context: StudentPromptContext = {}): readonly Suggestion[] => [
  q(`What's overdue for ${firstName}?`, 'list_tasks'),
  q(`Prep me for my next meeting with ${firstName}`, 'prepare_meeting_brief'),
  q(`Draft a parent update for ${firstName}`, 'propose_parent_update'),
  q(`Schedule my next meeting with ${firstName}`, 'propose_schedule_meeting'),
  // Only when there is a transcript to read: a question about one that does not exist would only be answered "nothing found".
  ...(context.transcripts
    ? [
        q(`What did we agree last time with ${firstName}?`, 'list_meeting_agreements'),
        ...(context.parentName?.trim() ? [q(`What did ${context.parentName.trim()} say about …?`, 'search_transcripts')] : []),
      ]
    : []),
]

export const GENERAL_SUGGESTIONS = GENERAL

/** The suggestions for a thread, with the tool behind each: a student's own (four, or six with a transcript), or the general three. */
export function suggestionsFor(_pathname: string, firstName?: string, context?: StudentPromptContext): readonly Suggestion[] {
  return firstName ? studentSuggestions(firstName, context) : GENERAL
}

/** Things to ask. `firstName` is the student the page is about, if it is about one. */
export const assistantPrompts = (pathname: string, firstName?: string, context?: StudentPromptContext): readonly string[] => suggestionsFor(pathname, firstName, context).map((s) => s.ask)
