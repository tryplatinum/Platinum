// Offline checks for the essay core: versions and autosave on a fake clock,
// the refusal to save over a newer version, the word diff, where a comment
// sits in a later version, who may resolve a comment, the export's columns,
// and that a file in an owner-only folder is never shared with its student.
// The editor's rules run against the in-memory backend; the database's own
// rules run in PGlite (the whole migration chain). No keys, no network.
//
//   node --import tsx scripts/test-essay-core.ts      (part of npm run test:notes)

import { randomUUID } from 'node:crypto'
import { anchorIn, commentThreads, diffCounts, quoteOf, wordCount, wordDiff } from '../shared/essays'
import { autosaveDueAt, IDLE_MS, MIN_GAP_MS } from '../src/components/essays/autosave'
import { essayDraftKey, readEssayDraft } from '../src/components/essays/essayDraft'
import { historyRows, versionAuthor } from '../src/components/essays/history'
import { EssaySession, mayResolve } from '../src/components/essays/session'
import { ESSAY_COMMENT_HEADERS, ESSAY_VERSION_HEADERS, STUDENT_MESSAGE_HEADERS, essayFiles } from '../src/lib/exportData'
import type { DraftStorage } from '../src/lib/unsaved'
import { memoryEssays } from '../src/services/essayMemory'
import { asService, asUser, chain, refusal } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}

function storage(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, get length() { return map.size }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) }
}

// ── Word counts and the diff ─────────────────────────────────────────────────
{
  check('wordCount counts runs of non-space', wordCount('  One two\n\nthree  ') === 3 && wordCount('') === 0 && wordCount('   ') === 0)
  const same = wordDiff('The robot stopped.', 'The robot stopped.')
  check('wordDiff: the same text is one same part', same.length === 1 && same[0].kind === 'same')
  const added = wordDiff('The robot stopped.', 'The red robot stopped.')
  check('wordDiff: one word added', JSON.stringify(diffCounts(added)) === JSON.stringify({ added: 1, removed: 0 }) && added.some((p) => p.kind === 'added' && p.text.trim() === 'red'))
  const replaced = wordDiff('I was nervous before the match.', 'I was calm before the final.')
  check('wordDiff: two words changed', JSON.stringify(diffCounts(replaced)) === JSON.stringify({ added: 2, removed: 2 }))
  const rebuild = (parts: ReturnType<typeof wordDiff>, drop: 'added' | 'removed') => parts.filter((p) => p.kind !== drop).map((p) => p.text).join('')
  const a = 'First paragraph here.\n\nSecond one, longer than the first.'
  const b = 'First paragraph, rewritten here.\n\nSecond one, longer than before.\n\nA third.'
  const parts = wordDiff(a, b)
  check('wordDiff: same + added parts give the new text back, paragraphs kept', rebuild(parts, 'removed') === b, rebuild(parts, 'removed'))
  check('wordDiff: from empty, every word is added', JSON.stringify(diffCounts(wordDiff('', 'Three new words'))) === JSON.stringify({ added: 3, removed: 0 }))
  check('wordDiff: to empty, every word is removed', JSON.stringify(diffCounts(wordDiff('Three old words', ''))) === JSON.stringify({ added: 0, removed: 3 }))
  check('wordDiff: white space alone is not a change', diffCounts(wordDiff('a  b c', 'a b\nc')).added === 0)
  const long = Array.from({ length: 3000 }, (_, i) => `w${i}`).join(' ')
  const started = Date.now()
  const big = diffCounts(wordDiff(long, long.replace('w1500', 'changed')))
  check('wordDiff: a long essay with one change is quick and exact', big.added === 1 && big.removed === 1 && Date.now() - started < 2000)
}

// ── Where a comment sits ─────────────────────────────────────────────────────
{
  const v1 = 'The robot stopped moving eleven seconds into the match.'
  const start = v1.indexOf('eleven seconds')
  const c = { startOffset: start, endOffset: start + 'eleven seconds'.length, quote: quoteOf(v1, start, start + 14) }
  check('anchor: on its own version it is where it was', JSON.stringify(anchorIn(v1, c)) === JSON.stringify({ start, end: start + 14 }))
  const v2 = 'In the final, the robot stopped moving eleven seconds into the match.'
  const moved = anchorIn(v2, c)
  check('anchor: text added before it moves it with the words', moved !== 'changed' && v2.slice(moved.start, moved.end) === 'eleven seconds')
  check('anchor: words gone are "changed"', anchorIn('The robot stopped right away.', c) === 'changed')
  const twice = 'eleven seconds, then eleven seconds again. The robot stopped moving eleven seconds into the match.'
  const near = anchorIn(twice, c)
  const places = [0, 21, twice.lastIndexOf('eleven seconds')]
  const nearest = places.reduce((a, b) => (Math.abs(b - start) < Math.abs(a - start) ? b : a))
  check('anchor: of several places, the nearest to where it was', near !== 'changed' && near.start === nearest && twice.slice(nearest, nearest + 14) === 'eleven seconds')
  check('quoteOf keeps at most 200 characters', quoteOf('x'.repeat(500), 0, 500).length === 200)
  const longComment = { startOffset: 0, endOffset: 300, quote: 'y'.repeat(200) }
  const anchoredLong = anchorIn('y'.repeat(400), longComment)
  check('anchor: a stretch longer than its quote keeps its length', anchoredLong !== 'changed' && anchoredLong.end - anchoredLong.start === 300)
  const threads = commentThreads([
    { versionId: 'v', startOffset: 1, endOffset: 4, quote: 'abc', createdAt: '2026-12-05T10:00:00Z', id: 'root' },
    { versionId: 'v', startOffset: 1, endOffset: 4, quote: 'abc', createdAt: '2026-12-05T10:05:00Z', id: 'reply' },
    { versionId: 'v', startOffset: 6, endOffset: 9, quote: 'def', createdAt: '2026-12-05T10:01:00Z', id: 'other' },
  ])
  check('threads: a reply joins the comment with the same stretch', threads.length === 2 && threads[0].map((x) => x.id).join() === 'root,reply')
}

// ── Autosave timing ──────────────────────────────────────────────────────────
{
  check('nothing typed: nothing due', autosaveDueAt({}) === undefined)
  check('after typing stops: 3 s later', autosaveDueAt({ dirtySince: 0, lastEditAt: 5000 }) === 5000 + IDLE_MS)
  check('typing without a pause: a minute after the first change', autosaveDueAt({ dirtySince: 0, lastEditAt: 59_000 }) === MIN_GAP_MS)
  check('never sooner than a minute after the last save', autosaveDueAt({ dirtySince: 70_000, lastEditAt: 71_000, lastSavedAt: 65_000 }) === 65_000 + MIN_GAP_MS)
}

// ── The editor's session on a fake clock ────────────────────────────────────
const firm = 'firm-1'
const me = { firmId: firm, userId: 'counselor-1' }
let t = 1_000_000
const clock = () => t
let ids = 0
const newId = () => `id-${++ids}`
{
  const backend = memoryEssays({ ownerIds: ['owner-1'], now: () => new Date(t) })
  const store = storage()
  const key = essayDraftKey(`${firm}.${me.userId}`, 'essay-1')
  const s = new EssaySession({ backend, writer: me, studentId: 'stu-1', documentId: 'essay-1', now: clock, newId, draftKey: key, storage: store })
  await s.load()
  check('a new essay opens with no version and nothing to save', s.snapshot.load === 'ready' && s.snapshot.versions.length === 0 && s.snapshot.save === 'saved')

  s.edit('The robot')
  t += 1000
  s.edit('The robot stopped')
  check('typed text is kept on the device', readEssayDraft(key, t, store)?.text === 'The robot stopped')
  t += 2000
  await s.tick()
  check('…not saved before 3 s without typing', backend.versions.length === 0 && s.snapshot.save === 'unsaved')
  t += 1000
  await s.tick()
  check('…saved 3 s after typing stopped', backend.versions.length === 1 && s.snapshot.save === 'saved' && backend.versions[0].wordCount === 3)
  check('…and the device copy is cleared', readEssayDraft(key, t, store) === undefined)

  // Typing in bursts with pauses: at most one version a minute.
  for (let i = 0; i < 10; i++) {
    s.edit(`${s.snapshot.text} more`)
    t += 4000
    await s.tick()
  }
  check('bursts with pauses inside a minute make no second version', backend.versions.length === 1, backend.versions.length)
  t += MIN_GAP_MS
  await s.tick()
  check('…and one a minute after the last save', backend.versions.length === 2)

  s.edit(`${s.snapshot.text} left`)
  await s.leave()
  check('leaving saves at once, whatever the clock says', backend.versions.length === 3 && s.snapshot.save === 'saved')

  // Someone else saves; this page's next save is refused.
  const other = new EssaySession({ backend, writer: { firmId: firm, userId: 'counselor-2' }, studentId: 'stu-1', documentId: 'essay-1', now: clock, newId })
  await other.load()
  other.edit('Their version of the essay.')
  await other.save()
  s.edit('My version of the essay.')
  const refused = await s.save()
  check('a save over a version someone saved since is refused', refused?.kind === 'conflict' && backend.versions.length === 4)
  check('…the page says so and keeps the typed text', s.snapshot.save === 'conflict' && s.snapshot.text === 'My version of the essay.' && s.snapshot.conflict?.theirs?.body === 'Their version of the essay.')
  t += 10 * MIN_GAP_MS
  await s.tick()
  check('…and does not save by itself while it is so', backend.versions.length === 4)
  const kept = await s.keepMine()
  check('"Keep mine as a new version" saves after theirs', kept?.kind === 'saved' && backend.versions.length === 5 && backend.current.get('essay-1') === kept.version.id && s.snapshot.save === 'saved')

  // The Chat tab's poll: what someone else said arrives, and the typed text is not touched.
  {
    t += 1000
    const before = s.snapshot.comments.length
    const typed = s.snapshot.text
    const state = s.snapshot.save
    await other.load()
    const said = await other.note('A note from a colleague.')
    await s.poll()
    check('poll: a colleague’s new chat item arrives', typeof said === 'object' && s.snapshot.comments.length === before + 1 && s.snapshot.comments.at(-1)?.body === 'A note from a colleague.')
    check('poll: the typed text and its save state are left alone', s.snapshot.text === typed && s.snapshot.save === state)
    await s.poll()
    check('poll: asking again adds nothing twice', s.snapshot.comments.length === before + 1)
    const hook = (await import('node:fs')).readFileSync(new URL('../src/components/essays/workspace/useChatPolling.ts', import.meta.url), 'utf8')
    check('the Chat tab asks every 5 seconds for a counselor and 10 for a student, only while it is open and the page is visible', /counselor: 5000, student: 10_000/.test(hook) && /if \(!open\) return/.test(hook) && /document\.visibilityState !== 'visible'\) return/.test(hook))
  }

  // Restore makes a new version; nothing is removed.
  const first = backend.versions[0]
  const restored = await s.restore(first.id)
  check('restore saves the old text as a new version', restored?.kind === 'saved' && backend.versions.length === 6 && s.snapshot.text === first.body && backend.versions[0].body === first.body)

  // Import.
  const imported = await s.importText('Pasted from a document.')
  check('import makes a version marked Imported', imported?.kind === 'saved' && imported.version.source === 'import')
  const rows = historyRows(backend.versions, { 'counselor-1': 'Dana Whitlock' }, 'Kevin')
  check('history: newest first, numbered, with who', rows[0].n === 7 && rows[0].who === 'Imported' && rows.at(-1)?.who === 'Dana Whitlock')
  check('history: a student version names the student', versionAuthor({ source: 'student' }, {}, 'Kevin') === 'Kevin (student)')
  check('history: +/- words against the one before', rows[0].added === 4 && rows[0].removed === wordCount(first.body))

  // A device copy typed over an older version opens as a conflict, not over the newer one.
  const stale = storage()
  stale.setItem(key, JSON.stringify({ text: 'Typed offline.', baseVersionId: first.id, savedAt: t }))
  const reopened = new EssaySession({ backend, writer: me, studentId: 'stu-1', documentId: 'essay-1', now: clock, newId, draftKey: key, storage: stale })
  await reopened.load()
  check('text kept on the device over an older version opens as "someone saved a newer version"', reopened.snapshot.save === 'conflict' && reopened.snapshot.text === 'Typed offline.')

  // Comments.
  const text = s.snapshot.text
  const c = await s.comment(0, 6, 'Why start here?')
  check('a comment keeps its stretch and quote', typeof c === 'object' && c.quote === text.slice(0, 6) && c.versionId === s.snapshot.base?.id)
  s.edit(`An opening line. ${text}`)
  const onDirty = await s.comment(0, 2, 'And this?')
  check('a comment on unsaved text saves the text first', typeof onDirty === 'object' && s.snapshot.save === 'saved' && onDirty.versionId === s.snapshot.base?.id)
  const thread = s.threads().find((x) => typeof c === 'object' && x.root.id === c.id)
  check('…the earlier comment moves with its words in the new version', thread !== undefined && thread.anchor !== 'changed' && thread.anchor.start === 'An opening line. '.length)
  if (typeof c === 'object') {
    await s.reply(c, 'Because it is the moment.')
    check('a reply joins its thread', s.threads().find((x) => x.root.id === c.id)?.replies.length === 1)
    const byOther = await other.resolve(c.id, true)
    check('a counselor cannot resolve another member’s comment', !byOther)
    const owner = new EssaySession({ backend, writer: { firmId: firm, userId: 'owner-1' }, studentId: 'stu-1', documentId: 'essay-1', now: clock, newId })
    check('…an owner can', await owner.resolve(c.id, true))
    check('…and the author can reopen it', (await s.resolve(c.id, false)) && !backend.comments.find((x) => x.id === c.id)?.resolvedAt)
  }
  check('mayResolve: author, owner, or no member author', mayResolve({ authorUser: 'a' }, { userId: 'a', owner: false }) && mayResolve({ authorUser: 'a' }, { userId: 'b', owner: true }) && !mayResolve({ authorUser: 'a' }, { userId: 'b', owner: false }) && mayResolve({}, { userId: 'b', owner: false }))

  // Too long.
  s.edit('x '.repeat(15_001))
  check('text over 30,000 characters is not saved, and says so', s.snapshot.save === 'too_long')
}

// ── The export ───────────────────────────────────────────────────────────────
{
  const students = [{ id: 's1', firstName: 'Kevin', lastName: 'Zhang' }] as never
  const files = essayFiles(
    { students, documents: [{ id: 'd1', name: 'Personal statement' }] as never, firm: { members: { u1: 'Dana Whitlock' } } as never },
    {
      versions: [{ id: 'v1', studentId: 's1', documentId: 'd1', body: '=SUM(A1)', wordCount: 1, source: 'counselor', authorUser: 'u1', createdAt: '2026-12-05T10:00:00Z' }],
      comments: [{ id: 'c1', studentId: 's1', documentId: 'd1', versionId: 'v1', startOffset: 0, endOffset: 3, quote: '=SU', body: 'A question.', kind: 'student', authorStudentId: 's1', createdAt: '2026-12-05T10:01:00Z' }],
      messages: [{ id: 'm1', studentId: 's1', authorKind: 'student', body: 'Sent it.', createdAt: '2026-12-05T10:02:00Z' }, { id: 'm2', studentId: 'other', authorKind: 'student', body: 'Not this firm’s student.', createdAt: '2026-12-05T10:03:00Z' }],
    },
  )
  const header = (name: string) => files.find((f) => f.name === name)?.text.replace('﻿', '').split('\r\n')[0]
  check('export: essay-versions.csv columns', header('essay-versions.csv') === ESSAY_VERSION_HEADERS.join(','), header('essay-versions.csv'))
  check('export: essay-comments.csv columns', header('essay-comments.csv') === ESSAY_COMMENT_HEADERS.join(','))
  check('export: student-messages.csv columns', header('student-messages.csv') === STUDENT_MESSAGE_HEADERS.join(','))
  const all = files.map((f) => f.text).join('\n')
  check('export: names, not ids; a formula is written as text', all.includes('Kevin Zhang') && all.includes('Dana Whitlock') && all.includes('Personal statement') && !all.includes(',v1,') && all.includes('"\t=SUM(A1)"'))
  check('export: a message of a student not in the download is left out', !all.includes('Not this firm'))
}

// ── What the database enforces ───────────────────────────────────────────────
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
  const firmId = (await asUser(db, owner, (tx) => tx.query<{ id: string }>(`select public.create_firm('Alder and Vine', 'Owner') as id`))).rows[0].id
  await service(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Counselor')`, [firmId, counselor])
  const student = (await service(`insert into public.students (firm_id, first_name, last_name, grad_year, school, city) values ($1, 'Kevin', 'Zhang', 2027, 'Lakeside High', 'Seattle') returning id`, [firmId])).rows[0] as { id: string }
  const essay = (await service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by) values ($1, $2, 'Personal statement', 'essay', 'application', 'counselor') returning id`, [firmId, student.id])).rows[0] as { id: string }
  const add = (who: string, expected: string | null, body = 'A text.') => asUser(db, who, (tx) => tx.query<{ v: { id: string; updated_at: string } }>(`select public.add_essay_version(null, $1, $2, 2, 'counselor', $3) v`, [essay.id, body, expected]))

  const first = (await add(counselor, null)).rows[0].v
  check('db: a counselor saves the first version', Boolean(first.id) && Boolean(first.updated_at))
  const second = (await add(owner, first.id, 'Another text.')).rows[0].v
  const stale = await refusal(() => add(counselor, first.id, 'Over the old one.'))
  check('db: a save over a version someone saved since is refused (PT409)', stale?.code === 'PT409', stale)
  const current = (await service(`select current_version_id from public.documents where id = $1`, [essay.id])).rows[0] as { current_version_id: string }
  check('db: …and the current version is still theirs', current.current_version_id === second.id)
  const versions = (await service(`select author_user from public.essay_versions where document_id = $1 order by created_at`, [essay.id])).rows as { author_user: string }[]
  check('db: each version is in the name of who saved it', versions.length === 2 && versions[0].author_user === counselor && versions[1].author_user === owner)

  const sneak = await refusal(() => asUser(db, counselor, (tx) => tx.query(`update public.documents set current_version_id = $1 where id = $2`, [first.id, essay.id])))
  check('db: the current version is not moved by a plain update', sneak?.code === '42501', sneak)
  await asUser(db, counselor, (tx) => tx.query(`update public.documents set status = 'drafting', current_version_id = null where id = $1`, [essay.id]))
  const after = (await service(`select current_version_id, status from public.documents where id = $1`, [essay.id])).rows[0] as { current_version_id: string; status: string }
  check('db: a whole-row save without it keeps the current version', after.current_version_id === second.id && after.status === 'drafting')
  const edit = await refusal(() => asUser(db, counselor, (tx) => tx.query(`update public.essay_versions set body = 'Changed' where id = $1`, [first.id])))
  check('db: a version is never changed', edit !== undefined)

  const comment = (who: string) => asUser(db, who, (tx) => tx.query<{ id: string }>(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 7, 'Another', 'Why?', 'counselor', $5) returning id`, [firmId, student.id, essay.id, second.id, who]))
  const ownersComment = (await comment(owner)).rows[0].id
  const countersComment = (await comment(counselor)).rows[0].id
  const resolve = (who: string, id: string) => refusal(() => asUser(db, who, (tx) => tx.query(`select public.set_essay_comment_resolved($1, true)`, [id])))
  check('db: a counselor cannot resolve another member’s comment', (await resolve(counselor, ownersComment))?.code === '42501')
  check('db: …but can resolve their own', (await resolve(counselor, countersComment)) === undefined)
  check('db: an owner can resolve anyone’s', (await resolve(owner, ownersComment)) === undefined)
  const outside = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_user) values ($1, $2, $3, $4, 0, 900, 'x', 'Why?', 'counselor', $5)`, [firmId, student.id, essay.id, second.id, counselor])))
  check('db: a comment outside its version’s text is refused', outside !== undefined)
  const studentKind = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.essay_comments (firm_id, student_id, document_id, version_id, start_offset, end_offset, quote, body, kind, author_student_id) values ($1, $2, $3, $4, 0, 3, 'Ano', 'Posing as the student', 'student', $2)`, [firmId, student.id, essay.id, second.id])))
  check('db: a member cannot write a comment as the student', studentKind !== undefined)

  // Sharing.
  const closed = (await service(`insert into public.document_types (firm_id, name, sensitivity) values ($1, 'Owner folder', 'restricted') returning id`, [firmId])).rows[0] as { id: string }
  const open = (await service(`select id from public.document_types where firm_id = $1 and sensitivity = 'standard' limit 1`, [firmId])).rows[0] as { id: string }
  const file = (await service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by, type_id) values ($1, $2, 'Aid letter', 'other', 'financial', 'counselor', $3) returning id`, [firmId, student.id, closed.id])).rows[0] as { id: string }
  const share = (who: string, id: string) => refusal(() => asUser(db, who, (tx) => tx.query(`select public.set_document_shared($1, true)`, [id])))
  check('db: an owner-only folder’s file is never shared, even by an owner', (await share(owner, file.id))?.code === '42501')
  check('db: …nor by the server', (await refusal(() => service(`update public.documents set shared_with_student = true where id = $1`, [file.id])))?.code === '42501')
  check('db: an essay is shared through set_document_shared', (await share(counselor, essay.id)) === undefined)
  const openFile = (await service(`insert into public.documents (firm_id, student_id, name, kind, category, added_by, type_id) values ($1, $2, 'Résumé', 'resume', 'application', 'counselor', $3) returning id`, [firmId, student.id, open.id])).rows[0] as { id: string }
  const plain = await refusal(() => asUser(db, counselor, (tx) => tx.query(`update public.documents set shared_with_student = true where id = $1`, [openFile.id])))
  check('db: sharing is not turned on by a plain update', plain?.code === '42501')
  await share(counselor, openFile.id)
  await asUser(db, owner, (tx) => tx.query(`update public.document_types set sensitivity = 'restricted' where id = $1`, [open.id]))
  const unshared = (await service(`select shared_with_student from public.documents where id = $1`, [openFile.id])).rows[0] as { shared_with_student: boolean }
  check('db: a folder that becomes owner-only stops sharing its files', unshared.shared_with_student === false)

  // Messages.
  await service(`insert into public.student_messages (firm_id, student_id, author_kind, body) values ($1, $2, 'student', 'I sent the new draft.')`, [firmId, student.id])
  const asStudentAuthor = await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.student_messages (firm_id, student_id, author_kind, body) values ($1, $2, 'student', 'Posing as the student')`, [firmId, student.id])))
  check('db: a member cannot write a message as the student', asStudentAuthor !== undefined)
  const marked = (await asUser(db, counselor, (tx) => tx.query<{ n: number }>(`select public.mark_student_messages_read($1) n`, [student.id]))).rows[0].n
  check('db: mark_student_messages_read marks the student’s messages', marked === 1)

  // Deleting the student takes every version, comment and message.
  await service(`delete from public.students where id = $1`, [student.id])
  const left = (await service(`select (select count(*) from public.essay_versions where firm_id = $1) + (select count(*) from public.essay_comments where firm_id = $1) + (select count(*) from public.student_messages where firm_id = $1) n`, [firmId])).rows[0] as { n: number }
  check('db: deleting a student removes their versions, comments and messages', Number(left.n) === 0)
  await db.close()
}

console.log(failed ? `\n${failed} of ${count} essay core checks FAILED.` : `\nAll ${count} essay core checks passed.`)
process.exit(failed ? 1 : 0)
