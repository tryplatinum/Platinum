// An essay's plan: the free page a person wrote, and (from Phase 4) what the
// assistant built from it. One row per essay in `essay_plans`, its points in
// `essay_points`.
//
// Saving the page stores what the person wrote and nothing else: no model is
// called here. The build is a separate step that only a member's press starts
// (server/essays/build.ts). Two people may write the page: the last save wins
// by paragraph, so a save made over a page someone else changed in the
// meantime keeps their other paragraphs.
//
// A story named on the page (`story:<id>` on a run) also becomes a `uses` link
// from the essay to that story, when the story is one of this student's and
// the writer may see it.
//
// A member's reads go through their own client. Every write is the server's,
// after the member's own read of the essay has succeeded. A student's side is
// server/student/plan.ts, which calls `writePlanPage` with the link's ids.

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mergeIncoming } from '../../shared/essayMerge.js'
import { PLAN_BODY_MAX, cleanText, docFromText, essayDoc, type Block, type EssayDoc, type EssayPlan, type PlanPoint } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export class PlanError extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'changed' | 'database',
    message: string,
  ) {
    super(message)
  }
}

export interface PlanRow {
  id: string
  firm_id: string
  student_id: string
  document_id: string
  body_rich: unknown
  body: string
  saved_by_user: string | null
  saved_by_student_id: string | null
  saved_at: string | null
  summary: string | null
  goal: string | null
  built_at: string | null
  built_from: string | null
  build_problem: string | null
  checked_at: string | null
  checked_version_id: string | null
  updated_at: string
}

export const PLAN_COLUMNS = 'id, firm_id, student_id, document_id, body_rich, body, saved_by_user, saved_by_student_id, saved_at, summary, goal, built_at, built_from, build_problem, checked_at, checked_version_id, updated_at'
const POINT_COLUMNS = 'id, text, story_id, state, made_by, position, in_draft, marked_by, checked_version_id, removed_at'

const failed = (): PlanError => new PlanError('database', 'The plan could not be read.')

let ids = 0
const newId = () => `n${Date.now().toString(36)}${(ids++).toString(36)}`

/** A mark of a saved page: the build remembers which page it read, so a page that changed since is known. */
export const pageMark = (body: string): string => createHash('sha256').update(body).digest('hex').slice(0, 40)

/** The page as the editor's document: the saved one while it still says what the clean text says, else the text. */
export function pageOf(row: Pick<PlanRow, 'body' | 'body_rich'> | null | undefined): EssayDoc {
  const rich = row?.body_rich ? essayDoc.safeParse(row.body_rich) : undefined
  if (rich?.success && cleanText(rich.data) === (row?.body ?? '')) return rich.data
  return docFromText(row?.body ?? '', newId)
}

/** The ids of the stories named in a page's text. */
export function storiesOnPage(page: EssayDoc): string[] {
  const found = new Set<string>()
  for (const block of page.blocks) {
    if (block.type !== 'paragraph') continue
    for (const run of block.runs) if (run.link?.startsWith('story:') && !run.suggestion) found.add(run.link.slice('story:'.length))
  }
  return [...found]
}

type PointRow = { id: string; text: string; story_id: string | null; state: string; made_by: string; position: number; in_draft: boolean; marked_by: string; checked_version_id: string | null; removed_at: string | null }

export const pointFrom = (p: PointRow): PlanPoint => ({
  id: p.id,
  text: p.text,
  ...(p.story_id ? { storyId: p.story_id } : {}),
  state: p.state === 'set_aside' ? 'set_aside' : 'tracked',
  madeBy: p.made_by === 'counselor' ? 'counselor' : 'assistant',
  order: p.position,
  inDraft: p.in_draft,
  markedBy: p.marked_by === 'counselor' ? 'counselor' : 'assistant',
  ...(p.checked_version_id ? { checkedVersionId: p.checked_version_id } : {}),
})

/** The plan as the screens read it. `savedBy` is a display name the caller worked out. */
export function planFrom(essayId: string, row: PlanRow | null, points: PointRow[], savedBy?: string): EssayPlan {
  const page = pageOf(row)
  return {
    essayId,
    page,
    pageText: row?.body ?? '',
    ...(row?.saved_at ? { savedAt: row.saved_at } : {}),
    ...(savedBy ? { savedBy } : {}),
    ...(row?.saved_by_student_id ? { savedByKind: 'student' as const } : row?.saved_by_user ? { savedByKind: 'counselor' as const } : {}),
    ...(row?.summary ? { summary: row.summary } : {}),
    ...(row?.goal ? { goal: row.goal } : {}),
    ...(row?.built_at ? { builtAt: row.built_at } : {}),
    changedSinceBuild: Boolean(row?.built_at && row.built_from !== pageMark(row.body)),
    ...(row?.build_problem === 'failed' || row?.build_problem === 'allowance' ? { buildProblem: row.build_problem } : {}),
    points: points
      .filter((p) => !p.removed_at)
      .sort((a, b) => a.position - b.position)
      .map(pointFrom),
    ...(row?.checked_at ? { checkedAt: row.checked_at } : {}),
  }
}

export interface PlanCaller {
  firmId: string
  userId: string
  client: Db
  service: Db
}

/** The essay, read as the member: another firm's, or one in a folder closed to them, is not found. */
async function essayOf(who: PlanCaller, documentId: string): Promise<{ id: string; student_id: string }> {
  const { data, error } = await who.client.from('documents').select('id, student_id, kind').eq('firm_id', who.firmId).eq('id', documentId).maybeSingle()
  if (error) throw failed()
  if (!data || data.kind !== 'essay' || !data.student_id) throw new PlanError('not_found', 'That essay was not found.')
  return { id: data.id, student_id: data.student_id }
}

/** Who last saved the page, by first name. */
async function saverName(db: Db, firmId: string, row: PlanRow | null): Promise<string | undefined> {
  if (row?.saved_by_student_id) {
    const { data } = await db.from('students').select('first_name').eq('firm_id', firmId).eq('id', row.saved_by_student_id).maybeSingle()
    return data?.first_name?.trim() || undefined
  }
  if (row?.saved_by_user) {
    const { data } = await db.from('firm_members').select('display_name').eq('firm_id', firmId).eq('user_id', row.saved_by_user).maybeSingle()
    return data?.display_name?.trim().split(/\s+/)[0] || undefined
  }
  return undefined
}

/** An essay's plan for a member. An essay with no plan yet answers an empty page. */
export async function planFor(who: PlanCaller, documentId: string): Promise<EssayPlan> {
  const essay = await essayOf(who, documentId)
  const [plan, points] = await Promise.all([
    who.client.from('essay_plans').select(PLAN_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).maybeSingle(),
    who.client.from('essay_points').select(POINT_COLUMNS).eq('firm_id', who.firmId).eq('document_id', essay.id).limit(200),
  ])
  if (plan.error || points.error) throw failed()
  const row = (plan.data as PlanRow | null) ?? null
  return planFrom(essay.id, row, (points.data ?? []) as PointRow[], await saverName(who.client, who.firmId, row))
}

// ── Saving the page ──────────────────────────────────────────────────────────

const sameBlocks = (a: readonly Block[], b: readonly Block[]): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * The page to store: what the writer sent, unless the stored page changed
 * since the writer read it (`base` is what they read). Then the two are put
 * together paragraph by paragraph, and where both changed one paragraph the
 * writer's stays: the last save wins by paragraph.
 */
export function pageToStore(stored: EssayDoc | undefined, input: { page: EssayDoc; base?: EssayDoc }): EssayDoc {
  if (!stored || (input.base && sameBlocks(stored.blocks, input.base.blocks))) return input.page
  // A save that does not say what it was read as cannot be put together with a page that already has words: it would replace them.
  if (!input.base) {
    if (!cleanText(stored).trim()) return input.page
    throw new PlanError('changed', 'This plan has been written on since you opened it. Open it again before saving.')
  }
  return mergeIncoming({ base: input.base, mine: input.page, theirs: stored }).doc
}

/**
 * `She lit up` as the stored page has it, paragraph by paragraph (by block id):
 * what a student's save stores, so a student can neither set nor clear the
 * counselor's mark, and a paragraph they edited keeps it.
 */
export function litAsStored(stored: EssayDoc | undefined, page: EssayDoc): EssayDoc {
  const lit = new Set((stored?.blocks ?? []).flatMap((b) => (b.type === 'paragraph' && b.lit ? [b.id] : [])))
  return {
    ...page,
    blocks: page.blocks.map((b) => {
      if (b.type !== 'paragraph') return b
      const { lit: _lit, ...rest } = b
      return lit.has(b.id) ? { ...rest, lit: true } : rest
    }),
  }
}

export interface PlanWriter {
  firmId: string
  studentId: string
  documentId: string
  /** Exactly one of these: who is saving. */
  user?: string
  student?: string
  /** The stories this writer may link: every story of the student for a member; the kept ones they may see for a student. */
  storyIds: ReadonlySet<string>
}

/**
 * Stores the page and links the stories named on it. Calls no model. The
 * built parts of the row (summary, goal, points) are left as they are: the
 * page's mark no longer matching `built_from` is how a later read knows the
 * page changed since the build.
 */
export async function writePlanPage(service: Db, writer: PlanWriter, input: { page: EssayDoc; base?: EssayDoc }): Promise<PlanRow> {
  // The row is written only as it was read: when someone else's save lands in between, this one is read and put together again.
  let row: PlanRow | null = null
  let page: EssayDoc = input.page
  for (let attempt = 0; attempt < 4 && !row; attempt++) {
    const had = await service.from('essay_plans').select(PLAN_COLUMNS).eq('firm_id', writer.firmId).eq('document_id', writer.documentId).maybeSingle()
    if (had.error) throw failed()
    const old = (had.data as PlanRow | null) ?? null
    page = pageToStore(old ? pageOf(old) : undefined, input)
    // The counselor's `She lit up` marks are theirs: a student's save keeps them as they were.
    if (writer.student) page = litAsStored(old ? pageOf(old) : undefined, page)
    const body = cleanText(page)
    if (body.length > PLAN_BODY_MAX) throw new PlanError('refused', `A plan page is kept up to ${PLAN_BODY_MAX.toLocaleString('en-US')} characters.`)
    const patch = { body_rich: page, body, saved_by_user: writer.user ?? null, saved_by_student_id: writer.student ?? null, saved_at: new Date().toISOString() }
    if (old) {
      const mine = service.from('essay_plans').update(patch as never).eq('firm_id', writer.firmId).eq('id', old.id)
      const write = await (old.saved_at ? mine.eq('saved_at', old.saved_at) : mine.is('saved_at', null)).select(PLAN_COLUMNS)
      if (write.error) throw new PlanError('database', 'The plan could not be saved.')
      row = ((write.data ?? []) as PlanRow[])[0] ?? null
    } else {
      const write = await service.from('essay_plans').insert({ firm_id: writer.firmId, student_id: writer.studentId, document_id: writer.documentId, ...patch } as never).select(PLAN_COLUMNS).single()
      // Two first saves at once: the other made the row, and this one goes round again over it.
      if (write.error && write.error.code !== '23505') throw new PlanError('database', 'The plan could not be saved.')
      row = write.error ? null : (write.data as PlanRow | null)
    }
  }
  if (!row) throw new PlanError('database', 'The plan could not be saved.')

  // A story named on the page is used by the essay. A link that cannot be made does not undo the save.
  const named = storiesOnPage(page).filter((id) => writer.storyIds.has(id))
  if (named.length) {
    const links = named.map((id) => ({ firm_id: writer.firmId, student_id: writer.studentId, from_kind: 'essay', from_id: writer.documentId, to_kind: 'story', to_id: id, relation: 'uses', made_by_user: writer.user ?? null, made_by_student_id: writer.student ?? null }))
    await service.from('workspace_links').upsert(links as never, { onConflict: 'from_kind,from_id,to_kind,to_id,relation', ignoreDuplicates: true })
  }
  return row
}

/** A member saves the plan page. */
export async function savePlanPage(who: PlanCaller, input: { documentId: string; page: EssayDoc; base?: EssayDoc }): Promise<EssayPlan> {
  const essay = await essayOf(who, input.documentId)
  const stories = await who.client.from('student_stories').select('id').eq('firm_id', who.firmId).eq('student_id', essay.student_id).limit(500)
  if (stories.error) throw failed()
  await writePlanPage(who.service, { firmId: who.firmId, studentId: essay.student_id, documentId: essay.id, user: who.userId, storyIds: new Set((stories.data ?? []).map((s) => s.id)) }, input)
  return planFor(who, essay.id)
}
