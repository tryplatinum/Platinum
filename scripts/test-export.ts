// Offline checks for "Download my data". No keys, no network, no database.
//   node --import tsx scripts/test-export.ts   (also run by npm run test:notes)
//
// What is checked: the zip opens and holds the six files byte for byte; a cell
// a spreadsheet would run as a formula is written as text and read back as it
// was; only sent messages and approved recaps are in the files; nothing that
// is not on a counselor's screen is; the firm's billing is in an owner's
// download and nowhere in a counselor's; and students.csv goes back in through
// Import students as the same students and parents.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSeed } from '../src/data/seed.js'
import { parseDelimited } from '../src/lib/csv'
import { exportCsv, exportFileName, exportFiles, exportMoreFiles, exportedFileName, forStudent, parentsInOrder, safeCell, storedFilesForExport, STUDENT_HEADERS, TRANSCRIPT_HEADERS, AGREEMENT_HEADERS, PROMISE_HEADERS } from '../src/lib/exportData'
import { agreementsFromRows, type MeetingTranscript } from '../shared/transcripts'
import { promisesFromRows } from '../shared/meetingPromises'
import { buildRows, checkRows, matchHeaders, missingRequired, readSheet, toImportStudent } from '../src/lib/importStudents'
import { crc32, zipFiles } from '../src/lib/zip'
import type { AppData, Student } from '../src/types'
import { DEFAULT_SETTINGS, type BillingOverview, type TimeEntry } from '../shared/billing'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const today = new Date()

// ── The zip ─────────────────────────────────────────────────────────────────
{
  check('CRC-32 of "123456789" is the known value', crc32(new TextEncoder().encode('123456789')) === 0xcbf43926)
  const entries = [
    { name: 'students.csv', text: '\ufeffFirst name,Last name\r\nYuxin,沈\r\n' },
    { name: '学生.csv', text: 'a,b\r\n' },
    { name: 'empty.csv', text: '' },
  ]
  const bytes = zipFiles(entries, new Date(2026, 11, 3, 9, 30, 0))
  // Read it back from the central directory, as an unzipper does.
  const view = new DataView(bytes.buffer)
  const end = bytes.length - 22
  check('the zip ends in an end record that counts its files', view.getUint32(end, true) === 0x06054b50 && view.getUint16(end + 10, true) === entries.length)
  let at = view.getUint32(end + 16, true)
  const decoder = new TextDecoder()
  const read: { name: string; text: string; ok: boolean }[] = []
  for (let i = 0; i < entries.length; i++) {
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + size)
    read.push({ name, text: decoder.decode(data), ok: view.getUint32(local, true) === 0x04034b50 && crc32(data) === view.getUint32(at + 16, true) && (view.getUint16(at + 8, true) & 0x0800) !== 0 })
    at += 46 + nameLength
  }
  check('every file is found from the directory, with its name in UTF-8 and a matching CRC', read.every((f) => f.ok) && same(read.map((f) => f.name), entries.map((e) => e.name)))
  check('…and holds exactly the text given', same(read.map((f) => f.text.replace(/^\ufeff/, '')), entries.map((e) => e.text.replace(/^\ufeff/, ''))))

  // The system's own unzip, where there is one.
  const dir = mkdtempSync(join(tmpdir(), 'platinum-export-'))
  try {
    const file = join(dir, 'out.zip')
    writeFileSync(file, bytes)
    let has = true
    try {
      execFileSync('unzip', ['-v'], { stdio: 'ignore' })
    } catch {
      has = false
    }
    if (has) {
      let fine = true
      try {
        execFileSync('unzip', ['-t', file], { stdio: 'ignore' })
        execFileSync('unzip', ['-o', '-q', file, 'students.csv', '-d', dir], { stdio: 'ignore' })
      } catch {
        fine = false
      }
      check('unzip -t finds nothing wrong, and the file comes out as it went in', fine && readFileSync(join(dir, 'students.csv'), 'utf8') === entries[0].text)
    } else console.log('SKIP  unzip is not on this machine; the directory was read by hand above')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ── Cells ───────────────────────────────────────────────────────────────────
{
  check('a plain cell is written as it is', safeCell('Marlow Ridge High School') === 'Marlow Ridge High School')
  check('a comma, a quote and a line break are quoted', safeCell('a, "b"\nc') === '"a, ""b""\nc"')
  for (const value of ['=1+1', '+886 912 345 678', '-5', '@handle', '=HYPERLINK("x","y")']) {
    const cell = safeCell(value)
    check(`"${value}" is written as text a spreadsheet will not run`, cell.startsWith('"\t') && !/^[=+\-@]/.test(cell))
    check('…and Import students reads the same value back', same(parseDelimited(`a,b\r\n${cell},x\r\n`), [['a', 'b'], [value, 'x']]))
  }
  for (const value of ['\t=1+1', '\r=1+1', '\t@SUM(A1)']) {
    const cell = safeCell(value)
    check(`a cell opening with a tab or carriage return (${JSON.stringify(value)}) is written as text too`, cell.startsWith('"\t') && cell.length === value.length + 3)
    check('…and Import students reads the value back, its ends trimmed as every cell is', same(parseDelimited(`a,b\r\n${cell},x\r\n`), [['a', 'b'], [value.trim(), 'x']]))
  }
  const text = exportCsv(['A', 'B'], [['1', undefined], [2, '张']])
  check('a file starts with a byte order mark and ends its rows with CRLF', text === '\ufeffA,B\r\n1,\r\n2,张\r\n')
}

// ── What is in the files ────────────────────────────────────────────────────
const base = buildSeed()
// The sample's messages are all sent, so three that are not are added: queued, cancelled and failed.
const seed: AppData = {
  ...base,
  outbox: [...base.outbox, ...(['queued', 'cancelled', 'failed'] as const).map((status, i) => ({ ...base.outbox[0], id: `not-sent-message-${i}`, status, body: `This ${status} message was never sent, so it is not in the download.` }))],
}
{
  const files = exportFiles(seed)
  check('six files, in a fixed order', same(files.map((f) => f.name), ['students.csv', 'parents.csv', 'tasks.csv', 'meetings.csv', 'colleges.csv', 'sent-messages.csv']))
  const table = (name: string) => parseDelimited(files.find((f) => f.name === name)!.text)
  check('one row for each student, and one for each parent', table('students.csv').length === seed.students.length + 1 && table('parents.csv').length === seed.students.reduce((n, s) => n + s.parents.length, 0) + 1)
  check('one row for each task and each college', table('tasks.csv').length === seed.tasks.length + 1 && table('colleges.csv').length === seed.colleges.length + 1)

  const sent = seed.outbox.filter((m) => m.status === 'sent')
  const messages = table('sent-messages.csv')
  check('only sent messages: no draft, queued, cancelled or failed one', messages.length === sent.length + 1 && sent.length > 0 && sent.length < seed.outbox.length, `${sent.length} of ${seed.outbox.length}`)
  check('…each with when, to whom, the channel and the text', sent.every((m) => messages.some((row) => row[0] === m.sentAt && row[2] === m.toName && row[7] === m.body.trim())))
  const notSent = seed.outbox.filter((m) => m.status !== 'sent')
  check('…and the text of one that was not sent is nowhere in the files', notSent.length > 0 && notSent.every((m) => sent.some((s) => s.body === m.body) || !files.some((f) => f.text.includes(m.body.slice(0, 60)))))

  const meetings = table('meetings.csv')
  const header = meetings[0]
  const recapAt = header.indexOf('Approved recap')
  const approved = seed.meetings.filter((m) => m.recap?.review === 'approved')
  const waiting = seed.meetings.filter((m) => m.recap && m.recap.review !== 'approved')
  check('every meeting is there with its notes', meetings.length === seed.meetings.length + 1 && seed.meetings.filter((m) => m.transcript?.trim()).every((m) => meetings.some((row) => row[header.indexOf('Notes')] === m.transcript!.replace(/\r\n?/g, '\n').trim())))
  check('an approved recap is there', approved.length > 0 && approved.every((m) => meetings.some((row) => row[recapAt] === m.recap!.summary.trim())))
  check('a recap still waiting for review is not', waiting.every((m) => !meetings.some((row) => row[recapAt] === m.recap!.summary.trim())), `${waiting.length} waiting`)

  const all = files.map((f) => f.text).join('\n')
  const ids = [...seed.students.map((s) => s.id), ...seed.tasks.map((t) => t.id), ...seed.meetings.map((m) => m.id), ...seed.outbox.map((m) => m.id)].filter((id) => id.length >= 6)
  check('no record id is in any file', !ids.some((id) => all.includes(id)))
  check('no reply from a family, no Google id, no link secret', !/googleEventId|providerMessageId|gmail_thread|token/i.test(all) && seed.replies.every((r) => !all.includes(r.fromAddress) || seed.students.some((s) => s.email === r.fromAddress || s.parents.some((p) => p.email === r.fromAddress))))

  const empty: AppData = { ...seed, students: [], tasks: [], meetings: [], colleges: [], outbox: [], replies: [] }
  check('an empty firm gives six files of headers only', exportFiles(empty).every((f) => parseDelimited(f.text).length === 1))
  check('the file name is the firm in lowercase with dashes, then the day', exportFileName('Alder & Vine College Counseling', '2026-12-03') === 'platinum-alder-vine-college-counseling-2026-12-03.zip' && exportFileName('  ', '2026-12-03') === 'platinum-firm-2026-12-03.zip')
}

// ── The rest of what the firm keeps ─────────────────────────────────────────
{
  const consents = [
    { student_id: seed.students[0].id, contact_kind: 'parent', parent_id: seed.students[0].parents[0]?.id ?? null, agreed_by: 'self', agreed_on: '2026-12-01', wording_version: 'texts-2026-12-04', recorded_at: '2026-12-01T10:00:00Z', withdrawn_at: null },
    { student_id: 'another-firms-student', contact_kind: 'student', parent_id: null, agreed_by: 'self', agreed_on: '2026-12-01', wording_version: 'texts-2026-12-04', recorded_at: '2026-12-01T10:00:00Z', withdrawn_at: null },
  ]
  const stops = [{ channel: 'text', value: '+15550000000', added_at: '2026-12-02T10:00:00Z' }]
  const mine = { stated: { words: 'I meet juniors every two weeks.' }, learned: {} }
  const more = exportMoreFiles(seed, { consents, stops, profile: mine })
  const names = more.map((f) => f.name)
  check('the rest of the firm’s records are there: every message, replies, Activity, parent updates, files, things to remember, consents, the stop list, your profile', same(names, ['messages.csv', 'replies.csv', 'activity.csv', 'parent-updates.csv', 'files.csv', 'things-to-remember.csv', 'text-consents.csv', 'stop-list.csv', 'my-profile.json']))
  const table = (name: string) => parseDelimited(more.find((f) => f.name === name)!.text)
  const messages = table('messages.csv')
  check('every message is in messages.csv, in whatever state, each saying it', messages.length === seed.outbox.length + 1 && ['Waiting to go', 'Cancelled', 'Not sent', 'Sent'].every((w) => messages.some((r) => r[2] === w)))
  check('Activity has a row for each line', table('activity.csv').length === seed.activity.length + 1)
  check('replies, parent updates, files and things to remember each have a row a record', table('replies.csv').length === seed.replies.length + 1 && table('parent-updates.csv').length === seed.reports.length + 1 && table('files.csv').length === seed.documents.length + 1 && table('things-to-remember.csv').length === seed.personalNotes.length + 1)
  check('a consent of a student this firm does not hold is left out', table('text-consents.csv').length === 2)
  check('the stop list is there', table('stop-list.csv').length === 2 && table('stop-list.csv')[1][1] === '+15550000000')
  check('the profile file is the one passed in, the member’s own', JSON.parse(more.find((f) => f.name === 'my-profile.json')!.text).stated.words === mine.stated.words)
  check('…and with no profile given there is no profile file', !exportMoreFiles(seed).some((f) => f.name === 'my-profile.json'))
  const ids = [...seed.students.map((s) => s.id), ...seed.outbox.map((m) => m.id)].filter((id) => id.length >= 6)
  check('no record id is in these files either', !ids.some((id) => more.some((f) => f.text.includes(id))))

  // Meeting transcripts: text with its times, never audio; another firm's student left out.
  const meeting = seed.meetings[0]
  const transcripts: MeetingTranscript[] = [
    { id: 'tr-1', studentId: meeting.studentId, meetingId: meeting.id, source: 'recorder', status: 'ready', capture: 'mic', language: 'en', body: 'We went over the essay.', segments: [{ start: 0, end: 4, speaker: null, text: 'We went over the essay.' }, { start: 65, end: 70, speaker: 'Counselor', text: 'Send the draft Friday.' }], audioSeconds: 70, consentTicked: false, createdAt: '2026-12-03T10:00:00Z', readyAt: '2026-12-03T10:05:00Z' },
    { id: 'tr-2', studentId: 'another-firms-student', meetingId: 'm-x', source: 'paste', status: 'ready', body: 'Not ours.', segments: [], consentTicked: false, createdAt: '2026-12-03T11:00:00Z', readyAt: '2026-12-03T11:00:00Z' },
  ]
  const withTranscripts = exportMoreFiles(seed, { transcripts })
  const transcriptRows = parseDelimited(withTranscripts.find((f) => f.name === 'transcripts.csv')?.text ?? '')
  check('transcripts.csv is there when transcripts were read, one row each of this firm’s', transcriptRows.length === 2 && same(transcriptRows[0], TRANSCRIPT_HEADERS))
  check('…with the meeting, the source, what was heard, and the text with its times', transcriptRows[1]?.[2] === meeting.title && transcriptRows[1]?.[4] === 'Recorded in Platinum' && transcriptRows[1]?.[5] === 'Counselor’s side only' && transcriptRows[1]?.[10] === '[0:00] We went over the essay.\n[1:05] Counselor: Send the draft Friday.')
  check('…and no transcript file when they could not be read', !exportMoreFiles(seed).some((f) => f.name === 'transcripts.csv'))
  check('…and no audio or record id in it', !withTranscripts.some((f) => /\.(webm|m4a|mp3|wav|ogg)\b|tr-1|recordings\//.test(f.name + f.text)))

  // "What was agreed": one row a line, in time order; another firm's student and a misshapen list left out; never the transcript's text.
  const agreements = agreementsFromRows([
    { id: 'tr-1', student_id: meeting.studentId, meeting_id: meeting.id, agreements: [
      { who: 'parent', name: 'A parent', what: 'Book the campus visit', due: null, decided: false, at_seconds: 3725, quote: 'We can book it next week' },
      { who: 'student', name: null, what: 'Send the essay draft', due: '2026-12-11', decided: true, at_seconds: 65, quote: 'Send the draft Friday' },
    ] },
    { id: 'tr-2', student_id: 'another-firms-student', meeting_id: 'm-x', agreements: [{ who: 'student', name: null, what: 'Not ours', due: null, decided: true, at_seconds: null, quote: 'Not ours' }] },
    { id: 'tr-3', student_id: meeting.studentId, meeting_id: meeting.id, agreements: [{ who: 'teacher', what: 'Misshapen', decided: true, quote: 'x' }] },
  ])
  check('agreements read from rows keep only well-shaped lists', agreements.length === 2 && agreements[0].items.length === 2)
  const withAgreements = exportMoreFiles(seed, { transcripts, agreements })
  const agreementRows = parseDelimited(withAgreements.find((f) => f.name === 'agreements.csv')?.text ?? '')
  check('agreements.csv is there when agreements were read, one row a line of this firm’s', agreementRows.length === 3 && same(agreementRows[0], AGREEMENT_HEADERS))
  check('…in time order, with who, what, due, decided or open, the time and the quote', same(agreementRows[1], [agreementRows[1][0], meeting.title, meeting.date, 'Student', '', 'Send the essay draft', '2026-12-11', 'Decided', '1:05', 'Send the draft Friday']) && same(agreementRows[2].slice(3), ['Parent', 'A parent', 'Book the campus visit', '', 'Still open', '1:02:05', 'We can book it next week']))
  check('…no agreements file when they could not be read, and no record id in it', !exportMoreFiles(seed, { transcripts }).some((f) => f.name === 'agreements.csv') && !/tr-1|tr-3/.test(withAgreements.find((f) => f.name === 'agreements.csv')!.text))

  // Promises: one row each of this firm's, with what each is shown as on the day (a linked one follows its task).
  const linkedTask = seed.tasks.find((t) => t.studentId === meeting.studentId && t.status !== 'done')!
  const stamp = '2026-12-03T10:10:00Z'
  const base = { student_id: meeting.studentId, meeting_id: meeting.id, transcript_id: 'tr-1', parent_id: null, name: null, due: null, status: 'open', dropped_reason: null, task_id: null, link_kind: null, at_seconds: 65, touched_at: null, created_at: stamp, updated_at: stamp, done_at: null }
  const promises = promisesFromRows([
    { ...base, id: 'pr-1', agreement_index: 0, who: 'student', what: 'Send the essay draft', due: '2026-12-01' },
    { ...base, id: 'pr-2', agreement_index: 1, who: 'parent', name: 'A parent', what: 'Book the campus visit', status: 'dropped', dropped_reason: 'Visited already', touched_at: stamp },
    { ...base, id: 'pr-3', agreement_index: 2, who: 'counselor', what: 'Ask for the counselor letter', task_id: linkedTask.id, link_kind: 'confirmed', due: '2099-01-01' },
    { ...base, id: 'pr-4', agreement_index: 3, who: 'other', what: 'Decided on early action', status: 'done', done_at: stamp },
    { ...base, id: 'pr-x', agreement_index: 0, student_id: 'another-firms-student', meeting_id: 'm-x', who: 'student', what: 'Not ours' },
    { ...base, id: 'pr-bad', agreement_index: 5, who: 'teacher', what: 'Misshapen' },
  ])
  check('promises read from rows keep only well-shaped ones', promises.length === 5)
  const withPromises = exportMoreFiles(seed, { promises: { list: promises, today: '2026-12-06' } })
  const promiseRows = parseDelimited(withPromises.find((f) => f.name === 'promises.csv')?.text ?? '')
  check('promises.csv is there when promises were read, one row each of this firm’s', promiseRows.length === 5 && same(promiseRows[0], PROMISE_HEADERS), String(promiseRows.length))
  check('…an open promise past its date is shown overdue', same(promiseRows[1].slice(1, 8), [meeting.title, meeting.date, 'Student', '', 'Send the essay draft', '2026-12-01', 'Overdue']))
  check('…a dropped one with its reason', same(promiseRows[2].slice(3, 9), ['Parent', 'A parent', 'Book the campus visit', '', 'Dropped', 'Visited already']))
  check('…a linked one with its task and how it was linked, open while its task is not done (by its own date)', promiseRows[3][7] === 'Open' && promiseRows[3][9] === linkedTask.title && promiseRows[3][10] === 'Suggested, confirmed')
  check('…a done one with when', promiseRows[4][7] === 'Done' && promiseRows[4][11] === stamp && promiseRows[4][3] === 'Someone else')
  check('…no promises file when they could not be read, and no record id in it', !exportMoreFiles(seed, { transcripts }).some((f) => f.name === 'promises.csv') && !/pr-\d|tr-1/.test(withPromises.find((f) => f.name === 'promises.csv')!.text))
  const done = { ...linkedTask, status: 'done' as const }
  const followed = parseDelimited(exportMoreFiles({ ...seed, tasks: seed.tasks.map((t) => (t.id === done.id ? done : t)) }, { promises: { list: promises, today: '2026-12-06' } }).find((f) => f.name === 'promises.csv')!.text)
  check('…and a linked promise whose task is done is shown done', followed[3][7] === 'Done')

  const one = seed.students[0]
  const scoped = forStudent(seed, one.id)
  check('one student’s download holds only that student’s records', scoped.students.length === 1 && [scoped.tasks, scoped.meetings, scoped.colleges, scoped.documents, scoped.outbox, scoped.activity, scoped.personalNotes].every((rows) => rows.every((r) => r.studentId === one.id)) && scoped.templates.length === 0)
  const others = seed.students.filter((s) => s.id !== one.id).map((s) => `${s.firstName} ${s.lastName}`)
  const scopedText = [...exportFiles(scoped), ...exportMoreFiles(scoped)].map((f) => f.text).join('\n')
  check('…and no other student’s name appears in it', others.every((n) => !scopedText.includes(n)))
  const stored = storedFilesForExport({ documents: [{ ...seed.documents[0], id: 'd1', storagePath: 'f/s/d1/a.pdf', fileStatus: 'filed' }, { ...seed.documents[0], id: 'd2', storagePath: undefined }, { ...seed.documents[0], id: 'd3', storagePath: 'f/s/d3/b.pdf', fileStatus: 'uploading' }] })
  check('only finished uploads are fetched into the zip: not essays or links, not one still uploading', same(stored.map((d) => d.id), ['d1']))
  check('a stored file’s name in the zip is its id’s start and its own name, with nothing that makes a folder', exportedFileName({ id: '12345678-aaaa', originalFilename: '../etc/pass:wd.pdf', name: 'x' }) === '12345678-..-etc-pass-wd.pdf')

  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff, 0x10])
  const zipped = zipFiles([{ name: 'read-me.txt', text: 'hello' }, { name: 'files/1-a.pdf', bytes: pdf }])
  const dir = mkdtempSync(join(tmpdir(), 'platinum-export-bytes-'))
  try {
    writeFileSync(join(dir, 'out.zip'), zipped)
    let fine = true
    try {
      execFileSync('unzip', ['-o', '-q', join(dir, 'out.zip'), '-d', dir], { stdio: 'ignore' })
    } catch {
      fine = false
    }
    if (fine) check('a stored file goes into the zip byte for byte', same([...readFileSync(join(dir, 'files', '1-a.pdf'))], [...pdf]))
    else console.log('SKIP  unzip is not on this machine')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ── Billing: an owner's download only ───────────────────────────────────────
{
  const [a, b] = seed.students
  const stamp = '2026-11-01T10:00:00Z'
  const entry = (id: string, studentId: string, date: string, note: string, state: TimeEntry['state'], invoiceNumber?: string): TimeEntry => ({ id, studentId, counselorId: 'counselor-one-id', serviceId: 'service-meeting-id', date, startTime: '16:00', minutes: 60, note, source: 'meeting', meetingId: `${id}-meeting`, state, billable: true, flags: [], invoiceNumber, rateCents: 18500, createdAt: stamp, updatedAt: stamp })
  const owner: BillingOverview = {
    role: 'owner',
    amounts: true,
    today: '2026-12-06',
    settings: { ...DEFAULT_SETTINGS, payText: 'Pay by check to the firm.' },
    services: [{ id: 'service-meeting-id', name: 'Meeting', billable: true, order: 0, archived: false, key: 'meeting' }],
    entries: [entry('entry-aaaa-0001', a.id, '2026-11-10', 'Went through the list of reach schools.', 'invoiced', 'INV-0007'), entry('entry-bbbb-0002', b.id, '2026-12-01', 'Second draft of the main essay.', 'confirmed')],
    plans: [
      { id: 'plan-aaaa-0001', studentId: a.id, kind: 'hourly', name: 'Hourly', periodStart: '2026-09-01', payerParentId: a.parents[0]?.id, active: true, rateCents: 18500 },
      { id: 'plan-bbbb-0002', studentId: b.id, kind: 'fixed', name: 'Senior year', periodStart: '2026-09-01', active: true, priceCents: 600000, payments: [{ due: '2026-09-01', cents: 300000 }, { due: '2027-01-15', cents: 300000 }] },
    ],
    rates: { byCounselor: { 'counselor-one-id': 17500 }, byService: { 'service-meeting-id': 18500 } },
    templates: [{ id: 'template-0001', name: 'Twenty hours', kind: 'hours_package', priceCents: 390000, includedMinutes: 1200, archived: false, order: 0 }],
    invoices: [
      {
        id: 'invoice-aaaa-0001',
        number: 'INV-0007',
        studentId: a.id,
        planId: 'plan-aaaa-0001',
        payerName: 'A payer',
        about: 'November hours',
        dueKey: 'hours:2026-11',
        issuedOn: '2026-12-01',
        dueOn: '2026-12-15',
        status: 'part_paid',
        lines: [{ id: 'line-aaaa-0001', label: 'Meeting, Nov 10', detail: '1.0 h at $185', cents: 18500, entryId: 'entry-aaaa-0001' }],
        payments: [{ id: 'payment-aaaa-0001', cents: 5000, paidOn: '2026-12-03', method: 'zelle' }],
        outboxId: 'outbox-aaaa-0001',
        linkRevoked: true,
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
  }
  const billingNames = ['billing-settings.csv', 'billing-services.csv', 'billing-rates.csv', 'plan-templates.csv', 'student-plans.csv', 'time-entries.csv', 'invoices.csv', 'invoice-lines.csv', 'invoice-payments.csv']
  const more = exportMoreFiles(seed, { billing: { overview: owner, wholeFirm: true } })
  const names = more.map((f) => f.name)
  check('an owner’s download holds the firm’s billing: settings, services, rates, plans it sells, students’ plans, hours, invoices, lines, payments', billingNames.every((n) => names.includes(n)))
  const table = (name: string, files = more) => parseDelimited(files.find((f) => f.name === name)!.text)
  check('…each plan with its terms', table('student-plans.csv').length === 3 && table('student-plans.csv').some((r) => r.includes('6000.00') && r.some((c) => c.includes('2027-01-15: 3000.00'))))
  check('…each entry with its note, its invoice and the rate it was confirmed at', table('time-entries.csv').length === 3 && table('time-entries.csv').some((r) => r.includes('Went through the list of reach schools.') && r.includes('INV-0007') && r.includes('185.00')))
  check('…each invoice with its total, payments and what is owed, and its lines and payments', same(table('invoices.csv')[1].slice(-4), ['Part paid', '185.00', '50.00', '135.00']) && table('invoice-lines.csv').length === 2 && table('invoice-payments.csv')[1].includes('Zelle'))
  check('…the rates by counselor and by service, and the settings with the pay text', table('billing-rates.csv').length === 3 && table('billing-settings.csv').some((r) => r[0] === 'How to pay' && r[1] === 'Pay by check to the firm.'))
  const billingText = more.filter((f) => billingNames.includes(f.name)).map((f) => f.text).join('\n')
  const billingIds = [owner.entries, owner.plans, owner.invoices!, owner.invoices![0].lines, owner.invoices![0].payments, owner.templates!, owner.services].flatMap((rows) => rows.map((r) => r.id ?? '')).concat(['outbox-aaaa-0001', 'counselor-one-id', ...seed.students.map((s) => s.id)])
  check('no id in the billing files, not even the outbox message’s', billingIds.every((id) => !id || !billingText.includes(id)))
  check('nothing of the parent’s invoice link: no secret, hash, token or revoked mark', !/secret|hash|token|revoked|\/invoice#/i.test(billingText))

  const counselor: BillingOverview = { ...owner, role: 'counselor', amounts: true }
  const theirs = exportMoreFiles(seed, { billing: { overview: counselor, wholeFirm: true } })
  check('a counselor’s download has no billing file, even with prices on for counselors', !theirs.some((f) => billingNames.includes(f.name)))
  const theirText = theirs.map((f) => f.text).join('\n')
  check('…and no rate, price, amount, invoice or payment anywhere in it', !['185.00', '6000.00', '175.00', 'INV-0007', 'Zelle', 'Pay by check'].some((w) => theirText.includes(w)))

  const scoped = forStudent(seed, a.id)
  const one = exportMoreFiles(scoped, { billing: { overview: owner, wholeFirm: false } })
  const oneNames = one.map((f) => f.name)
  check('one student’s download holds their plan, hours and invoices, not the firm’s settings, services, rates or plans it sells', ['student-plans.csv', 'time-entries.csv', 'invoices.csv', 'invoice-lines.csv', 'invoice-payments.csv'].every((n) => oneNames.includes(n)) && !['billing-settings.csv', 'billing-services.csv', 'billing-rates.csv', 'plan-templates.csv'].some((n) => oneNames.includes(n)))
  check('…only that student’s rows', table('time-entries.csv', one).length === 2 && table('student-plans.csv', one).length === 2 && table('invoices.csv', one).length === 2 && !one.some((f) => f.text.includes('Second draft of the main essay.') || f.text.includes(`${b.firstName} ${b.lastName}`)))
  check('an empty overview gives each billing file with its header row only', exportMoreFiles(seed, { billing: { overview: { ...owner, entries: [], plans: [], invoices: [], templates: [], services: [], rates: { byCounselor: {}, byService: {} } }, wholeFirm: true } }).filter((f) => billingNames.includes(f.name) && f.name !== 'billing-settings.csv').every((f) => parseDelimited(f.text).length === 1))
  check('with no overview given there is no billing file', !exportMoreFiles(seed).some((f) => billingNames.includes(f.name)))
}

// ── students.csv goes back in through Import students ───────────────────────
{
  // A firm with the awkward cases: a phone that opens with +, notes with a comma, a quote and two lines, a third parent.
  const students: Student[] = seed.students.map((s, i) =>
    i === 0 ? { ...s, phone: '+886 912 345 678', counselorNotes: 'Likes "small" schools, near a city.\nSecond line.', majors: ['Biology', 'Public Health'] } : s,
  )
  const data: AppData = { ...seed, students }
  const text = exportFiles(data).find((f) => f.name === 'students.csv')!.text
  const read = readSheet(text)
  check('the import reads the file', 'sheet' in read)
  if ('sheet' in read) {
    const matching = matchHeaders(read.sheet.headers)
    const matched = matching.columns.filter(Boolean).length
    check('every header but "Archived" is matched by itself', matched === STUDENT_HEADERS.length - 1 && matching.columns[STUDENT_HEADERS.indexOf('Archived')] === '', `${matched} of ${STUDENT_HEADERS.length}`)
    check('…with the three required fields among them', missingRequired(matching.columns).length === 0)
    const rows = buildRows(read.sheet, matching)
    const checked = checkRows(rows, [], today)
    check('no row needs a look', checked.every((c) => Object.keys(c.problems).length === 0), JSON.stringify(checked.find((c) => Object.keys(c.problems).length > 0)?.problems ?? {}))
    const against = checkRows(rows, data.students, today)
    check('against the firm it came from every row is "Already here" and unticked', against.every((c) => c.alreadyHere && !c.ticked))

    const sorted = [...data.students].sort((a, b) => `${a.firstName} ${a.lastName}`.trim().localeCompare(`${b.firstName} ${b.lastName}`.trim()))
    let wrong = ''
    rows.forEach((row, i) => {
      const s = sorted[i]
      const got = toImportStudent(row.values, today)
      const wantStudent = { firstName: s.firstName, lastName: s.lastName, gradYear: s.gradYear, school: s.school, city: s.city, localName: s.localName, email: s.email, phone: s.phone, language: s.language ?? 'en' }
      const wantProfile = { gpa: s.gpa, gpaWeighted: s.gpaWeighted, sat: s.tests.sat, act: s.tests.act, majors: s.majors, notes: s.counselorNotes.trim() }
      const gotProfile = { gpa: got.profile.gpa, gpaWeighted: got.profile.gpaWeighted, sat: got.profile.tests?.sat, act: got.profile.tests?.act, majors: got.profile.majors ?? [], notes: got.profile.counselorNotes ?? '' }
      const wantParents = parentsInOrder(s)
        .slice(0, 2)
        .map((p, n) => ({ name: p.name, relationship: p.relationship, language: p.language, email: p.email, phone: p.phone, wechatId: p.wechatId, lineId: p.lineId, isPrimary: n === 0 }))
      const gotParents = got.parents.map((p) => ({ name: p.name, relationship: p.relationship, language: p.language, email: p.email, phone: p.phone, wechatId: p.wechatId, lineId: p.lineId, isPrimary: p.isPrimary }))
      if (!wrong && !same(got.student, wantStudent)) wrong = `${s.firstName}: student ${JSON.stringify(got.student)} / ${JSON.stringify(wantStudent)}`
      if (!wrong && !same(gotProfile, wantProfile)) wrong = `${s.firstName}: profile ${JSON.stringify(gotProfile)} / ${JSON.stringify(wantProfile)}`
      if (!wrong && !same(gotParents, wantParents)) wrong = `${s.firstName}: parents ${JSON.stringify(gotParents)} / ${JSON.stringify(wantParents)}`
    })
    check('every student comes back the same: names, year, school, city, email, phone, GPA, scores, majors, notes', rows.length === sorted.length && wrong === '', wrong)
    check('…and so do the first two parents, the main contact first', wrong === '' && sorted.some((s) => s.parents.length > 0))
  }
}

console.log(failed === 0 ? `All ${count} export checks passed.` : `${failed} of ${count} export checks failed.`)
process.exit(failed === 0 ? 0 : 1)
