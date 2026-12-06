// The essay tab's AI, reached through /api/ai (api/ai.ts) inside the firm's
// daily AI allowance:
//
//   essayAngles    angles for a prompt from the student's record, each with
//                  its sources. Nothing is saved here: the counselor saves an
//                  angle as a comment or a thing to remember in the browser.
//   essayGuide     margin notes on one version, each saved as an essay comment
//                  of kind 'ai', placed by its quote, in the asking counselor's
//                  name (so resolving follows the usual rule).
//   essayChanges   what changed between two versions. The diff is ours
//                  (wordDiff); the model only words it.
//   essayDismiss   deletes one AI comment: its counselor or an owner. No model.
//
// Every model answer is checked before anything is shown or saved: the word
// caps, and the guard (essayEcho) against all the student's essays. On a
// failure the model is asked once more; a second failure is refused with
// ESSAY_ECHO_MESSAGE. Nothing of the essay, the prompt or the answer is logged.
//
// Reads use the counselor's own client (row level security). Only the AI
// comment rows, which a member may not insert as kind 'ai', are written with
// the service role, after the reads proved the essay is the caller's firm's.

import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import { AiError, fastModelName, runStructured } from '../claude.js'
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
  aiCommentBody,
  type EssayAiFeature,
  type EssayAiInput,
  type EssayAiReply,
  type EssayModelFeature,
  type EssayModelOutput,
} from '../../shared/essayAi.js'
import { essayEcho, guardWords } from '../../shared/essayGuard.js'
import { COMMENT_BODY_MAX, diffCounts, quoteOf, wordCount, wordDiff } from '../../shared/essays.js'
import { ANGLES_SYSTEM, CHANGES_SYSTEM, GUIDE_SYSTEM, PLAN_IDEAS_SYSTEM, PLAN_MISSING_SYSTEM, RETRY_NOTE, anglesUser, changesUser, guideUser, planIdeasUser, planMissingUser } from './prompts.js'
import { EssayReadError, readEssayDoc, readVersion, studentEssayTexts } from './read.js'

type Db = SupabaseClient<Database>

export type EssayCaller = { firmId: string; userId: string; role: 'owner' | 'counselor'; client: Db }

/** One model call: the feature's schema, a system prompt and the request. */
export type EssayAsk = (call: { feature: EssayModelFeature; system: string; user: string; maxTokens: number }) => Promise<unknown>

const realAsk: EssayAsk = async ({ feature, system, user, maxTokens }) => {
  const { output } = await runStructured({ system, user, schema: ESSAY_MODEL_OUTPUTS[feature] as z.ZodType<unknown>, maxTokens, effort: 'medium', model: feature === 'essayAngles' ? fastModelName() : undefined })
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

const COMMENT_COLUMNS = 'id, firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user, author_student_id, resolved_at, created_at'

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
      case 'essayAngles':
        return (await angles(caller, parsed.data as EssayAiInput<'essayAngles'>)) as EssayAiReply<F>
      case 'essayGuide':
        return (await guide(caller, parsed.data as EssayAiInput<'essayGuide'>)) as EssayAiReply<F>
      case 'essayChanges':
        return (await changes(caller, parsed.data as EssayAiInput<'essayChanges'>)) as EssayAiReply<F>
      case 'planIdeas':
        return (await planIdeas(caller, parsed.data as EssayAiInput<'planIdeas'>)) as EssayAiReply<F>
      case 'planMissing':
        return (await planMissing(caller, parsed.data as EssayAiInput<'planMissing'>)) as EssayAiReply<F>
      default:
        return (await dismiss(caller, parsed.data as EssayAiInput<'essayDismiss'>)) as EssayAiReply<F>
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

// ── Angles ──────────────────────────────────────────────────────────────────

async function angles(caller: EssayCaller, input: EssayAiInput<'essayAngles'>): Promise<EssayAiReply<'essayAngles'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  const byId = new Map(input.sources.map((s) => [s.id, s]))
  await essayAiDeps.spend(caller.firmId, caller.userId)
  return askChecked('essayAngles', ANGLES_SYSTEM, anglesUser(input), 1200, (out) => checkAngles(out, essays, byId))
}

/** The angles as the counselor sees them, or the rule they broke. Exported for the checks. */
export function checkAngles(out: EssayModelOutput<'essayAngles'>, essays: readonly string[], sources: ReadonlyMap<string, { id: string; kind: 'activity' | 'note' | 'recap'; label: string }>): { problem?: Problem; value?: EssayAiReply<'essayAngles'> } {
  const list = out.angles.slice(0, ESSAY_AI_COUNTS.angles)
  if (!list.length) return {}
  if (list.some((a) => !within(a.title, ESSAY_AI_CAPS.angleTitle) || !within(a.why, ESSAY_AI_CAPS.angleWhy))) return { problem: 'caps' }
  if (list.some((a) => echoes([a.title, a.why], essays))) return { problem: 'echo' }
  return {
    value: {
      angles: list.map((a) => ({
        title: a.title.trim(),
        why: a.why.trim(),
        // Only sources that were given, each once.
        sources: [...new Set(a.sourceIds)].flatMap((sid) => {
          const s = sources.get(sid)
          return s ? [{ id: s.id, kind: s.kind, label: s.label }] : []
        }).slice(0, ESSAY_AI_COUNTS.sourcesPerAngle),
      })),
    },
  }
}

// ── The plan page's two buttons ─────────────────────────────────────────────
// Both answer note blocks for the end of the counselor's plan page. Neither
// saves anything: the page is the counselor's, and a note is theirs to keep,
// change or delete before they save it. A student's session never reaches
// /api/ai, so neither can be started by a student.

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

/** One to three notes, or the rule they broke. Exported for the checks. */
export function checkPlanMissing(out: EssayModelOutput<'planMissing'>, essays: readonly string[]): { problem?: Problem; value?: EssayAiReply<'planMissing'> } {
  const list = out.notes.map((n) => n.trim()).filter(Boolean).slice(0, ESSAY_AI_COUNTS.planMissing)
  if (!list.length) return {}
  if (list.some((n) => !within(n, ESSAY_AI_CAPS.planNote))) return { problem: 'caps' }
  if (echoes(list, essays)) return { problem: 'echo' }
  return { value: { notes: list.map((text) => ({ text, from: 'What the plan and the draft do not cover yet' })) } }
}

// ── Guide ───────────────────────────────────────────────────────────────────

/** Where the quote is in the text: exactly, or with case and white space differing. Undefined when it is not there. */
export function locateQuote(body: string, quote: string): { start: number; end: number } | undefined {
  const q = quote.trim().replace(/^["“「『]+|["”」』]+$/g, '').trim()
  if (!q) return undefined
  const at = body.indexOf(q)
  if (at >= 0) return { start: at, end: at + q.length }
  const pattern = q
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+')
  const m = new RegExp(pattern, 'iu').exec(body)
  return m ? { start: m.index, end: m.index + m[0].length } : undefined
}

type PlacedNote = { start: number; end: number; quote: string; body: string }

/** The notes placed in the text, or the rule they broke. Exported for the checks. */
export function checkGuide(out: EssayModelOutput<'essayGuide'>, essay: string, essays: readonly string[]): { problem?: Problem; value?: { notes: PlacedNote[]; dropped: number } } {
  const list = out.notes.slice(0, ESSAY_AI_COUNTS.notes)
  if (!list.length) return {}
  if (list.some((n) => !within(n.quote, ESSAY_AI_CAPS.quote) || !within(n.observation, ESSAY_AI_CAPS.observation) || !within(n.question, ESSAY_AI_CAPS.question))) return { problem: 'caps' }
  // The quote is a location and is the student's own words by design; the rest may not repeat any essay.
  if (list.some((n) => echoes([n.observation, n.question], [essay, ...essays]))) return { problem: 'echo' }
  const notes: PlacedNote[] = []
  for (const n of list) {
    const place = locateQuote(essay, n.quote)
    if (!place) continue
    notes.push({ ...place, quote: quoteOf(essay, place.start, place.end), body: aiCommentBody(n.observation, n.question).slice(0, COMMENT_BODY_MAX) })
  }
  return notes.length ? { value: { notes, dropped: list.length - notes.length } } : {}
}

async function guide(caller: EssayCaller, input: EssayAiInput<'essayGuide'>): Promise<EssayAiReply<'essayGuide'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const version = await readVersion(caller.client, caller.firmId, doc, input.versionId)
  if (wordCount(version.body) < 20) throw new AiError('bad_request', 'There is not enough text in this version for feedback yet.', 400)
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  await essayAiDeps.spend(caller.firmId, caller.userId)
  const placed = await askChecked('essayGuide', GUIDE_SYSTEM, guideUser({ prompt: doc.prompt, essay: version.body }), 2000, (out) => checkGuide(out, version.body, essays))
  const rows = placed.notes.map((n) => ({
    id: randomUUID(),
    firm_id: caller.firmId,
    student_id: doc.studentId,
    document_id: doc.id,
    version_id: version.id,
    start_offset: n.start,
    end_offset: n.end,
    quote: n.quote,
    body: n.body,
    kind: 'ai',
    author_user: caller.userId,
  }))
  const { data, error } = await essayAiDeps.service().from('essay_comments').insert(rows).select(COMMENT_COLUMNS)
  if (error) {
    log.error('essay ai comments not saved', { count: rows.length }, error)
    throw new AiError('server', 'The feedback could not be saved. Try again.', 502)
  }
  return { comments: (data ?? []) as EssayAiReply<'essayGuide'>['comments'], dropped: placed.dropped }
}

// ── What changed ────────────────────────────────────────────────────────────

const clip = (text: string, words: number) => {
  const all = text.trim().split(/\s+/)
  return all.length > words ? `${all.slice(0, words).join(' ')} …` : all.join(' ')
}
const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The diff as the model is given it: counts, and the stretches added, cut or moved (a cut stretch of 3+ words that reappears). Exported for the checks. */
export function changeFacts(from: string, to: string): { added: number; removed: number; moved: number; parts: { kind: 'added' | 'cut' | 'moved'; text: string }[] } {
  const diff = wordDiff(from, to)
  const { added, removed } = diffCounts(diff)
  const addedTexts = diff.filter((p) => p.kind === 'added').map((p) => norm(p.text))
  const parts: { kind: 'added' | 'cut' | 'moved'; text: string }[] = []
  let moved = 0
  for (const p of diff) {
    if (p.kind === 'same' || !p.text.trim()) continue
    if (p.kind === 'removed' && wordCount(p.text) >= 3 && addedTexts.some((a) => a.includes(norm(p.text)))) {
      moved++
      parts.push({ kind: 'moved', text: clip(p.text, 40) })
    } else if (p.kind === 'removed') parts.push({ kind: 'cut', text: clip(p.text, 40) })
    else if (!parts.some((x) => x.kind === 'moved' && norm(p.text).includes(norm(x.text.replace(/ …$/, ''))))) parts.push({ kind: 'added', text: clip(p.text, 40) })
  }
  return { added, removed, moved, parts: parts.slice(0, 24) }
}

async function changes(caller: EssayCaller, input: EssayAiInput<'essayChanges'>): Promise<EssayAiReply<'essayChanges'>> {
  const doc = await readEssayDoc(caller.client, caller.firmId, input.documentId)
  const [from, to] = await Promise.all([readVersion(caller.client, caller.firmId, doc, input.fromVersionId), readVersion(caller.client, caller.firmId, doc, input.toVersionId)])
  const facts = changeFacts(from.body, to.body)
  if (!facts.parts.length) return { summary: 'No words changed between these versions.', added: 0, removed: 0, moved: 0 }
  const essays = await studentEssayTexts(caller.client, caller.firmId, doc.studentId)
  await essayAiDeps.spend(caller.firmId, caller.userId)
  const summary = await askChecked('essayChanges', CHANGES_SYSTEM, changesUser(facts), 800, (out) => checkSummary(out, [from.body, to.body, ...essays]))
  return { summary, added: facts.added, removed: facts.removed, moved: facts.moved }
}

/** The summary, or the rule it broke. Exported for the checks. */
export function checkSummary(out: EssayModelOutput<'essayChanges'>, essays: readonly string[]): { problem?: Problem; value?: string } {
  if (!within(out.summary, ESSAY_AI_CAPS.summary)) return { problem: 'caps' }
  if (echoes([out.summary], essays)) return { problem: 'echo' }
  return { value: out.summary.trim() }
}

// ── Removing an AI comment ──────────────────────────────────────────────────

async function dismiss(caller: EssayCaller, input: EssayAiInput<'essayDismiss'>): Promise<EssayAiReply<'essayDismiss'>> {
  const { data, error } = await caller.client.from('essay_comments').select('id, kind, author_user').eq('firm_id', caller.firmId).eq('id', input.commentId).maybeSingle()
  if (error) throw new AiError('server', 'The comment could not be read.', 502)
  const row = data as { id: string; kind: string; author_user: string | null } | null
  if (!row) throw new AiError('bad_request', 'That comment was not found.', 404)
  if (row.kind !== 'ai') throw new AiError('bad_request', 'Only an AI comment can be deleted. Resolve the others.', 400)
  if (row.author_user && row.author_user !== caller.userId && caller.role !== 'owner') throw new AiError('bad_request', 'Only the counselor who asked for it, or an owner, can delete this comment.', 403)
  const gone = await essayAiDeps.service().from('essay_comments').delete().eq('firm_id', caller.firmId).eq('id', row.id).eq('kind', 'ai')
  if (gone.error) throw new AiError('server', 'The comment could not be deleted.', 502)
  return { deleted: true }
}
