// What the preview adds to the sample caseload so the files screens and the
// Messages screen have something to show. PREVIEW ONLY: preview.tsx imports
// this, and nothing under src/, api/, server/ or shared/ may (scripts/test-notes.ts checks).
//
//   * the eleven folders the database gives a new firm (the same names, order and
//     sensitivity as seed_document_types in 20261126000001_file_storage.sql);
//   * about thirty stored files across five students: filed in several folders,
//     three waiting to be filed, two to check, four nobody has opened, three
//     from Google Drive, one in an owner-only folder, one pair with the same contents;
//   * for Kevin Zhang, a history of messages over three days on two channels,
//     with one failed, one text the phone did not confirm, one cancelled, and a
//     WeChat message to his father sent by hand;
//   * this week's texts: one drafted (with its parent copy), one sent, one skipped.
//
// Every name, file and message here is invented.

import { MIME } from './shared/files'
import { HAND_SENT_NOTE } from './shared/phoneGateway'
import { stableId } from './src/data/ids'
import { todayISO } from './src/lib/dates'
import { weeklyTextWeek } from './src/lib/derive'
import type { AppData, DocumentType, OutboxMessage, StudentDocument, WeeklyText } from './src/types'

const FOLDERS: [name: string, description: string, sensitivity: DocumentType['sensitivity']][] = [
  ['Transcripts and grades', 'School transcripts, report cards and grade reports.', 'standard'],
  ['Test scores', 'SAT, ACT, AP, IB, TOEFL and other score reports.', 'standard'],
  ['Activities and resume', 'Resumes, activity lists, certificates and portfolios.', 'standard'],
  ['Essays and writing', 'Essay drafts, writing samples and supplements kept as files.', 'standard'],
  ['Recommendations', 'Recommendation letters, brag sheets and requests to recommenders.', 'standard'],
  ['Applications', 'Application forms, confirmations and screenshots of submitted applications.', 'standard'],
  ['Decisions and awards', 'Admission decisions, scholarship and award letters.', 'restricted'],
  ['Financial aid', 'FAFSA, CSS Profile, tax forms, aid offers and other family finances.', 'restricted'],
  ['Identity and visa', 'Passports, IDs, visas, I-20s and birth certificates.', 'restricted'],
  ['Firm paperwork', 'Contracts, invoices and agreements between the family and the firm.', 'firm_only'],
  ['Other', 'Anything that fits no other folder.', 'standard'],
]
/** My files and Firm files, after 20261215000026. */
const LIBRARY_FOLDERS: [name: string, description: string, sensitivity: DocumentType['sensitivity']][] = [
  ['Handouts and guides', 'Guides, timelines and handouts for families.', 'standard'],
  ['Templates', 'Blank forms, letters and worksheets to copy.', 'standard'],
  ['Contracts and forms', 'The firm’s contracts and its own forms.', 'firm_only'],
  ['Other', 'Anything that fits no other folder.', 'standard'],
]

const EXT: Record<string, string> = { pdf: MIME.pdf, jpg: MIME.jpeg, png: MIME.png, heic: MIME.heic, docx: MIME.docx, xlsx: MIME.xlsx }
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
const stamp = (ago: number, time: string) => new Date(`${day(ago)}T${time}:00`).toISOString()

interface Extra {
  /** Days ago it was added. */
  ago?: number
  size?: number
  /** Nobody has opened it: it shows as "New". */
  fresh?: boolean
  drive?: boolean
  /** Added through the student's own link. */
  byStudent?: boolean
  /** Filed by the AI, for a person to look at. */
  check?: string
  /** Two files with the same word here have the same contents. */
  same?: string
  colleague?: boolean
}

export function addPreviewSample(seed: AppData, options: { sorting?: boolean; /** The folders as they were before 20261215000026 (`&docs=old`). */ oldFolders?: boolean; /** Meetings today, so Today's timeline has something on it. */ busyDay?: boolean } = {}): void {
  if (options.busyDay) {
    const today = todayISO()
    const [a, b, c, d] = seed.students
    const clock = (hoursFromNow: number) => {
      const h = Math.min(23, Math.max(0, new Date().getHours() + hoursFromNow))
      return `${String(h).padStart(2, '0')}:${hoursFromNow < 0 ? '00' : '30'}`
    }
    const meeting = (id: string, studentId: string, title: string, date: string, time: string, extra: Partial<AppData['meetings'][number]> = {}): AppData['meetings'][number] => ({ id: stableId(`busy-${id}`), studentId, title, date, time, durationMin: 30, status: 'scheduled', ...extra })
    seed.meetings.push(
      // Two days ago and never logged; earlier today and not logged; later today with and without a brief.
      meeting('1', a.id, 'Essay check-in', day(2), '15:00', { location: 'Zoom' }),
      meeting('2', b.id, 'College list review', today, clock(-3), { location: 'In person' }),
      meeting('3', c.id, 'Application review', today, clock(1), { location: 'Zoom', brief: { headline: 'Two supplements are still open.', agenda: [{ topic: 'Supplements', why: 'Two are due next week.' }], questions: ['Which supplement is furthest along?'], source: 'placeholder', preparedOn: today } }),
      meeting('4', d.id, 'Financial aid forms', today, clock(3)),
    )
  }
  // ── Folders ──
  seed.documentTypes = FOLDERS.map(([name, description, sensitivity], i) => ({ id: stableId(`folder-${i + 1}`), name, description, sensitivity, position: i + 1 }))
  if (!options.oldFolders) {
    for (const f of seed.documentTypes) {
      f.scope = 'student'
      if (f.name === 'Essays and writing') f.systemKey = 'essays'
      if (f.name === 'Firm paperwork') f.systemKey = 'billing'
    }
    seed.documentTypes.push(...LIBRARY_FOLDERS.map(([name, description, sensitivity], i) => ({ id: stableId(`library-folder-${i + 1}`), name, description, sensitivity, position: i + 1, scope: 'library' as const })))
  }
  const folder = (name: string) => seed.documentTypes.find((f) => f.name === name)!.id
  const student = (first: string) => seed.students.find((s) => s.firstName === first)!
  const kevin = student('Kevin')

  // ── Stored files ──
  let n = 0
  const file = (first: string, folderName: string, title: string, filename: string, extra: Extra = {}): StudentDocument => {
    const id = stableId(`file-${++n}`)
    const s = student(first)
    const ago = extra.ago ?? 20 + n
    const doc: StudentDocument = {
      id,
      studentId: s.id,
      name: filename,
      kind: 'other',
      category: 'other',
      addedOn: day(ago),
      addedBy: extra.byStudent ? 'student' : 'counselor',
      typeId: folder(folderName),
      title,
      originalFilename: filename,
      storagePath: `f/${s.id}/${id}/${filename}`,
      sizeBytes: extra.size ?? 90_000 + n * 37_411,
      mimeType: EXT[filename.split('.').pop()!],
      contentHash: stableId(`hash-${extra.same ?? id}`).replaceAll('-', ''),
      uploadedByKind: extra.byStudent ? 'student_link' : 'counselor',
      uploadedByUser: extra.byStudent ? undefined : extra.colleague ? 'u2' : 'u',
      source: extra.drive ? 'google_drive' : 'upload',
      fileStatus: 'filed',
      sortedBy: extra.check || extra.byStudent ? 'auto' : 'person',
      openedAt: extra.fresh || extra.check ? undefined : stamp(Math.max(0, ago - 1), '10:15'),
    }
    if (extra.drive) Object.assign(doc, { driveFileId: `preview-drive-${n}`, driveUrl: `https://drive.google.com/file/d/preview-drive-${n}/view`, driveModifiedAt: stamp(ago + 2, '09:00') })
    if (extra.check) Object.assign(doc, { needsCheck: true, aiSuggestion: { typeId: doc.typeId, title, reason: extra.check, alternatives: [folder('Test scores'), folder('Applications')], sure: false, model: 'preview', at: stamp(ago, '12:00') } })
    else if (extra.byStudent) doc.aiSuggestion = { typeId: doc.typeId!, title, reason: 'The page is a certificate with the student’s name and an award title.', alternatives: [], sure: true, model: 'preview', at: stamp(ago, '12:00') }
    seed.documents.push(doc)
    return doc
  }

  file('Kevin', 'Transcripts and grades', 'Transcript, grades 9 to 11', 'transcript-grades-9-11.pdf', { same: 'kevin-transcript', ago: 60 })
  file('Kevin', 'Transcripts and grades', 'Transcript, grades 9 to 11 (second copy)', 'transcript_scan.pdf', { same: 'kevin-transcript', ago: 12 })
  file('Kevin', 'Transcripts and grades', 'Fall progress report', 'progress-report-fall.pdf', { fresh: true, ago: 2 })
  file('Kevin', 'Test scores', 'SAT score report, Aug 2026', 'sat-score-report.pdf', { drive: true, ago: 80 })
  file('Kevin', 'Test scores', 'AP score report, Jul 2026', 'ap-scores-2026.png', { ago: 110, size: 1_840_000 })
  file('Kevin', 'Activities and resume', 'Activities resume, third version', 'resume-v3.docx', { ago: 30, size: 48_200, colleague: true })
  file('Kevin', 'Activities and resume', 'Robotics award certificate', 'robotics-award.jpg', { byStudent: true, fresh: true, ago: 1, size: 2_310_000 })
  file('Kevin', 'Recommendations', 'Brag sheet for recommenders', 'brag-sheet.pdf', { ago: 45 })
  file('Kevin', 'Applications', 'Application confirmation, Northlake State', 'northlake-confirmation.pdf', { ago: 9 })
  file('Kevin', 'Financial aid', 'Family budget for aid forms', 'family-budget.xlsx', { ago: 15, size: 31_900 })
  file('Kevin', 'Other', 'IMG_2291', 'IMG_2291.jpg', { check: 'The photo is too dark to read, so it was put under Other.', ago: 3, size: 3_020_000, byStudent: true })

  file('Emily', 'Test scores', 'AP score report, Jul 2026', 'ap-scores.pdf', { drive: true, ago: 100 })
  file('Emily', 'Transcripts and grades', 'Transcript, grades 9 to 10', 'transcript-9-10.pdf', { fresh: true, ago: 4 })
  file('Emily', 'Essays and writing', 'Writing sample, history paper', 'history-paper.docx', { ago: 40, size: 62_000 })
  file('Emily', 'Recommendations', 'Recommender list', 'recommender-list.xlsx', { ago: 22, size: 18_400 })
  file('Emily', 'Activities and resume', 'Summer program certificate', 'summer-certificate.png', { byStudent: true, fresh: true, ago: 2, size: 960_000 })
  file('Emily', 'Other', 'scan0042', 'scan0042.pdf', { check: 'Two different documents are in this scan: a grade report and a fee receipt.', ago: 5 })

  file('Sophia', 'Transcripts and grades', 'Transcript, grades 9 to 11', 'transcript.pdf', { ago: 70 })
  file('Sophia', 'Test scores', 'ACT score report, Sep 2026', 'act-score-report.pdf', { drive: true, ago: 50 })
  file('Sophia', 'Activities and resume', 'Volunteer hours log', 'volunteer-hours.xlsx', { ago: 33, size: 22_100 })
  file('Sophia', 'Activities and resume', 'Portfolio contact sheet', 'portfolio-contact-sheet.png', { ago: 18, size: 4_100_000 })
  file('Sophia', 'Recommendations', 'Counselor recommendation form', 'counselor-rec-form.pdf', { ago: 27 })

  file('Jason', 'Transcripts and grades', 'Transcript, grade 10', 'transcript-grade-10.pdf', { ago: 90 })
  file('Jason', 'Test scores', 'English proficiency score report', 'english-test-scores.pdf', { ago: 41 })
  file('Jason', 'Activities and resume', 'Activities list', 'activities.docx', { ago: 29, size: 40_300 })
  file('Jason', 'Applications', 'Fee waiver form', 'fee-waiver.pdf', { ago: 14 })

  file('Mia', 'Transcripts and grades', 'Transcript, grades 9 to 11', 'transcript-mia.pdf', { ago: 65 })
  file('Mia', 'Essays and writing', 'Portfolio statement', 'portfolio-statement.docx', { ago: 21, size: 37_700 })
  file('Mia', 'Activities and resume', 'Summer studio certificate', 'studio-certificate.jpg', { ago: 36, size: 1_200_000 })

  // Three a counselor uploaded that nobody has filed. They belong to no student's page yet.
  const waiting = (first: string | undefined, filename: string, size: number, suggestion?: { folder: string; title: string; reason: string; sure: boolean }): void => {
    const id = stableId(`file-${++n}`)
    const s = first ? student(first) : undefined
    seed.documents.push({
      id,
      studentId: s?.id ?? '',
      name: filename,
      kind: 'other',
      category: 'other',
      addedOn: day(0),
      addedBy: 'counselor',
      title: filename.replace(/\.[a-z0-9]+$/i, ''),
      originalFilename: filename,
      storagePath: `f/${s?.id ?? '_'}/${id}/${filename}`,
      sizeBytes: size,
      mimeType: EXT[filename.split('.').pop()!],
      contentHash: stableId(`hash-${id}`).replaceAll('-', ''),
      uploadedByKind: 'counselor',
      uploadedByUser: 'u',
      source: 'upload',
      fileStatus: 'suggested',
      aiSuggestion: suggestion && { typeId: folder(suggestion.folder), title: suggestion.title, reason: suggestion.reason, alternatives: [folder('Transcripts and grades')], sure: suggestion.sure, model: 'preview', at: stamp(0, '08:30') },
    })
  }
  waiting('Kevin', 'scan_20261125.jpg', 1_412_000, { folder: 'Test scores', title: 'Practice test score report, Oct 2026', reason: 'The page is a score report with section scores and a test date.', sure: true })
  waiting(undefined, 'IMG_4410.heic', 2_750_000, { folder: 'Identity and visa', title: 'Photo of an ID card', reason: 'It looks like an identity card, but the name is not readable.', sure: false })
  waiting('Emily', 'untitled.docx', 15_300)

  // ?sorting=1: one upload from a student's link that the AI has not filed yet ("Sorting…").
  if (options.sorting) {
    const id = stableId(`file-${++n}`)
    seed.documents.push({ id, studentId: kevin.id, name: 'photo-of-letter.jpg', kind: 'other', category: 'other', addedOn: day(0), addedBy: 'student', title: 'photo-of-letter', originalFilename: 'photo-of-letter.jpg', storagePath: `f/${kevin.id}/${id}/photo-of-letter.jpg`, sizeBytes: 1_930_000, mimeType: MIME.jpeg, uploadedByKind: 'student_link', source: 'upload', fileStatus: 'sorting' })
  }

  // ── The documents list's other kinds (the Documents tab and page) ──
  // Kevin's two newest essays are Google Docs in the signed-in counselor's Drive, the first shared with him;
  // one of Emily's is in a colleague's Drive. A Google Doc kept in Drive (no copy) is in his Activities folder,
  // and his Drive copies say how they stand against Drive. `&docs=old` leaves out what needs the migration.
  const essaysOf = (first: string) => seed.documents.filter((d) => d.kind === 'essay' && d.studentId === student(first).id).sort((a, b) => b.addedOn.localeCompare(a.addedOn))
  const [k1, k2] = essaysOf('Kevin')
  if (k1) Object.assign(k1, { driveFileId: 'preview-essay-doc-1', driveUrl: 'https://docs.google.com/document/d/preview-essay-doc-1/edit', googleDocOwner: 'u', sharedWithStudent: true })
  if (k2) Object.assign(k2, { driveFileId: 'preview-essay-doc-2', driveUrl: 'https://docs.google.com/document/d/preview-essay-doc-2/edit', googleDocOwner: 'u' })
  const e1 = essaysOf('Emily')[0]
  if (e1) Object.assign(e1, { driveFileId: 'preview-essay-doc-3', driveUrl: 'https://docs.google.com/document/d/preview-essay-doc-3/edit', googleDocOwner: 'u2' })
  const kevinTranscript = seed.documents.find((d) => d.studentId === kevin.id && d.title === 'Transcript, grades 9 to 11')
  if (kevinTranscript) kevinTranscript.sharedWithStudent = true
  if (!options.oldFolders) {
    const satCopy = seed.documents.find((d) => d.studentId === kevin.id && d.driveFileId && d.storagePath)
    if (satCopy) Object.assign(satCopy, { driveState: 'newer', driveCheckedAt: stamp(0, '08:00') })
    const emilyCopy = seed.documents.find((d) => d.studentId === student('Emily').id && d.driveFileId && d.storagePath)
    if (emilyCopy) Object.assign(emilyCopy, { driveState: 'current', driveCheckedAt: stamp(0, '08:00') })
    const sophiaCopy = seed.documents.find((d) => d.studentId === student('Sophia').id && d.driveFileId && d.storagePath)
    if (sophiaCopy) Object.assign(sophiaCopy, { driveState: 'gone', driveCheckedAt: stamp(1, '08:00') })
  }
  const live = (first: string | undefined, folderName: string | undefined, title: string, mimeType: string, extra: Partial<StudentDocument> = {}): void => {
    const id = stableId(`live-${++n}`)
    const s = first ? student(first) : undefined
    seed.documents.push({
      id, studentId: s?.id ?? '', name: title, title, kind: 'other', category: 'other', addedOn: day(extra.addedOn ? 0 : 6), addedBy: 'counselor', mimeType, uploadedByKind: 'counselor', uploadedByUser: 'u', source: 'google_drive',
      driveFileId: `preview-live-${n}`, driveUrl: `https://docs.google.com/document/d/preview-live-${n}/edit`, driveModifiedAt: stamp(3, '11:00'), fileStatus: 'filed', sortedBy: 'person',
      ...(folderName ? { typeId: seed.documentTypes.find((f) => f.name === folderName && (extra.library ? f.scope === 'library' : f.scope !== 'library'))?.id } : {}),
      ...extra,
    })
  }
  live('Kevin', 'Activities and resume', 'Activities list, working copy', 'application/vnd.google-apps.document')
  // My files and Firm files: documents that belong to no student (after the migration only).
  if (!options.oldFolders) {
    const lib = (library: 'mine' | 'firm', folderName: string, title: string, filename: string, extra: Partial<StudentDocument> = {}): void => {
      const id = stableId(`library-${++n}`)
      seed.documents.push({
        id, studentId: '', library, name: filename, title, kind: 'other', category: 'other', addedOn: extra.addedOn ?? day(30 + n), addedBy: 'counselor', originalFilename: filename, storagePath: `f/_/${id}/${filename}`, sizeBytes: 120_000 + n * 911, mimeType: EXT[filename.split('.').pop()!],
        contentHash: stableId(`hash-${id}`).replaceAll('-', ''), uploadedByKind: 'counselor', uploadedByUser: 'u', source: 'upload', fileStatus: 'filed', sortedBy: 'person', openedAt: stamp(10, '09:00'),
        typeId: seed.documentTypes.find((f) => f.name === folderName && f.scope === 'library')?.id, ...extra,
      })
    }
    live(undefined, 'Templates', 'Brag sheet for recommenders, blank', 'application/vnd.google-apps.document', { library: 'mine', addedOn: day(7) })
    lib('mine', 'Templates', 'Activities list worksheet', 'activities-worksheet.docx', { addedOn: day(56) })
    live(undefined, 'Other', 'Workshop outline, supplemental essays', 'application/vnd.google-apps.document', { library: 'mine', addedOn: day(5) })
    lib('firm', 'Handouts and guides', 'Junior year timeline', 'junior-year-timeline.pdf', { addedOn: day(96) })
    lib('firm', 'Handouts and guides', 'How to ask for a recommendation', 'asking-for-recommendations.pdf', { addedOn: day(108) })
    lib('firm', 'Handouts and guides', 'Financial aid basics for families', 'financial-aid-basics.pdf', { addedOn: day(108) })
    live(undefined, 'Templates', 'Parent welcome letter', 'application/vnd.google-apps.document', { library: 'firm', uploadedByUser: 'u2', addedOn: day(33), driveState: 'no_access', driveCheckedAt: stamp(2, '08:00') })
    lib('firm', 'Contracts and forms', 'Service agreement, 2026 to 2027', 'service-agreement-2026.pdf', { addedOn: day(145) })
  }

  // ── Messages: Kevin, over three days, on email and text ──
  const dad = kevin.parents.find((p) => p.channel === 'wechat') ?? kevin.parents[0]
  const late = seed.tasks.find((t) => t.studentId === kevin.id && t.status !== 'done' && t.owner === 'student')
  let m = 0
  const message = (sentAt: string, patch: Partial<OutboxMessage> & Pick<OutboxMessage, 'channel' | 'kind' | 'body'>): void => {
    seed.outbox.push({ id: stableId(`message-${++m}`), sentAt, studentId: kevin.id, toKind: 'student', toName: `${kevin.firstName} ${kevin.lastName}`, language: 'en', trigger: 'approved', status: 'sent', sendAfter: sentAt, approval: { by: 'Sarah Lindqvist', byId: 'u', at: sentAt }, ...patch })
  }
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
  message(stamp(2, '09:10'), { channel: 'email', kind: 'meeting_recap', body: 'Hi Kevin,\n\nThanks for today. Three things before we meet again:\n1. Send me the third draft of the personal statement.\n2. Ask Ms. Brandt for the recommendation.\n3. Upload the fall progress report.\n\nSarah' })
  message(stamp(2, '16:30'), { channel: 'text', kind: 'reminder_upcoming', trigger: 'approved', body: 'Hi Kevin, a reminder that “Upload the fall progress report” is due in 2 days. Reply here if you are stuck.', taskId: late?.id })
  message(stamp(2, '16:42'), { channel: 'text', kind: 'reminder_upcoming', status: 'cancelled', body: 'Hi Kevin, one more thing about Friday.' })
  message(stamp(1, '08:45'), { channel: 'email', kind: 'essay_feedback', body: 'Hi Kevin, my notes on the second draft are on your page. The opening works. The middle section tells me what happened twice: once is enough.' })
  message(stamp(1, '17:05'), { channel: 'text', kind: 'reminder_late', status: 'failed', detail: 'phone_failed', error: 'Your phone could not send this text.', body: 'Hi Kevin, the essay draft was due yesterday. Can you send what you have tonight?', taskId: late?.id })
  message(hoursAgo(5), { channel: 'email', kind: 'reminder_late', status: 'failed', error: 'The mail server refused the message.', body: 'Hi Kevin, the essay draft is now two days late. Send what you have and we will work from there.', taskId: late?.id })
  message(hoursAgo(2), { channel: 'text', kind: 'reminder_late', status: 'sending', detail: 'phone_unknown', body: 'Hi Kevin, checking in on the essay draft. A rough version is fine.', taskId: late?.id })
  // A WeChat message to his father, copied and sent by hand.
  seed.outbox.push({ id: stableId(`message-${++m}`), sentAt: stamp(1, '18:20'), studentId: kevin.id, toKind: 'parent', toName: dad.name, parentId: dad.id, channel: 'wechat', language: dad.language, kind: 'reminder_late', body: '张先生您好，凯文的文书初稿已经逾期两天了。我这边会直接跟进，也麻烦您在家提醒一下。谢谢！', bodyEn: 'Hello Mr. Zhang, Kevin’s essay draft is now two days late. I am following up directly, and a nudge at home would help. Thank you!', trigger: 'approved', status: 'sent', sendAfter: stamp(1, '18:20'), note: HAND_SENT_NOTE, approval: { by: 'Sarah Lindqvist', byId: 'u', at: stamp(1, '18:20') } })

  // ── Replies: two invented ones, as they look when a counselor has "Show replies" on ──
  // Kevin answered the email about his essay. Already read, so it is only a bubble in his thread.
  const feedback = seed.outbox.find((o) => o.studentId === kevin.id && o.kind === 'essay_feedback' && o.channel === 'email')
  if (feedback)
    seed.replies.push({
      id: stableId('reply-1'),
      studentId: kevin.id,
      outboxId: feedback.id,
      fromAddress: kevin.email ?? 'kevin.zhang@example.com',
      fromName: `${kevin.firstName} ${kevin.lastName}`,
      body: 'Thanks. I see what you mean about the middle. I will cut the second telling and send a new draft by Thursday.\n\nKevin',
      attachments: 0,
      receivedAt: stamp(1, '12:30'),
      seenAt: stamp(1, '13:00'),
    })
  // A parent who reads Chinese answered a report, from an address that is on file. Not read yet: a row in the Inbox and a dot in Messages.
  const emily = student('Emily')
  const father = emily?.parents.find((p) => p.channel === 'email')
  if (emily && father) {
    const reportId = stableId(`message-${++m}`)
    seed.outbox.push({
      id: reportId,
      sentAt: stamp(3, '10:00'),
      studentId: emily.id,
      toKind: 'parent',
      toName: father.name,
      parentId: father.id,
      channel: 'email',
      language: father.language,
      kind: 'parent_report',
      body: '陳先生您好，跟您報告 Emily 這個月的進度：共同申請的主文書已經完成第二稿，補充文書還有兩篇要寫，我們約好這個週末完成。成績單和推薦信都已經送出。有任何問題歡迎隨時跟我聯絡。',
      bodyEn: 'Hello Mr. Chen, an update on Emily this month: the second draft of her main essay is done, and two supplements are left, which we agreed she will finish this weekend. The transcript and recommendations have been sent. Please reach out with any questions.',
      trigger: 'approved',
      status: 'sent',
      sendAfter: stamp(3, '10:00'),
      approval: { by: 'Sarah Lindqvist', byId: 'u', at: stamp(3, '10:00') },
    })
    seed.replies.push({
      id: stableId('reply-2'),
      studentId: emily.id,
      outboxId: reportId,
      fromAddress: father.email ?? 'chihhao.chen@example.com',
      fromName: father.localName ?? father.name,
      body: '老師您好，報告收到了，謝謝您。補充文書我會盯著她，週日前一定請她交給您。另外想請教一下，提前申請的截止日是十一月一日還是十五日？我們想先把時間排好。\n\n陳志豪',
      attachments: 1,
      receivedAt: stamp(3, '20:15'),
    })
  }
  seed.outbox.sort((a, b) => b.sentAt.localeCompare(a.sentAt))

  // ── This week's texts: one drafted with its parent copy, one sent, one skipped ──
  const weekStart = weeklyTextWeek(seed.firm.weeklyTextDay, todayISO())
  const text = (first: string, patch: Partial<WeeklyText>): void => {
    const s = student(first)
    seed.weeklyTexts.push({ id: stableId(`weekly-${first}`), studentId: s.id, weekStart, status: 'draft', body: '', ...patch })
  }
  text('Kevin', {
    body: `Hi Kevin, it’s Sarah. The personal statement draft is the one to do first this week: it is late and the rest waits on it. Your tasks: {{student_link}}`,
    facts: ['Late: Common App personal statement: third draft (5 days late)', 'Due soon: Upload the fall progress report (in 2 days)', 'Next meeting: in 3 days'],
    source: { kind: 'placeholder', reason: 'The preview has no AI key, so this is prepared text.' },
    lead: { title: 'Common App personal statement: third draft', reason: 'Two other tasks cannot start until it is in.', changedOrder: true },
    usedNote: { id: stableId('note-1'), text: 'Robotics regional on Saturday', stage: 'ahead' },
    parentCopy: late && { parentId: dad.id, taskId: late.id, channel: dad.channel, language: dad.language, kind: 'reminder_late', body: '张先生您好，凯文这周最要紧的是文书初稿，已经逾期了。麻烦您在家提醒一下，谢谢！', bodyEn: 'Hello Mr. Zhang, the most pressing thing for Kevin this week is the essay draft, which is late. A reminder at home would help. Thank you!', source: { kind: 'placeholder', reason: 'The preview has no AI key, so this is prepared text.' }, warnings: ['The draft does not say how many days late the task is.'], status: 'draft' },
  })
  text('Jason', { status: 'sent', body: 'Hi Jason, it’s Sarah. One thing due this week. Your tasks: {{student_link}}', sentVia: 'copy', approval: { by: 'Sarah Lindqvist', byId: 'u', at: stamp(0, '08:05') } })
  text('Mia', { status: 'skipped' })
}
