// The AI tab of the essay editor, as the browser and the server both read it:
// what the browser sends to /api/ai for each essay feature, what the model is
// held to, and what comes back.
//
// GUARDRAIL: the model's output schemas have titles, reasons, observations,
// questions, a location quote and a summary of a diff. None has a field for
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
export const ESSAY_AI_CAPS = { angleTitle: 12, angleWhy: 40, observation: 40, question: 40, quote: 12, summary: 80 } as const
/** At most this many of each. */
export const ESSAY_AI_COUNTS = { angles: 5, notes: 5, sourcesPerAngle: 4 } as const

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
  /** Angles and materials for the chosen prompt, from the student's record. */
  essayAngles: z.object({
    documentId: id,
    prompt: z.string().trim().min(1).max(2000),
    studentFirstName: text(40),
    sources: z.array(AngleSource).max(40),
  }),
  /** Margin notes on one version, saved as comments of kind 'ai'. */
  essayGuide: z.object({ documentId: id, versionId: id }),
  /** What changed between two versions: the diff is ours, the model words it. */
  essayChanges: z.object({ documentId: id, fromVersionId: id, toVersionId: id }),
  /** Removes one AI comment: its counselor or an owner. No model call. */
  essayDismiss: z.object({ commentId: id }),
} as const

export type EssayAiFeature = keyof typeof ESSAY_AI_INPUTS
export const ESSAY_AI_FEATURES = Object.keys(ESSAY_AI_INPUTS) as EssayAiFeature[]
export const isEssayAiFeature = (name: unknown): name is EssayAiFeature => typeof name === 'string' && Object.hasOwn(ESSAY_AI_INPUTS, name)
export type EssayAiInput<F extends EssayAiFeature> = z.infer<(typeof ESSAY_AI_INPUTS)[F]>

// ── What the model returns ──────────────────────────────────────────────────
// Structured outputs need every field present and allow no length rules here;
// the caps are checked in code (server/essays/ai.ts).

export const ESSAY_MODEL_OUTPUTS = {
  essayAngles: z.object({
    angles: z.array(
      z.object({
        /** At most 12 words. A topic, never a sentence of the essay. */
        title: z.string(),
        /** At most 40 words: why this fits the prompt and this student. */
        why: z.string(),
        /** Ids of the sources it draws on, exactly as given. */
        sourceIds: z.array(z.string()),
      }),
    ),
  }),
  essayGuide: z.object({
    notes: z.array(
      z.object({
        area: z.enum(['Structure', 'Clarity', 'Answers the prompt']),
        /** At most 12 words copied exactly from the draft: where the note is. */
        quote: z.string(),
        /** At most 40 words: what is on the page there. */
        observation: z.string(),
        /** At most 40 words: a question for the student. */
        question: z.string(),
      }),
    ),
  }),
  essayChanges: z.object({
    /** At most 80 words: what was added, cut or moved. Facts only. */
    summary: z.string(),
  }),
} as const
export type EssayModelFeature = keyof typeof ESSAY_MODEL_OUTPUTS
export type EssayModelOutput<F extends EssayModelFeature> = z.infer<(typeof ESSAY_MODEL_OUTPUTS)[F]>

// ── What the browser gets ───────────────────────────────────────────────────

const CommentOut = z.object({
  id: z.string(),
  firm_id: z.string(),
  student_id: z.string(),
  document_id: z.string(),
  version_id: z.string(),
  start_offset: z.number(),
  end_offset: z.number(),
  quote: z.string(),
  body: z.string(),
  kind: z.literal('ai'),
  author_user: z.string().nullable(),
  author_student_id: z.null(),
  resolved_at: z.null(),
  created_at: z.string(),
})

export const ESSAY_AI_REPLIES = {
  essayAngles: z.object({
    angles: z.array(z.object({ title: z.string(), why: z.string(), sources: z.array(z.object({ id: z.string(), kind: z.enum(ANGLE_SOURCE_KINDS), label: z.string() })) })),
  }),
  essayGuide: z.object({ comments: z.array(CommentOut), dropped: z.number().int() }),
  essayChanges: z.object({ summary: z.string(), added: z.number().int(), removed: z.number().int(), moved: z.number().int() }),
  essayDismiss: z.object({ deleted: z.boolean() }),
} as const
export type EssayAiReply<F extends EssayAiFeature> = z.infer<(typeof ESSAY_AI_REPLIES)[F]>

/** The body of an AI comment: the observation, then the question. */
export const aiCommentBody = (observation: string, question: string): string => `${observation.trim()}\n\nQuestion: ${question.trim()}`
