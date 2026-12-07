// Offline checks for the student platform's actions on /api/student: essays,
// files and the conversation with the firm. No keys, no network: Supabase is
// the in-memory stand-in in scripts/fakeSupabase.ts, which does not apply row
// level security, so these checks are about what the server itself reads,
// writes and returns. (A student has no grant on any of these tables; that is
// checked in PGlite by test-isolation-offline and test-accounts-db.)
//
//   node --import tsx scripts/test-student-platform.ts      (also run by npm run test:notes)

import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { STUDENT_TOKEN_HEADER } from '../shared/constants.js'
import { ESSAY_SAVES_PER_DAY, MESSAGES_PER_HOUR, type StudentEssay, type StudentEssaySummary, type StudentFile, type StudentHomeCounts, type StudentThreadMessage } from '../shared/studentApi.js'
import { GET as studentGet, POST as studentPost } from '../api/student.js'
import { limiter } from '../server/rateLimit.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
// Nothing a student types may reach a log line.
const printed: string[] = []
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const real = console[method].bind(console)
  console[method] = (...args: unknown[]) => {
    printed.push(args.map(String).join(' '))
    if (method === 'log') real(...args)
  }
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const FIRM = U(1)
const OTHER_FIRM = U(2)
const OWNER = U(3)
const COUNSELOR = U(4)
const KEVIN = U(10)
const LILY = U(11)
const JUNE = U(12)
const KEVIN_USER = U(20)
const JUNE_USER = U(21)
const OPEN_FOLDER = U(30)
const CLOSED_FOLDER = U(31)
const ESSAY = U(40)
const UNSHARED_ESSAY = U(41)
const CLOSED_ESSAY = U(42)
const LILY_ESSAY = U(43)
const V1 = U(50)
const LILY_V = U(51)
const C_COUNSELOR = U(60)
const C_AI = U(61)
const OWN_FILE = U(70)
const SHARED_FILE = U(71)
const UNSHARED_FILE = U(72)
const CLOSED_SHARED_FILE = U(73)
const CLOSED_OWN_FILE = U(74)
const UPLOADING_FILE = U(75)
const LILY_FILE = U(76)
const TASK_WAITING = U(80)
const TASK_DONE = U(81)

const now = new Date().toISOString()
const day = now.slice(0, 10)
const live = new Date(Date.now() + 86_400_000).toISOString()

db.table('firms').push({ id: FIRM, name: 'Harbor Lane Counseling' }, { id: OTHER_FIRM, name: 'Elsewhere Advising' })
db.table('firm_members').push(
  { id: 'm1', firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone', created_at: '2026-09-01T00:00:00Z' },
  { id: 'm2', firm_id: FIRM, user_id: COUNSELOR, role: 'counselor', display_name: 'Dana Whitlock', created_at: '2026-09-02T00:00:00Z' },
)
db.table('students').push(
  { id: KEVIN, firm_id: FIRM, first_name: 'Kevin', last_name: 'Marsh', grad_year: 2027, archived: false, onboarded_on: day, counselor_notes: 'PRIVATE-COUNSELOR-NOTE' },
  { id: LILY, firm_id: FIRM, first_name: 'Lily', last_name: 'Ortega', grad_year: 2027, archived: false, onboarded_on: day },
  { id: JUNE, firm_id: FIRM, first_name: 'June', last_name: 'Park', grad_year: 2027, archived: false, onboarded_on: day },
)
db.table('student_accounts').push(
  { user_id: KEVIN_USER, firm_id: FIRM, student_id: KEVIN, invitation_id: null, disabled_at: null },
  { user_id: JUNE_USER, firm_id: FIRM, student_id: JUNE, invitation_id: null, disabled_at: now },
)
db.users.set('kevin-token', KEVIN_USER)
db.users.set('june-token', JUNE_USER)
db.users.set('counselor-token', COUNSELOR)

db.table('document_types').push(
  { id: OPEN_FOLDER, firm_id: FIRM, name: 'Transcripts', sensitivity: 'standard', position: 1 },
  { id: CLOSED_FOLDER, firm_id: FIRM, name: 'OWNER-ONLY-FOLDER', sensitivity: 'firm_only', position: 2 },
)
const essay = (id: string, student: string, name: string, extra: Record<string, unknown> = {}) =>
  db.table('documents').push({ id, firm_id: FIRM, student_id: student, kind: 'essay', name, category: 'essay', added_by: 'counselor', added_on: day, essay_prompt: 'Tell us about a place.', word_limit: 650, status: 'drafting', type_id: null, current_version_id: null, shared_with_student: true, storage_path: null, ...extra })
essay(ESSAY, KEVIN, 'Personal statement', { current_version_id: V1 })
essay(UNSHARED_ESSAY, KEVIN, 'UNSHARED-ESSAY-NAME', { shared_with_student: false })
essay(CLOSED_ESSAY, KEVIN, 'CLOSED-ESSAY-NAME', { type_id: CLOSED_FOLDER })
essay(LILY_ESSAY, LILY, 'LILY-ESSAY-NAME', { current_version_id: LILY_V })
const V1_BODY = 'The harbor at dawn smells of salt and diesel. My grandfather taught me to tie a bowline there.'
db.table('essay_versions').push(
  { id: V1, firm_id: FIRM, student_id: KEVIN, document_id: ESSAY, body: V1_BODY, word_count: 18, source: 'counselor', author_user: OWNER, author_student_id: null, created_at: '2026-12-01T10:00:00.000Z' },
  { id: LILY_V, firm_id: FIRM, student_id: LILY, document_id: LILY_ESSAY, body: 'LILY-ESSAY-TEXT', word_count: 1, source: 'counselor', author_user: OWNER, author_student_id: null, created_at: '2026-12-01T10:00:00.000Z' },
)
db.table('essay_comments').push(
  { id: C_COUNSELOR, firm_id: FIRM, student_id: KEVIN, document_id: ESSAY, version_id: V1, start_offset: 4, end_offset: 10, quote: 'harbor', body: 'What did it sound like?', kind: 'counselor', author_user: COUNSELOR, author_student_id: null, resolved_at: null, created_at: '2026-12-02T10:00:00.000Z' },
  { id: C_AI, firm_id: FIRM, student_id: KEVIN, document_id: ESSAY, version_id: V1, start_offset: 0, end_offset: 3, quote: 'The', body: 'AI-MARGIN-NOTE', kind: 'ai', author_user: OWNER, author_student_id: null, resolved_at: null, created_at: '2026-12-02T11:00:00.000Z' },
)
const file = (id: string, student: string, extra: Record<string, unknown>) => {
  const path = `${FIRM}/${student}/${id}/file.pdf`
  db.objects.set(`documents/${path}`, new Uint8Array([37, 80, 68, 70]))
  db.table('documents').push({ id, firm_id: FIRM, student_id: student, kind: 'file', name: `file ${id.slice(-2)}`, title: null, original_filename: 'file.pdf', category: 'application', added_by: 'counselor', added_on: day, type_id: OPEN_FOLDER, storage_path: path, mime_type: 'application/pdf', file_status: 'filed', uploaded_by_kind: 'counselor', shared_with_student: false, ...extra })
}
file(OWN_FILE, KEVIN, { title: 'My transcript', uploaded_by_kind: 'student_link', added_by: 'student' })
file(SHARED_FILE, KEVIN, { title: 'Activity list template', shared_with_student: true })
file(UNSHARED_FILE, KEVIN, { title: 'UNSHARED-COUNSELOR-FILE' })
file(CLOSED_SHARED_FILE, KEVIN, { title: 'CLOSED-SHARED-FILE', shared_with_student: true, type_id: CLOSED_FOLDER })
file(CLOSED_OWN_FILE, KEVIN, { title: 'CLOSED-OWN-FILE', uploaded_by_kind: 'student_link', type_id: CLOSED_FOLDER })
file(UPLOADING_FILE, KEVIN, { title: 'UPLOADING-FILE', uploaded_by_kind: 'student_link', file_status: 'uploading' })
file(LILY_FILE, LILY, { title: 'LILY-FILE', shared_with_student: true })
// Google files kept in Drive (no stored copy): shared and filed, not shared, and shared but in an owner-only folder.
const LIVE_SHARED = U(75)
const liveFile = (id: string, extra: Record<string, unknown>) =>
  db.table('documents').push({ id, firm_id: FIRM, student_id: KEVIN, kind: 'other', name: 'Live', title: 'Live', category: 'other', added_by: 'counselor', added_on: day, type_id: OPEN_FOLDER, storage_path: null, mime_type: 'application/vnd.google-apps.document', file_status: 'filed', uploaded_by_kind: 'counselor', uploaded_by_user: OWNER, source: 'google_drive', drive_file_id: 'DRIVE-ID-SECRET', drive_url: 'https://docs.google.com/document/d/DRIVE-ID-SECRET/edit', shared_with_student: false, ...extra })
liveFile(LIVE_SHARED, { title: 'Activities list, working copy', shared_with_student: true })
liveFile(U(76), { title: 'LIVE-UNSHARED', drive_file_id: 'DRIVE-UNSHARED', drive_url: 'https://docs.google.com/document/d/DRIVE-UNSHARED/edit' })
liveFile(U(77), { title: 'LIVE-CLOSED', shared_with_student: true, type_id: CLOSED_FOLDER, drive_file_id: 'DRIVE-CLOSED', drive_url: 'https://docs.google.com/document/d/DRIVE-CLOSED/edit' })
db.table('documents').push({ id: U(78), firm_id: FIRM, student_id: KEVIN, kind: 'essay', name: 'UNSHARED-ESSAY', category: 'essay', added_by: 'counselor', added_on: day, type_id: null, storage_path: null, shared_with_student: false, drive_file_id: 'DRIVE-ESSAY', google_doc_owner: OWNER })
db.table('tasks').push(
  { id: TASK_WAITING, firm_id: FIRM, student_id: KEVIN, title: 'Send your transcript', owner: 'student', status: 'todo', category: 'application', due_date: day, created_on: day, attachments: [], expects_document: 'application' },
  { id: TASK_DONE, firm_id: FIRM, student_id: KEVIN, title: 'Send the test scores', owner: 'student', status: 'done', category: 'testing', due_date: day, created_on: day, attachments: [], expects_document: 'testing' },
)
db.table('student_messages').push(
  { id: U(90), firm_id: FIRM, student_id: KEVIN, author_kind: 'counselor', author_user: COUNSELOR, body: 'How is the draft going?', created_at: '2026-12-03T10:00:00.000Z', read_by_student_at: null, read_by_firm_at: null },
  { id: U(91), firm_id: FIRM, student_id: LILY, author_kind: 'counselor', author_user: COUNSELOR, body: 'LILY-MESSAGE', created_at: '2026-12-03T10:00:00.000Z', read_by_student_at: null, read_by_firm_at: null },
)

// ── Ways in ─────────────────────────────────────────────────────────────────

let from = 0
const address = () => `10.30.${Math.floor(from / 250)}.${from++ % 250}`
/** A fresh link for a student, so the per-link limit does not mix checks. */
function newLink(student: string, extra: Record<string, unknown> = {}): Record<string, string> {
  const token = randomBytes(32).toString('base64url')
  db.table('student_links').push({ id: `link-${from}-${token.slice(0, 4)}`, firm_id: FIRM, student_id: student, token_hash: sha(token), revoked_at: null, expires_at: live, ...extra })
  return { [STUDENT_TOKEN_HEADER]: token }
}
const kevin = () => newLink(KEVIN)
const signedIn = { authorization: 'Bearer kevin-token' }

type Answer = { status: number; text: string; body: { ok: boolean; code?: string; message?: string; data?: unknown; home?: StudentHomeCounts; currentVersionId?: string | null } }
async function post(body: unknown, who: Record<string, string> = kevin()): Promise<Answer> {
  const response = await studentPost(new Request('http://localhost/api/student', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': address(), ...who }, body: typeof body === 'string' ? body : JSON.stringify(body) }))
  const text = await response.text()
  return { status: response.status, text, body: JSON.parse(text) as Answer['body'] }
}
async function get(who: Record<string, string> = kevin()): Promise<Answer> {
  const response = await studentGet(new Request('http://localhost/api/student', { headers: { 'x-forwarded-for': address(), ...who } }))
  const text = await response.text()
  return { status: response.status, text, body: JSON.parse(text) as Answer['body'] }
}
const versionsOf = (doc: string) => db.table('essay_versions').filter((v) => v.document_id === doc)
const docOf = (id: string) => db.table('documents').find((d) => d.id === id)!
/** Makes the last student save of an essay look older, so the 20-second gap does not stop the next check. */
const age = (doc: string, seconds = 60) => {
  for (const v of versionsOf(doc)) if (v.source === 'student') v.created_at = new Date(Date.parse(String(v.created_at)) - seconds * 1000).toISOString()
}

// ── Essays: which ones ──────────────────────────────────────────────────────
{
  const byLink = await post({ action: 'essays_list' })
  const byAccount = await post({ action: 'essays_list' }, signedIn)
  const list = byLink.body.data as StudentEssaySummary[]
  check('essays_list: by link and by sign-in, the same list', byLink.status === 200 && byAccount.status === 200 && JSON.stringify(byLink.body.data) === JSON.stringify(byAccount.body.data), `${byLink.status} ${byAccount.status}`)
  check('essays_list: only the essay shared with this student, in an open folder', list.length === 1 && list[0].id === ESSAY, list.map((e) => e.name).join())
  check('essays_list: prompt, limit, status, word count and last edited', list[0].prompt === 'Tell us about a place.' && list[0].wordLimit === 650 && list[0].status === 'drafting' && list[0].wordCount === 18 && list[0].lastEditedAt === '2026-12-01T10:00:00.000Z')
  check('essays_list: an open counselor comment after the student’s last version is new', list[0].newComments === true)
  check('essays_list: nothing unshared, owner-only or another student’s in the answer', !['UNSHARED-ESSAY-NAME', 'CLOSED-ESSAY-NAME', 'LILY-ESSAY-NAME', 'OWNER-ONLY-FOLDER'].some((m) => byLink.text.includes(m)))
}

// ── Essays: one opened ──────────────────────────────────────────────────────
{
  const opened = await post({ action: 'essay_get', essayId: ESSAY })
  const e = opened.body.data as StudentEssay
  check('essay_get: the current text and its versions', opened.status === 200 && e.currentVersionId === V1 && e.versions.length === 1 && e.versions[0].body === V1_BODY)
  check('essay_get: comments of kind counselor and student only, never ai', e.comments.length === 1 && e.comments[0].id === C_COUNSELOR && !opened.text.includes('AI-MARGIN-NOTE') && !opened.text.includes('"ai"'))
  check('essay_get: authors by name, never a member’s id', !opened.text.includes(OWNER) && !opened.text.includes(COUNSELOR) && e.people[e.comments[0].authorUser!] === 'Dana Whitlock' && e.people[e.versions[0].authorUser!] === 'Avery Stone')
  check('essay_get: no counselor note or legacy draft', !opened.text.includes('PRIVATE-COUNSELOR-NOTE') && !/"drafts"|"feedback"/.test(opened.text))
  for (const [name, id] of [
    ['unshared', UNSHARED_ESSAY],
    ['owner-only folder', CLOSED_ESSAY],
    ['another student’s', LILY_ESSAY],
    ['unknown', U(999)],
  ] as const) {
    const byLink = await post({ action: 'essay_get', essayId: id })
    const byAccount = await post({ action: 'essay_get', essayId: id }, signedIn)
    check(`essay_get: an ${name} essay is the same 404, by link and by sign-in`, byLink.status === 404 && byAccount.status === 404 && byLink.body.message === byAccount.body.message && !byLink.text.includes('LILY-ESSAY-TEXT'))
  }
  const unshared = await post({ action: 'essay_get', essayId: UNSHARED_ESSAY })
  const unknown = await post({ action: 'essay_get', essayId: U(999) })
  check('essay_get: unshared and unknown say the same words', unshared.body.message === unknown.body.message)
}

// ── Essays: a counselor's firm-only note (an angle saved from the AI tab) ────
{
  const NOTE = U(62)
  const MARK = 'ANGLE-KEPT-FOR-THE-FIRM'
  const listBefore = await post({ action: 'essays_list' })
  db.table('essay_comments').push({ id: NOTE, firm_id: FIRM, student_id: KEVIN, document_id: ESSAY, version_id: V1, start_offset: 0, end_offset: 0, quote: '', body: `Angle to explore: ${MARK}. Why it fits.`, kind: 'counselor', author_user: COUNSELOR, author_student_id: null, resolved_at: null, created_at: '2026-12-04T10:00:00.000Z', counselor_only: true })
  const listed = await post({ action: 'essays_list' })
  const opened = await post({ action: 'essay_get', essayId: ESSAY })
  const openedSignedIn = await post({ action: 'essay_get', essayId: ESSAY }, signedIn)
  const replied = await post({ action: 'essay_reply', essayId: ESSAY, commentId: NOTE, body: 'Can I see it?' })
  check('a firm-only note: essay_get never sends it, by link or by sign-in', opened.status === 200 && !opened.text.includes(MARK) && !opened.text.includes(NOTE) && openedSignedIn.status === 200 && !openedSignedIn.text.includes(MARK))
  // The Chat tab's light read while it is open: a count, never text.
  const shownNow = (opened.body.data as { comments: unknown[] }).comments.length
  const all = await post({ action: 'essay_thread_since', essayId: ESSAY, since: '1970-01-01T00:00:00.000Z' })
  const none = await post({ action: 'essay_thread_since', essayId: ESSAY, since: '2999-01-01T00:00:00.000Z' })
  check('essay_thread_since: counts what the student is shown, never a firm-only or AI note', all.status === 200 && (all.body.data as { newer: number }).newer === shownNow && shownNow > 0, all.text)
  check('essay_thread_since: nothing newer is 0, and the answer is a count with no text', (none.body.data as { newer: number }).newer === 0 && JSON.stringify(Object.keys(all.body.data as object)) === '["newer"]' && !all.text.includes(MARK) && !all.text.includes('What did it sound like'))
  check('essay_thread_since: an unshared essay is the same 404, and a time that is not one is refused', (await post({ action: 'essay_thread_since', essayId: UNSHARED_ESSAY, since: '1970-01-01T00:00:00.000Z' })).status === 404 && (await post({ action: 'essay_thread_since', essayId: ESSAY, since: 'yesterday' })).status === 400)
  check('…essays_list does not count it as activity or as a new comment', listed.status === 200 && !listed.text.includes(MARK) && JSON.stringify(listed.body.data) === JSON.stringify(listBefore.body.data))
  check('…and a student cannot reply to it: the same 404 as an unknown comment', replied.status === 404 && !replied.text.includes(MARK))
  db.table('essay_comments').splice(db.table('essay_comments').findIndex((c) => c.id === NOTE), 1)
}

// ── Essays: saving ──────────────────────────────────────────────────────────
{
  const TEXT = 'The harbor at dawn smells of salt and diesel. My grandfather taught me to tie a bowline there, STUDENT-TYPED-WORDS.'
  const before = db.table('activity').length
  const saved = await post({ action: 'essay_save', essayId: ESSAY, body: TEXT, baseVersionId: V1 })
  const version = saved.body.data as { id: string; source: string; wordCount: number; authorStudentId?: string }
  const row = versionsOf(ESSAY).find((v) => v.id === version?.id)
  check('essay_save: a new version, source student, by this student', saved.status === 200 && row?.source === 'student' && row?.author_student_id === KEVIN && row?.student_id === KEVIN && row?.firm_id === FIRM && row?.body === TEXT && version.wordCount === 19, saved.text.slice(0, 200))
  check('essay_save: it becomes the current version', docOf(ESSAY).current_version_id === version.id)
  const lines = db.table('activity').slice(before)
  check('essay_save: one activity line, with the essay’s name and not its words', lines.length === 1 && lines[0].text === 'Kevin saved a new version of “Personal statement”' && lines[0].actor === 'student' && !String(lines[0].text).includes('STUDENT-TYPED'))

  const soon = await post({ action: 'essay_save', essayId: ESSAY, body: `${TEXT} More.`, baseVersionId: version.id })
  check('essay_save: a second save within 20 seconds is refused', soon.status === 429 && versionsOf(ESSAY).length === 2)
  age(ESSAY)
  const stale = await post({ action: 'essay_save', essayId: ESSAY, body: 'Typed over the old one.', baseVersionId: V1 })
  check('essay_save: over a version that is no longer current, refused, naming the newer one', stale.status === 409 && stale.body.code === 'essay_conflict' && stale.body.currentVersionId === version.id && versionsOf(ESSAY).length === 2)
  const nullBase = await post({ action: 'essay_save', essayId: ESSAY, body: 'Typed as if there were none.', baseVersionId: null })
  check('essay_save: a null base when there is a version is refused the same way', nullBase.status === 409 && nullBase.body.currentVersionId === version.id)

  // An essay that is a Google Doc: the student is given the doc's address and nothing else about it, and Platinum saves no text for them.
  {
    const plain = await post({ action: 'essay_get', essayId: ESSAY })
    check('essay_get: an essay kept in Platinum names no doc', plain.status === 200 && (plain.body.data as { doc?: unknown }).doc === undefined)
    const OWNER_MARK = U(909)
    Object.assign(docOf(ESSAY), { drive_file_id: 'inventedDocId_1234567890', google_doc_owner: OWNER_MARK, google_doc_revision: 'REVISION-MARK', drive_url: 'https://elsewhere.example/not-the-doc' })
    const got = await post({ action: 'essay_get', essayId: ESSAY })
    const doc = (got.body.data as { doc?: { url?: string } }).doc
    check('essay_get: a Google Doc essay gives the doc’s own address, built from its id', got.status === 200 && doc?.url === 'https://docs.google.com/document/d/inventedDocId_1234567890/edit', JSON.stringify(doc))
    check('essay_get: never whose Drive holds it, its revision, or a stored address', ![OWNER_MARK, 'REVISION-MARK', 'google_doc', 'elsewhere.example'].some((m) => got.text.includes(m)))
    const before = versionsOf(ESSAY).length
    const typed = await post({ action: 'essay_save', essayId: ESSAY, body: 'Typed beside the doc.', baseVersionId: docOf(ESSAY).current_version_id })
    check('essay_save: refused for a Google Doc essay, and nothing is written', typed.status === 409 && typed.body.code === 'essay_in_google_doc' && versionsOf(ESSAY).length === before, typed.text.slice(0, 200))
    Object.assign(docOf(ESSAY), { drive_file_id: 'not a doc id', google_doc_owner: OWNER_MARK })
    const odd = await post({ action: 'essay_get', essayId: ESSAY })
    check('essay_get: an id that is not a doc’s makes no address', odd.status === 200 && (odd.body.data as { doc?: unknown }).doc === undefined)
    Object.assign(docOf(ESSAY), { drive_file_id: null, google_doc_owner: null, google_doc_revision: null, drive_url: null })
  }

  // Someone saves between the student's read and the move: the version written is taken back.
  const realPatch = db.fetch
  let raced = false
  ;(db as { fetch: typeof db.fetch }).fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (!raced && url.pathname === '/rest/v1/documents' && (init?.method ?? 'GET').toUpperCase() === 'PATCH') {
      raced = true
      docOf(ESSAY).current_version_id = U(555)
    }
    return realPatch(input, init)
  }
  const race = await post({ action: 'essay_save', essayId: ESSAY, body: 'Raced.', baseVersionId: version.id })
  ;(db as { fetch: typeof db.fetch }).fetch = realPatch
  check('essay_save: when another save lands first, nothing is kept and the newer one is named', race.status === 409 && race.body.currentVersionId === U(555) && !versionsOf(ESSAY).some((v) => v.body === 'Raced.'))
  docOf(ESSAY).current_version_id = version.id

  const long = await post({ action: 'essay_save', essayId: ESSAY, body: 'x'.repeat(30_001), baseVersionId: version.id })
  check('essay_save: over 30,000 characters is refused', long.status === 400)
  const full = await post({ action: 'essay_save', essayId: ESSAY, body: 'word '.repeat(6000).trim(), baseVersionId: version.id })
  check('essay_save: an essay of 30,000 characters fits through the front door', full.status === 200, String(full.status))
  const unsharedSave = await post({ action: 'essay_save', essayId: UNSHARED_ESSAY, body: 'Hello', baseVersionId: null })
  const lilySave = await post({ action: 'essay_save', essayId: LILY_ESSAY, body: 'Hello', baseVersionId: LILY_V }, signedIn)
  check('essay_save: an unshared essay or another student’s is not found, and nothing is written', unsharedSave.status === 404 && lilySave.status === 404 && versionsOf(UNSHARED_ESSAY).length === 0 && versionsOf(LILY_ESSAY).length === 1)
  const aimed = await post({ action: 'essay_save', essayId: ESSAY, body: 'Hello', baseVersionId: version.id, studentId: LILY, firmId: OTHER_FIRM })
  check('essay_save: a body that names a student or a firm is refused', aimed.status === 400)
  const fakeSource = await post({ action: 'essay_save', essayId: ESSAY, body: 'Hello', baseVersionId: version.id, source: 'counselor' })
  check('essay_save: a body that names its source is refused', fakeSource.status === 400)

  // The daily cap, counted from the table.
  age(ESSAY, 3600)
  const current = String(docOf(ESSAY).current_version_id)
  for (let i = 0; i < ESSAY_SAVES_PER_DAY; i++) db.table('essay_versions').push({ id: U(10_000 + i), firm_id: FIRM, student_id: KEVIN, document_id: UNSHARED_ESSAY, body: '', word_count: 0, source: 'student', author_user: null, author_student_id: KEVIN, created_at: new Date(Date.now() - 3_600_000).toISOString() })
  const capped = await post({ action: 'essay_save', essayId: ESSAY, body: 'One more.', baseVersionId: current })
  check(`essay_save: ${ESSAY_SAVES_PER_DAY} a day, then refused`, capped.status === 429, String(capped.status))
  db.tables.set('essay_versions', db.table('essay_versions').filter((v) => !(v.document_id === UNSHARED_ESSAY)))
}

// ── Essays: comments and replies ────────────────────────────────────────────
{
  limiter.forget()
  // On an older version: a comment may be about any version of the essay.
  const current = V1
  const body = V1_BODY
  const at = body.indexOf('harbor')
  const made = await post({ action: 'essay_comment', essayId: ESSAY, versionId: current, start: at, end: at + 6, quote: 'harbor', body: 'STUDENT-COMMENT-TEXT' })
  const row = db.table('essay_comments').find((c) => c.body === 'STUDENT-COMMENT-TEXT')
  check('essay_comment: kind student, by this student, on that stretch', made.status === 200 && row?.kind === 'student' && row?.author_student_id === KEVIN && row?.author_user === null && row?.version_id === current && row?.quote === 'harbor', made.text.slice(0, 200))
  const wrongQuote = await post({ action: 'essay_comment', essayId: ESSAY, versionId: current, start: at, end: at + 6, quote: 'harbin', body: 'x' })
  check('essay_comment: a quote that is not what the version holds there is refused', wrongQuote.status === 409)
  const outside = await post({ action: 'essay_comment', essayId: ESSAY, versionId: current, start: 0, end: body.length + 5, quote: '', body: 'x' })
  check('essay_comment: a stretch outside the text is refused', outside.status === 400)
  const lilyVersion = await post({ action: 'essay_comment', essayId: ESSAY, versionId: LILY_V, start: 0, end: 4, quote: 'LILY', body: 'x' })
  check('essay_comment: a version of another essay is not found', lilyVersion.status === 404)
  const empty = await post({ action: 'essay_comment', essayId: ESSAY, versionId: current, start: at, end: at + 6, quote: 'harbor', body: '   ' })
  check('essay_comment: an empty comment is refused', empty.status === 400)

  const reply = await post({ action: 'essay_reply', essayId: ESSAY, commentId: C_COUNSELOR, body: 'It sounded like gulls.' }, signedIn)
  const replyRow = db.table('essay_comments').find((c) => c.body === 'It sounded like gulls.')
  check('essay_reply: a reply copies the first comment’s place, as kind student', reply.status === 200 && replyRow?.version_id === V1 && replyRow?.start_offset === 4 && replyRow?.end_offset === 10 && replyRow?.quote === 'harbor' && replyRow?.kind === 'student')
  const toAi = await post({ action: 'essay_reply', essayId: ESSAY, commentId: C_AI, body: 'Replying to the AI.' })
  check('essay_reply: an ai comment cannot be replied to: not found', toAi.status === 404 && !db.table('essay_comments').some((c) => c.body === 'Replying to the AI.'))
  const reopened = await post({ action: 'essay_get', essayId: ESSAY })
  const e = reopened.body.data as StudentEssay
  check('essay_get afterwards: still no ai comment, and the student’s own are there', e.comments.every((c) => c.kind !== 'ai') && e.comments.some((c) => c.body === 'STUDENT-COMMENT-TEXT') && !reopened.text.includes(KEVIN_USER))
  check('essays_list afterwards: the counselor comment is older than the student’s last version, so not new', ((await post({ action: 'essays_list' })).body.data as StudentEssaySummary[])[0].newComments === false)
}

// ── Files ───────────────────────────────────────────────────────────────────
{
  limiter.forget()
  const byLink = await post({ action: 'files_list' })
  const byAccount = await post({ action: 'files_list' }, signedIn)
  const list = byLink.body.data as StudentFile[]
  check('files_list: by link and by sign-in, the same list', byLink.status === 200 && JSON.stringify(byLink.body.data) === JSON.stringify(byAccount.body.data))
  const liveRow = list.find((f) => f.id === LIVE_SHARED)
  check('files_list: a shared Google file kept in Drive is listed with its title and address only', Boolean(liveRow) && liveRow!.href === 'https://docs.google.com/document/d/DRIVE-ID-SECRET/edit' && liveRow!.what === 'Google Doc' && !('driveFileId' in liveRow!) && !/drive_file_id|google_doc_owner|uploaded_by_user|"source"/.test(byLink.text), JSON.stringify(liveRow))
  check('files_list: never an unshared Google file, one in an owner-only folder, or an essay that is not shared', !['LIVE-UNSHARED', 'LIVE-CLOSED', 'DRIVE-UNSHARED', 'DRIVE-CLOSED', 'UNSHARED-ESSAY', 'DRIVE-ESSAY', OWNER].some((m) => byLink.text.includes(m)))
  check('files_list: the student’s own upload and the file shared with them, by folder', list.length === 3 && list.some((f) => f.id === OWN_FILE && f.mine && f.folder === 'Transcripts') && list.some((f) => f.id === SHARED_FILE && !f.mine && f.opensInPage), JSON.stringify(list))
  check('files_list: never unshared, owner-only (shared or their own), still uploading, or another student’s', !['UNSHARED-COUNSELOR-FILE', 'CLOSED-SHARED-FILE', 'CLOSED-OWN-FILE', 'UPLOADING-FILE', 'LILY-FILE', 'OWNER-ONLY-FOLDER'].some((m) => byLink.text.includes(m)))
  check('files_list: no storage path in the answer', !/storage_path|documents\/|\/file\.pdf/.test(byLink.text))
  const events = db.table('document_events').length
  const opened = await post({ action: 'file_open', documentId: SHARED_FILE })
  const answer = opened.body.data as { url: string; download: boolean }
  check('file_open: a shared file opens with a signed link', opened.status === 200 && /sign\//.test(answer.url) && answer.download === false)
  const event = db.table('document_events').slice(events)
  check('file_open: recorded as the student’s, with no link in it', event.length === 1 && event[0].actor_kind === 'student_link' && event[0].action === 'viewed' && !JSON.stringify(event[0]).includes('sign/'))
  for (const [name, id] of [
    ['an unshared counselor file', UNSHARED_FILE],
    ['a shared file in an owner-only folder', CLOSED_SHARED_FILE],
    ['their own upload in an owner-only folder', CLOSED_OWN_FILE],
    ['a file still uploading', UPLOADING_FILE],
    ['another student’s', LILY_FILE],
    ['an essay', ESSAY],
    ['a Google file kept in Drive (it opens in Google)', LIVE_SHARED],
  ] as const) {
    const byL = await post({ action: 'file_open', documentId: id })
    const byA = await post({ action: 'file_open', documentId: id }, signedIn)
    check(`file_open: ${name} is not found, by link and by sign-in`, byL.status === 404 && byA.status === 404 && !byL.text.includes('sign/'))
  }
  check('printed lines hold no signed link', printed.every((line) => !line.includes('sign/documents')))
}

// ── Messages ────────────────────────────────────────────────────────────────
{
  limiter.forget()
  const listed = await post({ action: 'messages_list' })
  const list = listed.body.data as StudentThreadMessage[]
  check('messages_list: this student’s thread, the counselor by name', listed.status === 200 && list.length === 1 && list[0].from === 'counselor' && list[0].authorName === 'Dana Whitlock' && !listed.text.includes('LILY-MESSAGE') && !listed.text.includes(COUNSELOR))
  const home = await get()
  check('the page carries counts: one unread message, one requested file, no essay with new comments', home.status === 200 && home.body.home?.unreadMessages === 1 && home.body.home?.filesRequested === 1 && home.body.home?.essaysWithNewComments === 0, JSON.stringify(home.body.home))
  const read = await post({ action: 'messages_read' })
  check('messages_read: the counselor’s messages to this student are marked read, no one else’s', read.status === 200 && (read.body.data as { marked: number }).marked === 1 && db.table('student_messages').find((m) => m.id === U(91))!.read_by_student_at === null)
  check('…and the count goes to 0', (await get()).body.home?.unreadMessages === 0)

  const before = db.table('activity').length
  const sent = await post({ action: 'message_send', body: 'STUDENT-MESSAGE-TEXT <b>not html</b>' }, signedIn)
  const row = db.table('student_messages').find((m) => String(m.body).startsWith('STUDENT-MESSAGE-TEXT'))
  check('message_send: author student, this student, kept as typed', sent.status === 200 && row?.author_kind === 'student' && row?.author_user === null && row?.student_id === KEVIN && row?.firm_id === FIRM && row?.body === 'STUDENT-MESSAGE-TEXT <b>not html</b>')
  const lines = db.table('activity').slice(before)
  check('message_send: one activity line, with no words of the message', lines.length === 1 && lines[0].text === 'Kevin sent a message')
  check('message_send: nothing went to the outbox', (db.tables.get('outbox') ?? []).length === 0)
  check('message_send: empty is refused', (await post({ action: 'message_send', body: '  ' })).status === 400)
  check('message_send: over 4,000 characters is refused', (await post({ action: 'message_send', body: 'x'.repeat(4001) })).status === 400)
  check('message_send: a body that names a student is refused', (await post({ action: 'message_send', body: 'Hi', studentId: LILY })).status === 400)
  for (let i = 1; i < MESSAGES_PER_HOUR; i++) db.table('student_messages').push({ id: U(20_000 + i), firm_id: FIRM, student_id: KEVIN, author_kind: 'student', author_user: null, body: 'earlier', created_at: new Date(Date.now() - 60_000).toISOString(), read_by_student_at: null, read_by_firm_at: null })
  const capped = await post({ action: 'message_send', body: 'One more.' })
  check(`message_send: ${MESSAGES_PER_HOUR} an hour, then refused`, capped.status === 429)
}

// ── Who may ask ─────────────────────────────────────────────────────────────
{
  limiter.forget()
  const revoked = await post({ action: 'essays_list' }, newLink(KEVIN, { revoked_at: now }))
  const expired = await post({ action: 'essays_list' }, newLink(KEVIN, { expires_at: new Date(Date.now() - 60_000).toISOString() }))
  check('a revoked link and an expired link are refused, and see no essay', revoked.status === 404 && expired.status === 404 && !revoked.text.includes('Personal statement') && !expired.text.includes('Personal statement'))
  const off = await post({ action: 'messages_list' }, { authorization: 'Bearer june-token' })
  check('a turned-off sign-in is refused', off.status === 403 && off.body.code === 'signin_off')
  const counselor = await post({ action: 'essays_list' }, { authorization: 'Bearer counselor-token' })
  check('a counselor’s sign-in is not a student’s', counselor.status === 403 && counselor.body.code === 'not_a_student')
  const nobody = await post({ action: 'files_list' }, {})
  check('no link and no sign-in: refused', nobody.status === 404)
  const lily = await post({ action: 'essay_get', essayId: ESSAY }, newLink(LILY))
  check('Lily’s link cannot open Kevin’s essay', lily.status === 404 && !lily.text.includes('harbor'))
  const lilyFiles = (await post({ action: 'files_list' }, newLink(LILY))).body.data as StudentFile[]
  check('Lily’s link lists only Lily’s shared file', lilyFiles.length === 1 && lilyFiles[0].id === LILY_FILE)
  const unknownAction = await post({ action: 'essay_delete', essayId: ESSAY })
  check('an action that does not exist is refused', unknownAction.status === 400)
  const big = await post({ action: 'messages_list', pad: 'x'.repeat(9000) })
  check('every body but an essay’s is still held to 8,000 bytes', big.status === 413)
}

// ── The essay thread: essay_seen, views and plain messages (brief D) ────────
{
  limiter.forget()
  const views = () => db.table('essay_views').filter((v) => v.document_id === ESSAY && v.viewer_kind === 'student')
  const first = await post({ action: 'essay_seen', essayId: ESSAY, versionId: V1 })
  const row = views()[0]
  check('essay_seen: writes the student’s own view of a shared essay', first.status === 200 && views().length === 1 && row?.viewer_student_id === KEVIN && row?.viewer_user === null && row?.last_seen_version_id === V1 && row?.firm_id === FIRM, first.text)
  const again = await post({ action: 'essay_seen', essayId: ESSAY, versionId: V1 }, signedIn)
  check('essay_seen: …once per student and essay, by link or sign-in', again.status === 200 && views().length === 1)
  for (const [name, id] of [
    ['unshared', UNSHARED_ESSAY],
    ['owner-only folder', CLOSED_ESSAY],
    ['another student’s', LILY_ESSAY],
  ] as const) {
    const tried = await post({ action: 'essay_seen', essayId: id, versionId: null })
    check(`essay_seen: an ${name} essay is the same 404 and writes nothing`, tried.status === 404 && !db.table('essay_views').some((v) => v.document_id === id))
  }
  const wrong = await post({ action: 'essay_seen', essayId: ESSAY, versionId: LILY_V })
  check('essay_seen: a version of another essay is refused', wrong.status === 404 && views()[0]?.last_seen_version_id === V1)
  const big = await post({ action: 'essay_seen', essayId: ESSAY, versionId: V1, pad: 'x' })
  check('essay_seen: an unknown key is refused', big.status === 400)

  db.table('essay_views').push(
    { id: U(95), firm_id: FIRM, student_id: KEVIN, document_id: ESSAY, viewer_kind: 'counselor', viewer_user: COUNSELOR, viewer_student_id: null, last_seen_version_id: V1, last_seen_at: '2026-12-04T10:00:00.000Z' },
    { id: U(96), firm_id: FIRM, student_id: LILY, document_id: LILY_ESSAY, viewer_kind: 'counselor', viewer_user: OWNER, viewer_student_id: null, last_seen_version_id: LILY_V, last_seen_at: '2026-12-04T10:00:00.000Z' },
  )
  const opened = await post({ action: 'essay_get', essayId: ESSAY })
  const e = opened.body.data as StudentEssay
  check('essay_get: counselors’ views only, by name key, never a member’s id', e.views.length === 1 && e.views[0].viewerKind === 'counselor' && e.people[e.views[0].viewerUser!] === 'Dana Whitlock' && !opened.text.includes(COUNSELOR), JSON.stringify(e.views))

  const message = await post({ action: 'essay_comment', essayId: ESSAY, versionId: V1, start: 0, end: 0, quote: '', body: 'Can we talk about the ending?' })
  const made = message.body.data as { kind?: string; startOffset?: number; quote?: string }
  check('essay_comment: 0..0 with no quote is a plain message on the thread', message.status === 200 && made.kind === 'student' && made.startOffset === 0 && made.quote === '', message.text)
  const noWords = await post({ action: 'essay_comment', essayId: ESSAY, versionId: V1, start: 3, end: 3, quote: '', body: 'Here?' })
  check('essay_comment: an empty stretch anywhere else is still refused', noWords.status === 400)

  // Many long versions: the answer stays small.
  const LONG = U(44)
  essay(LONG, KEVIN, 'Long essay')
  for (let i = 0; i < 40; i++) db.table('essay_versions').push({ id: U(1000 + i), firm_id: FIRM, student_id: KEVIN, document_id: LONG, body: `${i} ${'w'.repeat(19_990)}`, word_count: 2, source: 'counselor', author_user: OWNER, author_student_id: null, created_at: new Date(Date.parse('2026-11-01T00:00:00Z') + i * 60_000).toISOString() })
  docOf(LONG).current_version_id = U(1039)
  const long = await post({ action: 'essay_get', essayId: LONG })
  const l = long.body.data as StudentEssay
  const chars = l.versions.reduce((n, v) => n + v.body.length, 0)
  check('essay_get: at most 300,000 characters of versions, newest kept, the rest counted', long.status === 200 && chars <= 300_000 && l.versions.at(-1)?.id === U(1039) && l.versions.length + l.olderVersions === 40, `${l.versions.length} versions, ${chars} chars, ${l.olderVersions} older`)
}

// ── The page and the logs ───────────────────────────────────────────────────
{
  limiter.forget()
  const byLink = await get()
  const byAccount = await get(signedIn)
  check('the page is still the same for link and sign-in, byte for byte', byLink.status === 200 && byLink.text === byAccount.text)
  check('the page lists no stored file', !/storage_path|signedUrl|signed_url|download/i.test(byLink.text))
  const typed = ['STUDENT-TYPED-WORDS', 'STUDENT-COMMENT-TEXT', 'STUDENT-MESSAGE-TEXT', 'It sounded like gulls']
  check('nothing a student typed is in a log line', printed.every((line) => !typed.some((t) => line.includes(t))), printed.find((line) => typed.some((t) => line.includes(t))))
  const source = ['api/student.ts', 'server/student/essays.ts', 'server/student/files.ts', 'server/student/messages.ts', 'server/student/home.ts', 'server/student/scope.ts', 'server/student/workspace.ts', 'server/essays/plan.ts', 'server/essays/stories.ts', 'server/essays/links.ts'].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n')
  check('the student actions import no model, transport or dispatcher', !/from '\.\.?\/(\.\.\/)?(server\/)?(claude|anthropicClient|transport|dispatch|agent)/.test(source) && !source.includes('queue_message'))
  check('no student action reads a kind ai comment: every comment query names the kinds', (source.match(/from\('essay_comments'\)\.select\(/g) ?? []).length === 0 || /in\('kind', \[\.\.\.SHOWN_KINDS\]\)/.test(source))
}

// ── The plan page and stories, through the route ─────────────────────────────
{
  const para = (id: string, text: string) => ({ type: 'paragraph', id, style: 'normal', align: 'left', lineSpacing: 1.5, spaceAfter: false, indentFirstLine: 0, indentStart: 0, runs: [{ text }] })
  const empty = await post({ action: 'plan_get', essayId: ESSAY })
  check('plan_get: a shared essay with no plan yet answers an empty page', empty.status === 200 && Array.isArray((empty.body.data as { page?: { blocks?: unknown[] } })?.page?.blocks), empty.text)
  const saved = await post({ action: 'plan_save', essayId: ESSAY, page: { blocks: [para('a1', 'STUDENT-PLAN-WORDS: what the radio taught me.')] } })
  const again = await post({ action: 'plan_get', essayId: ESSAY })
  check('plan_save: the page is stored and read back, saved by the student', saved.status === 200 && again.text.includes('STUDENT-PLAN-WORDS') && (again.body.data as { savedByKind?: string })?.savedByKind === 'student')
  const soon = await post({ action: 'plan_save', essayId: ESSAY, page: { blocks: [para('a1', 'Again at once.')] } })
  check('plan_save: a second save a moment later is told to wait', soon.status === 429, soon.text)
  {
    const { pageForStudent, STUDENT_NOTE_CAPTION } = await import('../server/student/workspace.js')
    const shown = pageForStudent({ blocks: [{ ...para('n1', 'Could draw on the stall.'), noteSource: 'From the story “HIDDEN-STORY-TITLE”' }] } as never, new Set())
    check('a note on the plan page reaches the student without where it came from', !JSON.stringify(shown).includes('HIDDEN-STORY-TITLE') && JSON.stringify(shown).includes(STUDENT_NOTE_CAPTION))
  }
  const notMine = await post({ action: 'plan_get', essayId: U(999) })
  check('plan_get: an essay that is not the student’s shared essay is not found', notMine.status === 404, notMine.text)
  const made = await post({ action: 'story_add', title: 'The gulls', body: 'STUDENT-STORY-WORDS at the pier.' })
  const story = made.body.data as { id?: string; mine?: boolean } | undefined
  const list = await post({ action: 'stories_list' })
  check('story_add: the student’s story is theirs and on their list', made.status === 200 && story?.mine === true && list.text.includes('STUDENT-STORY-WORDS'))
  const edited = await post({ action: 'story_edit', storyId: story?.id, title: 'The gulls at the pier' })
  check('story_edit: the student changes their own story', edited.status === 200 && edited.text.includes('The gulls at the pier'))
  const unknown = await post({ action: 'story_edit', storyId: U(998), title: 'Not mine' })
  check('story_edit: a story that is not on the student’s list is not found', unknown.status === 404, unknown.text)
  const links = await post({ action: 'links', kind: 'essay', id: ESSAY })
  const others = await post({ action: 'links', kind: 'essay', id: U(999) })
  check('links: answered for a shared essay, not found for any other', links.status === 200 && Array.isArray(links.body.data) && others.status === 404, `${links.status} ${others.status}`)
  check('a plan page and a story are not in a log line', printed.every((line) => !line.includes('STUDENT-PLAN-WORDS') && !line.includes('STUDENT-STORY-WORDS')))
  const large = await post({ action: 'message_send', body: 'x'.repeat(9000) })
  check('a body that is not a page of writing is still held to the small cap', large.status === 413, String(large.status))
}

console.log(failed === 0 ? `\nAll ${count} student platform checks passed.` : `\n${failed} of ${count} student platform checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
