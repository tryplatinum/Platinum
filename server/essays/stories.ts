// A student's stories: one per thing that happened to them, raw material an
// essay can use. A member reads through their own client, so row level
// security decides which firm; every write is made by the server after the
// member's own read of the student (and of the story) has succeeded, because
// the table takes no write from a signed-in person.
//
// A student reads and writes through server/student/stories.ts, which is
// narrowed to their own kept stories that they may see.
//
// Nothing here calls a model. A story's text is a person's writing: whoever
// passes it to a model wraps it as data (server/essays/prompts.ts).

import type { SupabaseClient } from '@supabase/supabase-js'
import { STORY_BODY_MAX, STORY_TITLE_MAX, cleanText, essayDoc, type EssayDoc, type Story } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export class StoryError extends Error {
  constructor(
    readonly code: 'not_found' | 'refused' | 'database' | 'changed',
    message: string,
  ) {
    super(message)
  }
}

export interface StoryRow {
  id: string
  firm_id: string
  student_id: string
  title: string
  body: string
  body_rich: unknown
  source: string
  meeting_id: string | null
  status: string
  student_can_see: boolean
  author_user: string | null
  author_student_id: string | null
  created_at: string
  updated_at: string
}

export const STORY_COLUMNS = 'id, firm_id, student_id, title, body, body_rich, source, meeting_id, status, student_can_see, author_user, author_student_id, created_at, updated_at'
const LIST_MAX = 500

const failed = (): StoryError => new StoryError('database', 'The stories could not be read.')
const notFound = (): StoryError => new StoryError('not_found', 'That story was not found.')

const monthDay = (isoDay: string): string => new Date(`${isoDay.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** A stored row as the screens read it. `label` is where it came from: "Nov 30 meeting", "Activities list", "Added by Maya". */
export function storyFrom(row: StoryRow, label?: string): Story {
  const rich = row.body_rich ? essayDoc.safeParse(row.body_rich) : undefined
  return {
    id: row.id,
    studentId: row.student_id,
    title: row.title,
    body: row.body,
    // The saved document is only used while it still says what the clean text says.
    ...(rich?.success && cleanText(rich.data) === row.body ? { bodyRich: rich.data } : {}),
    source: row.source as Story['source'],
    ...(row.meeting_id ? { meetingId: row.meeting_id } : {}),
    ...(label ? { sourceLabel: label } : {}),
    status: row.status === 'suggested' ? 'suggested' : 'kept',
    studentCanSee: row.student_can_see,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Where each story came from, in a few words. Names and dates are read once for the whole list. */
export async function sourceLabels(db: Db, firmId: string, rows: StoryRow[], studentFirstName: string): Promise<Map<string, string>> {
  const labels = new Map<string, string>()
  const meetingIds = [...new Set(rows.map((r) => r.meeting_id).filter((id): id is string => Boolean(id)))]
  const authorIds = [...new Set(rows.filter((r) => r.source === 'counselor').map((r) => r.author_user).filter((id): id is string => Boolean(id)))]
  const [meetings, members] = await Promise.all([
    meetingIds.length ? db.from('meetings').select('id, date').eq('firm_id', firmId).in('id', meetingIds) : Promise.resolve({ data: [], error: null }),
    authorIds.length ? db.from('firm_members').select('user_id, display_name').eq('firm_id', firmId).in('user_id', authorIds) : Promise.resolve({ data: [], error: null }),
  ])
  // A label is a courtesy: a list still shows when a name or a date cannot be read.
  const dates = new Map(((meetings.data ?? []) as { id: string; date: string | null }[]).map((m) => [m.id, m.date]))
  const names = new Map(((members.data ?? []) as { user_id: string; display_name: string | null }[]).map((m) => [m.user_id, m.display_name?.trim().split(/\s+/)[0]]))
  for (const r of rows) {
    const date = r.meeting_id ? dates.get(r.meeting_id) : undefined
    if (r.source === 'meeting') labels.set(r.id, date ? `${monthDay(date)} meeting` : 'A meeting')
    else if (r.source === 'profile') labels.set(r.id, 'Activities list')
    else if (r.source === 'student') labels.set(r.id, `Added by ${studentFirstName}`)
    else labels.set(r.id, `Added by ${(r.author_user && names.get(r.author_user)) || 'a counselor'}`)
  }
  return labels
}

export interface StoryCaller {
  firmId: string
  userId: string
  /** The member's own client: row level security applies. */
  client: Db
  /** The server's client, for the write. */
  service: Db
}

/** The student, read as the member: a student of another firm, or one they may not read, is not found. */
async function studentOf(who: StoryCaller, studentId: string): Promise<{ id: string; first_name: string }> {
  const { data, error } = await who.client.from('students').select('id, first_name').eq('firm_id', who.firmId).eq('id', studentId).maybeSingle()
  if (error) throw failed()
  if (!data) throw new StoryError('not_found', 'That student was not found.')
  return data
}

/** One story, read as the member. */
async function rowOf(who: StoryCaller, storyId: string): Promise<StoryRow> {
  const { data, error } = await who.client.from('student_stories').select(STORY_COLUMNS).eq('firm_id', who.firmId).eq('id', storyId).maybeSingle()
  if (error) throw failed()
  if (!data) throw notFound()
  return data as StoryRow
}

/** Every story of one student, kept and suggested, oldest first. */
export async function storiesFor(who: StoryCaller, studentId: string): Promise<Story[]> {
  const student = await studentOf(who, studentId)
  const { data, error } = await who.client.from('student_stories').select(STORY_COLUMNS).eq('firm_id', who.firmId).eq('student_id', studentId).order('created_at', { ascending: true }).limit(LIST_MAX)
  if (error) throw failed()
  const rows = (data ?? []) as StoryRow[]
  const labels = await sourceLabels(who.client, who.firmId, rows, student.first_name)
  return rows.map((r) => storyFrom(r, labels.get(r.id)))
}

export async function storyFor(who: StoryCaller, storyId: string): Promise<Story> {
  const row = await rowOf(who, storyId)
  const student = await studentOf(who, row.student_id)
  return storyFrom(row, (await sourceLabels(who.client, who.firmId, [row], student.first_name)).get(row.id))
}

/** A title and a text within the limits, and a saved document only when it says what the text says. */
export function storyText(input: { title?: string; body?: string; bodyRich?: EssayDoc }): { title?: string; body?: string; body_rich?: EssayDoc | null } {
  const out: { title?: string; body?: string; body_rich?: EssayDoc | null } = {}
  if (input.title !== undefined) {
    const title = input.title.trim()
    if (!title || title.length > STORY_TITLE_MAX) throw new StoryError('refused', `A story's title is 1 to ${STORY_TITLE_MAX} characters.`)
    out.title = title
  }
  if (input.bodyRich !== undefined) {
    const body = cleanText(input.bodyRich)
    if (input.body !== undefined && input.body !== body) throw new StoryError('refused', 'The story’s text and its page do not match.')
    if (body.length > STORY_BODY_MAX) throw new StoryError('refused', `A story is kept up to ${STORY_BODY_MAX.toLocaleString('en-US')} characters.`)
    out.body = body
    out.body_rich = input.bodyRich
  } else if (input.body !== undefined) {
    if (input.body.length > STORY_BODY_MAX) throw new StoryError('refused', `A story is kept up to ${STORY_BODY_MAX.toLocaleString('en-US')} characters.`)
    out.body = input.body
    // Text saved without its page: the old page no longer says what the text says.
    out.body_rich = null
  }
  return out
}

/** A story a counselor writes down. It is kept at once; the student does not see it unless the counselor says so. */
export async function addStory(who: StoryCaller, input: { studentId: string; title: string; body?: string; bodyRich?: EssayDoc; studentCanSee?: boolean }): Promise<Story> {
  await studentOf(who, input.studentId)
  const text = storyText({ title: input.title, body: input.body ?? (input.bodyRich ? undefined : ''), bodyRich: input.bodyRich })
  const { data, error } = await who.service
    .from('student_stories')
    .insert({ firm_id: who.firmId, student_id: input.studentId, ...text, source: 'counselor', status: 'kept', kept_by: who.userId, kept_at: new Date().toISOString(), student_can_see: input.studentCanSee === true, author_user: who.userId } as never)
    .select(STORY_COLUMNS)
    .single()
  if (error || !data) throw new StoryError('database', 'The story could not be saved.')
  return storyFor(who, (data as StoryRow).id)
}

/**
 * Changes a story's title or text. `updatedAt` is the time the person's copy
 * was read: when the story changed since, the save is refused, not laid over
 * the other change.
 */
export async function editStory(who: StoryCaller, input: { storyId: string; title?: string; body?: string; bodyRich?: EssayDoc; updatedAt?: string }): Promise<Story> {
  const row = await rowOf(who, input.storyId)
  const text = storyText(input)
  if (Object.keys(text).length === 0) return storyFor(who, row.id)
  let write = who.service.from('student_stories').update(text as never).eq('firm_id', who.firmId).eq('id', row.id)
  if (input.updatedAt) write = write.eq('updated_at', input.updatedAt)
  const { data, error } = await write.select('id')
  if (error) throw new StoryError('database', 'The story could not be saved.')
  if ((data ?? []).length === 0) throw new StoryError('changed', 'This story was changed somewhere else. Reload it before saving again.')
  return storyFor(who, row.id)
}

/** Keeps a suggested story. Keeping a kept story changes nothing. */
export async function keepStory(who: StoryCaller, storyId: string): Promise<Story> {
  const row = await rowOf(who, storyId)
  if (row.status !== 'kept') {
    const { error } = await who.service.from('student_stories').update({ status: 'kept', kept_by: who.userId, kept_at: new Date().toISOString() } as never).eq('firm_id', who.firmId).eq('id', row.id).eq('status', 'suggested')
    if (error) throw new StoryError('database', 'The story could not be kept.')
  }
  return storyFor(who, row.id)
}

/**
 * Drops a story: a suggestion that is not wanted, or a kept story a counselor
 * removes. The database takes its links and clears it from any plan point. A
 * story the student wrote is theirs: a counselor does not remove it.
 */
export async function dropStory(who: StoryCaller, storyId: string): Promise<{ dropped: true }> {
  let row: StoryRow
  try {
    row = await rowOf(who, storyId)
  } catch (e) {
    // Already gone is dropped.
    if (e instanceof StoryError && e.code === 'not_found') return { dropped: true }
    throw e
  }
  if (row.source === 'student') throw new StoryError('refused', 'The student wrote this story, so it is theirs to remove.')
  const { error } = await who.service.from('student_stories').delete().eq('firm_id', who.firmId).eq('id', row.id)
  if (error) throw new StoryError('database', 'The story could not be removed.')
  return { dropped: true }
}

/** Whether the student can see a story. One the student wrote is always theirs to see. */
export async function showStory(who: StoryCaller, input: { storyId: string; studentCanSee: boolean }): Promise<Story> {
  const row = await rowOf(who, input.storyId)
  if (row.source === 'student' && !input.studentCanSee) throw new StoryError('refused', 'The student wrote this story, so they always see it.')
  if (row.student_can_see !== input.studentCanSee) {
    const { error } = await who.service.from('student_stories').update({ student_can_see: input.studentCanSee } as never).eq('firm_id', who.firmId).eq('id', row.id)
    if (error) throw new StoryError('database', 'The story could not be saved.')
  }
  return storyFor(who, row.id)
}
