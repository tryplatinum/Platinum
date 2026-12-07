// Offline checks of stories and the plan page: a member's actions
// (server/essays/stories.ts, server/essays/plan.ts) and a student's
// (server/student/workspace.ts), against the in-memory database. No network,
// no keys, no model: nothing here can reach one, and the checks say so.
//
//   node --import tsx scripts/test-essay-plan.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import type { EssayDoc, ParagraphBlock } from '../shared/essayWorkspace'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase'

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
const db = fakeSupabase()
let left = 0
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  left++
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}
async function refusal(run: () => Promise<unknown>): Promise<{ code?: string; status?: number; message: string } | undefined> {
  try {
    await run()
    return undefined
  } catch (e) {
    const err = e as { code?: string; status?: number; message: string }
    return { code: err.code, status: err.status, message: err.message }
  }
}

const { addStory, dropStory, editStory, keepStory, showStory, storiesFor, storyText } = await import('../server/essays/stories')
const { pageMark, pageOf, pageToStore, planFor, savePlanPage, storiesOnPage } = await import('../server/essays/plan')
const student = await import('../server/student/workspace')

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
type Db = Parameters<typeof storiesFor>[0]['client']
const client = createClient(FAKE_SUPABASE_URL, 'anon', options) as unknown as Db
const service = createClient(FAKE_SUPABASE_URL, 'service', options) as unknown as Db

const FIRM = randomUUID()
const OTHER_FIRM = randomUUID()
const ME = randomUUID()
const KEVIN = randomUUID()
const LILY = randomUUID()
const THEIRS = randomUUID()
const ESSAY = randomUUID()
const UNSHARED = randomUUID()
const LILY_ESSAY = randomUUID()
const OTHER_ESSAY = randomUUID()
const MEETING = randomUUID()
db.table('firm_members').push({ firm_id: FIRM, user_id: ME, display_name: 'Sarah Lindqvist', role: 'counselor' })
db.table('students').push({ id: KEVIN, firm_id: FIRM, first_name: 'Kevin' }, { id: LILY, firm_id: FIRM, first_name: 'Lily' }, { id: THEIRS, firm_id: OTHER_FIRM, first_name: 'Theirs' })
db.table('meetings').push({ id: MEETING, firm_id: FIRM, student_id: KEVIN, date: '2026-11-30' })
const essay = (id: string, firm: string, who: string, shared: boolean) => db.table('documents').push({ id, firm_id: firm, student_id: who, kind: 'essay', name: 'Personal statement', shared_with_student: shared, type_id: null, current_version_id: null, status: 'drafting' })
essay(ESSAY, FIRM, KEVIN, true)
essay(UNSHARED, FIRM, KEVIN, false)
essay(LILY_ESSAY, FIRM, LILY, true)
essay(OTHER_ESSAY, OTHER_FIRM, THEIRS, true)

const me = { firmId: FIRM, userId: ME, client, service }
const kevin = { firmId: FIRM, studentId: KEVIN }
const lily = { firmId: FIRM, studentId: LILY }
const stories = () => db.table('student_stories')
const links = () => db.table('workspace_links')
const plans = () => db.table('essay_plans')

const para = (id: string, text: string, link?: string): ParagraphBlock => ({ type: 'paragraph', id, style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: text ? [{ text, ...(link ? { link } : {}) }] : [] })
const page = (...blocks: ParagraphBlock[]): EssayDoc => ({ blocks })
const textOf = (doc: EssayDoc) => doc.blocks.map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : '')).join('\n')

// ── Stories, for a member ────────────────────────────────────────────────────
{
  const made = await addStory(me, { studentId: KEVIN, title: '  The repair stall  ', body: 'Saturdays at the stall, mostly sweeping.' })
  const row = stories().find((s) => s.id === made.id)!
  check('add: kept at once, a counselor’s, in their name, hidden from the student until they say', row.status === 'kept' && row.source === 'counselor' && row.author_user === ME && row.kept_by === ME && row.student_can_see === false && row.title === 'The repair stall')
  check('add: it says where it came from by first name', made.sourceLabel === 'Added by Sarah', made.sourceLabel)
  check('add: a title of nothing, or over 120 characters, is refused', (await refusal(() => addStory(me, { studentId: KEVIN, title: '   ' })))?.code === 'refused' && (await refusal(() => addStory(me, { studentId: KEVIN, title: 'x'.repeat(121) })))?.code === 'refused')
  check('add: a text over 6,000 characters is refused', (await refusal(() => addStory(me, { studentId: KEVIN, title: 'Long', body: 'x'.repeat(6001) })))?.code === 'refused')
  check('add: a student of another firm is not found, and nothing is written', (await refusal(() => addStory(me, { studentId: THEIRS, title: 'Not mine' })))?.code === 'not_found' && !stories().some((s) => s.title === 'Not mine'))
  check('text: a page and a text that do not say the same are refused', (() => { try { storyText({ body: 'One thing.', bodyRich: page(para('a', 'Another thing.')) }); return false } catch { return true } })())

  const edited = await editStory(me, { storyId: made.id, body: 'Saturdays at Mr. Okafor’s stall.', updatedAt: String(row.updated_at) })
  check('edit: the text changes; a text saved without its page drops the old page', edited.body.includes('Okafor') && stories().find((s) => s.id === made.id)!.body_rich === null)
  check('edit: a save over a story changed since it was read is refused, not laid over it', (await refusal(() => editStory(me, { storyId: made.id, title: 'Late', updatedAt: '2020-01-01T00:00:00.000Z' })))?.code === 'changed' && stories().find((s) => s.id === made.id)!.title === 'The repair stall')

  const SUGGESTED = randomUUID()
  const HERS = randomUUID()
  stories().push(
    { id: SUGGESTED, firm_id: FIRM, student_id: KEVIN, title: 'The radio', body: 'His grandfather’s radio.', body_rich: null, source: 'meeting', meeting_id: MEETING, status: 'suggested', student_can_see: false, author_user: null, author_student_id: null, created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z' },
    { id: HERS, firm_id: FIRM, student_id: KEVIN, title: 'My thumb', body: 'I burned it.', body_rich: null, source: 'student', meeting_id: null, status: 'kept', student_can_see: true, author_user: null, author_student_id: KEVIN, created_at: '2026-12-02T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z' },
    { id: randomUUID(), firm_id: OTHER_FIRM, student_id: THEIRS, title: 'OTHER-FIRM-STORY', body: '', body_rich: null, source: 'counselor', meeting_id: null, status: 'kept', student_can_see: true, author_user: null, author_student_id: null, created_at: '2026-12-02T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z' },
  )
  const list = await storiesFor(me, KEVIN)
  check('list: this student’s stories, kept and suggested, never another firm’s', list.length === 3 && !JSON.stringify(list).includes('OTHER-FIRM-STORY'), list.map((s) => s.title))
  check('list: a meeting’s story names its date, the student’s their name', list.find((s) => s.id === SUGGESTED)?.sourceLabel === 'Nov 30 meeting' && list.find((s) => s.id === HERS)?.sourceLabel === 'Added by Kevin', list.map((s) => s.sourceLabel))
  const kept = await keepStory(me, SUGGESTED)
  check('keep: a suggestion becomes kept, by whom and when', kept.status === 'kept' && stories().find((s) => s.id === SUGGESTED)!.kept_by === ME && Boolean(stories().find((s) => s.id === SUGGESTED)!.kept_at))
  check('show: a counselor chooses whether the student sees a story', (await showStory(me, { storyId: SUGGESTED, studentCanSee: true })).studentCanSee === true)
  check('show: a story the student wrote cannot be hidden from them', (await refusal(() => showStory(me, { storyId: HERS, studentCanSee: false })))?.code === 'refused' && stories().find((s) => s.id === HERS)!.student_can_see === true)
  check('drop: a story the student wrote is not a counselor’s to remove', (await refusal(() => dropStory(me, HERS)))?.code === 'refused' && stories().some((s) => s.id === HERS))
  const gone = await addStory(me, { studentId: KEVIN, title: 'A false start' })
  check('drop: a counselor’s story goes; dropping it again is still dropped', (await dropStory(me, gone.id)).dropped && !stories().some((s) => s.id === gone.id) && (await dropStory(me, gone.id)).dropped)
}

// ── The plan page: the pure parts ────────────────────────────────────────────
{
  const STORY = stories().find((s) => s.title === 'The repair stall')!.id as string
  const p = page(para('a', 'Start at the stall.'), para('b', 'Use '), para('c', 'the stall story', `story:${STORY}`), para('d', 'a web page', 'https://example.org'))
  check('stories on a page: the ones named in its text, each once', storiesOnPage(page(...p.blocks as ParagraphBlock[], para('e', 'again', `story:${STORY}`))).join() === STORY)
  check('the mark of a page changes with its text and only with it', pageMark('a') === pageMark('a') && pageMark('a') !== pageMark('b') && pageMark('a').length === 40)
  check('a stored page is used only while it says what the text says', textOf(pageOf({ body: 'Start.', body_rich: page(para('a', 'Start.')) })) === 'Start.' && pageOf({ body: 'Start.', body_rich: page(para('a', 'Something else.')) }).blocks.length === 1 && textOf(pageOf({ body: 'Start.', body_rich: page(para('a', 'Something else.')) })) === 'Start.')
  const base = page(para('a', 'One.'), para('b', 'Two.'), para('c', 'Three.'))
  const stored = page(para('a', 'One.'), para('b', 'Two, as the student put it.'), para('c', 'Three.'))
  const mineDoc = page(para('a', 'One, as the counselor put it.'), para('b', 'Two.'), para('c', 'Three.'))
  check('two people, two paragraphs: both changes are kept', textOf(pageToStore(stored, { page: mineDoc, base })) === 'One, as the counselor put it.\nTwo, as the student put it.\nThree.', textOf(pageToStore(stored, { page: mineDoc, base })))
  const both = page(para('a', 'One.'), para('b', 'Two, as the counselor put it.'), para('c', 'Three.'))
  check('two people, one paragraph: the last save wins that paragraph', textOf(pageToStore(stored, { page: both, base })) === 'One.\nTwo, as the counselor put it.\nThree.', textOf(pageToStore(stored, { page: both, base })))
  check('nothing changed since it was read: the page is stored as sent', pageToStore(base, { page: mineDoc, base }) === mineDoc && pageToStore(undefined, { page: mineDoc }) === mineDoc)
}

// ── The plan page, for a member ──────────────────────────────────────────────
{
  const STORY = stories().find((s) => s.title === 'The repair stall')!.id as string
  const LILY_STORY = randomUUID()
  stories().push({ id: LILY_STORY, firm_id: FIRM, student_id: LILY, title: 'Lily’s', body: '', body_rich: null, source: 'counselor', meeting_id: null, status: 'kept', student_can_see: true, author_user: ME, author_student_id: null, created_at: '2026-12-02T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z' })
  const empty = await planFor(me, ESSAY)
  check('an essay with no plan answers an empty page, nothing built', empty.pageText === '' && empty.points.length === 0 && empty.summary === undefined && empty.changedSinceBuild === false && plans().length === 0)
  check('another firm’s essay is not found', (await refusal(() => planFor(me, OTHER_ESSAY)))?.code === 'not_found' && (await refusal(() => savePlanPage(me, { documentId: OTHER_ESSAY, page: page(para('a', 'x')) })))?.code === 'not_found')
  const first = page(para('a', 'Start at the stall. PLAN-MARK.'), para('b', 'the stall story', `story:${STORY}`), para('c', 'someone else’s', `story:${LILY_STORY}`))
  const saved = await savePlanPage(me, { documentId: ESSAY, page: first })
  const row = plans()[0]
  check('save: the page and its clean text are stored, in the counselor’s name', plans().length === 1 && row.body === 'Start at the stall. PLAN-MARK.\nthe stall story\nsomeone else’s' && row.saved_by_user === ME && row.saved_by_student_id === null && Boolean(row.saved_at) && saved.savedBy === 'Sarah' && saved.savedByKind === 'counselor')
  check('save: nothing is built by saving', row.summary === undefined && row.built_at === undefined && db.table('essay_points').length === 0 && saved.summary === undefined)
  check('save: a story named on the page is used by the essay; another student’s story is not linked', links().length === 1 && links()[0].from_id === ESSAY && links()[0].to_id === STORY && links()[0].relation === 'uses' && links()[0].made_by_user === ME, links())
  await savePlanPage(me, { documentId: ESSAY, page: first, base: saved.page })
  check('save again: still one plan and one link', plans().length === 1 && links().length === 1)
  check('save: a page over 12,000 characters is refused and the page kept', (await refusal(() => savePlanPage(me, { documentId: ESSAY, page: page(para('a', 'x'.repeat(12_001))), base: saved.page })))?.code === 'refused' && String(plans()[0].body).includes('PLAN-MARK'))
  check('save: a save that does not say what it was read as is refused over a page with words, and the page kept', (await refusal(() => savePlanPage(me, { documentId: ESSAY, page: page(para('z', 'Only this.')) })))?.code === 'changed' && String(plans()[0].body).includes('PLAN-MARK'))
  // Built some time ago from another page: the read says the page changed since.
  Object.assign(plans()[0], { built_at: '2026-12-01T00:00:00.000Z', built_from: pageMark('an older page'), summary: 'An essay about taking things apart.' })
  check('a page saved after the last build is known as changed since', (await planFor(me, ESSAY)).changedSinceBuild === true)
  Object.assign(plans()[0], { built_from: pageMark(String(plans()[0].body)) })
  check('and one built from this very page is not', (await planFor(me, ESSAY)).changedSinceBuild === false)
}

// ── The student's side ───────────────────────────────────────────────────────
{
  const STORY = stories().find((s) => s.title === 'The repair stall')!.id as string // hidden from Kevin
  const HERS = stories().find((s) => s.title === 'My thumb')!.id as string
  const got = await student.getPlan(kevin, ESSAY)
  const sent = JSON.stringify(got)
  check('a student reads the page of a shared essay', sent.includes('PLAN-MARK') && got.savedByKind === 'counselor')
  check('a story they may not see is plain words: no link, no id', sent.includes('the stall story') && !sent.includes(STORY) && !sent.includes('story:'), sent.slice(0, 300))
  check('no member’s id, and nothing a counselor alone should know, is in the answer', !sent.includes(ME) && !sent.includes('saved_by') && !sent.includes('built_from') && !sent.includes('buildProblem') && !sent.includes('changedSinceBuild') && !sent.includes('madeBy') && !sent.includes('markedBy'))
  check('the built summary reaches the student, with the points (none yet)', got.summary === 'An essay about taking things apart.' && Array.isArray(got.points) && got.points.length === 0 && got.step === undefined)
  check('an unshared essay, another student’s, and another firm’s are not found', (await refusal(() => student.getPlan(kevin, UNSHARED)))?.status === 404 && (await refusal(() => student.getPlan(kevin, LILY_ESSAY)))?.status === 404 && (await refusal(() => student.getPlan(kevin, OTHER_ESSAY)))?.status === 404)

  // Kevin adds a paragraph and names his own story; he leaves the paragraph with the hidden story alone.
  const before = left
  const mine = { ...got.page, blocks: [...got.page.blocks, para('k1', 'my thumb', `story:${HERS}`), para('k2', 'End on what I do now. STUDENT-MARK.')] }
  const after = await student.savePlan(kevin, { essayId: ESSAY, page: mine, base: got.page })
  const row = plans().find((p) => p.document_id === ESSAY)!
  check('a student’s save stores what they wrote, in their name', String(row.body).includes('STUDENT-MARK') && row.saved_by_student_id === KEVIN && row.saved_by_user === null && after.savedByKind === 'student')
  check('…and the paragraph they did not touch keeps its link to the story they cannot see', JSON.stringify(row.body_rich).includes(`story:${STORY}`) && !JSON.stringify(after).includes(STORY))
  check('…and their own story is linked as used', links().some((l) => l.to_id === HERS && l.made_by_student_id === KEVIN && l.made_by_user === null))
  check('…and builds nothing and reaches nothing outside: no model is called', left === before && db.table('essay_points').length === 0 && row.built_at === '2026-12-01T00:00:00.000Z')
  check('a second save within 5 seconds is refused', (await refusal(() => student.savePlan(kevin, { essayId: ESSAY, page: mine, base: after.page })))?.status === 429)
  check('a student cannot save the page of an unshared essay or another student’s', (await refusal(() => student.savePlan(kevin, { essayId: UNSHARED, page: mine })))?.status === 404 && (await refusal(() => student.savePlan(kevin, { essayId: LILY_ESSAY, page: mine })))?.status === 404 && plans().length === 1)
  // A student names a story they cannot see by its id (learned some other way): it is not linked.
  Object.assign(row, { saved_at: '2026-12-01T00:00:00.000Z' })
  const linksBefore = links().length
  const LILY_STORY = stories().find((s) => s.title === 'Lily’s')!.id as string
  await student.savePlan(kevin, { essayId: ESSAY, page: { ...after.page, blocks: [...after.page.blocks, para('k3', 'x', `story:${LILY_STORY}`)] }, base: after.page })
  check('a story that is not theirs to see is never linked by a student’s save', links().length === linksBefore && !links().some((l) => l.to_id === LILY_STORY))

  const list = await student.listStories(kevin)
  check('stories: only kept ones marked for the student, and only their own', list.map((s) => s.title).sort().join() === 'My thumb,The radio' && list.find((s) => s.title === 'My thumb')?.mine === true && list.find((s) => s.title === 'The radio')?.mine === false, list.map((s) => s.title))
  check('stories: no author, no source, no meeting in the answer', !JSON.stringify(list).includes(ME) && !/author|source|meeting|status|studentCanSee/.test(JSON.stringify(list)))
  check('stories: another student sees none of them', (await student.listStories(lily)).every((s) => s.title === 'Lily’s'))
  const added = await student.addStory(kevin, { title: 'The capacitor', body: 'The size of a grain of rice.' })
  const addedRow = stories().find((s) => s.id === added.id)!
  check('a student’s story is theirs: kept, visible, in their name', addedRow.source === 'student' && addedRow.student_can_see === true && addedRow.author_student_id === KEVIN && addedRow.author_user == null && addedRow.status === 'kept' && added.mine)
  check('a student changes their own story', (await student.editStory(kevin, { storyId: added.id, body: 'Smaller than a grain of rice.' })).body.startsWith('Smaller'))
  const radio = stories().find((s) => s.title === 'The radio')!.id as string
  check('a counselor’s story is read only for the student', (await refusal(() => student.editStory(kevin, { storyId: radio, title: 'Mine now' })))?.status === 403 && stories().find((s) => s.id === radio)!.title === 'The radio')
  check('a hidden story, and another student’s, are not found', (await refusal(() => student.editStory(kevin, { storyId: STORY, title: 'x' })))?.status === 404 && (await refusal(() => student.editStory(kevin, { storyId: LILY_STORY, title: 'x' })))?.status === 404)
}

// ── Starting an essay from another ───────────────────────────────────────────
{
  const { memoryEssays } = await import('../src/services/essayMemory')
  const { startEssayFrom } = await import('../src/services/essayStart')
  const essays = memoryEssays()
  const who = { firmId: FIRM, userId: ME }
  const HALDEN = randomUUID()
  const NEW = randomUUID()
  const EMPTY = randomUUID()
  const made: { from: string; to: string; relation: string }[] = []
  const linksTo = { linksFor: async () => [], add: async (from: { id: string }, to: { id: string }, relation: string) => void made.push({ from: from.id, to: to.id, relation }), remove: async () => {} }
  await essays.addVersion(who, { id: randomUUID(), studentId: KEVIN, documentId: HALDEN, body: 'Why Halden: the workshop, and the people in it.', wordCount: 9, source: 'counselor' })
  check('an essay with no text is nothing to start from: nothing written, no link', (await startEssayFrom(essays, linksTo, who, { studentId: KEVIN, essayId: NEW, fromEssayId: EMPTY })).kind === 'nothing_to_start_from' && made.length === 0 && !essays.versions.some((v) => v.documentId === NEW))
  const started = await startEssayFrom(essays, linksTo, who, { studentId: KEVIN, essayId: NEW, fromEssayId: HALDEN })
  const first = essays.versions.filter((v) => v.documentId === NEW)
  check('started from another: its text is the new essay’s first version, word for word', started.kind === 'started' && first.length === 1 && first[0].body === 'Why Halden: the workshop, and the people in it.' && first[0].source === 'import' && essays.current.get(NEW) === first[0].id)
  check('…and the two are linked, new essay to the one it came from', made.length === 1 && made[0].from === NEW && made[0].to === HALDEN && made[0].relation === 'started_from')
  check('a second press changes nothing', (await startEssayFrom(essays, linksTo, who, { studentId: KEVIN, essayId: NEW, fromEssayId: HALDEN })).kind === 'already_written' && essays.versions.filter((v) => v.documentId === NEW).length === 1 && made.length === 1)
  check('another student’s essay is not a start', (await startEssayFrom(essays, linksTo, who, { studentId: LILY, essayId: randomUUID(), fromEssayId: HALDEN })).kind === 'failed' && made.length === 1)
  check('an essay is not started from itself', (await startEssayFrom(essays, linksTo, who, { studentId: KEVIN, essayId: HALDEN, fromEssayId: HALDEN })).kind === 'failed')
}

// ── What the lists say about a student's essays ──────────────────────────────
{
  const { essayFactsFor, openQuestion, setEssayDetails, versionFact } = await import('../server/essays/facts')
  const { essayFacts } = await import('../src/lib/essayFacts')
  const FACTS = randomUUID()
  const V1 = randomUUID()
  const V2 = randomUUID()
  const now = Date.parse('2026-12-06T12:00:00Z')
  db.table('documents').push({ id: FACTS, firm_id: FIRM, student_id: KEVIN, kind: 'essay', name: 'Why Halden', shared_with_student: true, type_id: null, current_version_id: V2, essay_prompt_kind: 'why_college', essay_limit_unit: 'words', essay_deadline: '2027-01-01' })
  db.table('essay_versions').push(
    { id: V1, firm_id: FIRM, student_id: KEVIN, document_id: FACTS, body: 'I like the labs.', word_count: 4, source: 'counselor', author_user: ME, author_student_id: null, name: null, created_at: '2026-12-04T10:00:00Z' },
    { id: V2, firm_id: FIRM, student_id: KEVIN, document_id: FACTS, body: 'I like the robotics labs most.', word_count: 6, source: 'student', author_user: null, author_student_id: KEVIN, name: 'Sent to Ms. Alvarez', created_at: '2026-12-05T22:00:00Z' },
  )
  db.table('tasks').push({ id: randomUUID(), firm_id: FIRM, student_id: KEVIN, essay_id: FACTS, title: 'Cut the second paragraph', owner: 'student', due_date: '2026-12-09', status: 'open', completed_on: null })
  db.table('essay_comments').push(
    { id: randomUUID(), firm_id: FIRM, student_id: KEVIN, document_id: FACTS, body: 'Good start.', kind: 'counselor', created_at: '2026-12-05T09:00:00Z' },
    { id: randomUUID(), firm_id: FIRM, student_id: KEVIN, document_id: FACTS, body: 'Should I name the professor?', kind: 'student', created_at: '2026-12-05T23:00:00Z' },
  )
  const who = { firmId: FIRM, userId: ME, client, service }
  const facts = await essayFactsFor(who, KEVIN, now)
  const one = facts.find((f) => f.id === FACTS)
  check('the facts name the prompt kind, the unit and the essay’s own deadline', one?.promptKind === 'why_college' && one.limitUnit === 'words' && one.deadline === '2027-01-01', one)
  check('the count is the current version’s', one?.count === 6)
  check('each version is a dated change with its words added and cut, and who made it', one?.versions.length === 2 && one.versions[1].added === 3 && one.versions[1].cut === 1 && one.versions[1].authorKind === 'student' && one.versions[1].name === 'Sent to Ms. Alvarez' && one.versions[0].added === 4, one?.versions)
  check('the open step is the essay’s task, whose it is and when', one?.step?.what === 'Cut the second paragraph' && one.step.whose === 'student' && one.step.due === '2026-12-09')
  check('a student’s message with no counselor’s after it is a question', one?.question?.body === 'Should I name the professor?')
  check('an essay with a plan page says so; one without does not', typeof one?.hasPlan === 'boolean' && facts.some((f) => f.id === ESSAY))
  check('every essay of the student is answered, and no one else’s', facts.every((f) => f.id !== LILY_ESSAY && f.id !== OTHER_ESSAY) && facts.length >= 3, facts.map((f) => f.id))
  check('another firm’s student is not found', (await refusal(() => essayFactsFor(who, THEIRS, now)))?.code === 'not_found')
  // The `Essays` queue: the same facts for every student of the firm with an essay, in one read.
  {
    const { essayFactsForAll } = await import('../server/essays/facts')
    const { reminderLine } = await import('../src/lib/essayQueue')
    const all = await essayFactsForAll(who, now)
    check('the queue’s read covers every student of the firm with an essay, and no other firm’s', all.facts.some((f) => f.id === FACTS) && all.facts.some((f) => f.id === LILY_ESSAY) && all.facts.every((f) => f.id !== OTHER_ESSAY) && all.more === false, all.facts.map((f) => f.id))
    const lily = db.table('students').find((st) => st.id === LILY)!
    lily.archived = true
    check('…and leaves an archived student’s essays out', (await essayFactsForAll(who, now)).facts.every((f) => f.id !== LILY_ESSAY))
    lily.archived = false
    check('`Draft a reminder` starts a message with the student, the essay and the date, and nothing else', reminderLine({ studentName: 'Maya Chen', essayName: 'Why Halden', when: 'due Jan 5' }) === 'Hi Maya, a reminder about “Why Halden”, due Jan 5. ' && reminderLine({ studentName: 'Maya Chen', essayName: 'Why Halden' }) === 'Hi Maya, a reminder about “Why Halden”. ')
    const screen = (await import('node:fs')).readFileSync(new URL('../src/screens/counselor/EssayQueue.tsx', import.meta.url), 'utf8')
    check('the queue page sends nothing and calls no model: a reminder opens `Write a message`, whose draft waits for Approve', /<WriteMessage studentId=\{remind\.studentId\} startBody=/.test(screen) && !/approve|outbox|dispatch|callAi|agentClient|transport/i.test(screen.replace(/^\/\/.*$/gm, '')))
  }
  check('a counselor’s reply closes the question', openQuestion([{ document_id: FACTS, body: 'Yes.', kind: 'counselor', created_at: '2026-12-06T08:00:00Z' }, { document_id: FACTS, body: 'Should I?', kind: 'student', created_at: '2026-12-05T23:00:00Z' }]) === undefined)
  const old = versionFact({ id: 'b', document_id: FACTS, created_at: '2026-10-02T10:00:00Z', word_count: 380, author_user: ME, author_student_id: null, name: null }, { id: 'a', document_id: FACTS, created_at: '2026-10-01T10:00:00Z', word_count: 412, author_user: ME, author_student_id: null, name: null }, new Map(), 'words')
  check('an older version without its text is told by the counts', old.added === 0 && old.cut === 32 && old.count === 380)

  await setEssayDetails(who, { documentId: FACTS, promptKind: 'community', deadline: null })
  const row = db.table('documents').find((d) => d.id === FACTS)!
  check('the details are set on the server: a kind changed, a deadline cleared, the unit left', row.essay_prompt_kind === 'community' && row.essay_deadline === null && row.essay_limit_unit === 'words', row)
  check('another firm’s essay is not found', (await refusal(() => setEssayDetails(who, { documentId: OTHER_ESSAY, promptKind: 'other' })))?.code === 'not_found')

  const merged = essayFacts({
    student: { id: KEVIN, firstName: 'Kevin', lastName: 'Zhang' },
    documents: [
      { id: FACTS, studentId: KEVIN, name: 'Why Halden', kind: 'essay', category: 'essay', addedOn: '2026-11-01', addedBy: 'counselor', target: 'Halden University', wordLimit: 300, status: 'drafting', sharedWithStudent: true },
      { id: 'unknown-to-server', studentId: KEVIN, name: 'Activity', kind: 'essay', category: 'essay', addedOn: '2026-11-01', addedBy: 'counselor', drafts: [{ n: 1, text: 'Three words here.', savedOn: '2026-11-02' }] },
    ] as never,
    colleges: [{ id: 'c1', studentId: KEVIN, name: 'Halden University', deadline: '2027-01-05', status: 'in_progress', fit: 'target' }] as never,
    server: facts.filter((f) => f.id === FACTS),
  })
  const m = merged.find((e) => e.id === FACTS)
  check('the browser adds the store’s side: the names, the college, the limit, shared', m?.studentFirstName === 'Kevin' && m.forName === 'Halden University' && m.collegeId === 'c1' && m.limit.max === 300 && m.limit.unit === 'words' && m.shared === true && m.status === 'drafting', m)
  check('the essay’s own deadline comes before its college’s', m?.deadline === '2027-01-01')
  const bare = merged.find((e) => e.id === 'unknown-to-server')
  check('an essay the server said nothing about is still listed, from the store alone', bare?.count === 3 && bare.hasPlan === false && bare.versions.length === 0 && bare.shared === false, bare)
}

// ── Keep these words as a new story (the plan page's story picker) ───────────
// The flow is keepWordsAsStory (planTools.ts), which the page runs with the stories service's `add` (the
// Stories view's own: services/stories.ts posts `story_add` to /api/documents). Offline, that request is run
// at the route's own layer: the action's body schema, then WORKSPACE_RUN.story_add, as the signed-in member.
{
  const { keepWordsAsStory } = await import('../src/screens/counselor/essay/planTools')
  const { WORKSPACE_BODIES, WORKSPACE_RUN } = await import('../server/essays/workspaceActions')
  const caller = { firmId: FIRM, userId: ME, client } as unknown as Parameters<typeof WORKSPACE_RUN.story_add>[0]
  const viaRoute = async (studentId: string, story: { title: string; body: string }) => {
    const body = WORKSPACE_BODIES.story_add.parse({ action: 'story_add', studentId, ...story })
    return (await WORKSPACE_RUN.story_add(caller, body)) as { id: string; title: string }
  }
  const serviceSrc = readFileSync(new URL('../src/services/stories.ts', import.meta.url), 'utf8')
  const pageSrc = readFileSync(new URL('../src/screens/counselor/essay/usePlanDoc.tsx', import.meta.url), 'utf8')
  check('keep as a story goes through the Stories view’s service: storiesBackend().add, which posts story_add', /add: \(studentId, story\) => callDocuments<Story>\('story_add', \{ studentId, \.\.\.story \}\)/.test(serviceSrc) && /keepWordsAsStory\(/.test(pageSrc) && /await storiesBackend\(\)\.add\(studentId, story\)/.test(pageSrc))

  const words = 'Her uncle hands her the keys on the first Saturday she runs the stall alone.'
  const linkedTo: { id: string; title: string }[] = []
  let modelCalls = 0
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input instanceof Request ? input.url : input).includes('/api/ai')) modelCalls++
    return realFetch(input, init)
  }) as typeof fetch
  const kept = await keepWordsAsStory({ add: viaRoute, link: (story) => linkedTo.push(story) }, KEVIN, '  Her uncle hands her the keys  ', words)
  const row = stories().find((x) => x.id === kept.story?.id) as { status: string; source: string; title: string; body: string; student_id: string } | undefined
  check('keep as a story: a kept story of the student, the selected words its body, the title as given, made as the Stories view makes one', kept.problem === undefined && row?.status === 'kept' && row.source === 'counselor' && row.title === 'Her uncle hands her the keys' && row.body === words && row.student_id === KEVIN, row)
  check('…the selection is linked to that story, and no model is asked', linkedTo.length === 1 && linkedTo[0]?.id === kept.story?.id && modelCalls === 0)
  const had = await planFor(me, ESSAY)
  const linked = page(...had.page.blocks.filter((b): b is ParagraphBlock => b.type === 'paragraph'), para('kp', words, `story:${linkedTo[0]?.id}`))
  await savePlanPage(me, { documentId: ESSAY, page: linked, base: had.page })
  check('…after Save plan the page has the same workspace_links row a linked story gets (essay uses story)', links().some((l) => l.from_kind === 'essay' && l.from_id === ESSAY && l.to_kind === 'story' && l.to_id === kept.story?.id && l.relation === 'uses'))

  const before = stories().length
  const theirs = await keepWordsAsStory({ add: viaRoute, link: (story) => linkedTo.push(story) }, THEIRS, 'Theirs', words)
  check('…another firm’s student is refused with the service’s own sentence; nothing is written and nothing linked', typeof theirs.problem === 'string' && theirs.problem.length > 0 && theirs.story === undefined && stories().length === before && linkedTo.length === 1, theirs)
  globalThis.fetch = realFetch
}

check('nothing tried to leave the machine', left === 0)
console.log(failed === 0 ? `\nAll ${passed} essay plan checks passed.` : `\n${failed} of ${passed + failed} essay plan checks FAILED.`)
if (failed > 0) process.exit(1)
