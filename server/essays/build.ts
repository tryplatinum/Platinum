// What the assistant builds from a saved plan page, and how a person changes
// it afterwards.
//
//   buildPlan     the build: one model call that turns the page into a summary,
//                 a goal, short points and, when the page states one, a next
//                 step. Only a member starts it (`Save plan`, `Rebuild`, or
//                 opening an essay whose page changed since the last build).
//   scanPlan      the scan: one model call that says, for each point, whether
//                 the draft covers it. Yes or no, nothing else. Once per new
//                 version of the draft, only from a member's request.
//   refreshPlan   what opening an essay runs: the build when the page changed,
//                 else the scan when the draft did, else nothing.
//   the points    add, rename, order, remove and mark, by a member. A line a
//                 member made, renamed, removed or marked is theirs from then
//                 on: no build and no scan changes it.
//   the step      the essay's next step is a task that names the essay, so
//                 reminders and Today already know it.
//
// Nothing the model returns is believed. applyBuild (shared/essayBuild.ts)
// keeps a point only when its words are on the page, drops anything that
// repeats an essay, and leaves a counselor's lines alone. The page, the
// stories, the points and the draft go to the model as data, never as
// instructions. Both calls run inside the firm's AI allowance; when it is
// spent, or the call fails, the page stays saved and the row says why.
//
// A student's save never comes here: server/student/workspace.ts stores the
// page and stops. Reads are the member's own (row level security); writes are
// the server's, after the member's read of the essay succeeded. Nothing of a
// page, a point or a draft is logged.

import type { SupabaseClient } from '@supabase/supabase-js'
import { AiBudgetSpent } from '../aiBudget.js'
import { dataText } from '../dataText.js'
import { firmToday } from '../firmTime.js'
import { log } from '../log.js'
import { applyBuild } from '../../shared/essayBuild.js'
import { ESSAY_MODEL_OUTPUTS } from '../../shared/essayAi.js'
import { POINT_TEXT_MAX, cleanText, type EssayPlan, type NextStep } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'
import { essayAiDeps } from './ai.js'
import { PLAN_COLUMNS, PlanError, pageMark, pageOf, planFor, pointFrom, type PlanCaller, type PlanRow } from './plan.js'
import { PLAN_BUILD_SYSTEM, PLAN_SCAN_SYSTEM, planBuildUser, planScanUser } from './prompts.js'
import { EssayReadError, readEssayDoc, studentEssayTexts } from './read.js'

type Db = SupabaseClient<Database>

const POINT_COLUMNS = 'id, text, story_id, state, made_by, position, in_draft, marked_by, checked_version_id, removed_at, source_span'
type PointRow = Parameters<typeof pointFrom>[0] & { source_span?: string | null }

/** How much of a draft the model is shown. An essay is far shorter; this bounds a pasted book. */
const ESSAY_SENT = 24_000
const POINTS_KEPT = 40
/** A step the page gives no date for is due this many days on: a task has to have a date. */
const STEP_DAYS = 7

const failed = (what = 'The plan could not be read.'): PlanError => new PlanError('database', what)

const sameWords = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * The assistant's lines without the ones that say a thing twice: the same
 * words, or the same words of the page they came from. The first by place
 * stays, and a line the counselor marked stays before one nobody did. Two
 * builds that ran at the same moment once left an essay with every point
 * twice; the next build is shown each once, and what it does not name again
 * goes, as any line of the last build does.
 */
export function oncePerSource<P extends { text: string; position: number; marked_by: string; source_span?: string | null }>(points: readonly P[]): P[] {
  const seen = new Set<string>()
  const out: P[] = []
  for (const p of [...points].sort((a, b) => Number(b.marked_by === 'counselor') - Number(a.marked_by === 'counselor') || a.position - b.position)) {
    const keys = [`t:${sameWords(p.text)}`, ...(p.source_span?.trim() ? [`s:${sameWords(p.source_span)}`] : [])]
    // A line the counselor marked is theirs to keep, whatever else says the same.
    if (p.marked_by !== 'counselor' && keys.some((k) => seen.has(k))) continue
    for (const k of keys) seen.add(k)
    out.push(p)
  }
  return out.sort((a, b) => a.position - b.position)
}

interface Loaded {
  essay: { id: string; studentId: string; prompt: string; currentVersionId?: string }
  row: PlanRow | null
  points: PointRow[]
}

/** The essay, its plan row and every point (removed ones too), read as the member. */
async function load(who: PlanCaller, documentId: string): Promise<Loaded> {
  let essay
  try {
    essay = await readEssayDoc(who.client, who.firmId, documentId)
  } catch (error) {
    if (error instanceof EssayReadError && error.code === 'not_found') throw new PlanError('not_found', 'That essay was not found.')
    throw failed()
  }
  const [plan, points] = await Promise.all([
    who.client.from('essay_plans').select(PLAN_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).maybeSingle(),
    who.client.from('essay_points').select(POINT_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).limit(400),
  ])
  if (plan.error || points.error) throw failed()
  return { essay, row: (plan.data as PlanRow | null) ?? null, points: (points.data ?? []) as PointRow[] }
}

/** The draft as it is now: the essay's current version, as clean text. Empty when there is none. */
async function draftOf(who: PlanCaller, essay: Loaded['essay']): Promise<string> {
  if (!essay.currentVersionId) return ''
  const { data, error } = await who.client.from('essay_versions').select('body').eq('firm_id', who.firmId).eq('document_id', essay.id).eq('id', essay.currentVersionId).maybeSingle()
  if (error) throw failed()
  return (data?.body ?? '').slice(0, ESSAY_SENT)
}

/** Takes one call from the firm's allowance. False when it is spent. */
async function allowed(who: PlanCaller): Promise<boolean> {
  try {
    await essayAiDeps.spend(who.firmId, who.userId)
    return true
  } catch (error) {
    if (error instanceof AiBudgetSpent) return false
    throw error
  }
}

// ── The build ────────────────────────────────────────────────────────────────

/** The clean text of the paragraphs the counselor marked `She lit up`, for the build's `lit_lines`. */
export function litLines(row: Pick<PlanRow, 'body' | 'body_rich'>): string[] {
  return pageOf(row).blocks.flatMap((b) => (b.type === 'paragraph' && b.lit ? [cleanText({ blocks: [b] }).trim()].filter(Boolean) : []))
}

/**
 * Builds the Plan tab from the saved page. Always answers the plan as it now
 * stands: built, or with `buildProblem` saying why nothing was built. The page
 * is never changed here.
 */
export async function buildPlan(who: PlanCaller, documentId: string): Promise<EssayPlan> {
  const { essay, row, points } = await load(who, documentId)
  if (!row || !row.body.trim()) throw new PlanError('refused', 'Write the plan first: there is nothing on the page to read.')
  const mark = pageMark(row.body)
  const note = async (problem: 'failed' | 'allowance') => {
    // A failed try remembers which page it read, so opening the essay does not try the same page again. A spent allowance does not: the page still waits.
    await who.service.from('essay_plans').update({ build_problem: problem, ...(problem === 'failed' ? { built_from: mark } : {}) } as never).eq('firm_id', who.firmId).eq('id', row.id)
    return planFor(who, essay.id)
  }

  const [stories, essays, draft] = await Promise.all([
    who.client.from('student_stories').select('id, title').eq('firm_id', who.firmId).eq('student_id', essay.studentId).eq('status', 'kept').order('created_at', { ascending: true }).limit(60),
    studentEssayTexts(who.client, who.firmId, essay.studentId).catch(() => undefined),
    draftOf(who, essay),
  ])
  // Without every essay's text the answer cannot be checked against them, so nothing is built.
  if (stories.error || !essays) throw failed()
  const kept = (stories.data ?? []) as { id: string; title: string }[]
  const everyLive = points.filter((p) => !p.removed_at)
  // What the build is shown and may keep: a counselor's lines, and the assistant's each once.
  const live = [...everyLive.filter((p) => p.made_by !== 'assistant'), ...oncePerSource(everyLive.filter((p) => p.made_by === 'assistant'))]

  if (!(await allowed(who))) return note('allowance')

  // The page as the model reads it: the same text a point's source is looked for in.
  const page = dataText(row.body)
  let output: unknown
  try {
    output = await essayAiDeps.ask({
      feature: 'planBuild',
      system: PLAN_BUILD_SYSTEM,
      user: planBuildUser({ today: await firmToday(who.firmId), prompt: essay.prompt, page, lit: litLines(row), stories: kept, points: live.map((p) => ({ text: p.text, by: p.made_by })), essay: draft }),
      maxTokens: 1600,
    })
  } catch (error) {
    // Which step, never the text.
    log.warn('essay plan build failed', { step: 'model' }, error)
    return note('failed')
  }

  // The model's names for two fields are not the plan's: put back before anything reads them.
  const shaped = ESSAY_MODEL_OUTPUTS.planBuild.safeParse(output)
  const answer = shaped.success ? { ...shaped.data, points: shaped.data.points.map((p) => ({ text: p.point, state: p.state, source: p.source, storyId: p.storyId, inDraft: p.covered })) } : undefined
  const result = applyBuild({
    pageText: page,
    stories: kept,
    existing: live.map(pointFrom),
    removed: points.filter((p) => p.removed_at).map((p) => p.text),
    essays,
    output: answer,
    versionId: essay.currentVersionId,
    newId: () => crypto.randomUUID(),
  })
  if (!result.ok) {
    log.warn('essay plan build failed', { step: 'checks', why: result.why, dropped: 0 })
    return note('failed')
  }
  if (result.dropped.length) log.info('essay plan build dropped points', { count: result.dropped.length, why: [...new Set(result.dropped.map((d) => d.why))].join(',') })

  // The essay as it is now, not as it was before the model was asked: another build of it may have
  // finished in the meantime (the page saved in one place and the essay opened in another).
  const [nowPlan, nowPoints] = await Promise.all([
    who.client.from('essay_plans').select('built_from, build_problem').eq('firm_id', who.firmId).eq('id', row.id).maybeSingle(),
    who.client.from('essay_points').select(POINT_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).limit(400),
  ])
  if (nowPlan.error || nowPoints.error) return note('failed')
  const settled = nowPlan.data as { built_from: string | null; build_problem: string | null } | null
  // This build was for a page nobody had read yet, and now somebody has: that build stands, and this one writes nothing.
  if (row.built_from !== mark && settled?.built_from === mark && !settled.build_problem) return planWithStep(who, essay.id)

  // The assistant's own lines are replaced by this build: every one of them that is there now, so a
  // line another build wrote meanwhile is not left beside this one's. A counselor's are not in this write at all.
  const mine = result.points.filter((p) => p.madeBy === 'assistant')
  const keptIds = new Set(mine.map((p) => p.id))
  const old = ((nowPoints.data ?? []) as PointRow[]).filter((p) => !p.removed_at && p.made_by === 'assistant')
  // A line the counselor marked stays even when this build no longer names it.
  const gone = old.filter((p) => !keptIds.has(p.id) && p.marked_by !== 'counselor').map((p) => p.id)
  const had = new Map(old.map((p) => [p.id, p]))
  const spans = new Map((answer?.points ?? []).map((p) => [p.text.trim().toLowerCase(), p.source.trim()]))
  const rows = mine.map((p) => ({
    id: p.id,
    firm_id: who.firmId,
    student_id: essay.studentId,
    document_id: essay.id,
    text: p.text.slice(0, POINT_TEXT_MAX),
    story_id: p.storyId ?? null,
    state: p.state,
    made_by: 'assistant',
    position: p.order,
    in_draft: p.inDraft,
    // A line the counselor marked keeps saying so.
    marked_by: had.get(p.id)?.marked_by === 'counselor' ? 'counselor' : p.markedBy,
    checked_version_id: p.checkedVersionId ?? null,
    source_span: spans.get(p.text.trim().toLowerCase())?.slice(0, 600) ?? null,
  }))
  if (gone.length) {
    const cut = await who.service.from('essay_points').delete().eq('firm_id', who.firmId).eq('document_id', essay.id).eq('made_by', 'assistant').in('id', gone)
    if (cut.error) return note('failed')
  }
  if (rows.length) {
    const put = await who.service.from('essay_points').upsert(rows as never, { onConflict: 'id' })
    if (put.error) return note('failed')
  }
  const now = new Date().toISOString()
  const write = await who.service
    .from('essay_plans')
    .update({ summary: result.summary || null, goal: result.goal || null, built_at: now, built_from: mark, build_problem: null, checked_at: now, checked_version_id: essay.currentVersionId ?? null } as never)
    .eq('firm_id', who.firmId)
    .eq('id', row.id)
  if (write.error) return note('failed')

  // A step the page states becomes the essay's step, unless the essay already has one open: a person's step is not replaced.
  if (result.step) await setStepIfNone(who, essay, result.step)
  return planWithStep(who, essay.id)
}

// ── The scan ─────────────────────────────────────────────────────────────────

/**
 * Checks the points against the draft as it is now. Changes only marks the
 * assistant set; a counselor's mark stays. When the allowance is spent, or the
 * call fails, the marks stay as they were and `checkedAt` still says when they
 * were last checked.
 */
export async function scanPlan(who: PlanCaller, documentId: string, loaded?: Loaded): Promise<EssayPlan> {
  const { essay, row, points } = loaded ?? (await load(who, documentId))
  const open = points.filter((p) => !p.removed_at && p.state === 'tracked' && p.marked_by === 'assistant').slice(0, POINTS_KEPT)
  if (!row?.built_at || !essay.currentVersionId || row.checked_version_id === essay.currentVersionId) return planWithStep(who, essay.id)
  const settle = async () => {
    await who.service.from('essay_plans').update({ checked_at: new Date().toISOString(), checked_version_id: essay.currentVersionId ?? null } as never).eq('firm_id', who.firmId).eq('id', row.id)
    return planWithStep(who, essay.id)
  }
  // Nothing the assistant may mark: the version is noted as looked at, with no call.
  if (open.length === 0) return settle()
  const draft = await draftOf(who, essay)
  if (!(await allowed(who))) return planWithStep(who, essay.id)

  // The points go under short handles, so an answer can name nothing but them.
  const handles = new Map(open.map((p, i) => [`p${i + 1}`, p]))
  let marks: { id: string; covered: boolean }[]
  try {
    const raw = await essayAiDeps.ask({ feature: 'planScan', system: PLAN_SCAN_SYSTEM, user: planScanUser({ points: [...handles].map(([id, p]) => ({ id, text: dataText(p.text) })), essay: draft }), maxTokens: 500 })
    const shaped = ESSAY_MODEL_OUTPUTS.planScan.safeParse(raw)
    if (!shaped.success) throw new Error('shape')
    marks = shaped.data.marks
  } catch (error) {
    log.warn('essay plan scan failed', {}, error)
    return planWithStep(who, essay.id)
  }
  const answered = scanMarks(marks, handles)
  for (const [inDraft, ids] of [
    [true, answered.filter((m) => m.inDraft).map((m) => m.id)],
    [false, answered.filter((m) => !m.inDraft).map((m) => m.id)],
  ] as const) {
    if (ids.length === 0) continue
    // Only a mark the assistant set: a counselor who flipped one in the meantime keeps theirs.
    await who.service.from('essay_points').update({ in_draft: inDraft, checked_version_id: essay.currentVersionId } as never).eq('firm_id', who.firmId).eq('document_id', essay.id).eq('marked_by', 'assistant').in('id', ids)
  }
  return settle()
}

/** The answer of a scan as point ids with yes or no: only handles that were given, each once. Exported for the checks. */
export function scanMarks(marks: readonly { id: string; covered: boolean }[], handles: ReadonlyMap<string, { id: string }>): { id: string; inDraft: boolean }[] {
  const seen = new Set<string>()
  const out: { id: string; inDraft: boolean }[] = []
  for (const m of marks) {
    const point = handles.get(m.id)
    if (!point || seen.has(point.id) || typeof m.covered !== 'boolean') continue
    seen.add(point.id)
    out.push({ id: point.id, inDraft: m.covered })
  }
  return out
}

/** What opening an essay runs for a member: the build when the page changed since it was last read, else the scan when the draft has a new version. */
export async function refreshPlan(who: PlanCaller, documentId: string): Promise<EssayPlan> {
  const loaded = await load(who, documentId)
  const { row } = loaded
  if (row?.body.trim() && row.built_from !== pageMark(row.body)) return buildPlan(who, documentId)
  return scanPlan(who, documentId, loaded)
}

// ── The points, by a member ──────────────────────────────────────────────────

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, POINT_TEXT_MAX)

async function pointOf(who: PlanCaller, pointId: string): Promise<PointRow & { document_id: string; student_id: string }> {
  const { data, error } = await who.client.from('essay_points').select(`${POINT_COLUMNS}, document_id, student_id`).eq('firm_id', who.firmId).eq('id', pointId).maybeSingle()
  if (error) throw failed()
  if (!data || (data as { removed_at: string | null }).removed_at) throw new PlanError('not_found', 'That point was not found.')
  return data as PointRow & { document_id: string; student_id: string }
}

/** `Add a point`: a counselor's line, at the end. */
export async function addPoint(who: PlanCaller, input: { documentId: string; text: string; storyId?: string }): Promise<EssayPlan> {
  const { essay, points } = await load(who, input.documentId)
  const text = clean(input.text)
  if (!text) throw new PlanError('refused', 'A point needs a few words.')
  if (points.filter((p) => !p.removed_at).length >= POINTS_KEPT) throw new PlanError('refused', `A plan keeps up to ${POINTS_KEPT} points.`)
  const position = points.reduce((max, p) => Math.max(max, p.position), -1) + 1
  const write = await who.service.from('essay_points').insert({ firm_id: who.firmId, student_id: essay.studentId, document_id: essay.id, text, story_id: input.storyId ?? null, state: 'tracked', made_by: 'counselor', position, in_draft: false, marked_by: 'counselor' } as never)
  if (write.error) throw new PlanError(write.error.code === '23514' ? 'refused' : 'database', write.error.code === '23514' ? 'That story is not one of this student’s.' : 'The point could not be added.')
  return planWithStep(who, essay.id)
}

/** Rename a point, flip its mark, or move it between tracked and set aside. Whatever a member changes is theirs from then on. */
export async function editPoint(who: PlanCaller, input: { pointId: string; text?: string; inDraft?: boolean; state?: 'tracked' | 'set_aside' }): Promise<EssayPlan> {
  const point = await pointOf(who, input.pointId)
  const text = input.text === undefined ? undefined : clean(input.text)
  if (text !== undefined && !text) throw new PlanError('refused', 'A point needs a few words.')
  const patch = {
    // A renamed line is the counselor's: a later build neither changes it nor makes it again.
    ...(text !== undefined && text !== point.text ? { text, made_by: 'counselor' } : {}),
    ...(input.inDraft !== undefined ? { in_draft: input.inDraft, marked_by: 'counselor' } : {}),
    ...(input.state !== undefined && input.state !== point.state ? { state: input.state, made_by: 'counselor', ...(input.state === 'set_aside' ? { in_draft: false } : {}) } : {}),
  }
  if (Object.keys(patch).length) {
    const write = await who.service.from('essay_points').update(patch as never).eq('firm_id', who.firmId).eq('id', point.id)
    if (write.error) throw new PlanError('database', 'The point could not be changed.')
  }
  return planWithStep(who, point.document_id)
}

/** Takes a point off. The row stays, so a later build does not bring the line back. */
export async function removePoint(who: PlanCaller, pointId: string): Promise<EssayPlan> {
  const point = await pointOf(who, pointId)
  const write = await who.service.from('essay_points').update({ removed_at: new Date().toISOString() } as never).eq('firm_id', who.firmId).eq('id', point.id)
  if (write.error) throw new PlanError('database', 'The point could not be removed.')
  return planWithStep(who, point.document_id)
}

/** The points in a new order: `ids` are the essay's points, first to last. One not named keeps its place after them. */
export async function orderPoints(who: PlanCaller, input: { documentId: string; ids: readonly string[] }): Promise<EssayPlan> {
  const { essay, points } = await load(who, input.documentId)
  const live = points.filter((p) => !p.removed_at).sort((a, b) => a.position - b.position)
  const known = new Map(live.map((p) => [p.id, p]))
  const named = [...new Set(input.ids)].filter((id) => known.has(id))
  const order = [...named, ...live.map((p) => p.id).filter((id) => !named.includes(id))]
  for (const [position, id] of order.entries()) {
    if (known.get(id)!.position === position) continue
    const write = await who.service.from('essay_points').update({ position } as never).eq('firm_id', who.firmId).eq('document_id', essay.id).eq('id', id)
    if (write.error) throw new PlanError('database', 'The order could not be saved.')
  }
  return planWithStep(who, essay.id)
}

// ── The next step ────────────────────────────────────────────────────────────
// A task that names its essay (tasks.essay_id, a column only the server sets).

type StepRow = { id: string; title: string; owner: string; due_date: string | null; status: string; completed_on: string | null }
const STEP_COLUMNS = 'id, title, owner, due_date, status, completed_on'

export const stepFrom = (t: StepRow): NextStep => ({ id: t.id, what: t.title.slice(0, 200), whose: t.owner === 'student' ? 'student' : 'counselor', ...(t.due_date ? { due: t.due_date } : {}), done: t.status === 'done' || Boolean(t.completed_on) })

/** The essay's open step, the earliest due first. */
export async function openStep(db: Db, firmId: string, essayId: string): Promise<StepRow | undefined> {
  const { data, error } = await db.from('tasks').select(STEP_COLUMNS).eq('firm_id', firmId).eq('essay_id', essayId).neq('status', 'done').order('due_date', { ascending: true }).limit(1)
  // Before the migration the column is not there: no step, not a failure.
  if (error) return undefined
  return ((data ?? []) as StepRow[])[0]
}

/** The plan with its step laid in. */
export async function planWithStep(who: PlanCaller, essayId: string): Promise<EssayPlan> {
  const [plan, step] = await Promise.all([planFor(who, essayId), openStep(who.client, who.firmId, essayId)])
  return step ? { ...plan, step: stepFrom(step) } : plan
}

const addDays = (day: string, days: number): string => {
  const at = new Date(`${day}T12:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

async function insertStep(who: PlanCaller, essay: { id: string; studentId: string }, step: Pick<NextStep, 'what' | 'whose' | 'due'>): Promise<void> {
  const today = await firmToday(who.firmId)
  const write = await who.service.from('tasks').insert({
    firm_id: who.firmId,
    student_id: essay.studentId,
    essay_id: essay.id,
    title: step.what.replace(/\s+/g, ' ').trim().slice(0, 200),
    category: 'essay',
    owner: step.whose,
    due_date: step.due ?? addDays(today, STEP_DAYS),
    status: 'todo',
    source: 'counselor',
    created_on: today,
  } as never)
  if (write.error) throw new PlanError('database', 'The step could not be saved.')
}

/** A step the page states, when the essay has none open. Never in the way of the build: a step that cannot be saved is left out. */
async function setStepIfNone(who: PlanCaller, essay: { id: string; studentId: string }, step: Pick<NextStep, 'what' | 'whose' | 'due'>): Promise<void> {
  try {
    if (await openStep(who.client, who.firmId, essay.id)) return
    await insertStep(who, essay, step)
  } catch {
    log.warn('essay plan step not saved', {})
  }
}

/** `Set a step`, or change the one there: what, whose, and when. */
export async function setStep(who: PlanCaller, input: { documentId: string; what: string; whose: 'student' | 'counselor'; due?: string }): Promise<EssayPlan> {
  const { essay } = await load(who, input.documentId)
  const what = input.what.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!what) throw new PlanError('refused', 'Say what the step is.')
  const open = await openStep(who.client, who.firmId, essay.id)
  if (open) {
    const write = await who.service.from('tasks').update({ title: what, owner: input.whose, ...(input.due ? { due_date: input.due } : {}) } as never).eq('firm_id', who.firmId).eq('id', open.id).eq('essay_id', essay.id)
    if (write.error) throw new PlanError('database', 'The step could not be saved.')
  } else await insertStep(who, essay, { what, whose: input.whose, due: input.due })
  return planWithStep(who, essay.id)
}

/** Marks the essay's open step finished. `by` says who: a member, or the student through their link. */
export async function finishStep(service: Db, input: { firmId: string; essayId: string; today: string; by: 'counselor' | 'student' }): Promise<boolean> {
  const open = await openStep(service, input.firmId, input.essayId)
  if (!open) return false
  const write = await service.from('tasks').update({ status: 'done', completed_on: input.today, completed_by: input.by } as never).eq('firm_id', input.firmId).eq('id', open.id).eq('essay_id', input.essayId)
  return !write.error
}

/** A member finishes the step. */
export async function finishStepAsMember(who: PlanCaller, documentId: string): Promise<EssayPlan> {
  const { essay } = await load(who, documentId)
  if (!(await finishStep(who.service, { firmId: who.firmId, essayId: essay.id, today: await firmToday(who.firmId), by: 'counselor' }))) throw new PlanError('refused', 'This essay has no open step.')
  return planWithStep(who, essay.id)
}
