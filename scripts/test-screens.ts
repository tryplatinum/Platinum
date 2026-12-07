// Offline checks for the pure functions behind the screens: how documents are
// grouped, how files are searched and sorted, how the outbox and everything
// waiting to go out become conversations, and what Today, the Inbox and
// Students count, sort and show.
// No network, no database, no model.
//
//   npm run test:screens      (also part of npm run test:notes)

import { readFileSync, readdirSync } from 'node:fs'
import { HAND_SENT_NOTE } from '../shared/phoneGateway.js'
import { buildSeed } from '../src/data/seed.js'
import { answeredByHand, badgeOf, notSentCount, notSentLine, conversationOfMessage, conversationOfReply, conversations, filterCounts, matchesSearch, needsAttention, newestLine, onlyKind, passesFilter, replyLine, replyMark, timeline, whenShort, whoLine } from '../src/lib/conversations.js'
import { allPendingApprovals, approvalGroups, messageDraftApproval, weeklyTextRows } from '../src/lib/derive.js'
import { reminderQueue } from '../src/lib/reminders.js'
import { canAcceptSuggestion, driveFiles, filesByFolder, filesToCheck, filesToFile, listableFiles, recentFiles, searchFiles, sortFiles, studentFiles, studentFolders, waitingFiles } from '../src/lib/files.js'
import { quickFind } from '../src/lib/quickFind.js'
import { firstDir, inView, isStudentSort, lastMeetingText, sortStudents, studentViews } from '../src/lib/studentViews.js'
import type { StudentSummary } from '../src/lib/derive.js'
import { INBOX_TABS, approvalRow, inTab, inboxContents, inboxFlat, inboxGroups, inboxSize, lateBy, replyRows, searchInbox, tabCounts, tabOfApproval, visibleTabs } from '../src/lib/inbox.js'
import type { ApprovalItem } from '../src/lib/derive.js'
import { assistantReady, caseload, classYears, daySentence, followUpCounts, followUps, greeting, isLogged, latenessOf, meetingsForToday, seasonLine, shareText, tickStops, todaySchedule } from '../src/lib/today.js'
import { addDays, weekOf, weekStart } from '../src/lib/dates.js'
import { meetingList } from '../src/lib/meetingList.js'
import { BRIEFING_LINES, briefing, type BriefingInput } from '../src/lib/briefing.js'
import { NEEDS_A_STUDENT, gettingStarted, gettingStartedView } from '../src/lib/gettingStarted.js'
import { APPROVE_RULE } from '../src/lib/approveRule.js'
import { CALENDAR_NO_GUESTS, SORTING_OFF, SORTING_SENT, SORTING_SHORT } from '../src/lib/sortingFacts.js'
import { SEND_UPDATES, assertQuiet } from '../shared/calendar.js'
import { CHOOSE_STUDENT, startingStudent } from '../src/lib/logMeeting.js'
import { allSampleStudents, canLoadSample, canResetDemo, hasSampleStudents, isSampleStudent, removeInventedQuestion } from '../src/lib/sample.js'
import { HELP_PAGES, pageHelp } from '../src/lib/pageHelp.js'
import { summarizeAll } from '../src/lib/derive.js'
import type { AppData, CollegeApp, DocumentType, Meeting, MessageDraft, OutboxMessage, Reply, StudentDocument, Task } from '../src/types.js'
import type { Conversation } from '../src/lib/conversations.js'
import type { InAppMessage } from '../src/lib/conversations.js'
import { OWNER_ONLY_REASON, shareState } from '../src/lib/sharing.js'
import { essayLine, filesByFolderName, homeLines, studentEssayStatus, studentTabs, threadDays } from '../src/lib/studentApp.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const folder = (id: string, name: string, position: number, extra: Partial<DocumentType> = {}): DocumentType => ({ id, name, description: '', sensitivity: 'standard', position, ...extra })
const FOLDERS = [folder('f-tr', 'Transcripts and grades', 1), folder('f-te', 'Test scores', 2), folder('f-fin', 'Financial aid', 3, { sensitivity: 'restricted' }), folder('f-other', 'Other', 4)]

// ── A document is never hidden ──────────────────────────────────────────────
{
  const seed = buildSeed()
  const student = seed.students.find((s) => studentFiles(seed, s.id).length > 0)!
  const docs = studentFiles(seed, student.id)
  check('the sample has a student with documents and a firm with no folders (the blank tab)', docs.length > 0 && seed.documentTypes.length === 0)
  const none = filesByFolder(seed, docs)
  check('with no folders at all, every document is in one plain list', none.folders.length === 0 && none.loose.length === docs.length)

  const withFolders: AppData = { ...seed, documentTypes: FOLDERS }
  const grouped = filesByFolder(withFolders, docs)
  const shown = grouped.folders.reduce((n, g) => n + g.docs.length, 0) + grouped.loose.length
  check('with folders, every document is under one of them and none is left out', shown === docs.length && grouped.loose.length === 0, `${shown} of ${docs.length}`)
  check('folders come in the firm’s order and only when they hold something', grouped.folders.every((g) => g.docs.length > 0) && grouped.folders.map((g) => g.folder.position).join() === [...grouped.folders.map((g) => g.folder.position)].sort((a, b) => a - b).join())

  const stray: StudentDocument = { id: 'x', studentId: student.id, name: 'A note', kind: 'other', category: 'other', addedOn: '2026-11-01', addedBy: 'counselor', typeId: 'a-folder-that-was-removed' }
  check('a document whose folder cannot be found shows under the catch-all', filesByFolder(withFolders, [stray]).folders[0]?.folder.name === 'Other')
  const allArchived: AppData = { ...seed, documentTypes: FOLDERS.map((f) => ({ ...f, archivedAt: '2026-11-01T00:00:00Z' })) }
  check('…and with no folder still open, it is listed on its own, not dropped', filesByFolder(allArchived, [stray]).loose.length === 1)
}

// ── The drive: places, search and sort ──────────────────────────────────────
{
  const seed = buildSeed()
  const [kevin, emily] = seed.students
  let n = 0
  const file = (studentId: string, typeId: string | undefined, title: string, extra: Partial<StudentDocument> = {}): StudentDocument => ({ id: `d${++n}`, studentId, name: `${title}.pdf`, kind: 'other', category: 'other', addedOn: `2026-11-${String(10 + n).padStart(2, '0')}`, addedBy: 'counselor', typeId, title, originalFilename: `${title.toLowerCase().replaceAll(' ', '-')}.pdf`, storagePath: `f/${studentId}/d${n}/x.pdf`, sizeBytes: n * 1000, mimeType: 'application/pdf', uploadedByKind: 'counselor', fileStatus: 'filed', openedAt: '2026-11-01T00:00:00Z', ...extra })
  const docs = [
    file(kevin.id, 'f-tr', 'Transcript'),
    file(kevin.id, 'f-te', 'SAT score report', { source: 'google_drive', driveFileId: 'x1' }),
    file(kevin.id, 'f-other', 'IMG_2291', { needsCheck: true, sortedBy: 'auto' }),
    file(emily.id, 'f-te', 'AP score report', { openedAt: undefined }),
    file(emily.id, undefined, 'photo', { uploadedByKind: 'student_link', fileStatus: 'sorting' }),
    file(kevin.id, undefined, 'scan', { fileStatus: 'suggested', aiSuggestion: { typeId: 'f-te', title: 'Practice test', reason: 'r', alternatives: [], sure: true, model: 'm', at: '2026-11-20T00:00:00Z' } }),
    file('', undefined, 'IMG_4410', { fileStatus: 'suggested', aiSuggestion: { typeId: 'f-te', title: 'A photo', reason: 'r', alternatives: [], sure: false, model: 'm', at: '2026-11-20T00:00:00Z' }, source: 'google_drive' }),
    file(emily.id, undefined, 'untitled', { fileStatus: 'suggested' }),
    file(kevin.id, undefined, 'half-sent', { fileStatus: 'uploading' }),
  ]
  const data: AppData = { ...seed, documentTypes: FOLDERS, documents: [...seed.documents, ...docs] }
  const ids = (list: StudentDocument[]) => list.map((d) => d.title ?? d.name).join(', ')

  const firm = filesToFile(data)
  check('To file is what “Waiting for you” and “Check these” were', ids(firm.waiting) === ids(waitingFiles(data)) && ids(firm.check) === ids(filesToCheck(data)) && firm.waiting.length === 3 && firm.check.length === 1)
  check('…and for one student, only theirs: never a file with no student', ids(filesToFile(data, kevin.id).waiting) === 'scan' && ids(filesToFile(data, emily.id).waiting) === 'untitled')
  check('only a suggestion with a folder and a student can be accepted as it stands', docs.filter((d) => canAcceptSuggestion(data, d)).map((d) => d.title).join() === 'scan')
  check('Recent is filed files and a student’s upload still being sorted, newest first, never one waiting to be filed', ids(recentFiles(data)) === 'photo, AP score report, IMG_2291, SAT score report, Transcript', ids(recentFiles(data)))
  check('From Google Drive lists what was copied from Drive, filed or not', ids(driveFiles(data)) === 'IMG_4410, SAT score report' && ids(driveFiles(data, kevin.id)) === 'SAT score report')
  check('an upload still on its way is listed nowhere', !listableFiles(data).some((d) => d.title === 'half-sent'))
  check('an essay is never a file', listableFiles(data).every((d) => d.kind !== 'essay') && seed.documents.some((d) => d.kind === 'essay'))

  const place = studentFolders(data, kevin.id)
  check('a student’s place has every folder in the firm’s order, the empty ones too', place.folders.map((g) => g.folder.id).join() === 'f-tr,f-te,f-fin,f-other' && place.folders.find((g) => g.folder.id === 'f-fin')!.docs.length === 0)
  check('…and every one of their documents is under a folder or listed loose', place.folders.reduce((sum, g) => sum + g.docs.length, 0) + place.loose.length === studentFiles(data, kevin.id).length)
  check('…a counselor’s upload nobody has filed is not in it', !place.folders.some((g) => g.docs.some((d) => d.title === 'scan')))

  check('search: the title', ids(searchFiles(data, 'transcript')).startsWith('Transcript') || ids(searchFiles(data, 'transcript')).includes('Transcript'))
  check('search: the original filename', ids(searchFiles(data, 'sat-score-report.pdf')) === 'SAT score report')
  check('search: the student’s name', searchFiles(data, emily.firstName).length >= 3 && searchFiles(data, emily.firstName).every((d) => d.studentId === emily.id))
  check('search: the folder’s name', searchFiles(data, 'test scores').some((d) => d.title === 'AP score report') && searchFiles(data, 'test scores').some((d) => d.title === 'SAT score report'))
  check('search: every word must be found, in any of them', searchFiles(data, `${kevin.firstName} score`).some((d) => d.title === 'SAT score report') && searchFiles(data, `${kevin.firstName} score`).every((d) => d.studentId === kevin.id) && searchFiles(data, 'score zzzz').length === 0)
  check('search: a waiting file is found by its name, not by the folder the AI only suggested', ids(searchFiles(data, 'scan')) === 'scan' && !searchFiles(data, 'test scores').some((d) => d.title === 'scan'))
  check('search: inside one student, only theirs', searchFiles(data, 'score', emily.id).every((d) => d.studentId === emily.id))
  check('search: nothing typed, nothing found', searchFiles(data, '   ').length === 0)

  const filed = docs.filter((d) => d.fileStatus === 'filed')
  check('sort: by name, both ways', ids(sortFiles(data, filed, 'name', false)) === 'AP score report, IMG_2291, SAT score report, Transcript' && ids(sortFiles(data, filed, 'name', true)) === 'Transcript, SAT score report, IMG_2291, AP score report')
  check('sort: by date added and by size', sortFiles(data, filed, 'date', true)[0].title === 'AP score report' && sortFiles(data, filed, 'size', false)[0].title === 'Transcript')
  check('sort: by student and by folder', sortFiles(data, filed, 'student', false).at(-1)!.studentId !== sortFiles(data, filed, 'student', false)[0].studentId && sortFiles(data, filed, 'folder', false)[0].title === 'IMG_2291')
  check('sort: a file with nothing in that column goes last either way', sortFiles(data, docs, 'student', false).at(-1)!.title === 'IMG_4410' && sortFiles(data, docs, 'student', true).at(-1)!.title === 'IMG_4410')
  check('sort: the list it is given is left as it was', filed[0].title === 'Transcript')
}

// ── Messages as conversations ───────────────────────────────────────────────
{
  const seed = buildSeed()
  const kevin = seed.students.find((s) => s.firstName === 'Kevin')!
  const dad = kevin.parents.find((p) => p.channel === 'wechat') ?? kevin.parents[0]
  const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
  const message = (id: string, minutesAgo: number, patch: Partial<OutboxMessage>): OutboxMessage => ({ id, sentAt: iso(minutesAgo), studentId: kevin.id, toKind: 'student', toName: 'Kevin Zhang', channel: 'email', language: 'en', kind: 'reminder_late', body: `message ${id}`, trigger: 'approved', status: 'sent', sendAfter: iso(minutesAgo), ...patch })
  const extra = [
    message('a', 3000, { channel: 'email' }),
    message('b', 2000, { channel: 'text' }),
    message('c', 1000, { channel: 'email', status: 'failed', error: 'refused' }),
    message('d', 900, { channel: 'text', status: 'sending', detail: 'phone_unknown' }),
    message('e', 800, { channel: 'text', status: 'failed', detail: 'phone_failed', body: 'same words' }),
    message('f', 700, { channel: 'text', body: 'same words', note: HAND_SENT_NOTE }),
    message('g', 600, { toKind: 'parent', toName: dad.name, parentId: dad.id, channel: 'wechat', language: 'zh-Hans', status: 'failed', body: '您好', bodyEn: 'a nudge at home would help' }),
    message('h', 500, { toKind: 'parent', toName: dad.name, parentId: undefined, channel: 'email' }),
  ]
  const data: AppData = { ...seed, outbox: [...seed.outbox, ...extra] }
  const list = conversations(data)
  const mine = list.find((c) => c.id === `student:${kevin.id}`)!
  const his = list.find((c) => c.id === `parent:${kevin.id}:${dad.id}`)!

  check('one person on two channels is one conversation', new Set(mine.sent.map((m) => m.channel)).size >= 2 && list.filter((c) => c.who === 'student' && c.studentId === kevin.id).length === 1)
  check('a parent is their own conversation, and an older row with no parent id joins it by name', his.sent.some((m) => m.id === 'g') && his.sent.some((m) => m.id === 'h') && conversationOfMessage(data, extra[7]) === his.id)
  check('sent messages are oldest first, whatever their status', mine.sent.map((m) => m.sentAt).join() === [...mine.sent.map((m) => m.sentAt)].sort().join() && mine.sent.some((m) => m.status === 'failed'))
  check('every message in the outbox is in exactly one conversation', list.reduce((n, c) => n + c.sent.length, 0) === data.outbox.length)

  const queue = reminderQueue(data)
  const inbox = allPendingApprovals(data, queue)
  const sends = inbox.filter((i) => i.isSend && i.kind !== 'weekly_text' && i.kind !== 'weekly_parent')
  const card = readFileSync(new URL('../src/components/ApprovalCard.tsx', import.meta.url), 'utf8')
  const review = readFileSync(new URL('../src/components/meeting/MeetingReview.tsx', import.meta.url), 'utf8')
  check('the recap says where it goes once: its page on the Paper, and what the student is sent under it', review.includes('`On ${student.firstName}’s page once you approve`') && !review.includes('page after you approve') && (review.match(/’s page once you approve/g) ?? []).length === 1 && review.includes('What {student.firstName} is sent'))
  const ruleReminders = inbox.filter((i) => i.kind === 'reminder')
  check('a rule reminder says it comes from the reminder rules, and is not marked as drafted by the assistant', ruleReminders.length > 0 && ruleReminders.every((i) => i.sourceLine.startsWith('From your reminder rules, about “')) && !/fromTheAssistant = [^\n]*item\.kind === 'reminder'/.test(card))
  const counts = filterCounts(list)
  check('drafts to approve are the Inbox’s own sends, each in one conversation', counts.approve === sends.length && sends.length > 0, `${counts.approve} of ${sends.length}`)
  check('a draft that is not a message to anyone is in no conversation', inbox.some((i) => !i.isSend) && list.every((c) => c.waiting.every((w) => w.type !== 'draft' || w.item.isSend)))
  check('with the switch off (the sample), no reminder waits to go by itself: each due one is a draft', list.every((c) => c.counts.scheduled === 0) && queue.length > 0 && queue.every((r) => r.mode === 'needs_approval'))
  {
    const on = { ...data, reminderRules: data.reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'automatic' as const })) }
    const onQueue = reminderQueue(on)
    const waitingToGo = onQueue.filter((r) => r.mode === 'automatic')
    check('with the switch on, the ones Platinum can deliver wait to go by themselves, each in its conversation', conversations(on).reduce((n, c) => n + c.counts.scheduled, 0) === waitingToGo.length && waitingToGo.length > 0, String(waitingToGo.length))
  }
  check('weekly texts are this week’s rows, one per student', counts.weekly === weeklyTextRows(data).length && counts.weekly > 0)
  check('a reminder to a parent waits in the parent’s conversation, not the student’s', list.every((c) => c.waiting.every((w) => w.type !== 'scheduled' || (w.reminder.message.toKind === 'parent') === (c.who === 'parent'))))
  check('waiting items come from the same keys the Inbox uses', mine.waiting.filter((w) => w.type === 'draft').every((w) => inbox.some((i) => i.key === w.key)))
  check('a person with only waiting items still has a conversation', list.some((c) => c.sent.length === 0 && c.waiting.length > 0))

  check('needs attention: a failed message on a channel Platinum can deliver on', needsAttention(data.outbox, extra[2]))
  check('…and a text the phone did not confirm', needsAttention(data.outbox, extra[3]))
  check('…but not one answered by a later by-hand send of the same words', answeredByHand(data.outbox, extra[4]) && !needsAttention(data.outbox, extra[4]))
  check('…and not a failure on a channel that is sent by hand anyway', !needsAttention(data.outbox, extra[6]) && his.counts.attention === 0)
  check('the conversation counts them', mine.counts.attention === 2, String(mine.counts.attention))

  const firstQuiet = list.findIndex((c) => c.counts.attention === 0 && c.counts.drafts === 0)
  check('anything needing attention or approval sorts first', firstQuiet > 0 && list.slice(firstQuiet).every((c) => c.counts.attention === 0 && c.counts.drafts === 0))
  const quiet = list.slice(firstQuiet)
  check('…then by newest activity', quiet.map((c) => c.newestAt).join() === [...quiet.map((c) => c.newestAt)].sort().reverse().join())

  check('there is no “Scheduled” filter any more, and an old ?tab=scheduled shows every conversation', !/scheduled: 'scheduled'/.test(readFileSync(new URL('../src/screens/counselor/Messages.tsx', import.meta.url), 'utf8')) && !/ConversationFilter = [^\n]*'scheduled'/.test(readFileSync(new URL('../src/lib/conversations.ts', import.meta.url), 'utf8')) && !/value: 'scheduled'/.test(readFileSync(new URL('../src/components/messages/ConversationList.tsx', import.meta.url), 'utf8')))
  check('filters: each chip passes only conversations that hold such a thing', list.filter((c) => passesFilter(c, 'attention')).every((c) => c.counts.attention > 0) && list.filter((c) => passesFilter(c, 'all')).length === list.length)
  check('search: the person’s name', matchesSearch(mine, 'kevin') && !matchesSearch(mine, 'nobody-by-this-name'))
  check('search: the student’s name finds their parent too', matchesSearch(his, 'kevin zhang'))
  check('search: message text, and the English version of a message in another language', matchesSearch(mine, 'same words') && matchesSearch(his, 'nudge at home') && matchesSearch(his, '您好'))
  check('one kind only: sent messages of that kind, nothing waiting', onlyKind(list, 'parent_report').every((c) => c.waiting.length === 0 && c.sent.length > 0 && c.sent.every((m) => m.kind === 'parent_report')))
  check('who a row is: “Student”, or “Parent of Kevin”', whoLine(mine) === 'Student' && whoLine(his) === 'Parent of Kevin')
  check('a row’s line is what is waiting when anything is, else the last thing sent', newestLine(mine) === mine.waiting.at(-1)!.text && newestLine({ ...mine, waiting: [] }) === 'same words')

  const now = new Date(2026, 10, 29, 15, 0)
  check('time: today as a time', whenShort(new Date(2026, 10, 29, 9, 5).toISOString(), now) === '9:05 AM')
  check('time: this week as a weekday', whenShort(new Date(2026, 10, 26, 9, 5).toISOString(), now) === 'Thu')
  check('time: older as a date', whenShort(new Date(2026, 10, 2, 9, 5).toISOString(), now) === 'Nov 2' && whenShort(new Date(2025, 10, 2).toISOString(), now) === 'Nov 2, 2025')

  const holding = { ...mine, sent: [...mine.sent, message('q', 0, { status: 'queued', sendAfter: new Date(Date.now() + 8000).toISOString() })] }
  check('badge: “Sending in 8s” during the hold', /^Sending in [78]s$/.test(badgeOf(holding)?.label ?? ''), badgeOf(holding)?.label)
  check('badge: then Draft, then “Goes automatically”', /^(\d+ drafts|Draft)$/.test(badgeOf({ ...mine, counts: { ...mine.counts, attention: 0, drafts: Math.max(1, mine.counts.drafts) } })?.label ?? '') && badgeOf({ ...mine, sent: [message('fine', 0, {})], counts: { drafts: 0, attention: 0, scheduled: 2, weekly: 0, unseen: 0 } })?.label === 'Goes automatically')

  // The row's word is its newest message's. An older one that did not go is said after it.
  const quietCounts = { drafts: 0, attention: 0, scheduled: 0, weekly: 0, unseen: 0 }
  const row = (sent: OutboxMessage[], counts: Partial<typeof quietCounts> = {}) => ({ sent, counts: { ...quietCounts, attention: sent.filter((m) => needsAttention(sent, m)).length, ...counts } }) as Conversation
  const okOld = message('ok-old', 6, {})
  const failedOld = message('failed-old', 5, { status: 'failed', body: 'older words' })
  const okNew = message('ok-new', 1, { body: 'newer words' })
  const failedNew = message('failed-new', 0, { status: 'failed', body: 'newest words' })
  const sentThenFailedOlder = row([failedOld, okNew])
  check('newest sent, one older failed: the word is not "Failed", and the row adds "1 not sent"', badgeOf(sentThenFailedOlder) === undefined && notSentLine(sentThenFailedOlder) === '1 not sent', JSON.stringify([badgeOf(sentThenFailedOlder), notSentLine(sentThenFailedOlder)]))
  check('…and it still counts under "Needs attention"', sentThenFailedOlder.counts.attention === 1 && passesFilter(sentThenFailedOlder, 'attention'))
  const newestFailed = row([okOld, failedNew])
  check('newest failed: "Failed", and nothing more to add', badgeOf(newestFailed)?.label === 'Failed' && badgeOf(newestFailed)?.tone === 'bad' && notSentLine(newestFailed) === undefined)
  const twoFailed = row([failedOld, failedNew])
  check('newest failed and an older one too: "Failed" and "1 not sent"', badgeOf(twoFailed)?.label === 'Failed' && notSentCount(twoFailed) === 1)
  const draftNewest = row([failedOld, okNew], { drafts: 1 })
  check('a draft newest with an older failed: "Draft" and "1 not sent"', badgeOf(draftNewest)?.label === 'Draft' && notSentLine(draftNewest) === '1 not sent')
  const draftOverFailed = row([okOld, failedNew], { drafts: 2 })
  check('…a draft waiting is newer than a failed send before it: "2 drafts" and "1 not sent"', badgeOf(draftOverFailed)?.label === '2 drafts' && notSentLine(draftOverFailed) === '1 not sent')
  const onlySent = row([okOld, okNew])
  check('only sent: no word and nothing added', badgeOf(onlySent) === undefined && notSentLine(onlySent) === undefined)
  const undone = row([failedOld, okNew, message('undone', 0, { status: 'cancelled' })])
  check('a message that was undone is not the newest', badgeOf(undone) === undefined && notSentLine(undone) === '1 not sent')
  const notConfirmed = row([okOld, message('unknown', 0, { status: 'sending', detail: 'phone_unknown' })])
  check('newest not confirmed by the phone: "Not confirmed"', badgeOf(notConfirmed)?.label === 'Not confirmed' && notSentLine(notConfirmed) === undefined)
  check('the sample conversation: its newest is a draft, so "Failed" is not its word, and its two failures are counted', !/Failed/.test(badgeOf(mine)?.label ?? '') && notSentCount(mine) === mine.counts.attention)
}

// ── Replies: in the thread, in the list, and in the Inbox ────────────────────
{
  const seed = buildSeed()
  const [kevin, emily] = seed.students
  const parent = emily.parents[0]
  const sent = (id: string, at: string, patch: Partial<OutboxMessage> = {}): OutboxMessage => ({ id, sentAt: at, studentId: kevin.id, toKind: 'student', toName: `${kevin.firstName} ${kevin.lastName}`, channel: 'email', language: 'en', kind: 'meeting_recap', body: `Sent ${id}`, trigger: 'approved', status: 'sent', sendAfter: at, ...patch })
  const reply = (id: string, outboxId: string, at: string, patch: Partial<Reply> = {}): Reply => ({ id, studentId: kevin.id, outboxId, fromAddress: 'kevin.zhang@example.com', fromName: 'Kevin Zhang', body: `Reply ${id}`, attachments: 0, receivedAt: at, ...patch })
  const data: AppData = {
    ...seed,
    outbox: [sent('s1', '2026-11-28T10:00:00.000Z'), sent('s2', '2026-11-29T10:00:00.000Z'), sent('s3', '2026-11-30T10:00:00.000Z'), sent('p1', '2026-11-27T10:00:00.000Z', { studentId: emily.id, toKind: 'parent', toName: parent.name, parentId: parent.id })],
    replies: [
      reply('r2', 's2', '2026-11-29T15:00:00.000Z', { seenAt: '2026-11-29T16:00:00.000Z' }),
      reply('r1', 's1', '2026-11-28T12:00:00.000Z', { seenAt: '2026-11-28T13:00:00.000Z' }),
      reply('r3', 'p1', '2026-12-01T08:00:00.000Z', { studentId: emily.id, fromName: '陳志豪', fromAddress: 'someone.else@example.com', body: '老師您好，\n報告收到了。', attachments: 1 }),
      reply('lost', 'not-loaded', '2026-12-01T09:00:00.000Z'),
    ],
    messageDrafts: [],
    weeklyTexts: [],
    agentProposals: [],
  }
  const list = conversations(data)
  const withKevin = list.find((c) => c.id === `student:${kevin.id}`)!
  const withParent = list.find((c) => c.id === `parent:${emily.id}:${parent.id}`)!
  check('a reply sits in the thread of the email it answers', withKevin.replies.map((r) => r.id).join() === 'r1,r2' && withParent.replies.map((r) => r.id).join() === 'r3')
  check('sent bubbles and reply bubbles are in the order they happened', timeline(withKevin).map((e) => (e.type === 'sent' ? e.message.id : e.type === 'reply' ? e.reply.id : e.inApp.id)).join() === 's1,r1,s2,r2,s3')
  check('a reply whose email is not loaded is in no thread', list.every((c) => c.replies.every((r) => r.id !== 'lost')))
  check('a conversation counts the replies nobody has opened', withKevin.counts.unseen === 0 && withParent.counts.unseen === 1)
  check('…shows the unread reply’s first line, on one line', newestLine(withParent) === '老師您好， 報告收到了。' && newestLine({ ...withKevin, waiting: [] }) === 'Sent s3')
  check('…and comes before conversations with nothing new', list.indexOf(withParent) < list.findIndex((c) => c.counts.unseen === 0 && c.counts.drafts === 0 && c.counts.attention === 0))
  check('a conversation is as new as its newest reply', withParent.newestAt === '2026-12-01T08:00:00.000Z')
  check('search finds a conversation by a reply’s words', matchesSearch(withParent, '報告收到') && !matchesSearch(withKevin, '報告收到'))
  check('a reply with no text says so in the list', replyLine({ body: '  ', attachments: 2 }) === 'Sent a file. Open it in Gmail.' && replyLine({ body: '', attachments: 0 }) === 'An empty reply.')
  check('a link to a reply opens its conversation', conversationOfReply(data, data.replies[2]) === withParent.id && conversationOfReply(data, data.replies[3]) === undefined && replyMark('r3') === 'reply-r3')

  const inbox = inboxContents(data)
  check('the Inbox holds the replies nobody has opened, and only ones whose thread can be opened', inbox.replies.map((r) => r.id).join() === 'r3')
  check('…counted in the Inbox’s number and on a Replies tab', inboxSize(inbox) === inbox.approvals.length + inbox.toFile.length + inbox.toCheck.length + inbox.listDrafts.length + 1 && tabCounts(inbox).replies === 1 && inboxSize(inTab(inbox, 'replies')) === 1 && inTab(inbox, 'replies').approvals.length === 0 && inTab(inbox, 'send').replies.length === 0)
  check('…the tab second, after All, and hidden while there are none', INBOX_TABS[1].key === 'replies' && !visibleTabs(INBOX_TABS.map((t) => ({ ...t, count: t.key === 'replies' ? 0 : 3 })), 'all').some((t) => t.key === 'replies'))
  const [row] = replyRows(data, inbox, new Date('2026-12-01T12:00:00'))
  check('a reply’s row says who, which student, the first line and when', row.pill === 'Reply' && row.who.startsWith(`From 陳志豪 · ${emily.firstName} ${emily.lastName} · `) && row.line === '老師您好， 報告收到了。' && row.key === 'reply:r3' && row.item === undefined)
  check('…and leads to the thread, at that reply', row.to === `/app/messages?c=${encodeURIComponent(withParent.id)}&message=reply-r3`)
  check('…in a group of its own, first, when the Inbox is by student', inboxGroups(data, inbox)[0].id === 'replies' && inboxGroups(data, inbox)[0].rows.length === 1)
  // The sample caseload is dated from today, so the reply is given a time later than anything in it.
  const late: AppData = { ...data, replies: data.replies.map((r) => (r.id === 'r3' ? { ...r, receivedAt: '2099-01-01T00:00:00.000Z' } : r)) }
  check('…and in the flat list by when it arrived', inboxFlat(late, inboxContents(late), 'newest')[0].key === 'reply:r3' && inboxFlat(late, inboxContents(late), 'oldest').at(-1)?.key === 'reply:r3')
  check('search finds a reply by its sender and its words', searchInbox(data, inbox, '陳志豪').replies.length === 1 && searchInbox(data, inbox, '報告').replies.length === 1 && searchInbox(data, inbox, 'zzz').replies.length === 0)
  check('the Inbox for one student holds only that student’s replies', inboxContents(data, kevin.id).replies.length === 0 && inboxContents(data, emily.id).replies.length === 1)
  const seen = { ...data, replies: data.replies.map((r) => ({ ...r, seenAt: r.seenAt ?? '2026-12-01T10:00:00.000Z' })) }
  check('once seen, a reply leaves the Inbox and stays in its thread', inboxContents(seen).replies.length === 0 && conversations(seen).find((c) => c.id === withParent.id)!.replies.length === 1 && conversations(seen).find((c) => c.id === withParent.id)!.counts.unseen === 0)
  check('a firm with no replies has the Inbox and the threads it had before', inboxContents(seed).replies.length === 0 && conversations(seed).every((c) => c.replies.length === 0 && c.counts.unseen === 0))
}

// ── A message the counselor typed ("Write a message"), which has no template ──
{
  const seed = buildSeed()
  const student = seed.students[0]
  const parent = student.parents[0]
  const typed: MessageDraft = { id: 'typed', studentId: student.id, batchId: 'b', toKind: 'parent', parentId: parent.id, toName: parent.name, channel: parent.channel, language: parent.language, kind: 'parent_report', body: 'Hello.', status: 'draft', createdAt: new Date().toISOString() }
  const data: AppData = { ...seed, messageDrafts: [typed] }
  const item = messageDraftApproval(data, typed)
  check('a typed message says it was written by the counselor, not that it came from a template', item.sourceLabel === 'Written by you' && !/template/.test(item.sourceLine ?? ''), item.sourceLine)
  check('…sits in the Inbox under its student, not under a template’s name', approvalGroups([item])[0]?.groupName === undefined)
  check('…waits in that parent’s conversation as a draft', (conversations(data).find((c) => c.id === `parent:${student.id}:${parent.id}`)?.counts.drafts ?? 0) === (conversations(seed).find((c) => c.id === `parent:${student.id}:${parent.id}`)?.counts.drafts ?? 0) + 1)
  const made = messageDraftApproval(data, { ...typed, templateId: 'gone' })
  check('a draft from a template still names a template', /template/.test(made.sourceLabel) && Boolean(made.groupName))
}

// ── Today ───────────────────────────────────────────────────────────────────
{
  const at = (h: number) => new Date(2026, 11, 1, h, 0)
  check('the greeting follows the clock', greeting(at(8)) === 'Good morning' && greeting(at(12)) === 'Good afternoon' && greeting(at(17)) === 'Good afternoon' && greeting(at(18)) === 'Good evening')
  check('the day in one sentence', daySentence({ meetings: 2, toReview: 5, attention: 3 }) === '2 meetings today, 5 to review, 3 students behind or slipping.', daySentence({ meetings: 2, toReview: 5, attention: 3 }))
  check('…in the singular', daySentence({ meetings: 1, toReview: 0, attention: 1 }) === '1 meeting today, nothing to review, 1 student behind or slipping.')
  check('…and it says so plainly when all three are zero', daySentence({ meetings: 0, toReview: 0, attention: 0 }) === 'No meetings today, nothing to review, and no student is behind or slipping.')

  const seed = buildSeed()
  const today = '2026-12-01'
  const [a, b, c, d] = seed.students
  let n = 0
  const task = (studentId: string, owner: Task['owner'], due: number, extra: Partial<Task> = {}): Task => ({ id: `t${++n}`, studentId, title: `Task ${n}`, category: 'other', owner, dueDate: addDays(today, due), status: 'todo', createdOn: today, source: 'counselor', attachments: [], ...(owner === 'parent' ? { ownerParentId: seed.students.find((s) => s.id === studentId)!.parents[0]?.id } : {}), ...extra } as Task)
  const tasks = [task(a.id, 'student', -9), task(a.id, 'parent', 4), task(b.id, 'parent', -2), task(c.id, 'counselor', 2), task(d.id, 'student', 20), task(d.id, 'student', -30, { status: 'done' })]
  const sent = '2026-11-28T10:00:00Z'
  const data: AppData = { ...seed, tasks, outbox: [{ id: 'o1', taskId: tasks[2].id, sentAt: sent } as OutboxMessage], students: seed.students.map((s, i) => (i === 4 ? { ...s, archived: true } : s)) }
  const counts = followUpCounts(data, today)
  check('the Follow-ups tile counts open tasks that wait on a student or a parent, and how many are late', counts.open === 4 && counts.overdue === 2, JSON.stringify(counts))
  check('lateness is late, within three days, or later', latenessOf({ dueDate: addDays(today, -1) }, today) === 'late' && latenessOf({ dueDate: today }, today) === 'soon' && latenessOf({ dueDate: addDays(today, 3) }, today) === 'soon' && latenessOf({ dueDate: addDays(today, 4) }, today) === 'later')

  // followUps reads each student's summary, which is worked out against the real clock: test its order and its fields on rows built here.
  const all = summarizeAll(seed)
  const rows = followUps(seed, all)
  check('follow-ups have one row for each student who is waiting on someone', rows.length === all.filter((s) => s.waitingOn).length && new Set(rows.map((r) => r.student.id)).size === rows.length)
  check('…the most overdue first', rows.every((r, i) => i === 0 || rows[i - 1].daysLate >= r.daysLate), rows.map((r) => r.daysLate).join())
  check('…each with who it waits on and the edge its lateness gives it', rows.every((r) => r.label.length > 0 && r.lateness === latenessOf(r.task) && (r.daysLate > 0) === (r.lateness === 'late')))
  const reminded = seed.tasks.find((t) => rows.some((r) => r.task.id === t.id))!
  check('…and when it was last reminded', followUps({ ...seed, outbox: [{ id: 'o', taskId: reminded.id, sentAt: sent } as OutboxMessage] }, all).find((r) => r.task.id === reminded.id)?.remindedAt === sent)

  const meeting = (id: string, studentId: string, date: string, time: string, extra: Partial<Meeting> = {}): Meeting => ({ id, studentId, title: id, date, time, durationMin: 30, status: 'scheduled', ...extra })
  const meetings = [meeting('later', a.id, today, '16:00'), meeting('morning', b.id, today, '09:00'), meeting('old', c.id, addDays(today, -2), '15:00'), meeting('tomorrow', d.id, addDays(today, 1), '10:00'), meeting('held', d.id, today, '08:00', { status: 'completed', transcript: 'notes' })]
  const day = meetingsForToday({ ...seed, meetings }, new Date(2026, 11, 1, 12, 0), today)
  const event = (id: string, date: string, time?: string) => ({ id, title: id, date, time, cancelled: false })
  const schedule = todaySchedule(day.list, [event('lunch', today, '12:30'), event('holiday', today), event('other-day', addDays(today, 1), '09:00'), { ...event('off', today, '11:00'), cancelled: true }], today)
  check('the schedule puts meetings held and not logged first, then today in time order with Google events', schedule.entries.map((e) => e.key).join() === 'old,morning,g:holiday,g:lunch,later', schedule.entries.map((e) => e.key).join())
  check('…marks the unlogged ones, and counts tomorrow apart', schedule.entries.filter((e) => e.kind === 'meeting' && e.unlogged).length === 2 && schedule.tomorrow === 1)
  // A logged meeting is not still to come.
  {
    const logged = [
      meeting('at-four-logged-at-two', a.id, today, '16:00', { status: 'completed', transcript: 'Talked about the essay.' }),
      meeting('never-scheduled', b.id, today, '16:00', { status: 'completed', transcript: 'Notes.' }),
      meeting('later-no-notes', c.id, today, '17:00'),
      meeting('held-blank-notes', d.id, today, '08:00', { status: 'completed', transcript: '  ' }),
    ]
    const at2 = meetingsForToday({ ...seed, meetings: logged }, new Date(2026, 11, 1, 14, 0), today)
    const keys = at2.list.map((m) => m.meeting.id).join()
    check('a meeting with notes leaves Today’s schedule, even with its time still ahead; one with no notes stays', keys === 'held-blank-notes,later-no-notes', keys)
    check('…and the Meetings number counts only what is left', at2.list.filter((m) => m.when === 'today').length === 2)
    check('…a held meeting with blank notes still asks to be logged', todaySchedule(at2.list, [], today).entries.find((e) => e.key === 'held-blank-notes' && e.kind === 'meeting' && e.unlogged) !== undefined)
    check('…and no row left on the schedule is a logged meeting, so none is offered Brief or Open', at2.list.every((m) => !isLogged(m.meeting)) && isLogged({ transcript: 'x' }) && !isLogged({ transcript: ' ' }) && !isLogged({}))
  }

  const load = caseload(all)
  check('the caseload lists every status with its count and share', load.total === all.length && load.parts.map((p) => p.status).join() === 'behind,slipping,on_track,new' && load.parts.reduce((x, p) => x + p.count, 0) === all.length && Math.abs(load.parts.reduce((x, p) => x + p.share, 0) - 1) < 1e-9)
  const years = classYears(all)
  check('…and narrows to one class year', years.length > 1 && caseload(all, years[0]).total === all.filter((s) => s.student.gradYear === years[0]).length && years.join() === [...years].sort().join())
  check('an empty caseload has shares of zero, not a division by nothing', caseload([]).parts.every((p) => p.share === 0 && p.count === 0))
  check('a share reads as a whole percent, and never as nothing when there is something', shareText(0.333) === '33%' && shareText(0) === '0%' && shareText(0.004) === '<1%')

  const college = (id: string, studentId: string, due: number | undefined, status: CollegeApp['status'] = 'in_progress'): CollegeApp => ({ id, studentId, name: `College ${id}`, plan: 'RD', deadline: due === undefined ? undefined : addDays(today, due), status, fit: 'Target' })
  const colleges = [college('1', a.id, 14), college('2', b.id, 14), college('3', a.id, 15), college('4', a.id, 61), college('5', a.id, -1), college('6', a.id, 30, 'submitted'), college('7', a.id, undefined), college('8', seed.students[4].id, 20)]
  const season = seasonLine({ ...data, colleges }, today)
  check('the season runs from August to May and knows where today is', season.start === '2026-08-01' && season.end === '2027-05-31' && season.today > 0.39 && season.today < 0.42 && season.months.length === 10 && season.months[0].label === 'Aug' && season.months[0].at === 0, String(season.today))
  check('a tick for each day in the next 60 with an open application due, students named', season.ticks.length === 2 && season.ticks[0].deadlines.length === 2 && season.ticks[1].deadlines[0].college === 'College 3 RD' && season.ticks.every((t) => t.at > season.today), JSON.stringify(season.ticks.map((t) => [t.date, t.deadlines.length])))
  check('with no deadlines the line has only today', seasonLine({ ...data, colleges: [] }, today).ticks.length === 0)
  check('June and July belong to the year about to start', seasonLine(data, '2027-06-15').start === '2027-08-01' && seasonLine(data, '2027-06-15').today === 0 && seasonLine(data, '2027-05-31').today === 1)
  check('ticks too close to tell apart are one stop', tickStops(season.ticks).length === 1 && tickStops([{ date: 'a', at: 0.1, deadlines: [] }, { date: 'b', at: 0.2, deadlines: [] }]).length === 2)

  check('the assistant card counts its own pending drafts and the briefs ready for today', (() => {
    const brief = { agenda: [], questions: [], source: { kind: 'placeholder' as const, reason: 'test' }, preparedOn: today }
    const r = assistantReady({ ...seed, meetings: [meeting('x', a.id, today, '10:00', { brief }), meeting('y', a.id, addDays(today, 1), '10:00', { brief }), meeting('z', b.id, today, '11:00')], agentProposals: [{ id: 'p', studentId: a.id, threadId: 't', kind: 'task', payload: {}, rationale: '', sources: [], status: 'pending', createdAt: sent }, { id: 'q', studentId: a.id, threadId: 't', kind: 'task', payload: {}, rationale: '', sources: [], status: 'approved', createdAt: sent }] } as AppData, today)
    return r.drafts === 1 && r.briefs === 1
  })())

  // Quick find
  const kevin = seed.students[0]
  const found = quickFind(seed, kevin.firstName)
  check('quick find groups what it finds, students first', found[0]?.name === 'Students' && found[0].results[0].to === `/app/students/${kevin.id}`)
  check('…finds a parent, a task, a meeting and a file by name', (() => {
    const parent = kevin.parents[0]
    const t = seed.tasks.find((x) => x.status !== 'done')!
    const m = seed.meetings[0]
    const f = seed.documents[0]
    const names = (q: string) => quickFind(seed, q).map((g) => g.name)
    return names(parent.name).includes('Parents') && names(t.title).includes('Tasks') && names(m.title).includes('Meetings') && names(f.title ?? f.name).includes('Files')
  })())
  check('…every word must match, in any order, whatever the case', quickFind(seed, `${kevin.lastName.toUpperCase()} ${kevin.firstName.toLowerCase()}`)[0]?.results[0]?.label === `${kevin.firstName} ${kevin.lastName}` && quickFind(seed, `${kevin.firstName} zzzz`).length === 0)
  check('…an empty box finds nothing, and a group is cut to its limit with the whole count kept', quickFind(seed, '  ').length === 0 && quickFind(seed, 'a', 2).every((g) => g.results.length <= 2 && g.total >= g.results.length) && quickFind(seed, 'a', 2).some((g) => g.total > 2))
  const archived: AppData = { ...seed, students: seed.students.map((s) => (s.id === kevin.id ? { ...s, archived: true } : s)) }
  check('…an archived student, and what is theirs, is not found', quickFind(archived, kevin.firstName).every((g) => g.results.every((r) => !r.to.includes(kevin.id))))
  check('…a done task is not found', (() => {
    const done = seed.tasks.find((t) => t.status === 'done')
    return !done || !quickFind(seed, done.title).some((g) => g.name === 'Tasks' && g.results.some((r) => r.key === `t:${done.id}`))
  })())
}

// ── Inbox: tabs, search and sort ────────────────────────────────────────────
{
  const seed = buildSeed()
  const [kevin, emily] = seed.students
  const item = (key: string, kind: ApprovalItem['kind'], extra: Partial<ApprovalItem> = {}): ApprovalItem => ({ key, kind, studentId: kevin.id, sourceKey: 's', sourceLabel: 'Source', sourceLine: 'Source line', preview: `Text of ${key}`, isSend: false, sortAt: '2026-11-20', ...extra })
  const sends: ApprovalItem['kind'][] = ['weekly_text', 'weekly_parent', 'reminder', 'parent_update', 'report', 'recap', 'agent_message', 'agent_parent_update', 'template_message']
  const rest: ApprovalItem['kind'][] = ['notes', 'task', 'profile', 'remember', 'essay', 'agent_task', 'agent_profile_change', 'agent_meeting_times', 'agent_schedule_meeting', 'agent_apply_template', 'agent_task_change', 'agent_add_college']
  check('“To send” is every kind that queues or hands over a message', sends.every((k) => tabOfApproval({ kind: k, isSend: false }) === 'send'))
  check('…and anything else marked as a send', tabOfApproval({ kind: 'task', isSend: true }) === 'send')
  check('“From meetings” is the rest of the approvals', rest.every((k) => tabOfApproval({ kind: k, isSend: false }) === 'meetings'))

  const doc = (id: string, studentId: string, title: string, addedOn: string): StudentDocument => ({ id, studentId, name: `${title}.pdf`, title, kind: 'other', category: 'other', addedOn, addedBy: 'counselor' })
  const c = {
    approvals: [
      item('a', 'reminder', { isSend: true, toName: 'Zhang Wei', sortDue: '2026-11-25', sortAt: '2026-12-01' }),
      item('b', 'task', { sortAt: '2026-11-28T10:00:00Z' }),
      item('c', 'report', { isSend: true, studentId: emily.id, toName: 'Chen Chih-hao', preview: 'Hello about the supplement', sortAt: '2026-11-10' }),
      item('d', 'reminder', { isSend: true, studentId: emily.id, sortDue: '2026-11-20', sortAt: '2026-12-01' }),
      item('e', 'notes', { sortAt: '2026-11-30T09:00:00Z' }),
    ],
    toFile: [doc('f1', kevin.id, 'Scan of transcript', '2026-11-29')],
    toCheck: [doc('f2', emily.id, 'AP scores', '2026-11-05')],
    listDrafts: [{ id: 'l1', studentId: kevin.id, status: 'draft', createdAt: '2026-11-15T00:00:00Z' }] as AppData['collegeListDrafts'],
    replies: [] as AppData['replies'],
  }
  const counts = tabCounts(c)
  check('the tabs count what they hold, and All is the Inbox count', counts.all === inboxSize(c) && counts.send === 3 && counts.meetings === 2 && counts.files === 2 && counts.lists === 1 && counts.send + counts.meetings + counts.files + counts.lists === counts.all, JSON.stringify(counts))
  check('each tab holds only its own, and All holds everything', INBOX_TABS.every((t) => inboxSize(inTab(c, t.key)) === counts[t.key]) && inTab(c, 'files').approvals.length === 0 && inTab(c, 'send').toFile.length === 0 && inTab(c, 'all') === c)

  const found = (q: string) => searchInbox(seed, c, q)
  check('search finds by the student’s name', found(emily.firstName).approvals.map((i) => i.key).join() === 'c,d' && found(emily.firstName).toCheck.length === 1 && found(emily.firstName).toFile.length === 0)
  check('…by who it goes to', found('zhang wei').approvals.some((i) => i.key === 'a') && found('chih-hao').approvals.map((i) => i.key).join() === 'c')
  check('…by the kind', found('reminder').approvals.map((i) => i.key).join() === 'a,d' && found('Parent update').approvals.map((i) => i.key).join() === 'c')
  check('…by the text of the draft, every word in any order', found('supplement hello').approvals.map((i) => i.key).join() === 'c' && inboxSize(found('supplement zzz')) === 0)
  check('…a file by its title, and nothing typed changes nothing', found('transcript').toFile.length === 1 && found('transcript').approvals.length === 0 && found('  ') === c)
  check('the counts follow the search', tabCounts(found(emily.firstName)).send === 2 && tabCounts(found(emily.firstName)).files === 1 && tabCounts(found(emily.firstName)).lists === 0)

  const order = (sort: 'urgent' | 'newest' | 'oldest') => inboxFlat(seed, c, sort).map((r) => r.key).join()
  check('most urgent first: the earliest due date, then what has none, newest first', order('urgent') === 'd,a,e,file:f1,b,list:l1,c,file:f2', order('urgent'))
  check('newest first, and oldest first is the reverse reading', order('newest').startsWith('a,d,e,file:f1,b') && order('oldest').startsWith('file:f2,c,list:l1'), `${order('newest')} / ${order('oldest')}`)
  check('a flat row names its student, and nothing is dropped', inboxFlat(seed, c, 'newest').length === inboxSize(c) && inboxFlat(seed, c, 'newest')[0].who.startsWith(`${kevin.firstName} ${kevin.lastName}`))
  check('by student is still the grouped order, with every row in it', inboxGroups(seed, c).flatMap((g) => g.rows).length === inboxSize(c))

  // By student: one group for each student, whatever the drafts came from.
  const mixed = {
    ...c,
    approvals: [
      item('n', 'notes', { sourceKey: 'meeting-1', sortAt: '2026-11-30T09:00:00Z' }),
      item('r1', 'reminder', { sourceKey: 'reminders', isSend: true, sortDue: '2026-11-28', sortAt: '2026-12-01' }),
      item('t', 'task', { sourceKey: 'meeting-2', sortAt: '2026-11-20T09:00:00Z' }),
      item('r2', 'reminder', { sourceKey: 'reminders', isSend: true, sortDue: '2026-11-21', sortAt: '2026-12-01' }),
      item('x', 'report', { studentId: emily.id, sourceKey: 'report', isSend: true, sortAt: '2026-11-29' }),
      item('m1', 'template_message', { sourceKey: 'batch-1', groupName: 'Early deadline nudge', isSend: true, sortAt: '2026-11-27' }),
      item('m2', 'template_message', { studentId: emily.id, sourceKey: 'batch-1', groupName: 'Early deadline nudge', isSend: true, sortAt: '2026-11-27' }),
    ],
  }
  const grouped = inboxGroups(seed, mixed, '2026-12-01')
  const ofKevin = grouped.filter((g) => g.studentId === kevin.id)
  check('by student: one heading for each student, however many sources', ofKevin.length === 1 && grouped.filter((g) => g.studentId === emily.id).length === 1 && ofKevin[0].name === `${kevin.firstName} ${kevin.lastName}` && !('source' in ofKevin[0]), grouped.map((g) => `${g.name}:${g.rows.length}`).join(' | '))
  check('…its rows the most late first, then the newest', ofKevin[0].rows.map((r) => r.key).join() === 'r2,r1,n,t', ofKevin[0].rows.map((r) => r.key).join())
  const batch = grouped.find((g) => g.id === 'batch-1')
  check('…a template’s batch keeps its own group, under the template’s name, each row naming its student', batch?.name === 'Early deadline nudge' && batch.rows.length === 2 && batch.studentId === undefined && batch.rows[0].who.startsWith(kevin.firstName))
  check('…files and college list drafts after, and nothing dropped', grouped.at(-2)?.id === 'files' && grouped.at(-1)?.id === 'lists' && grouped.flatMap((g) => g.rows).length === inboxSize(mixed))

  const withCounts = INBOX_TABS.map((t) => ({ ...t, count: t.key === 'all' ? 5 : t.key === 'send' ? 5 : 0 }))
  check('a tab with nothing in it is hidden, except All and the one chosen', visibleTabs(withCounts, 'all').map((t) => t.key).join() === 'all,send' && visibleTabs(withCounts, 'files').map((t) => t.key).join() === 'all,send,files' && visibleTabs(INBOX_TABS.map((t) => ({ ...t, count: 0 })), 'all').map((t) => t.key).join() === 'all')

  check('a row says how late its task is, once the due date has passed', lateBy({ sortDue: '2026-11-25' }, '2026-12-01') === 6 && lateBy({ sortDue: '2026-12-01' }, '2026-12-01') === undefined && lateBy({ sortDue: '2026-12-05' }, '2026-12-01') === undefined && lateBy({}, '2026-12-01') === undefined)
  const live = inboxContents(seed)
  const lateRow = live.approvals.find((i) => lateBy(i) !== undefined)
  check('…and the sample’s late reminders carry it on the row', !lateRow || approvalRow(seed, lateRow).daysLate === lateBy(lateRow))
}

// ── Students: views and sorting ─────────────────────────────────────────────
{
  const row = (name: string, extra: { status?: StudentSummary['status']; year?: number; owner?: 'student' | 'parent' | 'counselor'; due?: string; done?: number; total?: number; deadline?: string; met?: string; review?: number } = {}): StudentSummary =>
    ({
      student: { id: name, firstName: name, lastName: 'Sample', gradYear: extra.year ?? 2027 },
      status: extra.status ?? 'on_track',
      reasons: [],
      progress: { done: extra.done ?? 0, total: extra.total ?? 0, late: 0 },
      open: 0,
      nextDeadline: extra.deadline ? { id: 'd', studentId: name, date: extra.deadline, label: 'Deadline', kind: 'task', late: false } : undefined,
      waitingOn: extra.owner ? { task: { id: `t-${name}`, dueDate: extra.due ?? '2026-12-10' }, owner: extra.owner, label: 'Someone', daysLate: 0 } : undefined,
      lastMeeting: extra.met ? { date: extra.met } : undefined,
      pendingApprovalCount: extra.review ?? 0,
    }) as unknown as StudentSummary
  const rows = [
    row('Cara', { status: 'behind', owner: 'parent', due: '2026-11-20', done: 1, total: 4, deadline: '2026-12-20', met: '2026-10-01', review: 2 }),
    row('Abel', { status: 'on_track', owner: 'student', due: '2026-12-05', done: 3, total: 4, deadline: '2026-12-03', met: '2026-11-28', year: 2028 }),
    row('Bea', { status: 'slipping', owner: 'counselor', due: '2026-11-28', done: 2, total: 4, review: 5 }),
    row('Dov', { status: 'new', year: 2028 }),
  ]
  const views = studentViews(rows)
  const count = (key: string) => views.find((v) => v.key === key)?.count
  check('the views are the fixed five, then one for each class year, with counts', views.map((v) => v.key).join() === 'all,attention,parent,student,me,class-2027,class-2028' && count('all') === 4 && count('attention') === 2 && count('parent') === 1 && count('student') === 1 && count('me') === 1 && count('class-2027') === 2 && count('class-2028') === 2, views.map((v) => `${v.key}:${v.count}`).join())
  check('a view holds exactly the students it counts', views.every((v) => rows.filter((s) => inView(s, v.key)).length === v.count) && inView(rows[0], 'parent') && !inView(rows[3], 'student'))
  check('a view’s label reads as a tab', views.find((v) => v.key === 'class-2028')?.label === 'Class of 2028' && views[1].label === 'Behind or slipping')

  const names = (key?: Parameters<typeof sortStudents>[1], dir?: 'asc' | 'desc') => sortStudents(rows, key, dir).map((s) => s.student.firstName).join()
  check('with no sort the order given is kept: most urgent first', names() === 'Cara,Abel,Bea,Dov' && sortStudents(rows) !== rows)
  check('by student, A to Z and back', names('student') === 'Abel,Bea,Cara,Dov' && names('student', 'desc') === 'Dov,Cara,Bea,Abel')
  check('by status: behind, slipping, just onboarded, on track', names('status') === 'Cara,Bea,Dov,Abel')
  check('by progress: the least done first, and a student with no tasks last either way', names('progress') === 'Cara,Bea,Abel,Dov' && names('progress', 'desc') === 'Abel,Bea,Cara,Dov')
  check('by next deadline: the soonest first, none last', names('deadline') === 'Abel,Cara,Bea,Dov' && names('deadline', 'desc') === 'Cara,Abel,Bea,Dov')
  check('by waiting on: the most overdue first, nothing open last', names('waiting') === 'Cara,Bea,Abel,Dov')
  check('by last meeting: the longest ago first, never met last', names('meeting') === 'Cara,Abel,Bea,Dov' && names('meeting', 'desc') === 'Abel,Cara,Bea,Dov')
  check('by to review: the most first when first pressed', firstDir('review') === 'desc' && names('review') === 'Bea,Cara,Abel,Dov' && names('review', 'asc') === 'Abel,Dov,Cara,Bea' && firstDir('student') === 'asc')
  check('only a known column is a sort', isStudentSort('waiting') && !isStudentSort('name') && !isStudentSort(null))

  const today = '2026-12-01'
  check('the last meeting in words, in the alert colour past 30 days', lastMeetingText('2026-11-19', today).text === '12 days ago' && !lastMeetingText('2026-11-19', today).alert && !lastMeetingText('2026-11-01', today).alert && lastMeetingText('2026-10-31', today).alert && lastMeetingText('2026-11-30', today).text === 'Yesterday' && lastMeetingText(today, today).text === 'Today' && lastMeetingText(undefined, today).text === 'No meeting yet' && !lastMeetingText(undefined, today).alert)

  const all = summarizeAll(buildSeed())
  check('on the sample caseload every student is in All and in exactly one class year', studentViews(all)[0].count === all.length && studentViews(all).filter((v) => v.key.startsWith('class-')).reduce((n, v) => n + v.count, 0) === all.length)
  check('…and sorting drops nobody', isStudentSort('deadline') && sortStudents(all, 'deadline').length === all.length && sortStudents(all, 'meeting', 'desc').length === all.length)
}

// ── Getting started, and telling invented students from real ones ───────────
{
  const seed = buildSeed()
  const empty: AppData = { ...seed, students: [], tasks: [], meetings: [], reports: [], outbox: [], messageDrafts: [], weeklyTexts: [] }
  const keys = (g: ReturnType<typeof gettingStarted>) => g.steps.map((s) => `${s.key}:${s.done ? 1 : 0}`).join(' ')
  check('an empty firm has five steps and none ticked', keys(gettingStarted(empty, false)) === 'student:0 parent:0 google:0 meeting:0 approve:0' && !gettingStarted(empty, false).finished && gettingStarted(empty, false).parentFor === undefined)
  check('…four when the server has no Google, and Google connected does not finish the list', gettingStarted(empty, undefined).steps.length === 4 && gettingStarted(empty, true).steps[2].done && !gettingStarted(empty, true).finished)

  const nora = { ...seed.students[0], id: 's-nora', firstName: 'Nora', lastName: 'Vale', email: 'nora@example.com', parents: [] }
  const one: AppData = { ...empty, students: [nora] }
  check('a student ticks the first row only, and the parent row opens that student', keys(gettingStarted(one, undefined)) === 'student:1 parent:0 meeting:0 approve:0' && gettingStarted(one, undefined).parentFor === 's-nora')
  const withParent: AppData = { ...empty, students: [{ ...nora, parents: seed.students[0].parents.slice(0, 1) }, { ...nora, id: 's-two' }] }
  check('a parent ticks the second row, and the next one to get a parent is the student without one', gettingStarted(withParent, undefined).steps[1].done && gettingStarted(withParent, undefined).parentFor === 's-two')
  const meeting: Meeting = { id: 'm', studentId: 's-nora', title: 'Check-in', date: '2026-12-01', time: '16:00', durationMin: 45, status: 'completed' }
  check('a scheduled meeting or one with no notes does not tick "Log a meeting"; notes do', !gettingStarted({ ...one, meetings: [meeting, { ...meeting, transcript: '  ' }] }, undefined).steps[2].done && gettingStarted({ ...one, meetings: [{ ...meeting, transcript: 'Talked about the essay.' }] }, undefined).steps[2].done)
  const drafted: Meeting = { ...meeting, transcript: 'Notes', recap: { summary: 'S', nextSteps: [], review: 'pending' } }
  check('a draft waiting does not tick "Approve your first draft"; an approved one does', !gettingStarted({ ...one, meetings: [drafted] }, undefined).steps[3].done && gettingStarted({ ...one, meetings: [{ ...drafted, recap: { ...drafted.recap!, review: 'approved' } }] }, undefined).steps[3].done)
  check('a done list needs every required row: the sample caseload is finished without Google', gettingStarted(seed, false).finished)
  const listSource = readFileSync(new URL('../src/components/today/GettingStarted.tsx', import.meta.url), 'utf8')
  // B7: the count waits for Google, the last tick is said once, and a greyed button says why.
  check('while Google’s state is loading its row is left out and the list says it is waiting, so no count is drawn', gettingStarted(empty, 'loading').waiting && gettingStarted(empty, 'loading').steps.length === 4 && !gettingStarted(empty, false).waiting && !gettingStarted(empty, undefined).waiting)
  check('…and the screen draws no count then', /count=\{allDone \|\| steps\.waiting \? undefined/.test(listSource))
  check('with no student, "Add parent" and "Log meeting" say why in text; with one they do not', gettingStarted(empty, false).steps.filter((s) => s.blocked === NEEDS_A_STUDENT).map((s) => s.key).join() === 'parent,meeting' && gettingStarted(one, false).steps.every((s) => !s.blocked) && listSource.includes('aria-describedby') && !listSource.includes('title="Add a student first"'))
  {
    const open = { finished: false }
    const shut = { finished: true }
    check('the list shows while a required row is open', gettingStartedView(open, { hidden: false, seen: false, finished: false }) === 'steps')
    check('the last tick shows "You are set up." once, on a device that saw the list unfinished', gettingStartedView(shut, { hidden: false, seen: true, finished: false }) === 'done' && gettingStartedView(shut, { hidden: false, seen: true, finished: true }) === 'none')
    check('a firm already finished when this device first saw it (the sample) is told nothing', gettingStartedView(shut, { hidden: false, seen: false, finished: false }) === 'none')
    check('Hide ends it, finished or not', gettingStartedView(open, { hidden: true, seen: true, finished: false }) === 'none' && gettingStartedView(shut, { hidden: true, seen: true, finished: false }) === 'none')
  }

  {
    const real = { students: [{ firstName: 'Nora', lastName: 'Vale', email: 'nora.vale@example.com' }], meetings: [], tasks: [] }
    check('the sample loads only into a firm with nothing of its own', canLoadSample({ students: [], meetings: [], tasks: [] }) && !canLoadSample(real) && !canLoadSample({ students: [], meetings: [{}], tasks: [] }) && !canLoadSample({ students: [], meetings: [], tasks: [{}] }))
    check('Reset demo is allowed only while every student is invented', canResetDemo({ students: seed.students }) && !canResetDemo(real) && !canResetDemo({ students: [...seed.students, real.students[0]] }) && !canResetDemo({ students: [] }))
    const store = readFileSync(new URL('../src/store/store.ts', import.meta.url), 'utf8')
    check('…and the store refuses both itself, whatever screen offered them', /loadSample: \(\) => \{\s*\/\/[^\n]*\n\s*if \(!canLoadSample\(get\(\)\.data\)\)/.test(store) && /resetDemo: \(\) => \{\s*\/\/[^\n]*\n\s*if \(!canResetDemo\(get\(\)\.data\)\)/.test(store))
  }
  {
    // The preview's switches cannot reach a real firm: nothing the app loads imports the preview, and the app's page loads only its own entry.
    const list = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []))
    const importsPreview = list('src').filter((f) => /from ['"][./]*preview[.\w]*['"]/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')))
    const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    check('no file of the app imports the preview, and index.html loads only src/main.tsx', importsPreview.length === 0 && [...page.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]).join() === '/src/main.tsx', importsPreview.join())
  }
  check('on a phone the meeting review names the student once: Change sits on their own row, and the bar above is there only while choosing', (() => { const m = readFileSync(new URL('../src/screens/counselor/Meetings.tsx', import.meta.url), 'utf8'); return m.includes('{!laptop && selected && changing && (') && /change=\{\s*laptop \? undefined/.test(m) })())
  check('every student in the sample is known as invented', seed.students.length === 10 && seed.students.every(isSampleStudent) && allSampleStudents(seed.students) && hasSampleStudents(seed.students))
  check('a student a counselor typed is not, and one real student ends "all invented"', !isSampleStudent(nora) && !allSampleStudents([...seed.students, nora]) && hasSampleStudents([...seed.students, nora]))
  check('an empty firm has no invented students and is not "all invented"', !hasSampleStudents([]) && !allSampleStudents([]))
  check('a sample student renamed, or with the email changed or removed, counts as real', !isSampleStudent({ ...seed.students[0], firstName: 'Kevyn' }) && !isSampleStudent({ ...seed.students[0], email: 'k@example.org' }) && !isSampleStudent({ ...seed.students[0], email: undefined }))
}

// ── The shell on a phone, and rows that scroll ──────────────────────────────
{
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const layout = read('components/Layout.tsx')
  const ui = read('components/ui.tsx')
  check('there is no floating New button: New is an icon beside Search at the top of the page', !layout.includes('data-new-round') && !read('index.css').includes('data-new-round') && /data-page-quick[\s\S]{0,400}label="New"[\s\S]{0,400}label="Search"/.test(layout))
  check('the dot beside "Assistant" says what it means, on hover and to a screen reader', /role="img" aria-label=\{AI_OFF\} title=\{AI_OFF\}/.test(layout))
  {
    // The page's column: 1040px and held left up to a 1440px window (nothing moves there); wider, centred, its cap growing with the window to 1360px.
    const css = read('index.css')
    const column = css.slice(css.indexOf('@utility page-column {'), css.indexOf('}', css.indexOf('@media (width > 90rem)', css.indexOf('@utility page-column {'))) + 1)
    check('the page column is one class: 1040px up to 1440px, then centred with the cap clamp(1040px, 62vw, 1360px)', /max-width: 1040px;\s*@media \(width > 90rem\) \{\s*max-width: clamp\(1040px, 62vw, 1360px\);\s*margin-inline: auto;/.test(column))
    check('…the layout’s page column carries it, and no page repeats 1040px for its width', /className="page-content page-column flex flex-col gap-8"/.test(layout) && !/max-w-\[1040px\]|max-w-260\b/.test(layout + read('components/RequireFirm.tsx') + read('screens/counselor/EssayQueue.tsx') + read('components/essays/workspace/EssayHomeView.tsx')) && read('components/RequireFirm.tsx').includes('page-column'))
  }
  check('tabs, the Settings sections and the Messages filters scroll in the same row', ui.includes('<ScrollRow listRef={list}') && read('screens/counselor/Settings.tsx').includes('<ScrollRow') && read('components/messages/ConversationList.tsx').includes('<ScrollRow'))
  check('a page header folds its buttons through one component, on Today and the student page too', ui.includes('<HeaderActions help={help} menu={menu}') && read('screens/counselor/Today.tsx').includes('<HeaderActions') && read('screens/counselor/StudentPage.tsx').includes('<HeaderActions'))
}

// ── Invented students are marked, and help says how ─────────────────────────
{
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const line = read('components/InventedLine.tsx')
  check('Today and Students show the same line about invented students, from one component', read('screens/counselor/Today.tsx').includes('<InventedLine') && read('screens/counselor/Students.tsx').includes('<InventedLine') && line.includes('These are invented students.') && line.includes('Remove them'))
  check('the line is not on the page for a firm with no invented students', /if \(invented === 0\) return null/.test(line))
  check('removing them asks first, saying how many go and that the counselor’s own stay', removeInventedQuestion(10, 2).includes('10 invented students') && removeInventedQuestion(10, 2).includes('The 2 students you added stay.') && removeInventedQuestion(1, 1).includes('The student you added stays.') && removeInventedQuestion(10, 0).includes('no students of your own'))
  check('someone who is not the owner is told who can remove them', line.includes('The firm’s owner can remove them.'))
  check('the sample is offered with the real way to remove it', read('components/today/GettingStarted.tsx').includes('press “Remove them” at the top of Today or Students'))
  const help = HELP_PAGES.map((page) => [page, pageHelp(page, { name: 'Emily' })] as const)
  check('every page’s "?" is three lines at most', help.every(([, lines]) => lines.length >= 1 && lines.length <= 3), help.filter(([, lines]) => lines.length > 3).map(([page]) => page).join(', '))
  check('…in plain sentences: no exclamation mark, no "simply", none over 40 words', help.every(([, lines]) => lines.every((l) => !/!|simply|just click/i.test(l) && l.split(/\s+/).length <= 40)), help.flatMap(([page, lines]) => lines.filter((l) => l.split(/\s+/).length > 40).map(() => page)).join(', '))
  check('every page with a header has a "?"', ['Today', 'Approvals', 'Students', 'ImportStudents', 'StudentPage', 'ListDraft', 'Meetings', 'Messages', 'Documents', 'Templates', 'Activity', 'Firm', 'Settings'].every((f) => read(`screens/counselor/${f}.tsx`).includes('<PageHelp page=')))
  const panel = read('components/agent/AgentPanel.tsx')
  check('an empty assistant thread on a firm with no students says to add one, with the button', panel.includes('Add a student first. Then ask about them here.') && panel.includes("runNew('student')"))
  check('an example request fills the box and does not send', /draft: prompt/.test(panel) && !/onClick=\{\(\) => submit\(prompt/.test(panel))
  // ── Two facts back on screen ───────────────────────────────────────────────
  {
    const server = (file: string) => readFileSync(new URL(`../server/${file}`, import.meta.url), 'utf8')
    const sorting = server('documentSorting.ts')
    const prompts = server('prompts.ts')
    const input = prompts.slice(prompts.indexOf('export interface SortPromptInput'), prompts.indexOf('export const SORT_PROMPT'))
    const fields = [...input.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]).join()
    check('what is sent to sort a file is what the server sends: these fields and no others', fields === 'filename,uploadedBy,folders,corrections,extractedText,hasFile,driveFolder', fields)
    check('…two pages of a PDF and 4,000 characters of text, as the sentence says', /PDF_PAGES = 2\b/.test(server('fileText.ts')) && /TEXT_CHARS = 4_000\b/.test(server('fileText.ts')) && SORTING_SENT.includes('first two pages') && SORTING_SENT.includes('first 4,000 characters'))
    check('…the sentence names each thing sent', ['file’s name', 'a student or a counselor added it', 'a photo', 'folders’ names and descriptions', 'titles of files you recently moved', 'Drive subfolder'].every((part) => SORTING_SENT.includes(part)))
    check('…and with the switch off nothing is sent: every path that asks the model checks the switch first', (sorting.match(/if \(!\(await sortsAutomatically\(/g) ?? []).length === 3 && (sorting.match(/await classifyDocument\(/g) ?? []).length === 5 && (sorting.match(/retrySuggestion\(/g) ?? []).length === 2 && SORTING_OFF === 'With this off, nothing is sent.')
    check('Settings, Folders says it in two lines beside the switch with the full list under “What is sent”, and /privacy says the same', /\{SORTING_SHORT\}[\s\S]{0,160}<Disclosure label="What is sent"[\s\S]{0,160}\{SORTING_SENT\}/.test(read('components/files/FolderSettings.tsx')) && SORTING_SHORT.endsWith(SORTING_OFF) && read('screens/Legal.tsx').includes('{SORTING_SENT}') && !read('screens/Legal.tsx').includes('the first pages of an imported file'))
    const calendar = server('google/calendar.ts')
    check('the Calendar row says "Never invites anyone.", and the server never sends a guest', CALENDAR_NO_GUESTS === 'Never invites anyone.' && read('components/google/GoogleAccount.tsx').includes('${CALENDAR_NO_GUESTS}') && /sendUpdates=\$\{SEND_UPDATES\}/.test(calendar) && calendar.includes('assertQuiet(url, body)') && SEND_UPDATES === 'none' && (() => { try { assertQuiet('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none', { summary: 'x', attendees: [{ email: 'guest@example.com' }] }); return false } catch { return true } })())
  }
  // ── Log meeting asks who ───────────────────────────────────────────────────
  check('Log meeting opened with nobody named, on a firm with several students, starts with no student', startingStudent(undefined, undefined, ['a', 'b', 'c']) === '')
  check('…a firm with one student has only one answer, and an empty firm none', startingStudent(undefined, undefined, ['a']) === 'a' && startingStudent(undefined, undefined, []) === '')
  check('…a student named by the page wins, then the student whose unsaved notes are on this device', startingStudent('b', 'c', ['a', 'b', 'c']) === 'b' && startingStudent(undefined, 'c', ['a', 'b', 'c']) === 'c')
  {
    const form = read('components/forms.tsx')
    check('…the button is off until one is chosen and says why in text', form.includes('disabled={tooLong || !student}') && form.includes('{CHOOSE_STUDENT}') && CHOOSE_STUDENT === 'Choose a student first.' && form.includes('if (!student) return'))
    check('…the student field has the focus then, and the first student in the list is never taken', form.includes('data-autofocus={asking || undefined}') && !form.slice(form.indexOf('export function LogMeetingModal')).includes('students[0]?.id'))
  }
  // ── The rule, in the same words in three places ────────────────────────────
  check('the rule is one sentence', APPROVE_RULE === 'Nothing from a meeting is sent until you approve it.')
  check('…under the notes box of Log meeting, at the top of an empty Inbox, and in Getting started’s last row',
    /data-approve-rule[^>]*>\s*\{APPROVE_RULE\}/.test(read('components/forms.tsx')) &&
      /data-approve-rule[^>]*>\{APPROVE_RULE\}/.test(read('screens/counselor/Approvals.tsx')) &&
      gettingStarted(buildSeed(), undefined).steps.at(-1)?.note === APPROVE_RULE &&
      read('components/today/GettingStarted.tsx').includes('{step.note}'))
  check('…and Log meeting does not also say it a second way', !read('components/forms.tsx').includes('Nothing is sent until you approve.'))
}

// ── Settings, How I work ────────────────────────────────────────────────────
{
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const settings = read('screens/counselor/Settings.tsx')
  const how = read('components/HowIWork.tsx')
  const panel = read('components/agent/AgentPanel.tsx')
  check('Settings lists How I work, at ?section=how', settings.includes("{ key: 'how', label: 'How I work' }") && settings.includes("section === 'how' && <HowIWork />") && how.includes("HOW_I_WORK_PATH = '/app/settings?section=how'"))
  check('…only where a profile can be kept, so it never looks saved when nothing was', /s\.key === 'how' \? profileKept === true/.test(settings) && read('services/profile.ts').includes('export const useProfileKept') && read('services/profileBackend.ts').includes("e.code === 'PGRST205'"))
  check('it says it is private, in these words', how.includes("HOW_I_WORK_PRIVATE = 'Only you see this.'") && /title="How I work" sub=\{HOW_I_WORK_PRIVATE\}/.test(how))
  check('one box with the label the brief gives, and its limit', how.includes('label="Anything the assistant should know about how you work"') && how.includes('maxLength={STATED_WORDS_MAX}'))
  check('up to three pasted messages, each tagged with who it was to and its language', how.includes('samples.length < SAMPLES_MAX') && how.includes('maxLength={SAMPLE_TEXT_MAX}') && how.includes('To a parent') && how.includes('To a student') && how.includes('LANGUAGE_LABEL[language]'))
  check('a save that did not land says so and keeps what was typed', /if \(!ok\) return setProblem\(NOT_SAVED\)/.test(how) && how.includes('This was not saved.'))
  check('every learned sentence has Forget this, and Forget everything asks first', how.includes('learnedSentences(learned, students)') && how.includes('Forget this') && /confirm\(\{ title: 'Forget everything\?'/.test(how) && how.includes('What you typed above stays.'))
  check('a forgotten value is said to stay forgotten for 30 days', how.includes('is not counted again for {FORGET_DAYS} days'))
  check('what was stopped can be turned back on', how.includes('Stopped: ${OBSERVATION_LABEL[item.kind]}') && how.includes('Turn back on'))
  check('the section talks to nothing but the counselor’s own profile', !/supabase|fetch\(|agentClient|services\/ai/.test(how))
  check('the assistant’s empty thread offers it once, as a link and not a request', panel.includes('{howOffer && <HowIWorkOffer') && how.includes('Tell me how you work') && how.includes('to={HOW_I_WORK_PATH}') && /saveStated\(\{ offered: true \}\)/.test(how) && /kept === true && \(!offered \|\| offeredHere\)/.test(how))
  check('…and not on a firm with no students', panel.indexOf('{howOffer && <HowIWorkOffer') > panel.indexOf('showSuggestions && !noStudents'))
  check('the Settings help names it and is still three lines', pageHelp('settings').length === 3 && pageHelp('settings')[0].includes('how you work'))
}

// ── Meetings: the weeks in the list, and a meeting opened from the Calendar ──
{
  // Friday Dec 4, 2026. Weeks run Monday to Sunday, as on the Calendar.
  const friday = '2026-12-04'
  check('a meeting by Sunday is this week, including today', weekOf('2026-12-04', friday) === 'this' && weekOf('2026-12-06', friday) === 'this')
  check('Monday to Sunday of the week after is next week', weekOf('2026-12-07', friday) === 'next' && weekOf('2026-12-09', friday) === 'next' && weekOf('2026-12-13', friday) === 'next')
  check('anything after that is later', weekOf('2026-12-14', friday) === 'later')
  check('on a Sunday, the next day is already next week', weekOf('2026-12-07', '2026-12-06') === 'next' && weekStart('2026-12-06') === '2026-11-30')
  const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const page = read('screens/counselor/Meetings.tsx')
  // An invented caseload: one student with two meetings next week, one this week, one later, one with none.
  const m = (id: string, studentId: string, date: string, status: Meeting['status'] = 'scheduled') => ({ id, studentId, title: id, date, time: '16:00', durationMin: 45, status }) as Meeting
  const who = (id: string, pending = false) => ({ student: { id, firstName: id, lastName: 'Example' }, nextMeeting: undefined, lastMeeting: pending ? ({ id: `${id}-last`, ai: { notesReview: 'pending', draftTasks: [], profileChanges: [], parentUpdates: [] } } as unknown as Meeting) : undefined }) as unknown as StudentSummary
  const people = [who('ana'), who('ben'), who('cy'), who('dee'), who('eve', true)]
  const listed = meetingList(
    { meetings: [m('ana-1', 'ana', '2026-12-08'), m('ana-2', 'ana', '2026-12-10'), m('ben-1', 'ben', '2026-12-05'), m('cy-1', 'cy', '2026-12-21'), m('ben-old', 'ben', '2026-11-20'), m('ana-held', 'ana', '2026-12-02', 'completed'), m('eve-1', 'eve', '2026-12-09')] },
    people,
    friday,
  )
  check('Next week lists every meeting that week, two for one student included', listed.nextWeek.map((x) => x.id).join() === 'ana-1,eve-1,ana-2', listed.nextWeek.map((x) => x.id).join())
  check('This week lists this week’s meetings, and nothing held or from an earlier week', listed.thisWeek.map((x) => x.id).join() === 'ben-1', listed.thisWeek.map((x) => x.id).join())
  check('Later is the students whose first meeting is after next week; Not scheduled, those with none', listed.later.map((s) => s.student.id).join() === 'cy' && listed.unscheduled.map((s) => s.student.id).join() === 'dee')
  check('a student with drafts to review is under To review, and their meeting next week is still listed', listed.review.map((s) => s.student.id).join() === 'eve' && listed.nextWeek.some((x) => x.id === 'eve-1'))
  check('the By student list shows This week and Next week even when they are empty', /\['This week', list\.thisWeek, true\]/.test(page) && /\['Next week', list\.nextWeek, true\]/.test(page) && page.includes('`No meetings ${title.toLowerCase()}.`'))
  check('a meeting row opens that meeting on the right', page.includes('onClick={() => select(row.studentId, row.id)}') && page.includes('meetingId={picked}') && page.includes('const upcoming = picked ?? next'))
  check('on the Calendar a meeting still to come opens in place, and a held one opens its record', page.includes('onClick={() => setPeek(m.id)}') && page.includes('return held ? (') && page.includes('<MeetingPeek meetingId={peek}'))
  const peek = read('components/meeting/MeetingPeek.tsx')
  check('…with what it is about, its brief and its join link, saying so when there is no link yet', peek.includes('linkRow="always"') && peek.includes('<BriefCard') && read('components/meeting/BriefCard.tsx').includes('No link yet'))
  check('…and Cancel this meeting, through the same cancel step as Reschedule: it asks first, nobody ticked, and a held message still holds it', peek.includes('Cancel this meeting') && peek.includes('<CancelMeetingModal') && peek.includes("refusedWhileHeld({ meeting: meeting.id }, 'this meeting')") && read('components/forms.tsx').includes('export function CancelMeetingModal('))
  const card = read('components/meeting/BriefCard.tsx')
  check('the meeting card shows Cancel this meeting beside More (By student and the student’s Meetings tab), through the same step, but not in the Calendar’s dialog, which has its own button', !card.includes("label: 'Cancel this meeting'") && /\{cancel && \(\s*<button/.test(card) && card.indexOf('Cancel this meeting') < card.indexOf('aria-label="More for this meeting"') && card.includes("setModal('cancel')") && card.includes("modal === 'cancel' && <CancelMeetingModal") && card.includes("refusedWhileHeld({ meeting: meeting.id }, 'this meeting')") && peek.includes('cancel={false}'))
}

// ── Today's briefing ────────────────────────────────────────────────────────
{
  const today = '2026-12-05'
  const student = (id: string, extra: Record<string, unknown> = {}) => ({ id, firstName: id, lastName: 'Test', archived: false, ...extra }) as unknown as AppData['students'][number]
  const essay = (id: string, studentId: string, extra: Partial<StudentDocument> = {}): StudentDocument => ({ id, studentId, name: id, kind: 'essay', status: 'drafting', ...extra }) as StudentDocument
  const college = (id: string, studentId: string, deadline: string): CollegeApp => ({ id, studentId, name: id, deadline, status: 'considering', fit: 'Target' }) as CollegeApp
  const base: BriefingInput = {
    data: {
      students: [student('ana'), student('ben'), student('gone', { archived: true })],
      documents: [essay('e-ana', 'ana'), essay('e-ben', 'ben', { collegeId: 'c-ben-far' }), essay('e-ben-2', 'ben', { status: 'final' }), essay('e-gone', 'gone')],
      colleges: [college('c-ana', 'ana', '2026-12-20'), college('c-ben-far', 'ben', '2027-02-01'), college('c-ben-near', 'ben', '2026-12-15'), college('c-gone', 'gone', '2026-12-10')],
    },
    today,
    meetingsToday: [],
    draftsWaiting: 0,
    essayChanges: [],
    attention: 0,
    followUps: [],
  }
  check('an empty day says nothing', briefing({ ...base, data: { ...base.data, documents: [] } }).length === 0)
  const lines = briefing({
    ...base,
    meetingsToday: [{ meeting: { id: 'm1', brief: { headline: 'x' } as never }, student: { id: 'ana' } }, { meeting: { id: 'm2' }, student: { id: 'ben' } }],
    draftsWaiting: 3,
    essayChanges: [
      { documentId: 'e-ben', studentId: 'ben', source: 'student', createdAt: '2026-12-04T22:00:00Z' },
      { documentId: 'e-ben', studentId: 'ben', source: 'counselor', createdAt: '2026-12-05T09:00:00Z' },
      { documentId: 'e-gone', studentId: 'gone', source: 'student', createdAt: '2026-12-05T09:00:00Z' },
    ],
    attention: 2,
    followUps: [{ daysLate: 2, lateness: 'late' }, { daysLate: 0, lateness: 'soon' }, { daysLate: 0, lateness: 'later' }],
  })
  const by = Object.fromEntries(lines.map((l) => [l.key, l]))
  check('meetings today, and how many are prepped', by.meetings?.text === '2 meetings today, 1 prepped' && by.meetings.to === '/app/meetings', by.meetings?.text)
  check('drafts waiting, to the Inbox', by.drafts?.text === '3 drafts waiting for you' && by.drafts.to === '/app')
  check('essays changed since yesterday, by the student, to that essay; an archived student’s left out', by.essays_changed?.text === '1 essay changed since yesterday, 1 by the student' && by.essays_changed.to === '/app/students/ben/essays/e-ben', by.essays_changed?.text)
  check('an essay quiet 7+ days with a deadline within 30 (the student’s next), to that essay', by.essays_quiet?.text === '1 essay unchanged for 7+ days with a deadline within 30' && by.essays_quiet.to === '/app/students/ana/essays/e-ana', by.essays_quiet?.text)
  check('students needing attention, to that view', by.attention?.text === '2 students needing attention' && by.attention.to === '/app/students?view=attention')
  check('follow-ups due: late or within 3 days, with how many are late', by.follow_ups?.text === '2 follow-ups due, 1 late')
  check('at most six lines, in order', lines.length === BRIEFING_LINES && lines.map((l) => l.key).join() === 'meetings,drafts,essays_changed,essays_quiet,attention,follow_ups', lines.map((l) => l.key).join())
  const linked = briefing({ ...base, essayChanges: [{ documentId: 'e-ana', studentId: 'ana', source: 'counselor', createdAt: '2026-12-01T10:00:00Z' }] })
  check('an essay linked to a college uses that college’s deadline (Feb: not within 30), and one changed this week is not quiet', !linked.some((l) => l.key === 'essays_quiet'))
  const slot = briefing({ ...base, unreadStudentMessages: 2 })
  check('the slot for unread student messages, when it is filled', slot[0]?.key === 'messages' && slot[0].text === '2 unread student messages')
  const legacy = briefing({ ...base, essayChanges: undefined, data: { ...base.data, documents: [essay('e-ana', 'ana', { drafts: [{ n: 1, text: 'x', savedOn: '2026-12-04' }] })] } })
  check('without version dates, the old drafts’ dates are used', legacy.some((l) => l.key === 'essays_changed') && !legacy.some((l) => l.key === 'essays_quiet'))
  const todaySource = readFileSync(new URL('../src/screens/counselor/Today.tsx', import.meta.url), 'utf8')
  const briefSource = readFileSync(new URL('../src/components/today/Briefing.tsx', import.meta.url), 'utf8')
  check('Today shows the briefing, but not on an empty firm or while Getting started shows', todaySource.includes('{!none && !starting && <Briefing unreadStudentMessages={unreadStudentMessages} />}'))
  check('"Brief me" opens the assistant’s general thread with "Brief me on today"', briefSource.includes("export const BRIEF_ME = 'Brief me on today'") && briefSource.includes('openAssistant(BRIEF_ME)'))
  check('the briefing makes no AI call and reads no essay text', !/callAi|callEssayAi|services\/ai/.test(briefSource) && /\.changes\?\.\(/.test(briefSource))
}

// ── The student platform (brief C) ──────────────────────────────────────────
{
  const seed = buildSeed()
  const kevin = seed.students[0]
  const other = seed.students[1]
  const msg = (id: string, studentId: string, authorKind: 'student' | 'counselor', createdAt: string, read = false): InAppMessage => ({ id, studentId, authorKind, body: `Words ${id}`, createdAt, readByFirmAt: read ? createdAt : undefined })
  const inApp = [msg('m1', kevin.id, 'student', '2026-12-04T10:00:00Z', true), msg('m2', kevin.id, 'counselor', '2026-12-04T11:00:00Z'), msg('m3', kevin.id, 'student', '2026-12-05T09:00:00Z'), msg('gone', 'no-such-student', 'student', '2026-12-05T09:00:00Z')]
  const list = conversations(seed, '2026-12-05T12:00:00Z', inApp)
  const c = list.find((x) => x.id === `student:${kevin.id}`)!
  check('in-app messages sit in the student’s own conversation, oldest first', c.inApp?.map((m) => m.id).join() === 'm1,m2,m3', c.inApp?.map((m) => m.id).join())
  check('…a student the firm does not have has no conversation', list.every((x) => !x.inApp?.some((m) => m.id === 'gone')))
  check('…unread counts only the student’s own messages nobody in the firm has read', c.counts.inAppUnread === 1)
  check('…an unread in-app message is the conversation’s line', newestLine({ ...c, replies: [] }) === 'Words m3')
  check('…and puts the conversation first', list[0].counts.attention > 0 || list[0].counts.drafts > 0 || list[0].counts.unseen > 0 || (list[0].counts.inAppUnread ?? 0) > 0)
  check('…the timeline holds them as in-app entries', timeline(c).filter((e) => e.type === 'inapp').length === 3)
  check('…search finds their words', matchesSearch(c, 'words m2'))
  check('without in-app messages, nothing changes', conversations(seed).every((x) => !x.inApp))
  check('no other student gets them', !list.find((x) => x.id === `student:${other.id}`)?.inApp)

  const folders = [{ id: 'open', sensitivity: 'standard' as const }, { id: 'closed', sensitivity: 'restricted' as const }]
  const doc = { kind: 'other' as 'other' | 'essay', studentId: kevin.id, storagePath: 'x/y.pdf', uploadedByKind: undefined, fileStatus: undefined, typeId: 'open', sharedWithStudent: undefined }
  check('a counselor’s stored file in an open folder can be shared', JSON.stringify(shareState(doc, folders)) === '{"kind":"toggle","on":false}')
  check('…and shows as shared once it is', JSON.stringify(shareState({ ...doc, sharedWithStudent: true }, folders)) === '{"kind":"toggle","on":true}')
  check('an owner-only folder refuses, with the reason', JSON.stringify(shareState({ ...doc, typeId: 'closed' }, folders)) === JSON.stringify({ kind: 'refused', reason: OWNER_ONLY_REASON }))
  check('a folder the member cannot see counts as closed', shareState({ ...doc, typeId: 'unknown' }, folders).kind === 'refused')
  check('the student’s own upload, one still arriving, a link, or one with no student: nothing to share', ['student_link', 'uploading', 'nopath', 'nostudent'].every((k) => shareState({ ...doc, ...(k === 'student_link' ? { uploadedByKind: 'student_link' as const } : k === 'uploading' ? { fileStatus: 'uploading' as const } : k === 'nopath' ? { storagePath: undefined } : { studentId: undefined as unknown as string }) }, folders).kind === 'none'))
  check('an essay can be shared without a stored file', shareState({ ...doc, kind: 'essay' as const, storagePath: undefined }, folders).kind === 'toggle')
  check('a filed Google file kept in Drive can be shared (listed on the student’s page)', shareState({ ...doc, storagePath: undefined, source: 'google_drive' as const, fileStatus: 'filed' as const }, folders).kind === 'toggle')
  check('…but not while it waits to be filed', shareState({ ...doc, storagePath: undefined, source: 'google_drive' as const, fileStatus: 'suggested' as const }, folders).kind === 'none')

  const tabs = studentTabs('/s', { essaysWithNewComments: 2, unreadMessages: 0, filesRequested: 1 })
  check('the student’s five tabs, under the link', tabs.map((t) => t.to).join() === '/s,/s/essays,/s/files,/s/messages,/s/account')
  check('…counts only where there is something', tabs[1].count === 2 && tabs[3].count === undefined)
  check('…and the same under the sign-in', studentTabs('/me').every((t) => t.to.startsWith('/me')))
  const lines = homeLines('/me', { essaysWithNewComments: 1, unreadMessages: 3, filesRequested: 0 })
  check('Home says what is new, each line to its place', lines.map((l) => `${l.text}>${l.to}`).join('|') === '1 essay has new comments>/me/essays|3 new messages>/me/messages', lines.map((l) => l.text).join('|'))
  check('…and nothing without counts', homeLines('/s', undefined).length === 0)
  const grouped = filesByFolderName([
    { id: 'a', name: 'a', folder: 'Not filed yet', addedOn: '2026-12-01', mine: true, opensInPage: true },
    { id: 'b', name: 'b', folder: 'Transcripts', addedOn: '2026-11-01', mine: false, opensInPage: true },
    { id: 'c', name: 'c', folder: 'Transcripts', addedOn: '2026-12-02', mine: false, opensInPage: false },
    { id: 'd', name: 'd', folder: 'Awards', addedOn: '2026-12-02', mine: true, opensInPage: true },
  ])
  check('files by folder name, "Not filed yet" last, newest first', grouped.map((g) => `${g.folder}:${g.files.map((f) => f.id).join('')}`).join() === 'Awards:d,Transcripts:cb,Not filed yet:a')
  check('essay status in the student’s words', studentEssayStatus('waiting_on_student') === 'Your turn' && studentEssayStatus('odd') === 'Drafting' && essayLine({ status: 'drafting', wordCount: 420, wordLimit: 650 }) === 'Drafting · 420 of 650 words')
  const days = threadDays(
    [
      { id: '1', from: 'student', body: 'x', createdAt: '2026-12-04T10:00:00Z', seen: true },
      { id: '2', from: 'counselor', body: 'y', createdAt: '2026-12-04T11:00:00Z', seen: true },
      { id: '3', from: 'student', body: 'z', createdAt: '2026-12-05T10:00:00Z', seen: false },
    ],
    (iso) => iso.slice(0, 10),
  )
  check('the student’s thread has a day heading where the day changes', days.map((d) => `${d.day}:${d.messages.length}`).join() === '2026-12-04:2,2026-12-05:1')

  // Source checks: the student side has no AI and puts nobody's words in as HTML; the counselor's reply stays inside Platinum.
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const studentSide = ['src/screens/student/StudentTabsScreens.tsx', 'src/components/student/StudentEssayEditor.tsx', 'src/components/student/StudentTabs.tsx', 'src/services/studentPlatform.ts', 'src/lib/studentApp.ts', 'src/screens/student/StudentView.tsx'].map((p) => [p, read(p)] as const)
  for (const [p, src] of studentSide) check(`${p}: no AI and no HTML from text`, !/aiClient|callAi|callEssayAi|services\/ai|EssayAi|dangerouslySetInnerHTML|innerHTML/.test(src))
  const code = (src: string) => src.split('\n').filter((l) => !/^\s*(\/\/|\/\*\*|\*)/.test(l)).join('\n')
  const inAppSrc = code(read('src/services/inAppMessages.ts') + read('src/components/messages/InApp.tsx'))
  check('the counselor’s in-app reply writes student_messages only: no outbox, no transport, no AI', inAppSrc.includes("from('student_messages')") && !/outbox|queue_message|transport|dispatch|aiClient|callAi|dangerouslySetInnerHTML/.test(inAppSrc))
  check('the share toggle goes through set_document_shared only', read('src/services/sharing.ts').includes("rpc('set_document_shared'") && !/\.update\(/.test(read('src/services/sharing.ts')))
}

console.log(failed === 0 ? `\nAll ${count} screen checks passed.` : `\n${failed} of ${count} screen checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
