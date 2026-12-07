// The essay model calls, as the browser and the server both read them: what
// the browser sends to /api/ai for the plan page's assistant features, what the model
// is held to in every essay call, and what comes back.
//
// GUARDRAIL: the model's output schemas have short notes and questions to the
// counselor, the plan's summary, goal and short points, and yes-or-no marks. None has a field for
// replacement, rewritten, continued or sample text, so there is nowhere to put
// one. Every field is checked against the student's essays (essayEcho in
// shared/essayGuard.ts) and against the word caps below before it is shown or
// saved. Do not add a field.
//
// The essay text itself never travels from the browser: the server reads the
// versions with the counselor's own client (row level security), by id.

import { z } from 'zod'

const text = (max = 400) => z.string().max(max)
const id = z.string().regex(/^[0-9a-f-]{36}$/i)

/** Word caps on what the model says. Chinese counts two characters as one word (guardWords). */
export const ESSAY_AI_CAPS = { planNote: 30 } as const
/** At most this many of each. */
export const ESSAY_AI_COUNTS = { planIdeas: 5, planMissing: 3, planThreads: 4 } as const

/** Said when the model's answer repeats the essay, twice. */
export const ESSAY_ECHO_MESSAGE = 'The AI couldn’t give feedback without rewriting. Try again.'

export const ANGLE_SOURCE_KINDS = ['activity', 'note', 'recap'] as const
export type AngleSourceKind = (typeof ANGLE_SOURCE_KINDS)[number]

const AngleSource = z.object({
  /** A handle for this request only ("s1"). */
  id: text(8),
  kind: z.enum(ANGLE_SOURCE_KINDS),
  /** What the chip says: "Robotics team captain", "Golf tournament", "Kickoff, Nov 3". */
  label: text(120),
  /** The material: an activity's detail, a thing to remember, an approved recap. */
  text: text(800),
})
export type AngleSource = z.infer<typeof AngleSource>

// ── Inputs ──────────────────────────────────────────────────────────────────

export const ESSAY_AI_INPUTS = {
  /** The plan page's `Ideas from her notes and profile`: short notes from the student's record and kept stories. The server reads the stories itself. */
  planIdeas: z.object({ documentId: id, studentFirstName: text(40), sources: z.array(AngleSource).max(40) }),
  /** The plan page's `What is missing?`: what the page (as the counselor has it now, saved or not) and the draft do not cover yet. */
  planMissing: z.object({ documentId: id, page: z.string().max(12_000) }),
  /** The plan page's `Dig deeper`: one question to ask the student about one line. `line` is the selected words widened to their whole paragraph, as clean text. */
  planDig: z.object({ documentId: id, page: z.string().max(12_000), line: z.string().min(1).max(600) }),
  /** `Threads in this page`: the page's paragraphs by block id, notes left out. */
  planThreads: z.object({ documentId: id, lines: z.array(z.object({ id: z.string().min(1).max(80), text: z.string().min(1).max(600) })).max(80) }),
} as const

export type EssayAiFeature = keyof typeof ESSAY_AI_INPUTS
export const ESSAY_AI_FEATURES = Object.keys(ESSAY_AI_INPUTS) as EssayAiFeature[]
export const isEssayAiFeature = (name: unknown): name is EssayAiFeature => typeof name === 'string' && Object.hasOwn(ESSAY_AI_INPUTS, name)
export type EssayAiInput<F extends EssayAiFeature> = z.infer<(typeof ESSAY_AI_INPUTS)[F]>

// ── What the model returns ──────────────────────────────────────────────────
// Structured outputs need every field present and allow no length rules here;
// the caps are checked in code (server/essays/ai.ts).

export const ESSAY_MODEL_OUTPUTS = {
  planIdeas: z.object({
    notes: z.array(
      z.object({
        /** At most 30 words: something from the record this essay could draw on. Never a sentence for the essay. */
        note: z.string(),
        /** Ids of the materials it draws on, exactly as given. */
        sourceIds: z.array(z.string()),
      }),
    ),
  }),
  planMissing: z.object({
    /** One to three notes, each at most 30 words: something the prompt asks for that neither the page nor the draft covers. */
    notes: z.array(z.string()),
    /** Only when the page's main direction is a widely used topic: names it plainly and ends with one question. At most 30 words. Else null. */
    common: z.string().nullable(),
  }),
  /** `Dig deeper`: one question, at most 30 words, for the counselor to ask the student. Never an answer, never wording. */
  planDig: z.object({ question: z.string() }),
  /** `Threads in this page`: what lines of the page have in common. A name is six words or fewer, like a heading; the ids exactly as given. */
  planThreads: z.object({ threads: z.array(z.object({ name: z.string(), lineIds: z.array(z.string()) })) }),
  /**
   * The build of the Plan tab from a saved plan page (server/essays/build.ts).
   * `buildOutput` of shared/essayWorkspace.ts with every field present (a
   * point's `point` and `covered` are its `text` and `inDraft` there). Nothing here is believed: applyBuild (shared/essayBuild.ts)
   * drops a point that is not on the page and any field that repeats an essay.
   */
  planBuild: z.object({
    /** Two sentences at most: what the essay sets out to do and what is still open. */
    summary: z.string(),
    /** One sentence. */
    goal: z.string(),
    points: z.array(
      z.object({
        /** Eight words or fewer. A thing the essay should cover, never a sentence of the essay. */
        point: z.string(),
        state: z.enum(['tracked', 'set_aside']),
        /** The words of the plan page this point came from, copied exactly. */
        source: z.string(),
        /** A story's id, exactly as given, when the page names that story. */
        storyId: z.string().nullable(),
        /** For a tracked point: does the essay as it stands cover it. */
        covered: z.boolean().nullable(),
      }),
    ),
    /** Only when the page states a next step. */
    step: z.object({ what: z.string(), whose: z.enum(['student', 'counselor']), due: z.string().nullable(), source: z.string() }).nullable(),
  }),
  /** The scan: for each point, by the handle it was given under, whether the draft covers it. Yes or no, and nothing else. */
  planScan: z.object({ marks: z.array(z.object({ id: z.string(), covered: z.boolean() })) }),
  /** The assistant's check_prompt_fit: does the draft answer the prompt, and which part of the prompt it leaves out. About the prompt, never the essay's words. */
  promptFit: z.object({ fit: z.enum(['yes', 'partly', 'no']), unanswered: z.string().max(300).nullable() }),
  /** The assistant's find_story_overlap: for each other essay, by the handle it was given under, whether it tells the same story as this one. Yes or no, and nothing else. */
  storyOverlap: z.object({ pairs: z.array(z.object({ id: z.string(), same: z.boolean() })) }),
} as const
export type EssayModelFeature = keyof typeof ESSAY_MODEL_OUTPUTS
export type EssayModelOutput<F extends EssayModelFeature> = z.infer<(typeof ESSAY_MODEL_OUTPUTS)[F]>

// ── What the browser gets ───────────────────────────────────────────────────

export const ESSAY_AI_REPLIES = {
  /** Note blocks for the end of the plan page. `from` is the block's caption; `storyIds` are kept stories the note draws on. */
  planIdeas: z.object({ notes: z.array(z.object({ text: z.string(), from: z.string(), storyIds: z.array(z.string()) })) }),
  planMissing: z.object({ notes: z.array(z.object({ text: z.string(), from: z.string() })) }),
  /** Exactly one note; `from` is `A question to ask`. The browser writes the caption `Ask {first name}` itself. */
  planDig: z.object({ notes: z.array(z.object({ text: z.string(), from: z.string() })).length(1) }),
  /** At most four threads, each with two or more of the lines sent. Nothing on the page is changed: the browser tints the lines. */
  planThreads: z.object({ threads: z.array(z.object({ name: z.string(), lineIds: z.array(z.string()) })).max(4) }),
} as const
export type EssayAiReply<F extends EssayAiFeature> = z.infer<(typeof ESSAY_AI_REPLIES)[F]>

