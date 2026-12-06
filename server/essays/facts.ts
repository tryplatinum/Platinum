// What the lists say about a student's essays, as far as only the server
// knows it: the prompt kind, the limit's unit and the essay's own deadline
// (columns the store never sends), the count of the current text, the plan's
// state, the next step, the versions as dated changes, what the essay was
// started from, what this counselor has seen, and a student's question that
// has no answer yet. The browser puts these together with what the store
// already holds (the name, the college, the status) in src/lib/essayFacts.ts,
// and the pure functions in src/lib/essayProgress.ts read the result.
//
// Every read is the member's own, so row level security decides the firm and
// the folders. Nothing is written and no model is called.

import type { SupabaseClient } from '@supabase/supabase-js'
import { diffCounts, wordDiff } from '../../shared/essays.js'
import { PROMPT_KINDS, type EssayServerFacts, type EssayVersionFact, type PromptKind } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export class FactsError extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'database',
    message: string,
  ) {
    super(message)
  }
}

const failed = (): FactsError => new FactsError('database', 'The essays could not be read.')

/** Versions whose words are compared exactly: the ones a list shows day by day. Older ones are told by their counts. */
const EXACT_DAYS = 15
const VERSIONS_MAX = 2000
const BODIES_MAX = 300

type EssayRow = { id: string; student_id: string | null; name: string; current_version_id: string | null; essay_prompt_kind: string | null; essay_limit_unit: string | null; essay_deadline: string | null }
type VersionRow = { id: string; document_id: string; created_at: string; word_count: number; author_user: string | null; author_student_id: string | null; name: string | null }
type PlanRow = { document_id: string; body: string; saved_at: string | null; built_at: string | null }
type PointRow = { document_id: string; state: string; in_draft: boolean; removed_at: string | null }
type TaskRow = { id: string; essay_id: string | null; title: string; owner: string; due_date: string | null; status: string; completed_on: string | null; completed_by: string | null; updated_at: string | null }
type ReviewRow = { id: string; document_id: string; finished_at: string | null }
type ReviewItemRow = { review_id: string | null; state: string }
type ViewRow = { document_id: string; last_seen_at: string; last_seen_version_id: string | null }
type CommentRow = { document_id: string; body: string; kind: string; created_at: string }
type LinkRow = { from_id: string; to_id: string }

const kindOf = (value: string | null): PromptKind | undefined => ((PROMPT_KINDS as readonly string[]).includes(value ?? '') ? (value as PromptKind) : undefined)

/**
 * A version as a dated change. `before` is the version saved before it. With
 * both texts the words added and cut are counted exactly; without them they
 * are the difference of the two counts, which is right for the lists' older
 * lines ("412 words on Nov 2").
 */
export function versionFact(v: VersionRow, before: VersionRow | undefined, bodies: ReadonlyMap<string, string>, unit: 'words' | 'characters'): EssayVersionFact {
  const text = bodies.get(v.id)
  const was = before ? bodies.get(before.id) : ''
  const exact = text !== undefined && was !== undefined ? diffCounts(wordDiff(was, text)) : undefined
  const change = v.word_count - (before?.word_count ?? 0)
  return {
    id: v.id,
    createdAt: v.created_at,
    authorKind: v.author_student_id ? 'student' : v.author_user ? 'counselor' : 'other',
    count: unit === 'characters' && text !== undefined ? text.length : v.word_count,
    added: exact ? exact.added : Math.max(0, change),
    cut: exact ? exact.removed : Math.max(0, -change),
    ...(v.name ? { name: v.name } : {}),
  }
}

/** A student's message in an essay's chat that no counselor has written after. */
export function openQuestion(comments: readonly CommentRow[]): { body: string; at: string } | undefined {
  const said = comments.filter((c) => c.kind === 'student' || c.kind === 'counselor').sort((a, b) => a.created_at.localeCompare(b.created_at))
  const last = said.at(-1)
  return last?.kind === 'student' ? { body: last.body.slice(0, 300), at: last.created_at } : undefined
}

/** The facts of every essay of one student, for the member asking. */
/** The most students one queue read covers. Past it the queue shows the ones read and the page says so. */
export const QUEUE_STUDENTS_MAX = 80

/**
 * The same facts for every student the caller can read who has an essay and is
 * not archived: the `Essays` queue. Each student's essays are read as
 * `essayFactsFor` reads them, a few students at a time, as the caller.
 */
export async function essayFactsForAll(who: { firmId: string; userId: string; client: Db }, now = Date.now()): Promise<{ facts: EssayServerFacts[]; more: boolean }> {
  const db = who.client
  const [essays, archived] = await Promise.all([
    db.from('documents').select('student_id').eq('firm_id', who.firmId).eq('kind', 'essay').limit(5000),
    db.from('students').select('id').eq('firm_id', who.firmId).eq('archived', true).limit(5000),
  ])
  if (essays.error || archived.error) throw failed()
  const gone = new Set((archived.data ?? []).map((s) => s.id))
  const students = [...new Set((essays.data ?? []).map((e) => e.student_id).filter((id): id is string => Boolean(id) && !gone.has(id as string)))]
  const taken = students.slice(0, QUEUE_STUDENTS_MAX)
  const facts: EssayServerFacts[] = []
  for (let i = 0; i < taken.length; i += 6) {
    const part = await Promise.all(taken.slice(i, i + 6).map((id) => essayFactsFor(who, id, now).catch(() => [] as EssayServerFacts[])))
    facts.push(...part.flat())
  }
  return { facts, more: students.length > taken.length }
}

export async function essayFactsFor(who: { firmId: string; userId: string; client: Db }, studentId: string, now = Date.now()): Promise<EssayServerFacts[]> {
  const db = who.client
  const student = await db.from('students').select('id').eq('firm_id', who.firmId).eq('id', studentId).maybeSingle()
  if (student.error) throw failed()
  if (!student.data) throw new FactsError('not_found', 'That student was not found.')

  let essays: EssayRow[]
  {
    const full = await db.from('documents').select('id, student_id, name, current_version_id, essay_prompt_kind, essay_limit_unit, essay_deadline').eq('firm_id', who.firmId).eq('student_id', studentId).eq('kind', 'essay').limit(200)
    if (full.error) {
      // Before the migration the three columns are not there: the essays are still listed, without them.
      const old = await db.from('documents').select('id, student_id, name, current_version_id').eq('firm_id', who.firmId).eq('student_id', studentId).eq('kind', 'essay').limit(200)
      if (old.error) throw failed()
      essays = ((old.data ?? []) as Omit<EssayRow, 'essay_prompt_kind' | 'essay_limit_unit' | 'essay_deadline'>[]).map((e) => ({ ...e, essay_prompt_kind: null, essay_limit_unit: null, essay_deadline: null }))
    } else essays = (full.data ?? []) as EssayRow[]
  }
  if (essays.length === 0) return []
  const ids = essays.map((e) => e.id)

  // The tables of the essay workspace may not be there yet: each of those reads answers nothing then, and the list still shows.
  const soft = async <T>(run: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
    const { data, error } = await run
    return error ? [] : ((data ?? []) as T[])
  }
  const [versionsRead, plans, points, tasks, views, comments, links, reviews] = await Promise.all([
    db.from('essay_versions').select('id, document_id, created_at, word_count, author_user, author_student_id, name').eq('firm_id', who.firmId).in('document_id', ids).order('created_at', { ascending: false }).limit(VERSIONS_MAX),
    soft<PlanRow>(db.from('essay_plans').select('document_id, body, saved_at, built_at').eq('firm_id', who.firmId).in('document_id', ids)),
    soft<PointRow>(db.from('essay_points').select('document_id, state, in_draft, removed_at').eq('firm_id', who.firmId).in('document_id', ids).limit(2000)),
    soft<TaskRow>(db.from('tasks').select('id, essay_id, title, owner, due_date, status, completed_on, completed_by, updated_at').eq('firm_id', who.firmId).eq('student_id', studentId).in('essay_id', ids).limit(500)),
    soft<ViewRow>(db.from('essay_views').select('document_id, last_seen_at, last_seen_version_id').eq('firm_id', who.firmId).eq('viewer_kind', 'counselor').eq('viewer_user', who.userId).in('document_id', ids)),
    soft<CommentRow>(db.from('essay_comments').select('document_id, body, kind, created_at').eq('firm_id', who.firmId).in('document_id', ids).in('kind', ['student', 'counselor']).order('created_at', { ascending: false }).limit(400)),
    soft<LinkRow>(db.from('workspace_links').select('from_id, to_id').eq('firm_id', who.firmId).eq('relation', 'started_from').eq('from_kind', 'essay').eq('to_kind', 'essay').in('from_id', ids)),
    soft<ReviewRow>(db.from('essay_reviews').select('id, document_id, finished_at').eq('firm_id', who.firmId).in('document_id', ids).not('finished_at', 'is', null).order('finished_at', { ascending: false }).limit(200)),
  ])
  // The counts of each finished review: what was handled, of what was written.
  const finishedIds = reviews.map((r) => r.id)
  const reviewItems = finishedIds.length ? await soft<ReviewItemRow>(db.from('essay_review_items').select('review_id, state').eq('firm_id', who.firmId).in('review_id', finishedIds).limit(2000)) : []
  if (versionsRead.error) throw failed()
  // Read newest first so a long history loses its oldest, never its newest; used oldest first.
  const versions = ((versionsRead.data ?? []) as VersionRow[]).slice().reverse()

  // The texts of the versions a list shows day by day, each with the one before it, and of each essay's current version.
  const byEssay = new Map<string, VersionRow[]>()
  for (const v of versions) byEssay.set(v.document_id, [...(byEssay.get(v.document_id) ?? []), v])
  const since = new Date(now - EXACT_DAYS * 86_400_000).toISOString()
  const wanted = new Set<string>()
  for (const list of byEssay.values()) {
    list.forEach((v, i) => {
      if (v.created_at < since) return
      wanted.add(v.id)
      if (i > 0) wanted.add(list[i - 1].id)
    })
  }
  for (const e of essays) if (e.current_version_id && e.essay_limit_unit === 'characters') wanted.add(e.current_version_id)
  const bodies = new Map<string, string>()
  if (wanted.size) {
    const read = await db.from('essay_versions').select('id, body').eq('firm_id', who.firmId).in('id', [...wanted].slice(-BODIES_MAX))
    if (!read.error) for (const row of (read.data ?? []) as { id: string; body: string }[]) bodies.set(row.id, row.body)
  }

  const names = new Map(essays.map((e) => [e.id, e.name]))
  return essays.map((e): EssayServerFacts => {
    const unit = e.essay_limit_unit === 'characters' ? 'characters' : 'words'
    const list = byEssay.get(e.id) ?? []
    const facts = list.map((v, i) => versionFact(v, list[i - 1], bodies, unit))
    const current = facts.find((v) => v.id === e.current_version_id) ?? facts.at(-1)
    const plan = plans.find((p) => p.document_id === e.id)
    const tracked = points.filter((p) => p.document_id === e.id && !p.removed_at && p.state !== 'set_aside')
    const steps = tasks.filter((t) => t.essay_id === e.id).sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
    const open = steps.find((t) => t.status !== 'done' && !t.completed_on)
    const view = views.find((v) => v.document_id === e.id)
    const from = links.find((l) => l.from_id === e.id)
    const question = openQuestion(comments.filter((c) => c.document_id === e.id))
    // Told once: a review or a step finished after this counselor last opened the essay.
    const unseen = (at: string | null | undefined): at is string => Boolean(at) && (!view || at! > view.last_seen_at)
    const finished = reviews.find((r) => r.document_id === e.id && unseen(r.finished_at))
    const sentItems = finished ? reviewItems.filter((i) => i.review_id === finished.id && i.state !== 'text_changed') : []
    const stepDone = steps.filter((t) => t.status === 'done' && t.completed_by === 'student' && unseen(t.updated_at)).map((t) => t.updated_at!).sort().at(-1)
    const kind = kindOf(e.essay_prompt_kind)
    return {
      id: e.id,
      ...(kind ? { promptKind: kind } : {}),
      limitUnit: unit,
      ...(e.essay_deadline ? { deadline: e.essay_deadline } : {}),
      count: current?.count ?? 0,
      hasPlan: Boolean(plan?.body.trim()),
      ...(plan?.built_at && tracked.length ? { plan: { done: tracked.filter((p) => p.in_draft).length, total: tracked.length } } : {}),
      ...(plan?.saved_at ? { planSavedAt: plan.saved_at } : {}),
      ...(open ? { step: { id: open.id, what: open.title.slice(0, 200), whose: open.owner === 'student' ? ('student' as const) : ('counselor' as const), ...(open.due_date ? { due: open.due_date } : {}), done: false } } : {}),
      versions: facts,
      ...(from && names.has(from.to_id) ? { startedFrom: { id: from.to_id, name: names.get(from.to_id)! } } : {}),
      ...(view ? { seenAt: view.last_seen_at, ...(view.last_seen_version_id ? { seenVersionId: view.last_seen_version_id } : {}) } : {}),
      // A question the counselor has already opened the essay after is still a question until someone answers it.
      ...(question ? { question } : {}),
      ...(finished ? { reviewFinished: { at: finished.finished_at!, handled: sentItems.filter((i) => i.state !== 'open').length, total: sentItems.length } } : {}),
      ...(stepDone ? { stepFinishedAt: stepDone } : {}),
    }
  })
}

/**
 * An essay's chat for the assistant's get_essay_chat: who said what and when, newest last. Read as the member. The firm's
 * own notes and the old AI notes are left out, so nothing the firm kept to itself can find its way into a proposed message.
 */
export async function essayChatFor(who: { firmId: string; client: Db }, documentId: string, limit = 40): Promise<{ from: 'student' | 'counselor'; at: string; body: string; aboutWords: boolean; resolved: boolean }[]> {
  const read = await who.client.from('essay_comments').select('body, kind, created_at, quote, resolved_at, counselor_only').eq('firm_id', who.firmId).eq('document_id', documentId).in('kind', ['student', 'counselor']).order('created_at', { ascending: false }).limit(limit)
  if (read.error) throw failed()
  return ((read.data ?? []) as { body: string; kind: string; created_at: string; quote: string; resolved_at: string | null; counselor_only: boolean | null }[])
    .filter((c) => c.counselor_only !== true)
    .reverse()
    .map((c) => ({ from: c.kind === 'student' ? ('student' as const) : ('counselor' as const), at: c.created_at, body: c.body, aboutWords: c.quote.length > 0, resolved: Boolean(c.resolved_at) }))
}

// ── The three things `New essay` asks that the store does not save ───────────

export interface EssayDetails {
  documentId: string
  promptKind?: PromptKind | null
  limitUnit?: 'words' | 'characters' | null
  /** YYYY-MM-DD. */
  deadline?: string | null
}

/**
 * Sets an essay's prompt kind, the unit of its limit and its own deadline.
 * These columns are the server's: the essay is read as the member first, and
 * only then written.
 */
export async function setEssayDetails(who: { firmId: string; client: Db; service: Db }, input: EssayDetails): Promise<{ saved: true }> {
  const { data, error } = await who.client.from('documents').select('id, kind, student_id').eq('firm_id', who.firmId).eq('id', input.documentId).maybeSingle()
  if (error) throw failed()
  if (!data || data.kind !== 'essay' || !data.student_id) throw new FactsError('not_found', 'That essay was not found.')
  const patch = {
    ...(input.promptKind !== undefined ? { essay_prompt_kind: input.promptKind } : {}),
    ...(input.limitUnit !== undefined ? { essay_limit_unit: input.limitUnit } : {}),
    ...(input.deadline !== undefined ? { essay_deadline: input.deadline } : {}),
  }
  if (Object.keys(patch).length === 0) return { saved: true }
  const write = await who.service.from('documents').update(patch as never).eq('firm_id', who.firmId).eq('id', data.id)
  if (write.error) throw new FactsError('database', 'The essay’s details could not be saved.')
  return { saved: true }
}
