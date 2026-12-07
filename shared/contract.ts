// The contract between the browser and the one server function (api/ai.ts).
//
// The browser sends { feature, input }. `input` carries the facts, because
// there is no database: the student's record, open tasks, deadlines, today's
// date. The server returns that feature's draft, shaped by the output schema
// below. The browser imports only the TYPES from this file, so Zod is not in
// the client bundle.
//
// Rule for every schema here: facts (what is overdue, which deadline is near)
// are computed in our code and passed IN. The model writes around them. No
// output schema has a field where the model supplies such a fact on its own.

import { z } from 'zod'

import { MAX_TEXT_CHARS } from './constants.js'
import { CONDENSED_MAX } from './transcripts.js'
import { BRIEF_FACTS, BRIEF_PLACES, BriefFact } from './dailyBrief.js'

export { MAX_REQUEST_BYTES, MAX_TEXT_CHARS } from './constants.js'

const text = (max = 400) => z.string().max(max)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// ── Facts the browser sends ─────────────────────────────────────────────────

const ParentFact = z.object({
  id: text(60),
  name: text(80),
  localName: text(20).optional(),
  /** How to address this parent in Chinese, e.g. 张先生. Computed by our code. */
  zhAddress: text(20).optional(),
  relationship: z.enum(['Mother', 'Father', 'Guardian']),
  language: z.enum(['en', 'zh-Hans', 'zh-Hant']),
  channel: z.enum(['email', 'wechat', 'line', 'text']),
})

const TaskFact = z.object({
  title: text(),
  ownerType: z.enum(['student', 'parent', 'counselor']),
  /** "Kevin", "Dad (Zhang Wei)", "Counselor". */
  owner: text(80),
  ownerParentId: text(60).optional(),
  dueDate: isoDate,
  /** Computed by our code. 0 when not late. */
  daysLate: z.number().int().min(0),
  status: z.enum(['todo', 'in_progress']),
  progressNote: text().optional(),
})

const CollegeFact = z.object({
  name: text(120),
  plan: text(12),
  deadline: isoDate,
  status: text(20),
  /** Computed by our code. Negative when the deadline has passed. */
  daysUntilDeadline: z.number().int(),
})

/**
 * A "thing to remember": a small personal detail the student mentioned, which
 * a counselor approved. Built by notesForDraft in src/lib/facts.ts.
 *
 * GUARDRAIL: only the two inputs that write TO THE STUDENT accept these
 * (weeklyText, and reminderDraft when the recipient is the student). No
 * parent-facing input has a field for them, unknown fields are dropped when a
 * request is parsed, and reminderDraft refuses them for a parent recipient.
 * Do not add this to StudentFacts, parentReport or draftFromMeeting.
 */
const NoteFact = z.object({
  /** A short handle for this request only ("n1"), which the model returns as usedNoteId. */
  id: text(8),
  text: text(300),
  /** When the event is, computed by our code: "Sat, Nov 28 (in 5 days)". Absent when the note has no date. */
  when: text(80).optional(),
  /** Computed by our code. 'coming_up' = wish them well; 'happened' = ask how it went; 'no_date' = no time attached. */
  timing: z.enum(['coming_up', 'happened', 'no_date']).optional(),
})
export type NoteFact = z.infer<typeof NoteFact>

/** Everything about one student that a feature may need. Built by src/lib/facts.ts. */
export const StudentFacts = z.object({
  today: isoDate,
  counselorFirstName: text(40),
  student: z.object({
    firstName: text(40),
    localGivenName: text(20).optional(),
    yearLabel: text(40),
    gradYear: z.number().int(),
    gpa: z.number(),
    sat: z.number().optional(),
    act: z.number().optional(),
    toefl: z.number().optional(),
    majors: z.array(text(80)).max(10),
    interests: z.array(text(80)).max(20),
    activities: z.array(z.object({ name: text(120), role: text(120), detail: text().optional() })).max(30),
  }),
  parents: z.array(ParentFact).max(4),
  openTasks: z.array(TaskFact).max(60),
  recentlyDone: z.array(z.object({ title: text(), completedOn: isoDate })).max(30),
  colleges: z.array(CollegeFact).max(40),
  nextMeeting: z.object({ title: text(), date: isoDate }).optional(),
  lastMeeting: z.object({ title: text(), date: isoDate }).optional(),
})
export type StudentFacts = z.infer<typeof StudentFacts>

// ── Inputs, one per feature ─────────────────────────────────────────────────

export const INPUTS = {
  draftFromMeeting: z.object({
    facts: StudentFacts,
    meeting: z.object({ title: text(), date: isoDate }),
    /** The counselor's notes or a transcript of the meeting. */
    source: z.string().min(20).max(MAX_TEXT_CHARS),
  }),
  readNotes: z.object({
    facts: StudentFacts,
    notes: z.string().min(10).max(MAX_TEXT_CHARS),
  }),
  preMeetingBrief: z.object({
    facts: StudentFacts,
    meeting: z.object({ title: text(), date: isoDate }),
    /** All computed by our code and shown to the counselor beside the brief. */
    computed: z.object({
      changesSinceLastMeeting: z.array(text()).max(60),
      overdue: z.array(text()).max(60),
      deadlinesNext14Days: z.array(text()).max(60),
      waitingOnCounselor: z.array(text()).max(30),
    }),
    /** The counselor's private notes. Only this feature receives them, because only the counselor reads the brief. */
    counselorNotes: text(4000).optional(),
    lastRecap: text(4000).optional(),
  }),
  parentReport: z.object({
    facts: StudentFacts,
    parentId: text(60),
    /** Fact lines computed by our code. The report may only state these. */
    reportFacts: z.array(text()).max(40),
  }),
  essayFeedback: z.object({
    studentFirstName: text(40),
    prompt: text(2000),
    essay: z.string().min(50).max(MAX_TEXT_CHARS),
  }),
  reminderDraft: z
    .object({
      facts: StudentFacts,
      /** Who the message goes to. For a parent, the id of that parent in the facts. */
      recipient: z.object({ kind: z.enum(['student', 'parent']), parentId: text(60).optional() }),
      channel: z.enum(['email', 'wechat', 'line', 'text']),
      language: z.enum(['en', 'zh-Hans', 'zh-Hant']),
      /** 'escalation' = telling a parent that their student's own task is late. */
      purpose: z.enum(['upcoming', 'late', 'escalation']),
      /** Computed by our code. These must appear in the message unchanged. */
      task: z.object({
        title: text(),
        owner: text(80),
        /** As it should be written in English, e.g. "Nov 14". */
        dueDate: text(40),
        /** As it should be written in Chinese, e.g. "11月14日". */
        dueDateZh: text(40),
        daysLate: z.number().int().min(0),
      }),
      /** Things to remember. Only for a reminder to the student. */
      personalNotes: z.array(NoteFact).max(3).optional(),
    })
    // GUARDRAIL: a message to a parent is never given a student's personal notes.
    .refine((input) => input.recipient.kind === 'student' || !input.personalNotes?.length, { path: ['personalNotes'], message: 'Personal notes are only for messages to the student.' }),
  weeklyText: z.object({
    today: isoDate,
    studentFirstName: text(60),
    counselorFirstName: text(40),
    language: z.enum(['en', 'zh-Hans', 'zh-Hant']),
    // Everything below is computed by our code (src/lib/reminders.ts) and must
    // appear in the text unchanged. The counselor's private notes are never sent.
    /** "Tue, Nov 26 at 4:00 PM". Absent when no meeting is coming up. */
    meeting: text(60).optional(),
    // `id` is a handle for this request ("t1") that the model returns as leadTaskId. category and
    // status help it judge which task is most urgent; they are not written into the text.
    late: z.array(z.object({ id: text(8).optional(), title: text(), due: text(40), late: text(40), category: text(20).optional(), status: text(20).optional() })).max(4),
    due: z.array(z.object({ id: text(8).optional(), title: text(), due: text(40), category: text(20).optional(), status: text(20).optional() })).max(4),
    /** The student's next application deadlines, computed by our code. For judging urgency only: never written into the text. */
    deadlines: z.array(z.object({ label: text(160), due: text(40), inDays: z.number().int() })).max(3).optional(),
    /** Tasks not listed. Written as "and N more". */
    more: z.number().int().min(0),
    /** The student's own link to their tasks. */
    link: text(300).optional(),
    /** Things to remember. The text may draw on at most one. */
    personalNotes: z.array(NoteFact).max(3).optional(),
    maxChars: z.number().int().min(100).max(1000),
  }),
  // Drafting a college list. SERVER ONLY (see SERVER_ONLY_FEATURES below): the candidates come
  // from the database and the answer is checked in server/collegeListDrafts.ts, so /api/ai refuses it.
  //
  // GUARDRAIL: there is no field here for a figure. No admit rate, no test score or range, no GPA,
  // no price, no enrolment number. Bands are set by our code and passed in as a word; size is a
  // word. Unknown fields are dropped when the input is parsed. Do not add a number to a candidate.
  // Also absent on purpose: the student's name, parents, documents and "things to remember".
  collegeList: z.object({
    student: z.object({
      gradYear: z.number().int(),
      majors: z.array(text(80)).max(10),
      interests: z.array(text(80)).max(20),
      activities: z.array(z.object({ name: text(120), role: text(120), detail: text().optional() })).max(30),
    }),
    /** The three most recent meeting records a counselor approved (notesForListDraft). Never a transcript. */
    recentNotes: z.array(z.object({ date: isoDate, title: text(), text: text(1600) })).max(3),
    /** What the counselor asked for. The filters have already been applied by our code. */
    preferences: z.object({
      majors: z.array(text(80)).max(10),
      programs: z.array(text(200)).max(40),
      states: z.array(text(2)).max(60),
      regions: z.array(text(40)).max(10),
      control: z.array(z.enum(['public', 'private_nonprofit', 'private_for_profit'])).max(3),
      sizes: z.array(z.enum(['small', 'medium', 'large'])).max(3),
      /** Whether a net price ceiling was applied. The amount is not sent. */
      netPriceCeiling: z.boolean(),
    }),
    /** How many colleges to choose in each band. */
    mix: z.object({ Reach: z.number().int().min(0).max(10), Target: z.number().int().min(0).max(10), Likely: z.number().int().min(0).max(10) }),
    candidates: z
      .array(
        z.object({
          unitid: z.number().int(),
          name: text(200),
          state: text(2).optional(),
          /** Set by our code (src/lib/collegeBands.ts). The model does not decide or change it. */
          band: z.enum(['Reach', 'Target', 'Likely']),
          size: z.enum(['small', 'medium', 'large']).optional(),
          control: z.enum(['public', 'private_nonprofit', 'private_for_profit']).optional(),
          /** Titles of its programs that match the counselor's program filter. */
          programs: z.array(text(200)).max(40),
          /** The counselor wants this one on the list whatever else is chosen. */
          mustInclude: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(300),
    /** On the second ask only: what was wrong with the first answer. */
    problems: z.array(text()).max(40).optional(),
  }),
  // Things the notes say the counselor would do. Asked once, when a meeting's notes are approved.
  // Only the approved notes go: no name, no record, nothing else about the student.
  promises: z.object({
    /** The approved notes of one meeting, one line each. */
    notes: z.string().min(10).max(MAX_TEXT_CHARS),
  }),
  // Condensing a long meeting transcript into notes, one part at a time. SERVER ONLY
  // (server/transcriptDrafts/condense.ts): the transcript is read from the database there.
  transcriptCondense: z.object({
    /** 'part': one part of the timed transcript. 'merge': the parts' notes joined, made shorter. */
    mode: z.enum(['part', 'merge']),
    /** The part's timed lines, or the joined notes. */
    text: z.string().min(1).max(CONDENSED_MAX),
    /** Which part of how many (1-based); for a merge, the number of parts merged. */
    part: z.number().int().min(1).max(40),
    parts: z.number().int().min(1).max(40),
    /** About how long the notes should be, in characters. */
    targetChars: z.number().int().min(500).max(MAX_TEXT_CHARS),
  }),
  // Drafting a meeting's follow-ups from its ready transcript, by itself. SERVER ONLY
  // (server/transcriptDrafts/run.ts): the transcript and the record are read on the server.
  // The transcript's form of draftFromMeeting: the same parts, plus where in the
  // transcript each came from, no invented dates, and the recap in the student's language.
  transcriptDraft: z.object({
    facts: StudentFacts,
    meeting: z.object({ title: text(), date: isoDate }),
    /** The timed transcript ("[mm:ss] Speaker: text" lines), or notes condensed from it. */
    source: z.string().min(20).max(MAX_TEXT_CHARS),
    /** True when `source` is condensed notes rather than the transcript itself. */
    condensed: z.boolean(),
    /** False: write no recap and no parent update (a meeting more than 14 days old). */
    familyMessages: z.boolean(),
    /** The language of messages to the student. */
    studentLanguage: z.enum(['en', 'zh-Hans', 'zh-Hant']),
    /** Drafts already on the meeting that stay as they are: not to be repeated. */
    alreadyDrafted: z.array(text(300)).max(60),
  }),
  // "What was agreed" in a meeting, from its ready transcript. SERVER ONLY
  // (server/transcriptDrafts/run.ts, beside transcriptDraft): every quote is checked
  // against the transcript there, and an agreement whose quote is not in it is dropped.
  meetingAgreements: z.object({
    meeting: z.object({ title: text(), date: isoDate }),
    /** The timed transcript ("[mm:ss] Speaker: text" lines), or notes condensed from it. */
    source: z.string().min(20).max(MAX_TEXT_CHARS),
    /** True when `source` is condensed notes rather than the transcript itself. */
    condensed: z.boolean(),
  }),
  // The morning summary on Today (docs/daily-brief/PLAN.md). SERVER ONLY (server/dailyBrief/run.ts):
  // the facts are gathered from the caller's own caseload on the server, never sent by the browser.
  dailyBrief: z.object({
    today: isoDate,
    facts: z.array(BriefFact).min(1).max(BRIEF_FACTS),
    /** Facts left out past the cap. Never linked. */
    more: z.number().int().min(0),
  }),
} as const

export type Feature = keyof typeof INPUTS
export const FEATURES = Object.keys(INPUTS) as Feature[]
export type FeatureInput<F extends Feature> = z.infer<(typeof INPUTS)[F]>

// ── Outputs, one per feature ────────────────────────────────────────────────
// Structured outputs need every field present, so "optional" is spelled
// `.nullable()`, and there are no length or number constraints.

const ProposedTask = z.object({
  title: z.string(),
  /** Extra context from the notes, or null. */
  detail: z.string().nullable(),
  category: z.enum(['essay', 'application', 'testing', 'recommendation', 'financial', 'planning']),
  owner: z.enum(['student', 'parent', 'counselor']),
  /** The id of the parent from the facts when owner is "parent", otherwise null. */
  parentId: z.string().nullable(),
  /** YYYY-MM-DD. */
  dueDate: z.string(),
  /** "stated" when the notes give the date; "inferred" when the model chose one. Shown to the counselor. */
  dueDateBasis: z.enum(['stated', 'inferred']),
})
export type ProposedTask = z.infer<typeof ProposedTask>

const ParentMessage = z.object({
  parentId: z.string(),
  bodyEn: z.string(),
  /** In the parent's language, written natively. Null when the parent reads English. */
  bodyLocal: z.string().nullable(),
})

const ProfileSuggestion = z.object({
  kind: z.enum(['sat', 'act', 'toefl', 'gpa', 'add_activity', 'set_majors', 'add_interest']),
  /** Short label, e.g. "SAT score". */
  label: z.string(),
  from: z.string(),
  to: z.string(),
  /** The words from the notes that support this change. */
  evidence: z.string(),
  /** For sat, act, toefl, gpa. */
  numberValue: z.number().nullable(),
  /** For add_activity. */
  activity: z.object({ name: z.string(), role: z.string(), detail: z.string().nullable() }).nullable(),
  /** For set_majors (the full new list) and add_interest (one item). */
  listValue: z.array(z.string()).nullable(),
})
export type ProfileSuggestion = z.infer<typeof ProfileSuggestion>

export const OUTPUTS = {
  draftFromMeeting: z.object({
    /** The meeting at a glance: three short lists. */
    summary: z.object({ decided: z.array(z.string()), progress: z.array(z.string()), watch: z.array(z.string()) }),
    notes: z.array(z.string()),
    tasks: z.array(ProposedTask),
    recap: z.object({ summary: z.string(), nextSteps: z.array(z.string()) }),
    parentUpdates: z.array(ParentMessage),
    profileChanges: z.array(ProfileSuggestion),
    /** Up to three personal details the student mentioned. Reviewed by the counselor as "Things to remember". */
    personalNotes: z.array(
      z.object({
        /** One short sentence stating only what was said. */
        text: z.string(),
        /** The sentence from the notes that prompted it. */
        evidence: z.string(),
        /** YYYY-MM-DD when the notes give a date, a day, or a rough time for it, otherwise null. */
        eventDate: z.string().nullable(),
        /** True when eventDate is an estimate of a loose phrase ("next month or so"). */
        eventDateIsEstimate: z.boolean(),
      }),
    ),
  }),
  readNotes: z.object({
    summary: z.string(),
    tasks: z.array(ProposedTask),
  }),
  preMeetingBrief: z.object({
    /** Two or three sentences: where this student stands going into the meeting. */
    headline: z.string(),
    agenda: z.array(z.object({ topic: z.string(), why: z.string() })),
    /** Open questions worth asking the student. */
    questions: z.array(z.string()),
  }),
  parentReport: z.object({
    subject: z.string(),
    bodyEn: z.string(),
    bodyLocal: z.string().nullable(),
  }),
  // GUARDRAIL: this schema has observations, questions and locations. It has
  // no field for replacement text, so there is nowhere to put a rewrite. Do
  // not add one.
  essayFeedback: z.object({
    overall: z.string(),
    strengths: z.array(z.string()),
    notes: z.array(
      z.object({
        area: z.enum(['Structure', 'Clarity', 'Answers the prompt']),
        /** Where in the draft, e.g. "Paragraph 2" or "Final sentence". */
        location: z.string(),
        observation: z.string(),
        /** A question for the student to think about. */
        question: z.string(),
      }),
    ),
  }),
  reminderDraft: z.object({
    bodyEn: z.string(),
    /** In the recipient's language. Null when they read English. */
    bodyLocal: z.string().nullable(),
    /** The id of the personal note the message drew on, or null. Always null for a parent. */
    usedNoteId: z.string().nullable(),
  }),
  weeklyText: z.object({
    /** The whole text message, ready to send. */
    text: z.string(),
    /** The id of the personal note the text drew on, or null. */
    usedNoteId: z.string().nullable(),
    /**
     * The id of the task the text puts first as the most urgent, or null when fewer than two
     * tasks are listed. This is the model's judgment, and the only one in this feature: every
     * date and "days late" is still ours. The counselor is shown the choice and the reason.
     */
    leadTaskId: z.string().nullable(),
    /** One short sentence for the counselor on why that task comes first, or null. Not sent to the student. */
    leadReason: z.string().nullable(),
  }),
  // GUARDRAIL: a college is named by its unitid and explained in words. There is no field for a
  // band, a figure or a chance of admission, so there is nowhere to put one. The server drops any
  // unitid that was not a candidate and any reason that states a percentage or a four-digit number.
  collegeList: z.object({
    picks: z.array(
      z.object({
        /** One of the candidates' unitids, exactly as given. */
        unitid: z.number(),
        /** Why this college for this student: two sentences at most, no figures. */
        reason: z.string(),
      }),
    ),
    /** One short paragraph for the counselor about the list as a whole. */
    note: z.string(),
  }),
  promises: z.object({
    /** At most three, each copied word for word from the notes. The server drops any that is not. */
    promises: z.array(z.object({ quote: z.string() })),
  }),
  transcriptCondense: z.object({
    /** The notes, one line each, every line starting with its [mm:ss] time where the transcript has times. */
    notes: z.string(),
  }),
  // GRAMMAR SIZE: every nullable field ("string or null") grows the grammar the API compiles
  // from this schema. With 14 of them the API refused every call: 400 "The compiled grammar is
  // too large" (Dec 2026; scripts/repro-transcript-400.ts). So "nothing" is "" or [] here, never
  // null, and transcriptDraftFromModel() turns them back into null right after parsing.
  // test-transcript-drafts holds this schema to no more nullable fields than draftFromMeeting's.
  transcriptDraft: z.object({
    summary: z.object({ decided: z.array(z.string()), progress: z.array(z.string()), watch: z.array(z.string()) }),
    notes: z.array(z.string()),
    tasks: z.array(
      ProposedTask.extend({
        /** YYYY-MM-DD only when a date or a day was said; "" when none was. */
        dueDate: z.string(),
        /** The words in the transcript that set this task, quoted as said. */
        evidence: z.string(),
        /** The [mm:ss] time it was said, or "". */
        at: z.string(),
      }),
    ),
    recap: z.object({
      /** In the student's language. */
      summary: z.string(),
      nextSteps: z.array(z.string()),
      /** The same in English when the student's language is not English, else "". */
      summaryEn: z.string(),
      /** The same in English when the student's language is not English, else []. */
      nextStepsEn: z.array(z.string()),
    }),
    parentUpdates: z.array(ParentMessage),
    profileChanges: z.array(ProfileSuggestion.extend({ at: z.string() })),
    personalNotes: z.array(
      z.object({
        text: z.string(),
        evidence: z.string(),
        eventDate: z.string().nullable(),
        eventDateIsEstimate: z.boolean(),
        at: z.string(),
      }),
    ),
  }),
  meetingAgreements: z.object({
    agreements: z.array(
      z.object({
        /** Who is to do it, or who it binds. */
        who: z.enum(['student', 'parent', 'counselor', 'other']),
        /** Their name as said in the transcript, or null. */
        name: z.string().nullable(),
        /** What was agreed, one short sentence. */
        what: z.string(),
        /** YYYY-MM-DD only when a date or a day was said; null when none was. */
        due: z.string().nullable(),
        /** True when it was settled; false when it was raised and left open. */
        decided: z.boolean(),
        /** The words that said it, copied exactly from the transcript. Our code drops an agreement whose quote is not there. */
        quote: z.string(),
        /** The [mm:ss] time of that line, or null. */
        at: z.string().nullable(),
      }),
    ),
  }),
  // GRAMMAR SIZE (see transcriptDraft above): no nullable field at all, three properties, one
  // enum. "About no single fact" is ref "". Our code keeps at most five lines, drops a line whose
  // ref is not a fact it was given, and makes every link itself (server/dailyBrief/shape.ts).
  // scripts/test-daily-brief.ts holds this schema to that size.
  dailyBrief: z.object({
    lines: z.array(
      z.object({
        /** One sentence of the morning paragraph, in the counselor's own voice (the schema is unchanged: a line is a sentence). */
        text: z.string(),
        /** The id of the fact the line is about, exactly as given, or "". */
        ref: z.string(),
        /** Where the counselor would act on it. */
        to: z.enum(BRIEF_PLACES),
      }),
    ),
  }),
} as const

export type FeatureOutput<F extends Feature> = z.infer<(typeof OUTPUTS)[F]>

type ModelTranscriptDraft = FeatureOutput<'transcriptDraft'>
type Unsaid<T> = Omit<T, 'at'> & { at: string | null }

/** A transcript draft as everything after the model call reads it: null where nothing was said. */
export type TranscriptDraft = Omit<ModelTranscriptDraft, 'tasks' | 'recap' | 'profileChanges' | 'personalNotes'> & {
  tasks: (Omit<Unsaid<ModelTranscriptDraft['tasks'][number]>, 'dueDate'> & { dueDate: string | null })[]
  recap: Omit<ModelTranscriptDraft['recap'], 'summaryEn' | 'nextStepsEn'> & { summaryEn: string | null; nextStepsEn: string[] | null }
  profileChanges: Unsaid<ModelTranscriptDraft['profileChanges'][number]>[]
  personalNotes: Unsaid<ModelTranscriptDraft['personalNotes'][number]>[]
}

const orNull = (text: string): string | null => (text.trim() ? text : null)

/** The model's "" and [] (see GRAMMAR SIZE above) back to null, right after parsing, so nothing downstream changes. */
export function transcriptDraftFromModel(draft: ModelTranscriptDraft): TranscriptDraft {
  return {
    ...draft,
    tasks: draft.tasks.map((t) => ({ ...t, dueDate: orNull(t.dueDate), at: orNull(t.at) })),
    recap: { ...draft.recap, summaryEn: orNull(draft.recap.summaryEn), nextStepsEn: draft.recap.nextStepsEn.length ? draft.recap.nextStepsEn : null },
    profileChanges: draft.profileChanges.map((p) => ({ ...p, at: orNull(p.at) })),
    personalNotes: draft.personalNotes.map((n) => ({ ...n, at: orNull(n.at) })),
  }
}

// ── Response envelope ───────────────────────────────────────────────────────

/** Said on every screen that calls AI when the firm's daily allowance is used up (server/aiBudget.ts). */
export const AI_BUDGET_MESSAGE = 'The firm has used today’s AI allowance. Drafts and suggestions start again tomorrow; everything else works as usual.'

export type AiErrorCode =
  | 'no_key' // ANTHROPIC_API_KEY is not set on the server
  | 'not_configured' // the server has no Supabase settings, so it cannot check who is asking
  | 'unauthorized' // no valid session
  | 'no_firm' // signed in, but not a member of any firm
  | 'rate_limited'
  | 'too_large'
  | 'bad_request'
  | 'refusal' // the model declined
  | 'max_tokens' // the draft was cut off
  | 'upstream' // the Claude API returned an error
  | 'server'

export type AiResponse<F extends Feature> =
  | { ok: true; feature: F; draft: FeatureOutput<F>; model: string }
  | { ok: false; code: AiErrorCode; message: string }

/** GET /api/ai. Lets the browser show whether real drafts are available. */
export interface AiStatus {
  ok: true
  hasKey: boolean
  /** The server can verify sign-ins. */
  hasAuth: boolean
  model: string
}

// ── Sorting a stored file into a folder ─────────────────────────────────────
// Not one of the /api/ai features: the file is read from storage on the server
// (server/documentSorting.ts), so the browser never sends it.

/**
 * What the model returns for one file. `typeId` and `alternatives` can only be
 * the firm's own folder ids. There is no field for a student: the model reports
 * the name printed on the document and our code matches it to the roster.
 */
export const fileClassification = (typeIds: [string, ...string[]]) =>
  z.object({
    typeId: z.enum(typeIds),
    /** A short title, e.g. "SAT score report, Aug 2026". */
    title: z.string(),
    /** The school year printed on the document, e.g. "2025-26", or null. */
    schoolYear: z.string().nullable(),
    /** The student's name as printed on the document, or null. */
    studentName: z.string().nullable(),
    /** One line on why it belongs in that folder. */
    reason: z.string(),
    /** Up to two other folders it could be. */
    alternatives: z.array(z.enum(typeIds)),
    /** False when the folder is a guess. */
    sure: z.boolean(),
  })

export type FileClassification = z.infer<ReturnType<typeof fileClassification>>

// ── Features the browser may not ask for ────────────────────────────────────

/**
 * Features that only the server runs. /api/ai refuses them: their input is
 * built from the database on the server, and their output is checked there.
 */
export const SERVER_ONLY_FEATURES: readonly Feature[] = ['collegeList', 'transcriptCondense', 'transcriptDraft', 'meetingAgreements', 'dailyBrief']
