// The one read of what a document is linked to, in both directions, in named
// groups; and the two writes of a free link. Every screen that shows a link
// shows what this returns: no link exists only in a component.
//
//   * Fixed links are foreign keys: an essay's college, a story's meeting, a
//     plan point's story.
//   * Free links are rows of workspace_links: an essay uses a story, an essay
//     was started from another, or a person linked two documents by hand.
//   * "Same kind of prompt" is worked out, not stored: the student's other
//     essays with the same prompt kind.
//
// A member's read goes through their own client, so row level security
// decides. A student's read uses the service role and is narrowed here: only
// the student's own shared essays in open folders, only the stories they may
// see, never a meeting, and never another student or firm.

import type { SupabaseClient } from '@supabase/supabase-js'
import { STAGE_LABEL, essayStage, type LinkGroup, type LinkGroupName, type LinkKind, type LinkRelation, type LinkTarget } from '../../shared/essayWorkspace.js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export type LinkViewer =
  | { kind: 'member'; firmId: string; client: Db }
  /** `essays` are the ids of the essays this student may see. `db` is the service client. */
  | { kind: 'student'; firmId: string; studentId: string; db: Db; essays: ReadonlySet<string> }

export class LinkError extends Error {
  constructor(
    readonly code: 'not_found' | 'database' | 'refused',
    message: string,
  ) {
    super(message)
  }
}

type EssayRow = { id: string; student_id: string | null; name: string; status: string | null; current_version_id: string | null; essay_prompt_kind: string | null; college_id: string | null }
type StoryRow = { id: string; student_id: string; title: string; status: string; student_can_see: boolean; meeting_id: string | null; source: string }
type LinkRow = { id: string; from_kind: string; from_id: string; to_kind: string; to_id: string; relation: string }

const ESSAY_COLUMNS = 'id, student_id, name, status, current_version_id, essay_prompt_kind, college_id'
const STORY_COLUMNS = 'id, student_id, title, status, student_can_see, meeting_id, source'
const LINK_COLUMNS = 'id, from_kind, from_id, to_kind, to_id, relation'

const dbOf = (v: LinkViewer): Db => (v.kind === 'member' ? v.client : v.db)
const failed = (): LinkError => new LinkError('database', 'The links could not be read.')

/** Whether this viewer may be shown this essay or story at all. */
const seesEssay = (v: LinkViewer, e: EssayRow): boolean => (v.kind === 'member' ? true : e.student_id === v.studentId && v.essays.has(e.id))
const seesStory = (v: LinkViewer, s: StoryRow): boolean => (v.kind === 'member' ? true : s.student_id === v.studentId && s.student_can_see && s.status === 'kept')

async function essaysOf(v: LinkViewer, studentId: string): Promise<EssayRow[]> {
  const { data, error } = await dbOf(v).from('documents').select(ESSAY_COLUMNS).eq('firm_id', v.firmId).eq('student_id', studentId).eq('kind', 'essay').limit(300)
  if (error) throw failed()
  return ((data ?? []) as EssayRow[]).filter((e) => seesEssay(v, e))
}

async function storiesOf(v: LinkViewer, studentId: string): Promise<StoryRow[]> {
  const { data, error } = await dbOf(v).from('student_stories').select(STORY_COLUMNS).eq('firm_id', v.firmId).eq('student_id', studentId).limit(500)
  if (error) throw failed()
  return ((data ?? []) as StoryRow[]).filter((s) => seesStory(v, s))
}

/** Which essays have a plan page with content, for the stage. A plan a member may not read counts as none. */
async function plansOf(v: LinkViewer, studentId: string): Promise<Set<string>> {
  const { data, error } = await dbOf(v).from('essay_plans').select('document_id, body').eq('firm_id', v.firmId).eq('student_id', studentId).limit(300)
  if (error) throw failed()
  return new Set(((data ?? []) as { document_id: string; body: string }[]).filter((p) => p.body.trim()).map((p) => p.document_id))
}

/** Which stories a tracked point of which essay comes from, and whether that point is in the draft. */
async function storyUse(v: LinkViewer, studentId: string): Promise<Map<string, boolean>> {
  const { data, error } = await dbOf(v).from('essay_points').select('document_id, story_id, in_draft, removed_at').eq('firm_id', v.firmId).eq('student_id', studentId).limit(2000)
  if (error) throw failed()
  const use = new Map<string, boolean>()
  for (const p of (data ?? []) as { document_id: string; story_id: string | null; in_draft: boolean; removed_at: string | null }[]) {
    if (!p.story_id || p.removed_at) continue
    const key = `${p.document_id}|${p.story_id}`
    use.set(key, (use.get(key) ?? false) || p.in_draft)
  }
  return use
}

async function linkRows(v: LinkViewer, studentId: string): Promise<LinkRow[]> {
  const { data, error } = await dbOf(v).from('workspace_links').select(LINK_COLUMNS).eq('firm_id', v.firmId).eq('student_id', studentId).limit(2000)
  if (error) throw failed()
  return (data ?? []) as LinkRow[]
}

const stageNote = (e: EssayRow, plans: ReadonlySet<string>): string => STAGE_LABEL[essayStage({ status: e.status, hasText: Boolean(e.current_version_id), hasPlan: plans.has(e.id) })]

/**
 * Everything linked to one document, in both directions, in named groups.
 * Groups with nothing in them are left out. Unknown, another firm's, another
 * student's and (for a student) not theirs to see all give `not_found`.
 */
export async function linksFor(viewer: LinkViewer, kind: LinkKind, id: string): Promise<LinkGroup[]> {
  const db = dbOf(viewer)
  // The document itself, which fixes the student everything else is read for.
  let studentId: string
  let essay: EssayRow | undefined
  let story: StoryRow | undefined
  if (kind === 'essay') {
    const { data, error } = await db.from('documents').select(`${ESSAY_COLUMNS}, kind`).eq('firm_id', viewer.firmId).eq('id', id).maybeSingle()
    if (error) throw failed()
    const row = data as (EssayRow & { kind: string }) | null
    if (!row || row.kind !== 'essay' || !row.student_id || !seesEssay(viewer, row)) throw new LinkError('not_found', 'That essay was not found.')
    essay = row
    studentId = row.student_id
  } else {
    const { data, error } = await db.from('student_stories').select(STORY_COLUMNS).eq('firm_id', viewer.firmId).eq('id', id).maybeSingle()
    if (error) throw failed()
    const row = data as StoryRow | null
    if (!row || !seesStory(viewer, row)) throw new LinkError('not_found', 'That story was not found.')
    story = row
    studentId = row.student_id
  }

  const [essays, stories, links, plans, use] = await Promise.all([essaysOf(viewer, studentId), storiesOf(viewer, studentId), linkRows(viewer, studentId), plansOf(viewer, studentId), storyUse(viewer, studentId)])
  const essayById = new Map(essays.map((e) => [e.id, e]))
  const storyById = new Map(stories.map((s) => [s.id, s]))
  const groups = new Map<LinkGroupName, LinkTarget[]>()
  const add = (name: LinkGroupName, item: LinkTarget | undefined) => {
    if (!item) return
    const list = groups.get(name) ?? []
    if (!list.some((x) => x.kind === item.kind && x.id === item.id)) list.push(item)
    groups.set(name, list)
  }
  /** A target the viewer may see, or nothing. `forEssay` gives a story's use in that essay as its note. */
  const target = (k: string, targetId: string, linkId: string | undefined, forEssay?: string): LinkTarget | undefined => {
    if (k === 'essay') {
      const e = essayById.get(targetId)
      if (!e) return undefined
      const used = story ? use.get(`${e.id}|${story.id}`) : undefined
      return { kind: 'essay', id: e.id, title: e.name, note: story ? (used ? 'In the draft' : 'Planned') : stageNote(e, plans), linkId }
    }
    const s = storyById.get(targetId)
    if (!s) return undefined
    const used = forEssay ? use.get(`${forEssay}|${s.id}`) : undefined
    return { kind: 'story', id: s.id, title: s.title, note: forEssay ? (used ? 'In the draft' : 'Planned') : undefined, linkId }
  }

  for (const l of links) {
    const from = l.from_kind === kind && l.from_id === id
    const to = l.to_kind === kind && l.to_id === id
    if (!from && !to) continue
    const relation = l.relation as LinkRelation
    if (relation === 'uses') {
      if (from) add('Uses', target('story', l.to_id, l.id, id))
      else add('Used in', target('essay', l.from_id, l.id))
    } else if (relation === 'started_from') {
      if (from) add('Started from', target('essay', l.to_id, l.id))
      else add('Starting point for', target('essay', l.from_id, l.id))
    } else {
      // A related document carries no "In the draft" or "Planned": that caption is for a story an essay uses.
      const other = from ? { kind: l.to_kind, id: l.to_id } : { kind: l.from_kind, id: l.from_id }
      const found = target(other.kind, other.id, l.id)
      add('Related', found && other.kind === 'essay' && essayById.has(other.id) ? { ...found, note: stageNote(essayById.get(other.id)!, plans) } : found)
    }
  }

  if (essay) {
    if (essay.essay_prompt_kind) {
      for (const other of essays) if (other.id !== essay.id && other.essay_prompt_kind === essay.essay_prompt_kind) add('Same kind of prompt', { kind: 'essay', id: other.id, title: other.name, note: stageNote(other, plans) })
    }
    if (essay.college_id) {
      const { data, error } = await db.from('colleges').select('id, name, student_id').eq('firm_id', viewer.firmId).eq('id', essay.college_id).maybeSingle()
      if (error) throw failed()
      if (data && data.student_id === studentId) add('College', { kind: 'college', id: data.id, title: data.name })
    }
  }
  // A meeting is the firm's record: a student is never handed one.
  if (story?.meeting_id && viewer.kind === 'member') {
    const { data, error } = await db.from('meetings').select('id, title, date, student_id').eq('firm_id', viewer.firmId).eq('id', story.meeting_id).maybeSingle()
    if (error) throw failed()
    if (data && data.student_id === studentId) add('From meeting', { kind: 'meeting', id: data.id, title: data.title, note: data.date })
  }

  const ORDER: LinkGroupName[] = ['Uses', 'Used in', 'Started from', 'Starting point for', 'Same kind of prompt', 'Related', 'College', 'From meeting']
  return ORDER.filter((name) => groups.has(name)).map((name) => ({ name, items: groups.get(name)! }))
}

export interface NewLink {
  from: { kind: LinkKind; id: string }
  to: { kind: LinkKind; id: string }
  relation: LinkRelation
}

/**
 * Adds a free link, for a member. Both ends are read with the member's own
 * client first, so a document they cannot read cannot be linked; the row is
 * then written by the server, and the database's trigger keeps both ends in
 * one student and firm. Linking twice is the same link.
 */
export async function addLink(who: { firmId: string; userId: string; client: Db; service: Db }, link: NewLink): Promise<{ id: string }> {
  if (link.from.kind === link.to.kind && link.from.id === link.to.id) throw new LinkError('refused', 'A document is not linked to itself.')
  if (link.relation === 'uses' && !(link.from.kind === 'essay' && link.to.kind === 'story')) throw new LinkError('refused', 'An essay uses a story.')
  if (link.relation === 'started_from' && !(link.from.kind === 'essay' && link.to.kind === 'essay')) throw new LinkError('refused', 'An essay is started from an essay.')
  const students: string[] = []
  for (const end of [link.from, link.to]) {
    if (end.kind === 'essay') {
      const { data, error } = await who.client.from('documents').select('id, student_id, kind').eq('firm_id', who.firmId).eq('id', end.id).maybeSingle()
      if (error) throw failed()
      if (!data || data.kind !== 'essay' || !data.student_id) throw new LinkError('not_found', 'That essay was not found.')
      students.push(data.student_id)
    } else {
      const { data, error } = await who.client.from('student_stories').select('id, student_id').eq('firm_id', who.firmId).eq('id', end.id).maybeSingle()
      if (error) throw failed()
      if (!data) throw new LinkError('not_found', 'That story was not found.')
      students.push(data.student_id)
    }
  }
  if (students[0] !== students[1]) throw new LinkError('refused', 'A link joins two documents of the same student.')
  // A related pair is one row whichever end it was made from: the ends are kept in order.
  if (link.relation === 'related' && `${link.from.kind}|${link.from.id}` > `${link.to.kind}|${link.to.id}`) link = { ...link, from: link.to, to: link.from }
  const find = () => who.service.from('workspace_links').select('id').eq('firm_id', who.firmId).eq('from_kind', link.from.kind).eq('from_id', link.from.id).eq('to_kind', link.to.kind).eq('to_id', link.to.id).eq('relation', link.relation).maybeSingle()
  const existing = await find()
  if (existing.error) throw failed()
  if (existing.data) return { id: existing.data.id }
  const { data, error } = await who.service
    .from('workspace_links')
    .insert({ firm_id: who.firmId, student_id: students[0], from_kind: link.from.kind, from_id: link.from.id, to_kind: link.to.kind, to_id: link.to.id, relation: link.relation, made_by_user: who.userId })
    .select('id')
    .single()
  if (error?.code === '23505') {
    // Two presses at once: the other one made it.
    const made = await find()
    if (made.data) return { id: made.data.id }
  }
  if (error || !data) throw new LinkError('database', 'The link could not be saved.')
  return { id: data.id }
}

/** Removes a free link of the member's firm. A link that is not there is already removed. */
export async function removeLink(who: { firmId: string; client: Db; service: Db }, linkId: string): Promise<void> {
  // Read as the member: a link of another firm is not found.
  const { data, error } = await who.client.from('workspace_links').select('id, from_kind, from_id, to_kind, to_id').eq('firm_id', who.firmId).eq('id', linkId).maybeSingle()
  if (error) throw failed()
  if (!data) return
  // And both ends, as the member: a link on a document they cannot read is not theirs to remove.
  for (const end of [{ kind: data.from_kind, id: data.from_id }, { kind: data.to_kind, id: data.to_id }]) {
    const read = end.kind === 'essay' ? await who.client.from('documents').select('id').eq('firm_id', who.firmId).eq('id', end.id).maybeSingle() : await who.client.from('student_stories').select('id').eq('firm_id', who.firmId).eq('id', end.id).maybeSingle()
    if (read.error) throw failed()
    if (!read.data) throw new LinkError('not_found', 'That link was not found.')
  }
  const gone = await who.service.from('workspace_links').delete().eq('firm_id', who.firmId).eq('id', linkId)
  if (gone.error) throw new LinkError('database', 'The link could not be removed.')
}
