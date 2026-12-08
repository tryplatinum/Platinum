// Offline checks for brief D (feat/essays-integration): essays read as their
// folder allows, essay views, the essay thread (events merged in time order,
// edits collapsed, seen lines for both sides, nothing AI or private for the
// student), the student's essay_seen action, the assistant's student-thread
// tools, and the student-message counts on Today, the Inbox and Students.
// The database's own rules run in PGlite (the whole migration chain). No keys,
// no network, no model.
//
//   node --import tsx scripts/test-essays-integration.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { EssayComment, EssayVersion } from '../shared/essays'
import { EDIT_GAP_MS, editLine, essayThread, type EssayView } from '../src/components/essays/thread'
import { briefing } from '../src/lib/briefing'
import { inTab, INBOX_TABS } from '../src/lib/inbox'
import { ProposalStale, applyProposal, type ProposalActions } from '../src/lib/proposals'
import { essayList } from '../src/lib/studentApp'
import { memberName } from '../src/components/essays/history'
import { essayFiles } from '../src/lib/exportData'
import { activityWords, newFromStudents, studentActivity, type ThreadEvent } from '../src/lib/studentActivity'
import type { AgentProposal, AppData } from '../src/types'
import { asService, asUser, chain, refusal } from './pgliteChain'
import { postReply, type ReplyDb, type ReplyRow } from '../src/lib/inAppReply'

let failed = 0
let count = 0
export function check(name: string, ok: boolean, detail?: unknown): void {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}

// ── The essay thread (src/components/essays/thread.ts) ───────────────────────
{
  const t0 = Date.parse('2026-12-05T20:00:00Z')
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString()
  let n = 0
  const v = (min: number, body: string, who: Partial<EssayVersion> = { source: 'student', authorStudentId: 's1' }): EssayVersion => ({ id: `v${++n}`, studentId: 's1', documentId: 'd1', body, wordCount: body.split(/\s+/).filter(Boolean).length, createdAt: at(min), source: 'student', ...who })
  const c = (min: number, body: string, extra: Partial<EssayComment> = {}): EssayComment => ({ id: `c${++n}`, studentId: 's1', documentId: 'd1', versionId: 'v1', startOffset: 0, endOffset: 0, quote: '', body, kind: 'counselor', authorUser: 'u1', createdAt: at(min), ...extra })
  const counselorEdit = { source: 'counselor' as const, authorUser: 'u1' }
  const versions = [
    v(0, 'One two three'),
    v(10, 'One two three four'),
    v(35, 'One two three four five six'), // 25 minutes after the last: same line
    v(80, 'One two three four five six seven'), // 45 minutes after: a new line
    v(81, 'One two three four five six seven eight', counselorEdit), // another person: a new line
  ]
  const comments = [c(90, 'Read the ending aloud.'), c(91, 'What did it sound like?', { kind: 'student', authorUser: undefined, authorStudentId: 's1', versionId: versions[4].id, startOffset: 0, endOffset: 3, quote: 'One' }), c(92, 'AI-NOTE', { kind: 'ai', startOffset: 4, endOffset: 7, quote: 'two' })]
  const views: EssayView[] = [
    { viewerKind: 'student', lastSeenVersionId: versions[4].id, lastSeenAt: at(95) },
    { viewerKind: 'counselor', viewerUser: 'u1', lastSeenVersionId: versions[4].id, lastSeenAt: at(96) },
    { viewerKind: 'counselor', viewerUser: 'u2', lastSeenVersionId: versions[3].id, lastSeenAt: at(50) },
  ]
  const counselor = essayThread({ versions, comments, views, viewer: 'counselor', me: 'u1' })
  const kinds = counselor.items.map((i) => i.kind).join(',')
  check('thread: edits, comments and openings merge in time order', kinds === 'edit,opened,edit,edit,comment,comment,comment,opened', kinds)
  const edits = counselor.items.filter((i) => i.kind === 'edit')
  check('thread: one person’s edits within 30 minutes of each other are one line', edits[0].kind === 'edit' && edits[0].versions === 3 && edits[0].fromVersionId === undefined && edits[0].toVersionId === versions[2].id && edits[0].added === 6, JSON.stringify(edits[0]))
  check('thread: …a gap of more than 30 minutes starts a new line, and so does another person', edits.length === 3 && edits[1].kind === 'edit' && edits[1].versions === 1 && edits[2].kind === 'edit' && edits[2].author.source === 'counselor' && EDIT_GAP_MS === 1_800_000)
  check('thread: an edit line says who and how many words', edits[1].kind === 'edit' && editLine(edits[1], 'Kevin') === 'Kevin edited · 1 added')
  const between = essayThread({ versions: [versions[0], versions[1]], comments: [c(5, 'Hm.')], views: [], viewer: 'counselor' })
  check('thread: a comment between two edits keeps them apart', between.items.filter((i) => i.kind === 'edit').length === 2)
  check('thread: the counselor sees the AI note, marked as AI', counselor.items.some((i) => i.kind === 'comment' && i.ai))
  check('thread: a comment about words is anchored; one without is a plain message', counselor.items.filter((i) => i.kind === 'comment').map((i) => (i.kind === 'comment' ? i.anchored : null)).join() === 'false,true,true')
  check('thread: the counselor sees the student’s and another counselor’s opening, never their own', counselor.items.filter((i) => i.kind === 'opened').every((i) => i.kind === 'opened' && i.view.viewerUser !== 'u1') && counselor.items.filter((i) => i.kind === 'opened').length === 2)
  check('thread: “Seen by” is whoever opened it after the newest item', counselor.seenBy.length === 1 && counselor.seenBy[0].viewerKind === 'student')

  const student = essayThread({ versions, comments, views, viewer: 'student' })
  check('thread: the student never gets an AI comment, even if one were sent', !student.items.some((i) => i.kind === 'comment' && (i.ai || i.comment.body === 'AI-NOTE')))
  check('thread: the student sees only counselors’ openings', student.items.filter((i) => i.kind === 'opened').every((i) => i.kind === 'opened' && i.view.viewerKind === 'counselor'))
  check('thread: the student sees “Your counselor has seen this” when a counselor opened it after the newest item', student.seenBy.length === 1 && student.seenBy[0].viewerUser === 'u1')
  const unseen = essayThread({ versions, comments: [...comments, c(100, 'Later.')], views, viewer: 'student' })
  check('thread: …and not once something newer came', unseen.seenBy.length === 0)

  const restore = essayThread({ versions: [v(0, 'A b c.'), v(40, 'A b c d.'), v(90, 'A b c.', counselorEdit), v(91, 'Pasted.', { source: 'import', authorUser: 'u1' })], comments: [], views: [], viewer: 'counselor' })
  const how = restore.items.map((i) => (i.kind === 'edit' ? i.how : i.kind)).join()
  check('thread: a restore and an import are lines of their own', how === 'started,edited,restored,imported', how)
  check('thread: “restored an earlier version”', restore.items[2].kind === 'edit' && editLine(restore.items[2], 'Ms. Chen') === 'Ms. Chen restored an earlier version')

  // At 390 px: no fixed width in the thread, and both editors put it in a tab under the text on a phone.
  const threadSource = readFileSync(new URL('../src/components/essays/EssayThread.tsx', import.meta.url), 'utf8')
  const counselorEditor = readFileSync(new URL('../src/screens/counselor/essay/EssayWorkspace.tsx', import.meta.url), 'utf8')
  const studentEditor = readFileSync(new URL('../src/components/student/StudentEssayEditor.tsx', import.meta.url), 'utf8')
  check('thread at 390 px: no fixed pixel width in the thread', !/\b(min-)?w-\[\d+px\]/.test(threadSource))
  // The counselor's page is the essay workspace: the thread is the rail's Chat tab (the rail is 320px, and is not drawn under 768px).
  check('the thread is the Chat tab of the counselor’s rail, and a tab on the student’s page', counselorEditor.includes('<EssayPage') && counselorEditor.includes("{ key: 'chat', label: 'Chat' }") && counselorEditor.includes('<EssayThread') && studentEditor.includes("key: 'thread', label: 'Thread'"))
  check('thread: plain text only, no attachment, no HTML', !/dangerouslySetInnerHTML|innerHTML|type="file"/.test(threadSource))
  // The assistant on an essay (the Assistant tab) never posts to the thread: a proposed chat message only fills the box, and the counselor sends it.
  const assistant = readFileSync(new URL('../src/screens/counselor/essay/EssayAssistant.tsx', import.meta.url), 'utf8')
  check('thread: the assistant never posts to it (a proposed message only fills the chat box for the counselor to send)', !/session\.(note|comment|reply)\(|addComment|essay_comments/.test(assistant) && assistant.includes('onChat(EssayChatPayload.parse(held.payload).body)'))
}

// ── What is new from students: the Inbox's Students tab, Today, the Students list ──
{
  const student = (id: string, firstName: string, archived = false) => ({ id, firstName, lastName: 'Test', archived }) as unknown as AppData['students'][number]
  const data = {
    students: [student('s1', 'Kevin'), student('s2', 'Lily'), student('s3', 'Old', true)],
    documents: [
      { id: 'd1', studentId: 's1', kind: 'essay', name: 'Personal statement' },
      { id: 'd2', studentId: 's2', kind: 'essay', name: 'Why us' },
      { id: 'd3', studentId: 's3', kind: 'essay', name: 'Archived essay' },
    ] as unknown as AppData['documents'],
  }
  const m = (id: string, studentId: string, at: string, extra: object = {}) => ({ id, studentId, authorKind: 'student' as const, body: 'Hi', createdAt: at, ...extra })
  const inApp = [m('m1', 's1', '2026-12-05T10:00:00Z'), m('m2', 's1', '2026-12-05T11:00:00Z'), m('m3', 's2', '2026-12-05T09:00:00Z', { readByFirmAt: '2026-12-05T09:30:00Z' }), m('m4', 's3', '2026-12-05T09:00:00Z')]
  const ev = (documentId: string, studentId: string, at: string, extra: Partial<ThreadEvent> = {}): ThreadEvent => ({ documentId, studentId, what: 'comment', byStudent: true, createdAt: at, ...extra })
  const events = [
    ev('d1', 's1', '2026-12-05T12:00:00Z'),
    ev('d1', 's1', '2026-12-05T12:05:00Z', { what: 'version' }),
    ev('d1', 's1', '2026-12-05T12:06:00Z', { what: 'version' }),
    ev('d2', 's2', '2026-12-05T08:00:00Z'), // before Lily's essay was last opened
    ev('d2', 's2', '2026-12-05T13:00:00Z', { byStudent: false, authorUser: 'me' }), // my own comment
    ev('d2', 's2', '2026-12-05T14:00:00Z', { byStudent: false, authorUser: 'teammate', what: 'version' }),
    ev('d3', 's3', '2026-12-05T12:00:00Z'),
  ]
  const rows = studentActivity({ data, inApp, thread: { events, seen: [{ documentId: 'd2', lastSeenAt: '2026-12-05T09:00:00Z' }] }, me: 'me' })
  const keys = rows.map((r) => r.key).join()
  check('students tab: one row a student for messages and one an essay, never one a message', keys === 'essay:d2,essay:d1,messages:s1', keys)
  const kevin = rows.find((r) => r.key === 'messages:s1')
  check('…the messages row counts the unread ones and opens the conversation', kevin?.kind === 'messages' && kevin.count === 2 && activityWords(kevin) === '2 new messages' && kevin.to === '/app/messages?c=student%3As1')
  const essay = rows.find((r) => r.key === 'essay:d1')
  check('…the essay row says what moved and opens the essay', essay?.kind === 'essay' && activityWords(essay) === '1 new comment and 2 edits' && essay.byStudent && essay.to === '/app/students/s1/essays/d1')
  const lily = rows.find((r) => r.key === 'essay:d2')
  check('…my own comment, and what came before I last opened it, are not news; a teammate’s edit is', lily?.kind === 'essay' && lily.versions === 1 && lily.comments === 0 && !lily.byStudent)
  check('…an archived student shows nothing', !rows.some((r) => r.studentId === 's3'))
  check('Students list: “New from …” only where the student did something', [...newFromStudents(rows)].join() === 's1')
  check('the Inbox has a Students tab, and its rows are not drafts', INBOX_TABS.some((t) => t.key === 'students') && JSON.stringify(inTab({ approvals: [{} as never], toFile: [], toCheck: [], listDrafts: [], replies: [] }, 'students')) === JSON.stringify({ approvals: [], toFile: [], toCheck: [], listDrafts: [], replies: [] }))
  const lines = briefing({ data: { documents: [], colleges: [], students: [] }, today: '2026-12-05', meetingsToday: [], draftsWaiting: 0, unreadStudentMessages: 2, essaysWithActivity: 2, essayChanges: [], attention: 0, followUps: [] })
  check('Today: the unread messages and the essays with new activity, each to the Students tab', lines.map((l) => `${l.text}>${l.to}`).join('|') === '2 unread student messages>/app?tab=students|2 essays with new comments or edits>/app?tab=students', lines.map((l) => l.text).join('|'))
  const today = readFileSync(new URL('../src/screens/counselor/Today.tsx', import.meta.url), 'utf8')
  check('Today passes the unread count into the briefing', today.includes('<Briefing unreadStudentMessages={unreadStudentMessages} />'))
}

// ── The student's essay list: searched, and sorted by last activity ─────────
{
  const e = (name: string, lastActivityAt?: string, target?: string) => ({ name, lastActivityAt, target })
  const list = [e('Why us', '2026-12-01', 'Northfield College'), e('Personal statement', '2026-12-04'), e('Activity list'), e('Community', '2026-12-03', 'Lakeview University')]
  check('essay list: newest activity first, an essay with none last', essayList(list, '', 'activity').map((x) => x.name).join() === 'Personal statement,Community,Why us,Activity list')
  check('…or by name', essayList(list, '', 'name').map((x) => x.name).join() === 'Activity list,Community,Personal statement,Why us')
  check('…searched by name or college, every word, any case', essayList(list, 'LAKEVIEW', 'activity').map((x) => x.name).join() === 'Community' && essayList(list, 'why northfield', 'name').length === 1 && essayList(list, 'nothing', 'name').length === 0)
  const src = readFileSync(new URL('../server/student/essays.ts', import.meta.url), 'utf8')
  check('…the server’s last activity counts the counselor’s and the student’s comments, never an AI note', src.includes(".in('kind', ['counselor', 'student'])") && src.includes('lastActivityAt: later('))
}

// ── Nothing new leaves Platinum (cohesion question 3) ─────────────────────────
{
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const files = ['server/agent/studentThread.ts', 'src/components/inbox/StudentsActivity.tsx', 'src/lib/studentActivity.ts', 'src/services/essayActivity.ts', 'src/components/essays/EssayThread.tsx']
  const leaks = files.filter((f) => /outbox|queue_message|transport|dispatch|sendMessage|callAi|dangerouslySetInnerHTML/.test(read(f)))
  check('the new pieces never reach the outbox, a transport or the model, and render no HTML', leaks.length === 0, leaks)
  check('…the assistant’s reply is a pending card: the tool only inserts a proposal', read('server/agent/studentThread.ts').includes("insertProposal(ctx, { kind: 'student_reply'") && !read('server/agent/studentThread.ts').includes("from('student_messages').insert"))
  check('…and the essay activity read takes who and when, never a body or a quote', !/select\('[^']*\b(body|quote)\b/.test(read('src/services/essays.ts').split('async threadActivity')[1].split('async load')[0]))
}

// ── Names: a member who left, and a list that could not be read ─────────────
{
  check('a member who left is “Former counselor”; an unread list never says so', memberName('u9', { u1: 'Sarah' }) === 'Former counselor' && memberName('u1', { u1: 'Sarah' }) === 'Sarah' && memberName('u9', undefined) === 'A counselor')
  const files = (members: Record<string, string> | undefined) =>
    essayFiles(
      { students: [{ id: 's1', firstName: 'Kevin', lastName: 'Test' }], documents: [{ id: 'd1', name: 'PS' }], firm: { members } } as never,
      { versions: [], comments: [{ id: 'c1', studentId: 's1', documentId: 'd1', versionId: 'v1', kind: 'counselor', authorUser: 'u9', quote: '', body: 'Hi', startOffset: 0, endOffset: 0, createdAt: '2026-12-05' }] as never, messages: [] },
    ).find((f) => f.name === 'essay-comments.csv')!.text
  check('…in Download my data too', files({ u1: 'Sarah' }).includes('Former counselor') && files(undefined).includes('A counselor') && !files(undefined).includes('Former'))
}

// ── A reply drafted by the assistant, approved (src/lib/proposals.ts) ────────
{
  const calls: string[] = []
  const act = new Proxy({}, { get: (_t, name) => (...args: unknown[]) => { calls.push(`${String(name)}:${JSON.stringify(args)}`); return name === 'postInApp' ? Promise.resolve() : 'id' } }) as ProposalActions
  const data = { students: [{ id: 's1', firstName: 'Kevin', archived: false }, { id: 's2', firstName: 'Lily', archived: true }] } as unknown as AppData
  const proposal = (studentId: string, payload: object) => ({ id: 'p1', kind: 'student_reply', studentId, payload, rationale: '', sources: [], status: 'pending', threadId: 't', createdAt: '2026-12-05' }) as unknown as AgentProposal
  const done = applyProposal(proposal('s1', { body: 'See you Thursday.' }), data, act)
  check('approving a reply posts it in Platinum as the counselor, naming its card, and queues nothing', calls.length === 1 && calls[0] === 'postInApp:["s1","See you Thursday.","p1"]' && done.posted instanceof Promise && !done.messageId, calls)
  const stale = (p: AgentProposal) => {
    try {
      applyProposal(p, data, act)
      return false
    } catch (e) {
      return e instanceof ProposalStale
    }
  }
  check('…an archived student’s reply is not posted', stale(proposal('s2', { body: 'Hi.' })) && calls.length === 1)
  check('…nor one that cannot be read', stale(proposal('s1', { body: '' })) && stale(proposal('s1', {})) && calls.length === 1)
}

// ── What the database enforces (migration 20261215000020) ────────────────────
{
  const { db } = await chain()
  const service = (sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query(sql, params))
  const person = async (email: string) => {
    const id = randomUUID()
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
    return id
  }
  const owner = await person('owner@alder.example')
  const counselor = await person('counselor@alder.example')
  const studentUser = await person('kid@family.example')
  const firmId = (await asUser(db, owner, (tx) => tx.query<{ id: string }>(`select public.create_firm('Alder and Vine', 'Owner') as id`))).rows[0].id
  await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Counselor')`, [firmId, counselor])
  const student = (await service(`insert into public.students (firm_id, first_name, last_name, grad_year, school, city) values ($1, 'Kevin', 'Zhang', 2027, 'Lakeside High', 'Seattle') returning id`, [firmId])).rows[0] as { id: string }
  const newEssay = async (typeId: string | null = null, filed = false) =>
    (
      (await service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by, type_id, file_status) values ($1, $2, 'Personal statement', 'essay', 'application', 'counselor', $3, $4) returning id`, [firmId, student.id, typeId, filed ? 'filed' : null])).rows[0] as {
        id: string
      }
    ).id
  const open = await newEssay()
  const closedFolder = (await service(`insert into public.document_types (firm_id, name, sensitivity) values ($1, 'Owner folder', 'restricted') returning id`, [firmId])).rows[0] as { id: string }
  const closed = await newEssay(closedFolder.id, true)
  const add = (who: string, doc: string, expected: string | null, body = 'A text.') => asUser(db, who, (tx) => tx.query<{ v: { id: string } }>(`select public.add_essay_version(null, $1, $2, 2, 'counselor', $3) v`, [doc, body, expected]))

  const ownersVersion = (await add(owner, closed, null)).rows[0].v.id
  const openVersion = (await add(counselor, open, null)).rows[0].v.id
  await asUser(db, owner, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 1, 'A', 'Owner note.', 'counselor', $5)`, [firmId, student.id, closed, ownersVersion, owner]))
  const read = (who: string, table: string, doc: string) => asUser(db, who, (tx) => tx.query(`select id from public.${table} where document_id = $1`, [doc])).then((r) => r.rows.length)

  check('db: a counselor reads no version of an essay only the owner may open', (await read(counselor, 'essay_versions', closed)) === 0)
  check('db: …nor its comments', (await read(counselor, 'essay_comments', closed)) === 0)
  check('db: the owner reads both', (await read(owner, 'essay_versions', closed)) === 1 && (await read(owner, 'essay_comments', closed)) === 1)
  check('db: a counselor still reads an open essay’s versions', (await read(counselor, 'essay_versions', open)) === 1)
  check('db: a counselor cannot save a version of the closed essay', (await refusal(() => add(counselor, closed, ownersVersion)))?.code === '42501')
  const sneak = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 0, '', 'Hi', 'counselor', $5)`, [firmId, student.id, closed, ownersVersion, counselor])))
  check('db: …nor comment on it', sneak !== undefined)

  // An unanchored comment: a chat message on the essay's thread.
  const chat = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 0, '', 'Read the second paragraph aloud.', 'counselor', $5)`, [firmId, student.id, open, openVersion, counselor])))
  check('db: a member writes an unanchored comment (a thread message)', chat === undefined, chat)

  // A firm-only note (an angle saved from the AI tab): a counselor's comment with counselor_only set.
  const kept = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user, counselor_only) values ($1, $2, $3, $4, 0, 0, '', 'Angle to explore: the harbor.', 'counselor', $5, true)`, [firmId, student.id, open, openVersion, counselor])))
  check('db: a member saves a firm-only note on the thread', kept === undefined, kept)
  const flag = await service(`select counselor_only from public.essay_comments where body = 'Read the second paragraph aloud.'`)
  check('db: a comment is not firm-only unless asked', (flag.rows as { counselor_only: boolean }[])[0]?.counselor_only === false)
  const studentsNote = await refusal(() => service(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_student_id, counselor_only) values ($1, $2, $3, $4, 0, 0, '', 'x', 'student', $2, true)`, [firmId, student.id, open, openVersion]))
  check('db: only a counselor’s comment can be firm-only (not a student’s)', studentsNote?.code === '23514', studentsNote)
  const aiNote = await refusal(() => service(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, counselor_only) values ($1, $2, $3, $4, 0, 0, '', 'x', 'ai', true)`, [firmId, student.id, open, openVersion]))
  check('db: …nor an AI comment', aiNote?.code === '23514', aiNote)

  // Approving a "Reply in Platinum" card twice posts once: the first decision save fails, the counselor presses Approve again.
  {
    const thread = (await service(`insert into public.agent_threads (firm_id, counselor_id, student_id) values ($1, $2, $3) returning id`, [firmId, counselor, student.id])).rows[0] as { id: string }
    const card = (await service(`insert into public.agent_proposals (firm_id, student_id, thread_id, kind, payload) values ($1, $2, $3, 'student_reply', $4) returning id`, [firmId, student.id, thread.id, JSON.stringify({ body: 'See you Thursday at four.' })])).rows[0] as { id: string }
    // A Supabase client's one call, over PGlite as the counselor.
    const pg: ReplyDb = {
      from: () => ({
        insert: (row: ReplyRow) => ({
          select: (columns: string) => ({
            single: async () => {
              const keys = Object.keys(row)
              try {
                const r = await asUser(db, counselor, (tx) => tx.query(`insert into public.student_messages (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning ${columns}`, Object.values(row)))
                return { data: r.rows[0] ?? null, error: null }
              } catch (e) {
                return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } }
              }
            },
          }),
        }),
      }),
    }
    const outcomes: string[] = []
    const act = new Proxy({}, {
      get: (_t, name) => (...args: unknown[]) => {
        if (name !== 'postInApp') return 'id'
        const [studentId, body, proposalId] = args as [string, string, string]
        return postReply(pg, { firm_id: firmId, student_id: studentId, author_kind: 'counselor', author_user: counselor, body, proposal_id: proposalId }, 'id').then((p) => void outcomes.push(p.kind))
      },
    }) as ProposalActions
    const appData = { students: [{ id: student.id, firstName: 'Kevin', archived: false }] } as unknown as AppData
    const pending = { id: card.id, kind: 'student_reply', studentId: student.id, payload: { body: 'See you Thursday at four.' }, rationale: '', sources: [], status: 'pending', threadId: thread.id, createdAt: '2026-12-05' } as unknown as AgentProposal
    // The store's order (approveAgentProposal): post, then save the decision. The first save fails, so the card stays pending.
    let saves = 0
    const decide = async () => {
      saves++
      if (saves === 1) throw new Error('The decision did not save.')
    }
    const approve = async () => {
      const { posted } = applyProposal(pending, appData, act)
      if (posted) await posted
      await decide()
    }
    const first = await refusal(approve)
    const second = await refusal(approve)
    const posts = (await service(`select id from public.student_messages where proposal_id = $1`, [card.id])).rows.length
    const bodies = (await service(`select id from public.student_messages where body = 'See you Thursday at four.'`)).rows.length
    check('approve twice (decision save failing the first time): the first press fails, the second succeeds', first !== undefined && second === undefined, { first, second })
    check('…and the reply is posted exactly once', posts === 1 && bodies === 1, { posts, bodies })
    check('…the second press is taken as already sent, not as an error', JSON.stringify(outcomes) === JSON.stringify(['posted', 'already_sent']), outcomes)
    const third = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.student_messages (firm_id, student_id, author_kind, author_user, body, proposal_id) values ($1, $2, 'counselor', $3, 'Again', $4)`, [firmId, student.id, counselor, card.id])))
    check('db: a second message naming the same card is refused by the unique index', third?.code === '23505', third)
    const plainTwice = [await refusal(() => postReply(pg, { firm_id: firmId, student_id: student.id, author_kind: 'counselor', author_user: counselor, body: 'Typed in Messages.' }, 'id')), await refusal(() => postReply(pg, { firm_id: firmId, student_id: student.id, author_kind: 'counselor', author_user: counselor, body: 'Typed in Messages.' }, 'id'))]
    check('a reply typed in Messages names no card and posts each time', plainTwice.every((r) => r === undefined) && (await service(`select id from public.student_messages where body = 'Typed in Messages.'`)).rows.length === 2)
    const otherKind = (await service(`insert into public.agent_proposals (firm_id, student_id, thread_id, kind, payload) values ($1, $2, $3, 'message', '{}') returning id`, [firmId, student.id, thread.id])).rows[0] as { id: string }
    const wrongCard = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.student_messages (firm_id, student_id, author_kind, author_user, body, proposal_id) values ($1, $2, 'counselor', $3, 'x', $4)`, [firmId, student.id, counselor, otherKind.id])))
    check('db: a message can name only a student_reply card of the same student', wrongCard?.code === '23514', wrongCard)
    const studentNamesCard = await refusal(() => service(`insert into public.student_messages (firm_id, student_id, author_kind, body, proposal_id) values ($1, $2, 'student', 'x', $3)`, [firmId, student.id, randomUUID()]))
    check('db: a student’s message never names a card', studentNamesCard !== undefined)
    const store = readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8')
    const services = readFileSync(new URL('../src/services/inAppMessages.ts', import.meta.url), 'utf8')
    check('the store hands the card id to the post, and the post goes through postReply', /postInApp: \(studentId, body, proposalId\) => [^\n]*\(studentId, body, proposalId\)/.test(store) && /await postReply<Row>\(/.test(services) && /proposal_id: proposalId/.test(services))
  }

  // Views.
  const seen = (who: string, doc: string, version: string | null) => asUser(db, who, (tx) => tx.query(`select public.mark_essay_seen($1, $2) v`, [doc, version]))
  await seen(counselor, open, openVersion)
  await seen(counselor, open, openVersion)
  const mine = (await service(`select viewer_kind, viewer_user, last_seen_version_id from public.essay_views where document_id = $1`, [open])).rows as { viewer_kind: string; viewer_user: string; last_seen_version_id: string }[]
  check('db: mark_essay_seen keeps one row per member and essay', mine.length === 1 && mine[0].viewer_kind === 'counselor' && mine[0].viewer_user === counselor && mine[0].last_seen_version_id === openVersion, mine)
  check('db: a counselor cannot mark an essay only the owner may open', (await refusal(() => seen(counselor, closed, ownersVersion)))?.code === '42501')
  check('db: a student account cannot mark any essay', (await refusal(() => seen(studentUser, open, openVersion)))?.code === '42501')
  const direct = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_user) values ($1, $2, $3, 'counselor', $4)`, [firmId, student.id, open, owner])))
  check('db: a member cannot write a view row directly (not even in another’s name)', direct !== undefined)
  const wrongVersion = await refusal(() => seen(counselor, open, ownersVersion))
  check('db: a view names a version of the same essay', wrongVersion !== undefined)
  const asStudent = await refusal(() => service(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_student_id, last_seen_version_id) values ($1, $2, $3, 'student', $2, $4)`, [firmId, student.id, open, openVersion]))
  check('db: the server writes the student’s view', asStudent === undefined, asStudent)
  const both = await refusal(() => service(`insert into public.essay_views (firm_id, student_id, document_id, viewer_kind, viewer_user, viewer_student_id) values ($1, $2, $3, 'student', $4, $2)`, [firmId, student.id, closed, owner]))
  check('db: a view is a member’s or the student’s, never both', both !== undefined)
  check('db: a counselor reads the views of an open essay', (await read(counselor, 'essay_views', open)) === 2)
  check('db: a student account reads no view', (await read(studentUser, 'essay_views', open)) === 0)

  // A student's save moves only the current version: the essay's row keeps its updated_at (orchestrator item 5).
  const stampOf = async () => ((await service(`select updated_at::text t from public.documents where id = $1`, [open])).rows[0] as { t: string }).t
  const before = await stampOf()
  const studentVersion = (await service(`insert into public.essay_versions (firm_id, student_id, document_id, body, word_count, source, author_student_id) values ($1, $2, $3, 'The student’s text.', 3, 'student', $2) returning id`, [firmId, student.id, open])).rows[0] as { id: string }
  await new Promise((r) => setTimeout(r, 5))
  await service(`update public.documents set current_version_id = $1 where id = $2 and current_version_id = $3`, [studentVersion.id, open, openVersion])
  check('db: a student’s save does not make a counselor’s open page out of date', String(await stampOf()) === String(before))
  const edited = await asUser(db, counselor, (tx) => tx.query(`update public.documents set note = 'Due Friday.' where id = $1`, [open]))
  check('db: …a change to the essay itself still does', edited.affectedRows === 1 && String(await stampOf()) !== String(before), { affected: edited.affectedRows, before, after: await stampOf() })

  await service(`delete from public.students where id = $1`, [student.id])
  const left = (await service(`select count(*) n from public.essay_views where firm_id = $1`, [firmId])).rows[0] as { n: number }
  check('db: deleting a student removes their essays’ views', Number(left.n) === 0)
  await db.close()
}

// A firm-only note never reaches anything sent to a student or a parent.
{
  const { readdirSync, statSync } = await import('node:fs')
  const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((name) => {
    const path = `${dir}/${name}`
    return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  // The only code that reads essay comments: the counselor's essay service, the essay AI's dismiss, the student's server actions,
  // the lists' facts, which are read as the member and answered to the member only, a sent review, which only adds its one
  // card row to the chat and reads none, and the morning summary's facts (server/dailyBrief/read.ts), which select who and
  // when only (never a body) for a per-student count on the member's own Today.
  const readers = [...walk('server'), ...walk('api'), ...walk('shared'), ...walk('src')].filter((f) => !f.endsWith('database.types.ts') && /from\('essay_comments'\)/.test(source(f)))
  check('firm-only notes: only the essay service, the essay facts and the student actions read essay comments (no weekly text, reminder, recap, parent update or assistant draft does)', JSON.stringify(readers.sort()) === JSON.stringify(['server/dailyBrief/read.ts', 'server/essays/facts.ts', 'server/essays/reviews.ts', 'server/student/essays.ts', 'src/services/essays.ts']), readers)
  const studentReads = (source('server/student/essays.ts').match(/from\('essay_comments'\)\.select\([^\n]*/g) ?? []).filter((r) => !/head: true/.test(r))
  check('firm-only notes: every read of comments the student is sent leaves them out', studentReads.length === 3 && studentReads.every((r) => r.includes(".not('counselor_only', 'is', true)")), studentReads)
  {
    const { essayVersionRow } = await import('../shared/essays')
    const row = { id: 'v', firm_id: 'f', student_id: 's', document_id: 'd', body: 'A copy of the doc.', word_count: 5, source: 'google', author_user: null, author_student_id: null, created_at: '2026-12-06T10:00:00Z' }
    check('a dated copy of a Google Doc (source `google`) is a version the browser keeps', essayVersionRow.safeParse(row).success && !essayVersionRow.safeParse({ ...row, source: 'elsewhere' }).success)
    check('the first day’s dot opens a comparison with nothing before it', /\$\{from \?\? 'first'\}\.\.\$\{to\}/.test(source('src/screens/counselor/essay/EssayWorkspace.tsx')))
  }
  check('firm-only notes: the essay AI no longer reads or writes a comment, and the student’s count of new chat items leaves firm-only notes out', !/essay_comments/.test(source('server/essays/ai.ts')) && /select\('id', \{ count: 'exact', head: true \}\)\)\.eq\('document_id', essay\.id\)\.in\('kind', \[\.\.\.SHOWN_KINDS\]\)\.not\('counselor_only', 'is', true\)\.gt\('created_at'/.test(source('server/student/essays.ts')))
  // The essay facts only: `src/lib/facts.js`, which drafting from a transcript reads, is another file and reads no comment.
  check('firm-only notes: the lists’ facts read comments as the member, and only from the members’ route and the assistant’s read tools', /who\.client/.test(source('server/essays/facts.ts')) && !/serviceClient\(\)/.test(source('server/essays/facts.ts')) && [...walk('server'), ...walk('api')].filter((f) => /essays\/facts\.js'/.test(source(f)) || (f.startsWith('server/essays/') && /'\.\/facts\.js'/.test(source(f)))).sort().join() === 'server/agent/essayMode.ts,server/essays/workspaceActions.ts')
  // The assistant's get_essay_chat reads the chat as the counselor, and never a note the firm kept to itself, so none can reach a proposed message.
  check('firm-only notes: the chat the assistant reads leaves them out, and is read with the counselor’s own client', /c\.counselor_only !== true/.test(source('server/essays/facts.ts')) && /essayChatFor\(who\(ctx\)/.test(source('server/agent/essayMode.ts')) && /client: ctx\.user/.test(source('server/agent/essayMode.ts')))
  check('firm-only notes: no assistant tool reads essay comments', walk('server/agent').every((f) => !source(f).includes('essay_comments')))
}

console.log(failed ? `\n${failed} of ${count} essays integration checks FAILED.` : `\nAll ${count} essays integration checks passed.`)
process.exit(failed ? 1 : 0)
