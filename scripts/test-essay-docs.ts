// Offline checks of the calls Platinum makes to Google about an essay's doc
// (server/google/docs.ts), against the invented Google: a doc is made in the
// essay's own type, read into the editor's document with its indexes, written
// to with only what changed, refused when the doc has moved on, shared
// silently or not at all, and never written to through anyone's connection
// but the acting person's own. No keys, no network. Only invented people.
//
//   npx tsx scripts/test-essay-docs.ts

import { DocsError as GoogleError, createEssayDoc, discardEssayDoc, essayDocState, readEssayDoc, settleInDoc, shareEssayDoc, unshareEssayDoc, writeComment, writeEssayDoc, writeReview, type DocConnection } from '../server/google/docs.js'
import { FAKE_DOCS_COUNSELOR, fakeDocs, resetFakeDocs } from '../server/google/fakeDocs.js'
import { fakeGoogle } from '../server/google/fakeDrive.js'
import { writeRequests } from '../shared/essayDiff.js'
import { cleanText, type DocsRequest, type EssayDoc, type ParagraphBlock } from '../shared/essayWorkspace.js'
import { WriteRefused } from '../shared/essayWrite.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}


let n = 0
const newId = () => `t${++n}`
const counselor = { kind: 'member' as const, userId: 'member-1' }
const conn = (token = 'fake-access-token', person: DocConnection['actor']['person'] = counselor, connection: DocConnection['actor']['connection'] = counselor, origin: DocConnection['actor']['origin'] = 'person'): DocConnection => ({ actor: { person, connection, origin }, token: async () => token, dropToken: () => {}, fetch: (url, init) => fakeGoogle(url, init) })
const mine = conn()
const paragraphs = (doc: EssayDoc) => doc.blocks.filter((b): b is ParagraphBlock => b.type === 'paragraph')
const refused = async (work: () => Promise<unknown>, kind: 'guard' | 'google' = 'guard'): Promise<boolean> => {
  try {
    await work()
    return false
  } catch (error) {
    return kind === 'guard' ? error instanceof WriteRefused : error instanceof GoogleError
  }
}
const writes = () => fakeDocs.calls().filter((c) => c.method !== 'GET').length

async function main() {
  // ── Making a doc ───────────────────────────────────────────────────────────
  resetFakeDocs()
  const empty = await createEssayDoc(mine, { title: 'Maya Chen: Personal statement', text: '' })
  let read = await readEssayDoc(mine, empty.documentId, newId)
  check('a new essay is a doc with the right name', read.title === 'Maya Chen: Personal statement')
  check('a new essay is one empty paragraph', read.doc.blocks.length === 1 && cleanText(read.doc) === '')
  check('a new essay is at line spacing 1.5', paragraphs(read.doc)[0].lineSpacing === 1.5)
  check('a read carries the revision and where each block sits', !!read.doc.revision && read.doc.blocks.every((b) => b.at && b.at.end > b.at.start))
  check('a read says what unmarked text is drawn in', read.doc.defaults?.font === 'Arial' && read.doc.defaults.size === 11)

  const moved = await createEssayDoc(mine, { title: 'Maya Chen: Why Halden', text: 'The radio came apart on my desk.\nI put it back together twice.' })
  read = await readEssayDoc(mine, moved.documentId, newId)
  check('a moved essay carries its text, one paragraph a line', cleanText(read.doc) === 'The radio came apart on my desk.\nI put it back together twice.')
  check('a moved essay is in Times New Roman 12', paragraphs(read.doc).every((p) => p.runs.every((r) => r.font === 'Times New Roman' && r.size === 12)))
  check('every paragraph of a moved essay is at 1.5', paragraphs(read.doc).every((p) => p.lineSpacing === 1.5))

  // ── A person's change is written as only what changed ──────────────────────
  const typed: EssayDoc = structuredClone(read.doc)
  paragraphs(typed)[1].runs[0].text = 'I put it back together three times.'
  let requests = writeRequests(read.doc, typed)
  check('one changed word is a small write', requests.length > 0 && requests.length <= 3 && JSON.stringify(requests).length < 400, `${requests.length} requests`)
  let sent = await writeEssayDoc(mine, moved.documentId, { requests, mode: 'EDIT', revision: read.doc.revision! })
  check('the write is taken and names the new revision', sent.ok && !!sent.revision)
  const after = await readEssayDoc(mine, moved.documentId, newId)
  check('the doc now reads as the editor did', cleanText(after.doc) === 'The radio came apart on my desk.\nI put it back together three times.')
  check('typed words keep the essay’s type', paragraphs(after.doc)[1].runs.length === 1 && paragraphs(after.doc)[1].runs[0].font === 'Times New Roman')
  check('the revision moved', after.doc.revision !== read.doc.revision)

  // ── A write against an old revision is not made ────────────────────────────
  const stale: EssayDoc = structuredClone(read.doc)
  paragraphs(stale)[0].runs[0].text = 'The old radio came apart on my desk.'
  const before = fakeDocs.text(moved.documentId)
  sent = await writeEssayDoc(mine, moved.documentId, { requests: writeRequests(read.doc, stale), mode: 'EDIT', revision: read.doc.revision! })
  check('a write made against an old revision is refused as moved', !sent.ok && sent.why === 'moved')
  check('and nothing was written', fakeDocs.text(moved.documentId) === before)
  // Redone against the doc as it is now: the same change, placed by the new read.
  const redo: EssayDoc = structuredClone(after.doc)
  paragraphs(redo)[0].runs[0].text = 'The old radio came apart on my desk.'
  sent = await writeEssayDoc(mine, moved.documentId, { requests: writeRequests(after.doc, redo), mode: 'EDIT', revision: after.doc.revision! })
  check('redone against the new read, it is written', sent.ok && fakeDocs.text(moved.documentId) === 'The old radio came apart on my desk.\nI put it back together three times.')

  // ── Watching ───────────────────────────────────────────────────────────────
  const state1 = await essayDocState(mine, moved.documentId)
  const state2 = await essayDocState(mine, moved.documentId)
  check('the doc’s state does not move when nothing changed', state1.version === state2.version)
  const maya = { emailAddress: 'maya.chen@example.com', displayName: 'Maya Chen' }
  fakeDocs.other(moved.documentId, maya, [{ insertText: { location: { index: 1 }, text: 'Honestly, ' } }])
  const state3 = await essayDocState(mine, moved.documentId)
  check('it moves when someone else types', state3.version !== state2.version)
  check('and names who changed the doc last', state3.modifiedBy?.email === 'maya.chen@example.com' && state3.modifiedBy.name === 'Maya Chen')

  // ── What the editor does not handle is locked and never touched ────────────
  fakeDocs.addTable(moved.documentId, 0)
  const withTable = await readEssayDoc(mine, moved.documentId, newId)
  const lockedAt = withTable.doc.blocks.findIndex((b) => b.type === 'locked')
  check('a table is a locked block in its place', lockedAt === 1 && withTable.doc.blocks[1].type === 'locked' && withTable.doc.blocks[1].what === 'table')
  const around: EssayDoc = structuredClone(withTable.doc)
  const [first, ...rest] = paragraphs(around)
  first.runs[0].text += ' Twice.'
  rest[rest.length - 1].runs[0].text = 'After the table.'
  requests = writeRequests(withTable.doc, around)
  const table = withTable.doc.blocks[1].at!
  const touches = (r: DocsRequest) => {
    const range = Object.values(r)[0] as { range?: { startIndex: number; endIndex: number }; location?: { index: number } }
    const a = range.range?.startIndex ?? range.location?.index ?? 0
    const b = range.range?.endIndex ?? a
    return a < table.end && b > table.start
  }
  check('typing on both sides of a table makes no request inside it', requests.length > 0 && !requests.some(touches))
  sent = await writeEssayDoc(mine, moved.documentId, { requests, mode: 'EDIT', revision: withTable.doc.revision! })
  const stillTable = await readEssayDoc(mine, moved.documentId, newId)
  check('and the table is as it was', sent.ok && stillTable.doc.blocks[1].type === 'locked' && cleanText(stillTable.doc).endsWith('After the table.'))

  // ── Suggestions and comments, read ─────────────────────────────────────────
  resetFakeDocs()
  const id = fakeDocs.seed({ title: 'Maya Chen: Community', owner: FAKE_DOCS_COUNSELOR, paragraphs: ['I joined the garden club in ninth grade.', 'We grew very good tomatoes.'], sharedWith: [maya.emailAddress] })
  fakeDocs.other(id, maya, [{ deleteContentRange: { range: { startIndex: 50, endIndex: 55 } } }], 'SUGGEST')
  let doc = await readEssayDoc(mine, id, newId)
  const second = paragraphs(doc.doc)[1]
  const struck = second.runs.find((r) => r.suggestion)
  check('a suggested deletion is read as one, with who made it', struck?.suggestion?.kind === 'delete' && struck.text === 'very ' && struck.suggestion.who === 'Maya Chen')
  check('the clean text still holds words only suggested for removal', cleanText(doc.doc) === 'I joined the garden club in ninth grade.\nWe grew very good tomatoes.')
  check('the suggestion is a thread with its words', doc.threads.some((t) => t.kind === 'suggestion' && t.quote === 'very ' && t.replacement === '' && t.before === 'We grew '))
  const suggestionId = struck!.suggestion!.id

  sent = await writeComment(mine, id, { requests: [{ insertComment: { range: { startIndex: 14, endIndex: 25 }, content: 'Which garden club?' } }], revision: doc.doc.revision! })
  check('a person’s own comment is written', sent.ok)
  doc = await readEssayDoc(mine, id, newId)
  const comment = doc.threads.find((t) => t.kind === 'comment')
  check('a comment is read with the words it is about', comment?.quote === 'garden club' && comment.comment === 'Which garden club?' && comment.before === 'I joined the ')
  check('Google names its author by name and says it is the reader, never by address', comment?.authorName === 'Sample Counselor' && comment.authorIsReader === true && comment.authorEmail === undefined)
  check('the words commented on carry the comment', paragraphs(doc.doc)[0].runs.some((r) => r.text === 'garden club' && r.comments?.[0] === comment!.googleId))

  sent = await settleInDoc(mine, id, [{ acceptSuggestion: { suggestionId } }, { addCommentReply: { commentId: comment!.googleId, post: { commentAction: 'RESOLVE' } } }])
  doc = await readEssayDoc(mine, id, newId)
  check('an accepted deletion is gone from the essay', sent.ok && cleanText(doc.doc).endsWith('We grew good tomatoes.'))
  check('Google says how the suggestion ended', doc.settled.some((s) => s.googleId === suggestionId && s.state === 'accepted'))
  check('a resolved comment is read as resolved and no longer marks the words', doc.threads.find((t) => t.kind === 'comment')?.resolved === true && !paragraphs(doc.doc)[0].runs.some((r) => r.comments?.length))

  // ── A review goes out as suggestions and comments in one write ─────────────
  const beforeReview = writes()
  sent = await writeReview(mine, id, { requests: [{ insertComment: { range: { startIndex: 1, endIndex: 9 }, content: 'Start later.' } }, { insertText: { location: { index: 41 }, text: ' Then I stayed.' } }], revision: doc.doc.revision! })
  doc = await readEssayDoc(mine, id, newId)
  check('a review is one write', sent.ok && writes() === beforeReview + 1)
  check('its edit is a suggestion, not a change', cleanText(doc.doc).startsWith('I joined the garden club in ninth grade.\n') && doc.threads.some((t) => t.kind === 'suggestion' && t.replacement === ' Then I stayed.'))

  // ── The guard ──────────────────────────────────────────────────────────────
  const student = { kind: 'student' as const, studentId: 'student-1' }
  const typing: DocsRequest[] = [{ insertText: { location: { index: 1 }, text: 'x' } }]
  const quiet = writes()
  const text = fakeDocs.text(id)
  check('a write through another person’s connection is refused', await refused(() => writeEssayDoc(conn('fake-access-token', student, counselor), id, { requests: typing, mode: 'EDIT', revision: doc.doc.revision! })))
  check('a write through another member’s connection is refused', await refused(() => writeEssayDoc(conn('fake-access-token', { kind: 'member', userId: 'member-2' }, counselor), id, { requests: typing, mode: 'EDIT', revision: doc.doc.revision! })))
  check('a write carrying what the assistant produced is refused', await refused(() => writeEssayDoc(conn('fake-access-token', counselor, counselor, 'assistant'), id, { requests: typing, mode: 'EDIT', revision: doc.doc.revision! })))
  check('a comment from the assistant is refused', await refused(() => writeComment(conn('fake-access-token', counselor, counselor, 'assistant'), id, { requests: [{ insertComment: { range: { startIndex: 1, endIndex: 2 }, content: 'x' } }], revision: doc.doc.revision! })))
  check('a write with no acting person is refused', await refused(() => writeEssayDoc({ ...mine, actor: undefined as never }, id, { requests: typing, mode: 'EDIT', revision: doc.doc.revision! })))
  check('a review that carries a style change is refused', await refused(() => writeReview(mine, id, { requests: [{ updateTextStyle: { range: { startIndex: 1, endIndex: 2 }, textStyle: { bold: true }, fields: 'bold' } }], revision: doc.doc.revision! })))
  check('a request Platinum never sends is refused', await refused(() => writeEssayDoc(mine, id, { requests: [{ replaceAllText: { containsText: { text: 'a' }, replaceText: 'b' } } as never], mode: 'EDIT', revision: doc.doc.revision! })))
  check('a student does not send a review', await refused(() => writeReview(conn('student-token', student, student), id, { requests: typing, revision: doc.doc.revision! })))
  check('a student does not make or share a doc', (await refused(() => createEssayDoc(conn('student-token', student, student), { title: 'x', text: '' }))) && (await refused(() => shareEssayDoc(conn('student-token', student, student), id, 'someone@example.com'))))
  check('none of the refused writes reached Google', writes() === quiet && fakeDocs.text(id) === text)

  // ── Sharing ────────────────────────────────────────────────────────────────
  await shareEssayDoc(mine, id, 'leo.park@example.com')
  const share = fakeDocs.shares().at(-1)
  check('a share is for one address, as an editor, and silent', share?.emailAddress === 'leo.park@example.com' && share.role === 'writer' && share.silent === true && !share.refused)
  check('every share ever made was silent', fakeDocs.shares().every((s) => s.silent))
  fakeDocs.refuseShare('outside@example.org')
  let told = ''
  try {
    await shareEssayDoc(mine, id, 'outside@example.org')
  } catch (error) {
    told = error instanceof GoogleError ? error.message : ''
  }
  check('a share Google refuses is not made, and the counselor is told why', told.includes('was not shared') && !fakeDocs.raw(id).permissions.some((p) => p.emailAddress === 'outside@example.org'))
  check('a share to something that is not an address is refused before Google', await refused(() => shareEssayDoc(mine, id, 'not an address')))
  await unshareEssayDoc(mine, id, 'Leo.Park@example.com')
  check('unsharing takes that address’s access away', !fakeDocs.raw(id).permissions.some((p) => p.emailAddress === 'leo.park@example.com'))
  await unshareEssayDoc(mine, id, 'nobody@example.com')
  check('unsharing an address with no access is not an error', true)

  // ── A doc that was made and is not wanted ──────────────────────────────────
  const spare = await createEssayDoc(mine, { title: 'Maya Chen: Activity', text: 'Not kept.' })
  await discardEssayDoc(conn('student-token', student, student), spare.documentId)
  check('a student’s connection discards nothing', fakeDocs.text(spare.documentId) === 'Not kept.')
  await discardEssayDoc(mine, spare.documentId)
  let gone = false
  try {
    fakeDocs.text(spare.documentId)
  } catch {
    gone = true
  }
  check('a doc Platinum made and could not use leaves the counselor’s Drive', gone)
  check('and no other doc is touched', fakeDocs.text(id).length > 0)

  // ── When Google is busy or the connection has ended ────────────────────────
  fakeDocs.failNext('429')
  let status = 0
  try {
    await essayDocState(mine, id)
  } catch (error) {
    status = error instanceof GoogleError ? error.status : 0
  }
  check('a 429 is told apart, so the page can say Reconnecting and wait', status === 429)
  fakeDocs.failNext('expired', 2)
  let code = ''
  try {
    await readEssayDoc(mine, id, newId)
  } catch (error) {
    code = error instanceof GoogleError ? error.code : ''
  }
  check('an ended connection asks to reconnect', code === 'reconnect')
  check('a doc this account cannot open is refused', await refused(() => readEssayDoc(conn('unknown-token'), id, newId), 'google'))
  check('something that is not a doc id never reaches Google', await refused(() => readEssayDoc(mine, '../drive/v3/files', newId), 'google'))

  console.log(failed ? `\n${failed} of ${count} essay doc checks FAILED.` : `\nAll ${count} essay doc checks passed.`)
  if (failed) process.exitCode = 1
}

void main()
