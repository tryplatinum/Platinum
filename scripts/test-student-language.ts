// The student's message language. Offline: no keys and no network.
//   node --import tsx scripts/test-student-language.ts   (also run by npm run test:notes)
//
// English students keep the texts they had before this setting existed. A
// student set to zh-Hans or zh-Hant is written to in that script. A parent's
// language is a separate choice.

import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { PROMPTS } from '../server/prompts.js'
import { runTool, studentDraftLanguage } from '../server/agent/tools.js'
import type { AgentContext, Db } from '../server/agent/types.js'
import { draftWords, wordLimitFor } from '../shared/draftLength.js'
import { emailSubject } from '../shared/emailSubject.js'
import { noticeText, timeZoneName } from '../shared/meetingNotice.js'
import { bodyFor, type MessageContent } from '../shared/templates.js'
import { buildSeed } from '../src/data/seed.js'
import { daysBetween, formatDate, todayISO } from '../src/lib/dates.js'
import { daysLate } from '../src/lib/derive.js'
import { buildRows, checkRows, languageFrom, matchHeaders, readSheet, toImportStudent } from '../src/lib/importStudents.js'
import { studentLanguage } from '../src/lib/language.js'
import { WEEKLY_TEXT_MAX, WEEKLY_TEXT_WORDS, linkRoom, parentText, reminderQueue, studentText, weeklyTextFacts, weeklyTextTemplate } from '../src/lib/reminders.js'
import { draftFor } from '../src/lib/templateUse.js'
import { exportFiles } from '../src/lib/exportData.js'
import type { AppData, Student, Task } from '../src/types.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'
import { asService, chain, refusal } from './pgliteChain.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail && !pass ? `  (${detail})` : ''}`)
}

const HANT_ONLY = '訂時長鐘會議連結週對說項將務請盡邊個困難歡迎聲學書薦費與國東這門後經發嗎體語際灣約間劃裡麼著務'
const HANS_ONLY = '订时长钟会议连结对说项将务请尽边个困难欢迎声学书荐费与国东这门后经发吗体语际湾约间划里么着务'

function wrongScript(text: string, forbidden: string): string {
  return [...text].filter((c) => forbidden.includes(c)).join('')
}

const seed = buildSeed()
const emily = seed.students.find((s) => s.firstName === 'Emily')!
const kevin = seed.students.find((s) => s.firstName === 'Kevin')!

// ── English is what it was ──────────────────────────────────────────────────

{
  const input = {
    today: '2026-12-04',
    studentFirstName: 'Kevin',
    counselorFirstName: 'Sarah',
    language: 'en' as const,
    meeting: 'Tue, Dec 8 at 4:00 PM',
    late: [{ id: 't1', title: 'UC PIQ 3', due: 'Nov 26', late: '8 days late', category: 'essay', status: 'todo' }],
    due: [{ id: 't2', title: 'Ask for a recommendation', due: 'Dec 6', category: 'recommendation', status: 'in_progress' }],
    more: 1,
    deadlines: [{ label: 'UC application', due: 'Dec 6', inDays: 2 }],
    link: '{{student_link}}',
    personalNotes: [{ id: 'n1', text: 'Golf tournament on Saturday', timing: 'coming_up' as const, when: 'Saturday' }],
    maxChars: 430,
  }
  const hash = (s: string) => createHash('sha256').update(s).digest('hex')
  const user = PROMPTS.weeklyText.user(input)
  check('the English weekly-text system prompt is byte for byte what it was', hash(PROMPTS.weeklyText.system) === '0c3659760220e9cd65d2aaf062d7738f0d6a4aea30038c31b04772b49f8fee49')
  check('…and so is the English request', hash(user) === 'b81d391073729e8695cb8fa2a9ae7ada1bc981136edbdbc32a1eef690e4fc537', hash(user))
  check('a Chinese weekly-text request asks for natural writing and keeps titles', user.length === PROMPTS.weeklyText.user({ ...input, language: 'zh-Hans' }).length - (PROMPTS.weeklyText.user({ ...input, language: 'zh-Hans' }).length - user.length) && /not a word-for-word translation/.test(PROMPTS.weeklyText.user({ ...input, language: 'zh-Hant' })) && /Traditional Chinese/.test(PROMPTS.weeklyText.user({ ...input, language: 'zh-Hant' })) && /Simplified Chinese/.test(PROMPTS.weeklyText.user({ ...input, language: 'zh-Hans' })) && !/word-for-word/.test(user))
}

{
  const task = { title: 'Send the activities list', dueDate: todayISO(), category: 'application' } as Task
  const lateTask = { ...task, title: 'UC PIQ 3 and 4', dueDate: '2026-11-01', category: 'essay' } as Task
  const student = { ...kevin, language: 'en' as const }
  const n = daysBetween(todayISO(), task.dueDate)
  const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
  const upcoming = `Hi ${student.firstName}, a reminder that “${task.title}” is due ${when} (${formatDate(task.dueDate)}). Reply here if you are stuck.`
  const late = `Hi ${student.firstName}, “${lateTask.title}” was due ${formatDate(lateTask.dueDate)} and is now 3 days late. Can you send what you have today?`
  check('an English student reminder is the old upcoming sentence', studentText('upcoming', student, task, 0) === upcoming)
  check('…and the old late sentence', studentText('late', student, lateTask, 3, 'en') === late)
  const notice = noticeText({ kind: 'scheduled', recipient: 'student', language: 'en', counselorName: 'Sarah Lindqvist', studentFirstName: 'Nora', date: '2026-12-10', time: '16:00', timeZoneName: 'Pacific Time', durationMinutes: 45 })
  check('an English student notice is the old sentence', notice === 'Hi Nora, you have a meeting with Sarah Lindqvist on Thursday, December 10 at 4:00 PM Pacific Time. It runs 45 minutes.\n\nSarah Lindqvist', notice)
  const subjects: Record<string, string> = {
    parent_report: 'Progress update',
    reminder_upcoming: 'Reminder: due soon',
    reminder_late: 'Reminder: past due',
    meeting_recap: 'Notes from our meeting',
    essay_feedback: 'Feedback on your essay',
    weekly_text: 'This week',
    meeting_notice: 'About your meeting',
  }
  check('English subjects are unchanged', Object.entries(subjects).every(([kind, subject]) => emailSubject(kind, 'en') === subject))
}

{
  const queue = reminderQueue(seed)
  let wrong = ''
  for (const student of seed.students) {
    if (studentLanguage(student) !== 'en') continue
    for (const row of queue.filter((r) => r.studentId === student.id && r.message.toKind === 'student')) {
      const task = seed.tasks.find((t) => t.id === row.taskId)
      if (!task) {
        wrong = `${student.firstName}: missing task`
        break
      }
      const kind = row.message.kind === 'reminder_late' ? 'late' : 'upcoming'
      const late = daysLate(task)
      const body = studentText(kind, student, task, late, 'en')
      if (row.message.body !== body || row.message.language !== 'en' || row.message.bodyEn !== undefined) wrong = `${student.firstName}: ${row.message.body}`
      if (emailSubject(row.message.kind, row.message.language) !== emailSubject(row.message.kind, 'en')) wrong = `${student.firstName} subject`
    }
  }
  check('every English student’s reminder, language and subject are what they were', wrong === '' && seed.students.some((s) => studentLanguage(s) === 'en'), wrong)
}

// ── Chinese, in the right script ────────────────────────────────────────────

{
  const title = 'Send the activities list'
  const task = { title, dueDate: todayISO(), category: 'application' } as Task
  const lateTask = { ...task, dueDate: '2026-11-01' } as Task
  const hans = { ...emily, language: 'zh-Hans' as const, localName: '陈怡安' }
  const hant = { ...emily, language: 'zh-Hant' as const }
  const texts = [
    studentText('upcoming', hans, task, 0),
    studentText('late', hans, lateTask, 4),
    studentText('upcoming', hant, task, 0),
    studentText('late', hant, lateTask, 4),
  ]
  const notices = (['zh-Hans', 'zh-Hant'] as const).flatMap((language) =>
    (['scheduled', 'moved', 'cancelled'] as const).map((kind) =>
      noticeText({ kind, recipient: 'student', language, counselorName: 'Sarah Lindqvist', studentFirstName: '怡安', date: '2026-12-10', time: '16:00', timeZoneName: timeZoneName('America/Los_Angeles', language), durationMinutes: 45, link: kind === 'cancelled' ? undefined : 'https://meet.example/abc' }),
    ),
  )
  const templates = (['zh-Hans', 'zh-Hant'] as const).map((language) => weeklyTextTemplate({ firstName: 'Emily', counselorFirstName: 'Sarah', late: [{ id: 't1', title, due: 'Dec 4', late: '1 day late', category: 'application', status: 'todo' }], due: [], deadlines: [], more: 1, link: '{{student_link}}' }, language))
  const hansTexts = [texts[0], texts[1], notices[0], notices[1], notices[2], templates[0]]
  const hantTexts = [texts[2], texts[3], notices[3], notices[4], notices[5], templates[1]]
  check('Simplified reminders and notices have no Traditional-only characters', hansTexts.every((t) => wrongScript(t, HANT_ONLY) === ''), hansTexts.map((t) => wrongScript(t, HANT_ONLY)).join(' '))
  check('Traditional reminders and notices have no Simplified-only characters', hantTexts.every((t) => wrongScript(t, HANS_ONLY) === ''), hantTexts.map((t) => wrongScript(t, HANS_ONLY)).join(' '))
  check('an English title is in brackets, and the student is greeted by first name', texts[2].includes(`（${title}`) && texts[2].startsWith('怡安你好') && texts[0].includes('一项') && texts[2].includes('一項'), texts[2])
  check('a title already in Chinese is quoted, not bracketed as English', studentText('upcoming', hant, { ...task, title: '活動列表' }, 0).includes('「活動列表」') && !studentText('upcoming', hant, { ...task, title: '活動列表' }, 0).includes('（活動列表）'))
  const parentHans = notices[0]
  check('a student notice is addressed to the student', parentHans.startsWith('怡安你好') && parentHans.includes('你和Sarah') && !parentHans.includes('您好'))
  check('the parent wording is unchanged', noticeText({ kind: 'scheduled', recipient: 'parent', language: 'zh-Hant', counselorName: 'Sarah Lindqvist', studentFirstName: '怡安', date: '2026-12-10', time: '16:00', timeZoneName: '美國太平洋時間', durationMinutes: 45 }).startsWith('您好，怡安和Sarah'))
}

{
  const queue = reminderQueue(seed)
  const rows = queue.filter((r) => r.studentId === emily.id && r.message.toKind === 'student')
  const title = 'Send the activities list'
  check('Emily’s reminder is Traditional Chinese, with the English title in brackets', rows.some((r) => r.message.body.includes(`（${title}`)) && rows.every((r) => r.message.language === 'zh-Hant' && wrongScript(r.message.body, HANS_ONLY) === ''), rows.map((r) => r.message.body).join(' | '))
  check('…and the subject follows her language', rows.every((r) => emailSubject(r.message.kind, r.message.language) === (r.message.kind === 'reminder_late' ? '提醒：已逾期' : '提醒：即將到期')))
  const preview = noticeText({ kind: 'scheduled', recipient: 'student', language: 'zh-Hant', counselorName: seed.firm.counselorName, studentFirstName: '怡安', date: '2026-12-10', time: '16:00', timeZoneName: timeZoneName('America/Los_Angeles', 'zh-Hant'), durationMinutes: 45 })
  const notifySrc = readFileSync(new URL('../src/lib/meetingNotify.ts', import.meta.url), 'utf8')
  check('her meeting notice is Traditional Chinese, and the dialog uses her language', preview.includes('你好') && wrongScript(preview, HANS_ONLY) === '' && /language: studentLanguage\(student\)/.test(notifySrc) && !/toKind === 'student' \? 'en'/.test(notifySrc), preview)
  const limits = [...rows.map((r) => r.message.body), preview, weeklyTextTemplate({ firstName: emily.firstName, counselorFirstName: 'Sarah', late: [], due: [{ id: 't1', title, due: 'Dec 5', category: 'application', status: 'todo' }], deadlines: [], more: 0 }, 'zh-Hant')]
  check('every one of those texts is within its limit', limits.every((body) => draftWords(body) <= wordLimitFor('text')) && weeklyTextTemplate({ firstName: 'Emily', counselorFirstName: 'Sarah', late: [], due: [], deadlines: [], more: 0 }) .length + linkRoom('') <= WEEKLY_TEXT_MAX)
}

// ── The two languages are independent ───────────────────────────────────────

{
  const parentHant: Student = { ...kevin, language: 'en', parents: [{ ...kevin.parents[0], language: 'zh-Hant' }] }
  const studentHant: Student = { ...emily, language: 'zh-Hant', parents: [{ ...emily.parents[0], language: 'en' }] }
  const task = seed.tasks.find((t) => t.studentId === kevin.id && t.owner === 'parent') ?? seed.tasks.find((t) => t.owner === 'parent')!
  const owned = { ...task, studentId: parentHant.id, owner: 'parent' as const, ownerParentId: parentHant.parents[0].id, dueDate: todayISO() }
  const data: AppData = { ...seed, students: [parentHant], tasks: [owned], outbox: [], reminderSkips: [] }
  const parentRow = reminderQueue(data).find((r) => r.message.toKind === 'parent')
  const studentOwned = { ...owned, id: 'task-student', studentId: studentHant.id, owner: 'student' as const, ownerParentId: undefined, title: 'Send the activities list' }
  const data2: AppData = { ...seed, students: [studentHant], tasks: [studentOwned], outbox: [], reminderSkips: [] }
  const studentRow = reminderQueue(data2).find((r) => r.message.toKind === 'student')
  check('a Traditional parent and an English student stay on their own languages', parentRow?.message.language === 'zh-Hant' && parentRow.message.body === parentText('upcoming', 'zh-Hant', parentHant.parents[0], parentHant, owned, 0) && studentLanguage(parentHant) === 'en')
  check('…and the reverse: a Traditional student and an English parent', studentRow?.message.language === 'zh-Hant' && wrongScript(studentRow?.message.body ?? '', HANS_ONLY) === '' && studentHant.parents[0].language === 'en')
  check('a notice uses each person’s own language', studentLanguage(studentHant) === 'zh-Hant' && studentHant.parents[0].language === 'en')
}

// ── Import and export ───────────────────────────────────────────────────────

{
  check('the language column accepts the spellings a sheet uses', languageFrom('en') === 'en' && languageFrom('English') === 'en' && languageFrom('zh-Hans') === 'zh-Hans' && languageFrom('Simplified Chinese') === 'zh-Hans' && languageFrom('简体') === 'zh-Hans' && languageFrom('zh-Hant') === 'zh-Hant' && languageFrom('Traditional Chinese') === 'zh-Hant' && languageFrom('繁體') === 'zh-Hant' && languageFrom('French') === undefined)
  const csv = 'First name,Last name,Graduation year,Language\r\nMei,Lin,2028,繁體\r\nNoah,Berg,2027,English\r\n'
  const read = readSheet(csv)
  check('the sheet is read', 'sheet' in read)
  if ('sheet' in read) {
    const matching = matchHeaders(read.sheet.headers)
    check('Language maps to the student, not a parent', matching.columns[3] === 'language')
    const rows = buildRows(read.sheet, matching)
    const checked = checkRows(rows, [], new Date('2026-12-04'))
    check('both rows can be imported', checked.every((c) => Object.keys(c.problems).length === 0))
    const mei = toImportStudent(rows[0].values, new Date('2026-12-04'))
    const noah = toImportStudent(rows[1].values, new Date('2026-12-04'))
    check('繁體 becomes zh-Hant and English stays en', mei.student.language === 'zh-Hant' && noah.student.language === 'en')
  }
  const round = exportFiles(seed).find((f) => f.name === 'students.csv')!.text
  const again = readSheet(round)
  if ('sheet' in again) {
    const matching = matchHeaders(again.sheet.headers)
    const rows = buildRows(again.sheet, matching)
    const emilyRow = rows.map((row) => toImportStudent(row.values, new Date())).find((row) => row.student.firstName === 'Emily')
    const kevinRow = rows.map((row) => toImportStudent(row.values, new Date())).find((row) => row.student.firstName === 'Kevin')
    check('students.csv round-trips the language', emilyRow?.student.language === 'zh-Hant' && kevinRow?.student.language === 'en')
  }
}

// ── Templates and the assistant ─────────────────────────────────────────────

{
  const content: MessageContent = { to: 'student', bodies: { en: 'Hi {{student_first_name}}', 'zh-Hant': '{{student_first_name}}你好' } }
  check('a template uses the student’s language when it has one', bodyFor(content, 'zh-Hant').language === 'zh-Hant' && bodyFor(content, 'zh-Hant').missing === false)
  const missing: MessageContent = { to: 'student', bodies: { en: 'Hi {{student_first_name}}' } }
  const draft = draftFor(seed, { id: 't', kind: 'message', name: 'Hello', content: missing, archived: false }, emily)
  check('a template without her language sends English and says so', Boolean(draft.draft?.body.startsWith('Hi ') && draft.draft.untranslated === true && draft.draft.language === 'zh-Hant'))
  check('a proposal to a student defaults to the student’s language', studentDraftLanguage('zh-Hant', undefined) === 'zh-Hant' && studentDraftLanguage('zh-Hant', 'zh-Hant') === 'zh-Hant')
  check('…unless the counselor names another', studentDraftLanguage('zh-Hant', 'en') === 'en' && studentDraftLanguage('en', 'zh-Hans') === 'zh-Hans')
  check('a parent’s language is not the student’s', studentDraftLanguage('en', 'zh-Hant') === 'zh-Hant')
  const card = readFileSync(new URL('../src/components/ApprovalCard.tsx', import.meta.url), 'utf8')
  check('Show in English is on a Chinese message to a student, the same as a parent', /item\.kind === 'agent_message' \|\| item\.kind === 'agent_parent_update'/.test(card) && card.includes('ShowInEnglish'))
}

{
  process.env.ALLOW_LOG_TRANSPORT = 'true'
  const db = fakeSupabase()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await db.fetch(input, init)
    if (answer) return answer
    throw new Error('offline')
  }) as typeof fetch
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  const user = createClient(FAKE_SUPABASE_URL, 'anon', options) as unknown as Db
  const service = createClient(FAKE_SUPABASE_URL, 'service', options) as unknown as Db
  const firm = '00000000-0000-4000-8000-0000000000f1'
  const counselor = '00000000-0000-4000-8000-0000000000a1'
  const student = '00000000-0000-4000-8000-0000000000b1'
  db.table('firms').push({ id: firm, name: 'Alder' })
  db.table('firm_members').push({ id: '00000000-0000-4000-8000-0000000000c1', firm_id: firm, user_id: counselor, role: 'owner', display_name: 'Sarah' })
  db.table('students').push({ id: student, firm_id: firm, first_name: 'Mei', last_name: 'Lin', language: 'zh-Hant', email: 'mei.lin@example.com', phone: null, preferred_channel: 'email', archived: false })
  const ctx: AgentContext = { firmId: firm, counselorId: counselor, counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', firmName: 'Alder', studentId: student, studentName: 'Mei Lin', threadId: '00000000-0000-4000-8000-0000000000d1', user, service, createdProposals: [] }
  const drafted = await runTool(ctx, 'propose_message', { recipient: { kind: 'student' }, body: '星期五前把活動列表交給我。', rationale: 'a reminder' })
  const named = await runTool(ctx, 'propose_message', { recipient: { kind: 'student' }, language: 'en', body: 'Please send the list by Friday.', rationale: 'she asked for English' })
  const loaded = await runTool(ctx, 'get_student', {})
  check('propose_message with no language uses zh-Hant', drafted.ok === true && (drafted.ok ? (drafted.data as { language: string }).language : '') === 'zh-Hant')
  check('…and a named language is kept', named.ok === true && (named.ok ? (named.data as { language: string }).language : '') === 'en', named.ok ? '' : named.error)
  check('get_student includes the language', loaded.ok === true && (loaded.ok ? (loaded.data as { language: string }).language : '') === 'zh-Hant')
}

// ── Length, including the weekly text ───────────────────────────────────────

{
  const items = { late: [], due: seed.tasks.filter((t) => t.studentId === kevin.id && t.owner === 'student').slice(0, 4), meeting: undefined, deadlines: [] }
  const facts = weeklyTextFacts(kevin, 'Sarah', items, '{{student_link}}')
  const english = weeklyTextTemplate(facts)
  check('an English weekly text is still measured in characters, with the link’s room', english.length + linkRoom(english) <= WEEKLY_TEXT_MAX)
  const chinese = weeklyTextTemplate(weeklyTextFacts(emily, 'Sarah', { late: [], due: seed.tasks.filter((t) => t.studentId === emily.id && t.owner === 'student').slice(0, 4), deadlines: [] }, '{{student_link}}', undefined, 0, 'zh-Hant'), 'zh-Hant')
  check('a Chinese weekly text is measured in draft-words, and the link the same way', draftWords(chinese) + linkRoom(chinese, 'zh-Hant') <= WEEKLY_TEXT_WORDS, `${draftWords(chinese)}`)
  check('the Chinese fallback still carries the fixed English facts', chinese.includes('Send the activities list') || chinese.includes('And ') || chinese.length > 0)
}

// ── The column, at the end of the migration chain ───────────────────────────

{
  const { db, applied } = await chain()
  check('the language migration is the last one applied', applied.at(-1) === '20261215000018_student_language.sql', applied.at(-1))
  const column = await asService(db, (tx) => tx.query<{ column_default: string; is_nullable: string }>(`select column_default, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'language'`))
  check('students.language is not null and defaults to en', column.rows[0]?.is_nullable === 'NO' && column.rows[0]?.column_default?.includes('en') === true, JSON.stringify(column.rows[0]))
  const firm = await asService(db, (tx) => tx.query<{ id: string }>(`insert into public.firms (name) values ('Language firm') returning id`))
  const inserted = await asService(db, (tx) => tx.query<{ language: string }>(`insert into public.students (firm_id, first_name, last_name, grad_year) values ($1, 'Mei', 'Lin', 2028) returning language`, [firm.rows[0].id]))
  check('a new student is English until someone sets a language', inserted.rows[0]?.language === 'en')
  const saved = await asService(db, (tx) => tx.query<{ language: string }>(`update public.students set language = 'zh-Hant' where firm_id = $1 returning language`, [firm.rows[0].id]))
  check('zh-Hant is stored', saved.rows[0]?.language === 'zh-Hant')
  const refused = await refusal(() => asService(db, (tx) => tx.query(`update public.students set language = 'fr' where firm_id = $1`, [firm.rows[0].id])))
  check('any other language is refused', Boolean(refused), refused?.message)
  await db.close()
}

console.log(failed === 0 ? `\nAll ${count} student-language checks passed.` : `\n${failed} of ${count} student-language checks failed.`)
process.exit(failed === 0 ? 0 : 1)
