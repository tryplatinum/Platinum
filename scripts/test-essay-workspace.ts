// Offline checks of the essay workspace: the write guard, the clean text, the
// address state, the stage, and the one read of links. No keys, no network:
// the database is the in-memory stand-in in scripts/fakeSupabase.ts, which does
// not apply row level security (that is checked in PGlite by test-access and
// test-isolation-offline). Only invented people and schools.

import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { assertOwnWrite, assertSilentShare, WriteRefused } from '../shared/essayWrite.js'
import { cleanText, compareValue, docFromText, essayStage, linkCount, peekValue, readCompare, readPeek, turnOf, type DocActor, type DocWrite, type EssayDoc } from '../shared/essayWorkspace.js'
import { LinkError, addLink, linksFor, removeLink, type LinkViewer } from '../server/essays/links.js'
import type { Database } from '../src/lib/database.types.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const refused = (run: () => void): boolean => {
  try {
    run()
    return false
  } catch (error) {
    return error instanceof WriteRefused
  }
}

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// ── The write guard ──────────────────────────────────────────────────────────
{
  const ALVAREZ = U(3)
  const OTHER = U(4)
  const MAYA = U(10)
  const own: DocActor = { person: { kind: 'member', userId: ALVAREZ }, connection: { kind: 'member', userId: ALVAREZ }, origin: 'person' }
  const student: DocActor = { person: { kind: 'student', studentId: MAYA }, connection: { kind: 'student', studentId: MAYA }, origin: 'person' }
  const typed: DocWrite = { kind: 'edit', mode: 'EDIT', requests: [{ insertText: { location: { index: 12 }, text: 'radio' } }] }

  check('a person’s own typing through their own connection is written', !refused(() => assertOwnWrite(own, typed)))
  check('a student’s own typing through their own connection is written', !refused(() => assertOwnWrite(student, typed)))
  check('a write with no acting person is refused', refused(() => assertOwnWrite(undefined, typed)) && refused(() => assertOwnWrite({ ...own, person: { kind: 'member', userId: '' }, connection: { kind: 'member', userId: '' } }, typed)))
  check('a write through another member’s connection is refused', refused(() => assertOwnWrite({ ...own, connection: { kind: 'member', userId: OTHER } }, typed)))
  check('a student’s typing never goes out on the counselor’s connection', refused(() => assertOwnWrite({ person: { kind: 'student', studentId: MAYA }, connection: { kind: 'member', userId: ALVAREZ }, origin: 'person' }, typed)))
  check('a counselor’s typing never goes out on a student’s connection', refused(() => assertOwnWrite({ person: { kind: 'member', userId: ALVAREZ }, connection: { kind: 'student', studentId: MAYA }, origin: 'person' }, typed)))
  check('a write carrying assistant text is refused', refused(() => assertOwnWrite({ ...own, origin: 'assistant' }, typed)))
  check('a write the system made up is refused', refused(() => assertOwnWrite({ ...own, origin: 'system' }, typed)))
  check('assistant text is refused as a comment and as a suggested edit too', refused(() => assertOwnWrite({ ...own, origin: 'assistant' }, { kind: 'review', mode: 'SUGGEST', requests: [{ insertComment: { range: { startIndex: 1, endIndex: 5 }, content: 'Be specific.' } }] })) && refused(() => assertOwnWrite({ ...own, origin: 'assistant' }, { kind: 'edit', mode: 'SUGGEST', requests: typed.kind === 'edit' ? typed.requests : [] })))
  check('an empty write is refused', refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [] })))
  check('an edit may not carry a comment, an accept or a table', refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [{ insertComment: { range: { startIndex: 1, endIndex: 2 }, content: 'x' } }] })) && refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [{ acceptSuggestion: { suggestionId: 's1' } }] })) && refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [{ insertTable: { rows: 2, columns: 2 } } as never] })))
  check('a whole-document replace is refused', refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [{ replaceAllText: { containsText: { text: 'a' }, replaceText: 'b' } } as never] })))
  check('a request that is two requests in one is refused', refused(() => assertOwnWrite(own, { kind: 'edit', mode: 'EDIT', requests: [{ insertText: { location: { index: 1 }, text: 'a' }, deleteContentRange: { range: { startIndex: 1, endIndex: 2 } } } as never] })))
  check('a review holds comments and text only, and only a counselor sends one', !refused(() => assertOwnWrite(own, { kind: 'review', mode: 'SUGGEST', requests: [{ insertComment: { range: { startIndex: 1, endIndex: 5 }, content: 'So what?' } }, { insertText: { location: { index: 9 }, text: 'then' } }] })) && refused(() => assertOwnWrite(student, { kind: 'review', mode: 'SUGGEST', requests: [{ insertComment: { range: { startIndex: 1, endIndex: 5 }, content: 'So what?' } }] })) && refused(() => assertOwnWrite(own, { kind: 'review', mode: 'SUGGEST', requests: [{ updateTextStyle: { range: { startIndex: 1, endIndex: 2 }, textStyle: { bold: true }, fields: 'bold' } }] })))
  check('accept, reject, reply and resolve are a person’s own, on either side', !refused(() => assertOwnWrite(student, { kind: 'settle', requests: [{ acceptSuggestion: { suggestionId: 's1' } }] })) && !refused(() => assertOwnWrite(own, { kind: 'settle', requests: [{ addCommentReply: { commentId: 'c1', post: { commentAction: 'RESOLVE' } } }] })) && refused(() => assertOwnWrite(student, { kind: 'settle', requests: [{ insertText: { location: { index: 1 }, text: 'a' } }] })))
  check('a share without the silent flag is refused', refused(() => assertOwnWrite(own, { kind: 'share', address: 'maya@family.example', sendNotificationEmail: true })) && refused(() => assertOwnWrite(own, { kind: 'share', address: 'maya@family.example', sendNotificationEmail: undefined as never })))
  check('a silent share to one address is allowed, for a counselor only', !refused(() => assertOwnWrite(own, { kind: 'share', address: 'maya@family.example', sendNotificationEmail: false })) && refused(() => assertOwnWrite(student, { kind: 'share', address: 'maya@family.example', sendNotificationEmail: false })) && refused(() => assertOwnWrite(own, { kind: 'share', address: 'not an address', sendNotificationEmail: false })))
  check('only a counselor makes or unshares a doc', !refused(() => assertOwnWrite(own, { kind: 'create', title: 'Maya Chen: Personal statement', text: '' })) && refused(() => assertOwnWrite(student, { kind: 'create', title: 'x', text: '' })) && refused(() => assertOwnWrite(student, { kind: 'unshare', address: 'maya@family.example' })))
  const base = 'https://www.googleapis.com/drive/v3/files/abc/permissions'
  check('the share request itself must say sendNotificationEmail=false, once, with no message', !refused(() => assertSilentShare(`${base}?sendNotificationEmail=false`)) && refused(() => assertSilentShare(base)) && refused(() => assertSilentShare(`${base}?sendNotificationEmail=true`)) && refused(() => assertSilentShare(`${base}?sendNotificationEmail=false&sendNotificationEmail=true`)) && refused(() => assertSilentShare(`${base}?sendNotificationEmail=false&emailMessage=hi`)) && refused(() => assertSilentShare(`${base}?sendNotificationEmail=false&transferOwnership=true`)))
}

// ── The clean text ───────────────────────────────────────────────────────────
{
  let n = 0
  const id = () => `b${++n}`
  const doc: EssayDoc = {
    blocks: [
      { type: 'paragraph', id: id(), style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [{ text: 'He said, ' }, { text: 'and I think that is very true', suggestion: { id: 's1', kind: 'delete' } }, { text: 'and then he handed me a radio', suggestion: { id: 's1', kind: 'insert' } }, { text: '.' }] },
      { type: 'locked', id: id(), what: 'table' },
      { type: 'paragraph', id: id(), style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [{ text: 'He turned the volume up.', bold: true, comments: ['c1'] }] },
      { type: 'paragraph', id: id(), style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [] },
    ],
  }
  const text = cleanText(doc)
  check('the clean text leaves an open insertion out', !text.includes('handed me a radio'))
  check('the clean text keeps an open deletion in', text.includes('and I think that is very true.'))
  check('a locked block adds nothing, marks add nothing, and trailing empty paragraphs are dropped', text === 'He said, and I think that is very true.\nHe turned the volume up.')
  const round = docFromText('One.\n\nTwo.', id)
  check('plain text becomes one paragraph a line and reads back the same', round.blocks.length === 3 && cleanText(round) === 'One.\n\nTwo.')
  check('an empty document has empty clean text', cleanText({ blocks: [] }) === '' && cleanText(docFromText('', id)) === '')
}

// ── The address, and the stage ───────────────────────────────────────────────
{
  check('the peek in the address names a story or an essay, and a bare id is still a student', readPeek(peekValue('story', U(60)))?.kind === 'story' && readPeek(peekValue('essay', U(40)))?.id === U(40) && readPeek('s1')?.kind === 'student')
  check('a peek value that is not one is ignored', readPeek('') === undefined && readPeek('story:') === undefined && readPeek('college:abc') === undefined && readPeek('story:../x') === undefined)
  const c = readCompare(compareValue(U(70), U(71)))
  check('a comparison in the address names two versions', c?.from === U(70) && c?.to === U(71) && readCompare('x') === undefined && readCompare(`${U(70)}..`) === undefined)
  check('no text and no plan is Not started; a plan page with content is Planning', essayStage({ status: 'drafting', hasText: false, hasPlan: false }) === 'not_started' && essayStage({ status: 'not_started', hasText: false, hasPlan: true }) === 'planning')
  check('with text, the status maps to Drafting, Revising or Final', essayStage({ status: 'not_started', hasText: true, hasPlan: false }) === 'drafting' && essayStage({ status: 'needs_feedback', hasText: true, hasPlan: true }) === 'drafting' && essayStage({ status: 'revising', hasText: true, hasPlan: true }) === 'revising' && essayStage({ status: 'waiting_on_student', hasText: true, hasPlan: false }) === 'revising' && essayStage({ status: 'final', hasText: true, hasPlan: true }) === 'final' && essayStage({ status: 'submitted', hasText: false, hasPlan: false }) === 'final')
  check('whose turn comes from the status', turnOf('waiting_on_student') === 'student' && turnOf('needs_feedback') === 'counselor' && turnOf('drafting') === undefined)
}

// ── Links ────────────────────────────────────────────────────────────────────
process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
const fake = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await fake.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
const db = createClient<Database>(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false } })

const FIRM = U(1)
const OTHER_FIRM = U(2)
const ALVAREZ = U(3)
const MAYA = U(10)
const LEO = U(11)
const NORA = U(12)
const HALDEN = U(30)
const PERSONAL = U(40)
const WHY_HALDEN = U(41)
const WHY_NORTHFIELD = U(42)
const UNSHARED = U(43)
const LEO_ESSAY = U(44)
const NORA_ESSAY = U(45)
const STALL = U(60)
const RADIO = U(61)
const HIDDEN = U(62)
const SUGGESTED = U(63)
const LEO_STORY = U(64)
const MEETING = U(80)

const essay = (id: string, firm: string, student: string, name: string, extra: Record<string, unknown> = {}) => ({ id, firm_id: firm, student_id: student, kind: 'essay', category: 'application', name, added_by: 'counselor', status: 'drafting', current_version_id: null, essay_prompt_kind: null, college_id: null, shared_with_student: true, ...extra })
fake.table('documents').push(
  essay(PERSONAL, FIRM, MAYA, 'Personal statement', { status: 'revising', current_version_id: U(70), essay_prompt_kind: 'personal_statement' }),
  essay(WHY_HALDEN, FIRM, MAYA, 'Why Halden', { status: 'revising', current_version_id: U(71), essay_prompt_kind: 'why_college', college_id: HALDEN }),
  essay(WHY_NORTHFIELD, FIRM, MAYA, 'Why Northfield', { status: 'not_started', essay_prompt_kind: 'why_college' }),
  essay(UNSHARED, FIRM, MAYA, 'Counselor’s working copy', { shared_with_student: false, essay_prompt_kind: 'why_college' }),
  essay(LEO_ESSAY, FIRM, LEO, 'Personal statement', { essay_prompt_kind: 'personal_statement' }),
  essay(NORA_ESSAY, OTHER_FIRM, NORA, 'Personal statement', { essay_prompt_kind: 'personal_statement' }),
)
fake.table('colleges').push({ id: HALDEN, firm_id: FIRM, student_id: MAYA, name: 'Halden University' })
fake.table('meetings').push({ id: MEETING, firm_id: FIRM, student_id: MAYA, title: 'Essay planning', date: '2026-09-14' })
const story = (id: string, firm: string, student: string, title: string, extra: Record<string, unknown> = {}) => ({ id, firm_id: firm, student_id: student, title, body: '', source: 'counselor', meeting_id: null, status: 'kept', student_can_see: true, ...extra })
fake.table('student_stories').push(
  story(STALL, FIRM, MAYA, 'Saturdays at the repair stall', { source: 'meeting', meeting_id: MEETING }),
  story(RADIO, FIRM, MAYA, 'Her grandfather’s radio'),
  story(HIDDEN, FIRM, MAYA, 'A note for counselors only', { student_can_see: false }),
  story(SUGGESTED, FIRM, MAYA, 'Ran the lost-and-found table', { status: 'suggested' }),
  story(LEO_STORY, FIRM, LEO, 'Leo’s summer job'),
)
fake.table('essay_plans').push({ id: U(90), firm_id: FIRM, student_id: MAYA, document_id: WHY_NORTHFIELD, body: 'Start from the radio lab visit.' })
fake.table('essay_points').push(
  { id: U(100), firm_id: FIRM, student_id: MAYA, document_id: PERSONAL, story_id: STALL, in_draft: true, removed_at: null },
  { id: U(101), firm_id: FIRM, student_id: MAYA, document_id: PERSONAL, story_id: RADIO, in_draft: false, removed_at: null },
)
const link = (n: number, from: [string, string], to: [string, string], relation: string, firm = FIRM, student = MAYA) => ({ id: U(n), firm_id: firm, student_id: student, from_kind: from[0], from_id: from[1], to_kind: to[0], to_id: to[1], relation })
fake.table('workspace_links').push(
  link(200, ['essay', PERSONAL], ['story', STALL], 'uses'),
  link(201, ['essay', PERSONAL], ['story', RADIO], 'uses'),
  link(202, ['essay', PERSONAL], ['story', HIDDEN], 'uses'),
  link(203, ['essay', WHY_HALDEN], ['essay', PERSONAL], 'started_from'),
  link(204, ['essay', UNSHARED], ['story', STALL], 'uses'),
  link(205, ['essay', WHY_NORTHFIELD], ['essay', WHY_HALDEN], 'related'),
  link(206, ['essay', LEO_ESSAY], ['story', LEO_STORY], 'uses', FIRM, LEO),
)

const asMember: LinkViewer = { kind: 'member', firmId: FIRM, client: db }
const asMaya: LinkViewer = { kind: 'student', firmId: FIRM, studentId: MAYA, db, essays: new Set([PERSONAL, WHY_HALDEN, WHY_NORTHFIELD]) }
const titles = (groups: Awaited<ReturnType<typeof linksFor>>, name: string) => (groups.find((g) => g.name === name)?.items ?? []).map((i) => i.title)
const notFound = async (run: () => Promise<unknown>): Promise<boolean> => {
  try {
    await run()
    return false
  } catch (error) {
    return error instanceof LinkError && error.code === 'not_found'
  }
}

{
  const personal = await linksFor(asMember, 'essay', PERSONAL)
  check('an essay lists the stories it uses', titles(personal, 'Uses').join('|') === 'Saturdays at the repair stall|Her grandfather’s radio|A note for counselors only')
  check('a story an essay uses says whether it is in that essay’s draft yet', personal.find((g) => g.name === 'Uses')?.items.map((i) => i.note).join('|') === 'In the draft|Planned|Planned')
  check('the other direction of "started from" shows on the essay it started from', titles(personal, 'Starting point for').join() === 'Why Halden' && titles(await linksFor(asMember, 'essay', WHY_HALDEN), 'Started from').join() === 'Personal statement')
  const halden = await linksFor(asMember, 'essay', WHY_HALDEN)
  check('same kind of prompt is worked out from the prompt kind, with each essay’s stage', halden.find((g) => g.name === 'Same kind of prompt')?.items.map((i) => `${i.title}:${i.note}`).join('|') === 'Why Northfield:Planning|Counselor’s working copy:Not started')
  check('an essay’s college is a link to it', titles(halden, 'College').join() === 'Halden University' && halden.find((g) => g.name === 'College')?.items[0].kind === 'college')
  check('a link made by hand shows on both documents', titles(halden, 'Related').join() === 'Why Northfield' && titles(await linksFor(asMember, 'essay', WHY_NORTHFIELD), 'Related').join() === 'Why Halden')
  const stall = await linksFor(asMember, 'story', STALL)
  check('a story lists each essay that uses it, and whether it is in that draft', stall.find((g) => g.name === 'Used in')?.items.map((i) => `${i.title}:${i.note}`).join('|') === 'Personal statement:In the draft|Counselor’s working copy:Planned')
  check('a story from a meeting links to the meeting', titles(stall, 'From meeting').join() === 'Essay planning')
  check('the count on the Linked button is the number of links shown', linkCount(personal) === 4)
  check('groups with nothing in them are left out', !personal.some((g) => g.items.length === 0) && !personal.some((g) => g.name === 'Related'))
  check('links never cross a student', !JSON.stringify(personal).includes('Leo') && !JSON.stringify(stall).includes('Leo'))
  check('another firm’s essay is not found', await notFound(() => linksFor(asMember, 'essay', NORA_ESSAY)))
  check('an id that is no essay is not found', await notFound(() => linksFor(asMember, 'essay', STALL)) && await notFound(() => linksFor(asMember, 'story', PERSONAL)))
}
{
  const personal = await linksFor(asMaya, 'essay', PERSONAL)
  check('a student is shown the stories they may see, and not a counselor-only one', titles(personal, 'Uses').join('|') === 'Saturdays at the repair stall|Her grandfather’s radio')
  const stall = await linksFor(asMaya, 'story', STALL)
  check('a student is not shown an essay that was not shared with them', titles(stall, 'Used in').join() === 'Personal statement')
  check('a student is never handed a meeting', !stall.some((g) => g.name === 'From meeting'))
  check('a student’s "same kind of prompt" leaves out an unshared essay', titles(await linksFor(asMaya, 'essay', WHY_HALDEN), 'Same kind of prompt').join() === 'Why Northfield')
  check('a student cannot open the links of an unshared essay, a hidden story or a suggested one', await notFound(() => linksFor(asMaya, 'essay', UNSHARED)) && await notFound(() => linksFor(asMaya, 'story', HIDDEN)) && await notFound(() => linksFor(asMaya, 'story', SUGGESTED)))
  check('a student cannot open another student’s essay or story', await notFound(() => linksFor(asMaya, 'essay', LEO_ESSAY)) && await notFound(() => linksFor(asMaya, 'story', LEO_STORY)))
}
{
  const who = { firmId: FIRM, userId: ALVAREZ, client: db, service: db }
  const refusedLink = async (run: () => Promise<unknown>, code: string): Promise<boolean> => {
    try {
      await run()
      return false
    } catch (error) {
      return error instanceof LinkError && error.code === code
    }
  }
  const before = fake.table('workspace_links').length
  const made = await addLink(who, { from: { kind: 'essay', id: WHY_NORTHFIELD }, to: { kind: 'story', id: RADIO }, relation: 'uses' })
  const again = await addLink(who, { from: { kind: 'essay', id: WHY_NORTHFIELD }, to: { kind: 'story', id: RADIO }, relation: 'uses' })
  check('a link added by hand is one row, and adding it twice is the same link', fake.table('workspace_links').length === before + 1 && made.id === again.id && fake.table('workspace_links').at(-1)?.made_by_user === ALVAREZ)
  check('a link across two students is refused', await refusedLink(() => addLink(who, { from: { kind: 'essay', id: PERSONAL }, to: { kind: 'story', id: LEO_STORY }, relation: 'uses' }), 'refused'))
  check('a link to another firm’s essay is not found', await refusedLink(() => addLink(who, { from: { kind: 'essay', id: PERSONAL }, to: { kind: 'essay', id: NORA_ESSAY }, relation: 'related' }), 'not_found'))
  check('a document is not linked to itself, a story does not "use" anything, and only essays start from essays', await refusedLink(() => addLink(who, { from: { kind: 'essay', id: PERSONAL }, to: { kind: 'essay', id: PERSONAL }, relation: 'related' }), 'refused') && await refusedLink(() => addLink(who, { from: { kind: 'story', id: STALL }, to: { kind: 'essay', id: PERSONAL }, relation: 'uses' }), 'refused') && await refusedLink(() => addLink(who, { from: { kind: 'essay', id: PERSONAL }, to: { kind: 'story', id: STALL }, relation: 'started_from' }), 'refused'))
  await removeLink(who, made.id)
  await removeLink(who, made.id)
  check('a removed link is gone, and removing it again is quiet', fake.table('workspace_links').length === before)
  await removeLink({ ...who, firmId: OTHER_FIRM }, U(200))
  check('a member of another firm removes nothing', fake.table('workspace_links').some((l) => l.id === U(200)))
}

// ── What the source must keep saying ─────────────────────────────────────────
{
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const links = read('server/essays/links.ts')
  check('the links read imports no model, transport or dispatcher', !/from '\.\.\/(claude|anthropicClient|transport|dispatch|agent)/.test(links))
  const migration = read('supabase/migrations/20261215000021_essay_workspace.sql')
  check('the migration only adds: nothing is dropped but a check it widens', !/\bdrop (table|column|function|policy|trigger|index)\b/i.test(migration) && (migration.match(/drop constraint if exists/g) ?? []).length === 2)
  check('ESSAY_DOCS is on only when exactly on, and reaches the dev server', read('server/env.ts').includes("essayDocs: () => setting('ESSAY_DOCS') === 'on'") && /const SERVER_ENV = \[[^\]]*'ESSAY_DOCS'/.test(read('vite.config.ts')))
}

console.log(failed === 0 ? `\nAll ${count} essay workspace checks passed.` : `\n${failed} of ${count} essay workspace checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
