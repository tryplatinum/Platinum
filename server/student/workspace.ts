// A student's side of the essay workspace: the plan page of one of their
// shared essays, and their stories. Service role, always filtered by the
// link's firm and student (see scope.ts).
//
//   * The plan page: of a shared essay only; an essay that is not shared
//     answers like one that does not exist. A story named on the page that
//     the student may not see is given as plain words, never as a link, so
//     neither its id nor that it is a story reaches them. A note the
//     assistant added says only that it is a note, never where it came from.
//   * Stories: only kept ones marked for the student to see. A story the
//     student writes is theirs: always visible to them, and only theirs to
//     change here.
//
// Nothing here calls a model: a student's save stores what they wrote and
// stops. No member's id reaches the student.

import type { EssayDoc, LinkGroup, LinkKind, Review, Story } from '../../shared/essayWorkspace.js'
import { PLAN_SAVE_GAP_SECONDS, STORIES_PER_DAY, type StudentPlan, type StudentStory } from '../../shared/studentApi.js'
import { linksFor } from '../essays/links.js'
import { reviewsFrom, type ItemRow } from '../essays/reviews.js'
import { PlanError, PLAN_COLUMNS, pageOf, writePlanPage, type PlanRow } from '../essays/plan.js'
import { STORY_COLUMNS, StoryError, storyFrom, storyText, type StoryRow } from '../essays/stories.js'
import { serviceClient } from '../supabase.js'
import type { Link } from '../studentLink.js'
import { sharedEssays } from './essays.js'
import { StudentActionError, countOf, failed, hoursAgo, mine, secondsAgo, type Db } from './scope.js'

const notFound = () => new StudentActionError(404, 'not_found', 'That essay is not on your list. Refresh the page.')
const noStory = () => new StudentActionError(404, 'not_found', 'That story is not on your list. Refresh the page.')

/** Turns the shared code's refusals into what a student is told. */
function told(error: unknown): never {
  if (error instanceof PlanError || error instanceof StoryError) {
    if (error.code === 'refused') throw new StudentActionError(400, 'bad_request', error.message)
    if (error.code === 'not_found') throw notFound()
    if (error.code === 'changed') throw new StudentActionError(409, 'changed', error.message)
  }
  throw error
}

/** The ids of the kept stories this student may see. */
async function visibleStories(db: Db, link: Link): Promise<StoryRow[]> {
  const { data, error } = await mine(link, db.from('student_stories').select(STORY_COLUMNS)).eq('status', 'kept').eq('student_can_see', true).order('created_at', { ascending: true }).limit(500)
  if (error) throw failed('student stories read', error)
  // The query asked for kept and visible; the filter makes sure, whatever the query did.
  return ((data ?? []) as StoryRow[]).filter((s) => s.status === 'kept' && s.student_can_see === true && s.student_id === link.studentId)
}

export const STUDENT_NOTE_CAPTION = 'A note from the assistant'

/** The page with every story the student may not see turned back into plain words., and every note's source left out. */
export function pageForStudent(page: EssayDoc, visible: ReadonlySet<string>): EssayDoc {
  return {
    ...page,
    blocks: page.blocks.map((block) => {
      if (block.type !== 'paragraph') return block
      // `She lit up` is the counselor's note about the student: never sent to the student.
      const { lit: _lit, ...unmarked } = block
      return {
        ...unmarked,
        // Where a note came from can name a story or a meeting the student does not see: they are told only that it is a note.
        ...(block.noteSource ? { noteSource: STUDENT_NOTE_CAPTION } : {}),
        runs: block.runs.map((run) => {
          // A run's own note line is a note's source too: never sent.
          const plain = { ...run }
          delete plain.note
          if (!run.link?.startsWith('story:') || visible.has(run.link.slice('story:'.length))) return plain
          delete plain.link
          return plain
        }),
      }
    }),
  }
}

async function planRow(db: Db, link: Link, essayId: string): Promise<PlanRow | null> {
  const { data, error } = await mine(link, db.from('essay_plans').select(PLAN_COLUMNS)).eq('document_id', essayId).maybeSingle()
  if (error) throw failed('student plan read', error)
  return (data as PlanRow | null) ?? null
}

type BuiltPoint = { id: string; text: string; story_id: string | null; state: string; position: number; in_draft: boolean; removed_at: string | null }

/** The built parts of a plan as a student reads them: the points and the essay's open step. A table not there yet is nothing built. */
async function builtFor(db: Db, link: Link, essayId: string, visible: ReadonlySet<string>): Promise<Pick<StudentPlan, 'points' | 'step'>> {
  const [points, steps] = await Promise.all([
    mine(link, db.from('essay_points').select('id, text, story_id, state, position, in_draft, removed_at')).eq('document_id', essayId).limit(200),
    mine(link, db.from('tasks').select('title, owner, due_date, status')).eq('essay_id', essayId).neq('status', 'done').order('due_date', { ascending: true }).limit(1),
  ])
  const open = steps.error ? undefined : ((steps.data ?? []) as { title: string; owner: string; due_date: string | null }[])[0]
  return {
    points: points.error
      ? []
      : ((points.data ?? []) as BuiltPoint[])
          .filter((p) => !p.removed_at)
          .sort((a, b) => a.position - b.position)
          // Never who made or marked a line, and a story the student may not see is not named.
          .map((p) => ({ id: p.id, text: p.text, ...(p.story_id && visible.has(p.story_id) ? { storyId: p.story_id } : {}), state: p.state === 'set_aside' ? ('set_aside' as const) : ('tracked' as const), inDraft: p.in_draft })),
    ...(open ? { step: { what: open.title.slice(0, 200), mine: open.owner === 'student', ...(open.due_date ? { due: open.due_date } : {}) } } : {}),
  }
}

function planFor(essayId: string, row: PlanRow | null, visible: ReadonlySet<string>, built: Pick<StudentPlan, 'points' | 'step'> = { points: [] }): StudentPlan {
  const page = pageForStudent(pageOf(row), visible)
  return {
    essayId,
    page,
    ...(row?.saved_at ? { savedAt: row.saved_at } : {}),
    ...(row?.saved_by_student_id ? { savedByKind: 'student' as const } : row?.saved_by_user ? { savedByKind: 'counselor' as const } : {}),
    // The summary and the goal only once built. Why a build failed, and whether the page changed since, are the counselor's to know.
    ...(row?.built_at && row.summary ? { summary: row.summary } : {}),
    ...(row?.built_at && row.goal ? { goal: row.goal } : {}),
    ...(row?.built_at ? { builtAt: row.built_at } : {}),
    ...built,
  }
}

/** The plan page of one shared essay. An essay with no plan yet answers an empty page. */
export async function getPlan(link: Link, essayId: string): Promise<StudentPlan> {
  const db = serviceClient()
  const [essay] = await sharedEssays(db, link, essayId)
  if (!essay) throw notFound()
  const [row, stories] = await Promise.all([planRow(db, link, essay.id), visibleStories(db, link)])
  const visible = new Set(stories.map((s) => s.id))
  return planFor(essay.id, row, visible, await builtFor(db, link, essay.id, visible))
}

/** `I finished this step`: the student's own open step of a shared essay. A counselor's step is not theirs to finish. Calls no model. */
export async function finishMyStep(link: Link, essayId: string, today: string): Promise<StudentPlan> {
  const db = serviceClient()
  const [essay] = await sharedEssays(db, link, essayId)
  if (!essay) throw notFound()
  const { data, error } = await mine(link, db.from('tasks').select('id, owner')).eq('essay_id', essay.id).neq('status', 'done').order('due_date', { ascending: true }).limit(1)
  if (error) throw failed('student step read', error)
  const open = ((data ?? []) as { id: string; owner: string }[])[0]
  if (!open || open.owner !== 'student') throw new StudentActionError(400, 'bad_request', 'There is no step of yours to finish on this essay.')
  const write = await mine(link, db.from('tasks').update({ status: 'done', completed_on: today, completed_by: 'student' } as never)).eq('id', open.id).eq('essay_id', essay.id).eq('owner', 'student')
  if (write.error) throw failed('student step finish', write.error)
  return getPlan(link, essay.id)
}

/**
 * The student saves the plan page. What they wrote is stored, merged by
 * paragraph with whatever was saved since they read it, and that is all: no
 * model reads it until a counselor opens the essay.
 */
export async function savePlan(link: Link, input: { essayId: string; page: EssayDoc; base?: EssayDoc }): Promise<StudentPlan> {
  const db = serviceClient()
  const [essay] = await sharedEssays(db, link, input.essayId)
  if (!essay) throw notFound()
  const [had, stories] = await Promise.all([planRow(db, link, essay.id), visibleStories(db, link)])
  if (had?.saved_by_student_id && had.saved_at && had.saved_at > secondsAgo(PLAN_SAVE_GAP_SECONDS)) throw new StudentActionError(429, 'too_soon', 'Saved a moment ago. It saves again in a few seconds.')
  const visible = new Set(stories.map((s) => s.id))
  // What the student read had the stories they may not see as plain words. The page stored still has them
  // as links, so the student's copy is always put together with it paragraph by paragraph: a paragraph the
  // student did not touch keeps its link.
  const base = input.base ?? (had ? pageForStudent(pageOf(had), visible) : undefined)
  try {
    const row = await writePlanPage(db, { firmId: link.firmId, studentId: link.studentId, documentId: essay.id, student: link.studentId, storyIds: visible }, { page: input.page, base })
    return planFor(essay.id, row, visible, await builtFor(db, link, essay.id, visible))
  } catch (error) {
    return told(error)
  }
}

// ── Stories ──────────────────────────────────────────────────────────────────

const forStudent = (row: StoryRow): StudentStory => {
  const s: Story = storyFrom(row)
  return {
    id: s.id,
    title: s.title,
    body: s.body,
    ...(s.bodyRich ? { bodyRich: s.bodyRich } : {}),
    mine: row.source === 'student',
    createdAt: s.createdAt,
    ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}),
  }
}

export async function listStories(link: Link): Promise<StudentStory[]> {
  return (await visibleStories(serviceClient(), link)).map(forStudent)
}

/** A story the student writes. It is kept, and theirs to see, at once. */
export async function addStory(link: Link, input: { title: string; body?: string; bodyRich?: EssayDoc }): Promise<StudentStory> {
  const db = serviceClient()
  const today = await mine(link, db.from('student_stories').select('id', { count: 'exact', head: true })).eq('source', 'student').gte('created_at', hoursAgo(24))
  if (countOf(today, 'student story count') >= STORIES_PER_DAY) throw new StudentActionError(429, 'rate_limited', `You have added ${STORIES_PER_DAY} stories today, which is the limit. Add the rest tomorrow.`)
  let text: ReturnType<typeof storyText>
  try {
    text = storyText({ title: input.title, body: input.body ?? (input.bodyRich ? undefined : ''), bodyRich: input.bodyRich })
  } catch (error) {
    return told(error)
  }
  const { data, error } = await db
    .from('student_stories')
    .insert({ firm_id: link.firmId, student_id: link.studentId, ...text, source: 'student', status: 'kept', kept_at: new Date().toISOString(), student_can_see: true, author_student_id: link.studentId } as never)
    .select(STORY_COLUMNS)
    .single()
  if (error || !data) throw failed('student story write', error ?? { message: 'no row' })
  return forStudent(data as StoryRow)
}

/** The student changes a story they wrote. A counselor's story is read only here. */
export async function editStory(link: Link, input: { storyId: string; title?: string; body?: string; bodyRich?: EssayDoc; updatedAt?: string }): Promise<StudentStory> {
  const db = serviceClient()
  const row = (await visibleStories(db, link)).find((s) => s.id === input.storyId)
  if (!row) throw noStory()
  if (row.source !== 'student' || row.author_student_id !== link.studentId) throw new StudentActionError(403, 'refused', 'Your counselor wrote this story. Ask them to change it.')
  let text: ReturnType<typeof storyText>
  try {
    text = storyText(input)
  } catch (error) {
    return told(error)
  }
  if (Object.keys(text).length === 0) return forStudent(row)
  let write = mine(link, db.from('student_stories').update(text as never)).eq('id', row.id).eq('source', 'student')
  if (input.updatedAt) write = write.eq('updated_at', input.updatedAt)
  const { data, error } = await write.select(STORY_COLUMNS)
  if (error) throw failed('student story write', error)
  const saved = (data as StoryRow[] | null)?.[0]
  if (!saved) throw new StudentActionError(409, 'changed', 'This story was changed somewhere else. Reload it before saving again.')
  return forStudent(saved)
}

// ── Links ────────────────────────────────────────────────────────────────────

/**
 * What is linked to one of the student's shared essays, or to a story they
 * may see. Anything else answers like a document that does not exist, and the
 * read itself leaves out every target the student may not see.
 */
export async function listLinks(link: Link, kind: LinkKind, id: string): Promise<LinkGroup[]> {
  const db = serviceClient()
  const essays = new Set((await sharedEssays(db, link)).map((e) => e.id))
  if (kind === 'essay' && !essays.has(id)) throw notFound()
  if (kind === 'story' && !(await visibleStories(db, link)).some((s) => s.id === id)) throw noStory()
  return linksFor({ kind: 'student', firmId: link.firmId, studentId: link.studentId, db, essays }, kind, id)
}

// ── Reviews ──────────────────────────────────────────────────────────────────

/**
 * The reviews sent to this student on one shared essay, each with its items.
 * Only what was sent: an item still held by a counselor, or one that was never
 * written because the words changed, has no row a student is given. No
 * member's id reaches the student, only the name a counselor signs with.
 */
export async function listReviews(link: Link, essayId: string): Promise<Review[]> {
  const db = serviceClient()
  const [essay] = await sharedEssays(db, link, essayId)
  if (!essay) throw notFound()
  const [reviews, items] = await Promise.all([
    mine(link, db.from('essay_reviews').select('id, document_id, sent_by, line, sent_at, finished_at')).eq('document_id', essay.id).order('sent_at', { ascending: true }).limit(100),
    mine(link, db.from('essay_review_items').select('id, firm_id, student_id, document_id, review_id, place, kind, google_id, author_user, author_student_id, author_name, quote, before_text, comment, replacement, replies, state, settled_by_user, settled_by_student_id, settled_name, settled_at, created_at')).eq('document_id', essay.id).not('review_id', 'is', null).neq('state', 'text_changed').order('created_at', { ascending: true }).limit(1000),
  ])
  // Before the migration there are no reviews: an empty list, not a failure.
  if (reviews.error || items.error) return []
  const rows = (reviews.data ?? []) as { id: string; document_id: string; sent_by: string | null; line: string | null; sent_at: string; finished_at: string | null }[]
  const senders = [...new Set(rows.map((r) => r.sent_by).filter((id): id is string => Boolean(id)))]
  const names = new Map<string, string>()
  if (senders.length) {
    const { data } = await db.from('firm_members').select('user_id, display_name').eq('firm_id', link.firmId).in('user_id', senders)
    for (const m of (data ?? []) as { user_id: string; display_name: string | null }[]) names.set(m.user_id, m.display_name?.trim() || 'Your counselor')
  }
  // The filter again in code, whatever the query did: sent, and written.
  const sent = ((items.data ?? []) as ItemRow[]).filter((i) => i.review_id && i.state !== 'text_changed' && i.student_id === link.studentId)
  return reviewsFrom(rows, sent, names).reviews.filter((r) => r.items.length > 0)
}
