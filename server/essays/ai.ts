// The plan page's assistant features, reached through /api/ai (api/ai.ts)
// inside the firm's daily AI allowance, and the guarded ask every essay model
// call goes through (the build and the scan in build.ts, the assistant's
// checks in server/agent/essayMode.ts):
//
//   planIdeas      short notes from the student's record and kept stories.
//   planMissing    what the plan page and the draft do not cover yet, and a
//                  `Common topic` note when the page's direction is a widely used topic.
//   planDig        `Dig deeper`: one question to ask the student about one line.
//   planThreads    `Threads in this page`: what lines of the page have in common.
//
// Every model answer is checked before anything is shown or saved: the word
// caps, and the guard (essayEcho) against all the student's essays. On a
// failure the model is asked once more; a second failure is refused with
// ESSAY_ECHO_MESSAGE. Nothing of the essay, the prompt or the answer is logged.
//
// Reads use the counselor's own client (row level security).

import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import { AiError, runStructured } from '../claude.js'
import { spendAi } from '../aiBudget.js'
import { serviceClient } from '../supabase.js'
import { log } from '../log.js'
import type { Database } from '../../src/lib/database.types.js'
import {
  ESSAY_AI_CAPS,
  ESSAY_AI_COUNTS,
  ESSAY_AI_INPUTS,
  ESSAY_ECHO_MESSAGE,
  ESSAY_MODEL_OUTPUTS,
  type EssayAiFeature,
  type EssayAiInput,
  type EssayAiReply,
  type EssayModelFeature,
  type EssayModelOutput,
} from '../../shared/essayAi.js'
import { essayEcho, guardWords } from '../../shared/essayGuard.js'
import { PLAN_DIG_SYSTEM, PLAN_IDEAS_SYSTEM, PLAN_MISSING_SYSTEM, PLAN_THREADS_SYSTEM, RETRY_NOTE, planDigUser, planIdeasUser, planMissingUser, planThreadsUser } from './prompts.js'
import { EssayReadError, readEssayDoc, readVersion, studentEssayTexts } from './read.js'

type Db = SupabaseClient<Database>

export type EssayCaller = { firmId: string; userId: string; role: 'owner' | 'counselor'; client: Db }

/** One model call: the feature's schema, a system prompt and the request. */
export type EssayAsk = (call: { feature: EssayModelFeature; system: string; user: string; maxTokens: number }) => Promise<unknown>

const realAsk: EssayAsk = async ({ feature, system, user, maxTokens }) => {
  const { output } = await runStructured({ system, user, schema: ESSAY_MODEL_OUTPUTS[feature] as z.ZodType<unknown>, maxTokens, effort: 'medium' })
  return output
}

/** What the features use, replaceable by the checks: the model, the service client and the allowance. */
export const essayAiDeps = {
  ask: realAsk as EssayAsk,
  service: (() => serviceClient()) as () => Db,
  spend: ((firmId: string, userId: string) => spendAi(firmId, userId)) as (firmId: string, userId: string) => Promise<void>,
  reset() {
    this.ask = realAsk
    this.service = () => serviceClient()
    this.spend = (firmId, userId) => spendAi(firmId, userId)
  },
}

function readError(error: unknown): never {
  if (error instanceof EssayReadError) throw new AiError('bad_request', error.message, error.code === 'not_found' ? 404 : 502)
  throw error
}

/** Runs one essay feature for the caller. The input is checked here against its schema. */
export async function runEssayAi<F extends EssayAiFeature>(caller: EssayCaller, feature: F, raw: unknown): Promise<EssayAiReply<F>> {
  const parsed = ESSAY_AI_INPUTS[feature].safeParse(raw)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new AiError('bad_request', `The request for ${feature} is missing or has an invalid field: ${first?.path.join('.') || 'input'}.`, 400)
  }
  try {
    switch (feature) {
      case 'planIdeas':
        return (await planIdeas(caller, parsed.data as EssayAiInput<'planIdeas'>)) as EssayAiReply<F>
      case 'planDig':
        return (await planDig(caller, parsed.data as EssayAiInput<'planDig'>)) as EssayAiReply<F>
      case 'planThreads':
        return (await planThreads(caller, parsed.data as EssayAiInput<'planThreads'>)) as EssayAiReply<F>
      default:
        return (await planMissing(caller, parsed.data as EssayAiInput<'planMissing'>)) as EssayAiReply<F>
    }
  } catch (error) {
    return readError(error)
  }
}

// ── Asking with the guard ───────────────────────────────────────────────────

/** What is wrong with an answer: 'echo' when it repeats an essay, 'caps' when a field is too long or empty. */
export type Problem = 'echo' | 'caps'

/**
 * Asks, checks, and asks once more when the answer breaks a rule. Answers the
 * checked output, or throws ESSAY_ECHO_MESSAGE after two refused answers.
 */
export async function askChecked<F extends EssayModelFeature, T>(
  feature: F,
  system: string,
  user: string,
  maxTokens: number,
  check: (output: EssayModelOutput<F>) => { problem?: Problem; value?: T },
): Promise<T> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await essayAiDeps.ask({ feature, system, user: attempt === 1 ? user : `${user}\n\n${RETRY_NOTE}`, maxTokens })
    const shaped = ESSAY_MODEL_OUTPUTS[feature].safeParse(raw)
    const result = shaped.success ? check(shaped.data as EssayModelOutput<F>) : { problem: 'caps' as Problem }
    if (!result.problem && result.value !== undefined) return result.value
    // Which rule, and which try. Never the text.
    log.warn('essay ai answer refused', { feature, attempt, problem: result.problem ?? 'empty' })
  }
  throw new AiError('refusal', ESSAY_ECHO_MESSAGE, 422)
}

const within = (text: string, cap: number) => text.trim().length > 0 && guardWords(text) <= cap
const echoes = (texts: readonly string[], essays: readonly string[]) => texts.some((t) => essayEcho(t, essays) !== undefined)

// ── The plan page's assistant features ──────────────────────────────────────
// Each answers note blocks for the counselor's plan page. None
// saves anything: the page is the counselor's, and a note is theirs to keep,
// change or delete before they save it. A student's session never reaches
// /api/ai, so none can be started by a student.

const STORY_TEXT_SENT = 800
const STORIES_SENT = 20

/** "From the Nov 30 meeting and her activities list": the labels of what a note draws on, at most three. */
export function fromLine(labels: readonly string[]): string {
  const named = [...new Set(labels.map((l) => l.trim()).filter(Boolean))].slice(0, 3)
  if (named.length === 0) return 'From the student’s record'
  return `From ${named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`}`
}

async function planIdeas(caller: EssayCaller, input: EssayAiInput<'planIdeas'>): Promise<EssayAiReply<'planIdeas'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  // The student's kept stories, read as the caller. A story's text is a person's writing: it goes in as data.
  const kept = await caller.client.from('student_stories').select('id, title, body').eq('firm_id', caller.firmId).eq('student_id', doc.studentId).eq('status', 'kept').order('created_at', { ascending: true }).limit(STORIES_SENT)
  const stories = kept.error ? [] : ((kept.data ?? []) as { id: string; title: string; body: string }[])
  const storyOf = new Map(stories.map((s, i) => [`t${i + 1}`, s]))
  const sources = [...input.sources.map((s) => ({ id: s.id, kind: s.kind as string, label: s.label, text: s.text })), ...[...storyOf].map(([id, s]) => ({ id, kind: 'story', label: s.title, text: s.body.slice(0, STORY_TEXT_SENT) }))]
  if (sources.length === 0) return { notes: [] }
  const labels = new Map(sources.map((s) => [s.id, s.kind === 'story' ? `the story “${s.label}”` : s.label]))
  await essayAiDeps.spend(caller.firmId, caller.userId)
  return askChecked('planIdeas', PLAN_IDEAS_SYSTEM, planIdeasUser({ prompt: doc.prompt ?? '', studentFirstName: input.studentFirstName, sources }), 1200, (out) => checkPlanIdeas(out, essays, labels, new Map([...storyOf].map(([id, s]) => [id, s.id]))))
}

/** The ideas as note blocks, or the rule they broke. A note that names no given source is dropped. Exported for the checks. */
export function checkPlanIdeas(out: EssayModelOutput<'planIdeas'>, essays: readonly string[], labels: ReadonlyMap<string, string>, storyIds: ReadonlyMap<string, string>): { problem?: Problem; value?: EssayAiReply<'planIdeas'> } {
  const list = out.notes
    .map((n) => ({ note: n.note.trim(), sources: [...new Set(n.sourceIds)].filter((id) => labels.has(id)) }))
    .filter((n) => n.sources.length > 0)
    .slice(0, ESSAY_AI_COUNTS.planIdeas)
  if (!list.length) return {}
  if (list.some((n) => !within(n.note, ESSAY_AI_CAPS.planNote))) return { problem: 'caps' }
  if (list.some((n) => echoes([n.note], essays))) return { problem: 'echo' }
  return { value: { notes: list.map((n) => ({ text: n.note, from: fromLine(n.sources.map((id) => labels.get(id) ?? '')), storyIds: n.sources.flatMap((id) => (storyIds.has(id) ? [storyIds.get(id)!] : [])) })) } }
}

async function planMissing(caller: EssayCaller, input: EssayAiInput<'planMissing'>): Promise<EssayAiReply<'planMissing'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  const essay = doc.currentVersionId ? (await readVersion(caller.client, caller.firmId, doc, doc.currentVersionId)).body : ''
  await essayAiDeps.spend(caller.firmId, caller.userId)
  return askChecked('planMissing', PLAN_MISSING_SYSTEM, planMissingUser({ prompt: doc.prompt ?? '', page: input.page, essay }), 600, (out) => checkPlanMissing(out, essays))
}

/** The caption of the `Common topic` note `What is missing?` can add after its own. */
export const COMMON_FROM = 'Common topic'

/** One to three notes and, when the page's direction is a widely used topic, one `Common topic` note after them; or the rule they broke. Exported for the checks. */
export function checkPlanMissing(out: EssayModelOutput<'planMissing'>, essays: readonly string[]): { problem?: Problem; value?: EssayAiReply<'planMissing'> } {
  const list = out.notes.map((n) => n.trim()).filter(Boolean).slice(0, ESSAY_AI_COUNTS.planMissing)
  const common = out.common?.trim() || undefined
  // A page with nothing missing and a common topic: the one note.
  if (!list.length && !common) return {}
  const all = common ? [...list, common] : list
  if (all.some((n) => !within(n, ESSAY_AI_CAPS.planNote))) return { problem: 'caps' }
  if (echoes(all, essays)) return { problem: 'echo' }
  return { value: { notes: [...list.map((text) => ({ text, from: 'What the plan and the draft do not cover yet' })), ...(common ? [{ text: common, from: COMMON_FROM }] : [])] } }
}

/** The caption of a `Dig deeper` note as the server answers it. The browser shows `Ask {first name}` in its place. */
export const DIG_FROM = 'A question to ask'

async function planDig(caller: EssayCaller, input: EssayAiInput<'planDig'>): Promise<EssayAiReply<'planDig'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  await essayAiDeps.spend(caller.firmId, caller.userId)
  return askChecked('planDig', PLAN_DIG_SYSTEM, planDigUser({ prompt: doc.prompt ?? '', page: input.page, line: input.line }), 300, (out) => checkPlanDig(out, essays))
}

const ASKS = /[?？]$/

/** One question as one note, or the rule it broke: empty, over the cap or not a question is `caps`; repeating an essay is `echo`. Exported for the checks. */
export function checkPlanDig(out: EssayModelOutput<'planDig'>, essays: readonly string[]): { problem?: Problem; value?: EssayAiReply<'planDig'> } {
  const question = out.question.trim()
  if (!within(question, ESSAY_AI_CAPS.planNote) || !ASKS.test(question)) return { problem: 'caps' }
  if (echoes([question], essays)) return { problem: 'echo' }
  return { value: { notes: [{ text: question, from: DIG_FROM }] } }
}

async function planThreads(caller: EssayCaller, input: EssayAiInput<'planThreads'>): Promise<EssayAiReply<'planThreads'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  await essayAiDeps.spend(caller.firmId, caller.userId)
  const sent = new Set(input.lines.map((l) => l.id))
  return askChecked('planThreads', PLAN_THREADS_SYSTEM, planThreadsUser({ prompt: doc.prompt ?? '', lines: input.lines }), 600, (out) => checkPlanThreads(out, essays, sent))
}

/**
 * The threads as the browser shows them, or the rule a name broke. An id that
 * was not sent is dropped, then a thread with fewer than two lines, then any
 * past the fourth. Every name kept is held to the word cap and the guard.
 * Exported for the checks.
 */
export function checkPlanThreads(out: EssayModelOutput<'planThreads'>, essays: readonly string[], sent: ReadonlySet<string>): { problem?: Problem; value?: EssayAiReply<'planThreads'> } {
  const threads = out.threads
    .map((t) => ({ name: t.name.trim(), lineIds: [...new Set(t.lineIds)].filter((id) => sent.has(id)) }))
    .filter((t) => t.lineIds.length >= 2)
    .slice(0, ESSAY_AI_COUNTS.planThreads)
  if (threads.some((t) => !within(t.name, ESSAY_AI_CAPS.planNote))) return { problem: 'caps' }
  if (echoes(threads.map((t) => t.name), essays)) return { problem: 'echo' }
  return { value: { threads } }
}
