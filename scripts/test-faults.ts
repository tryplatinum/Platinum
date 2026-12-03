// Offline checks for faults seen on the live site on Dec 3: what a message is
// called in Messages, the fixed wording of a rule's reminder to a parent, and
// which side of a two-language message was left behind in an edit. No keys,
// no network.
//
//   node --import tsx scripts/test-faults.ts     (part of npm run test:notes)
//
// The spacing of a drafted message is checked in scripts/test-assistant.ts and
// the calendar's Retry in scripts/test-calendar.ts.

import { readFileSync } from 'node:fs'
import { KIND_LABEL, TYPED_NOTE, kindLabelOf } from '../src/lib/conversations.js'
import { staleSide } from '../src/lib/language.js'
import { parentHello, parentText, reminderQueue } from '../src/lib/reminders.js'
import { buildSeed } from '../src/data/seed.js'
import type { OutboxKind, Parent, Student, Task } from '../src/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── What a message is called ────────────────────────────────────────────────
{
  check('a message the assistant drafted is a "Message", not a reminder', kindLabelOf({ kind: 'reminder_upcoming' }) === 'Message')
  check('a reminder a rule queued keeps its name', kindLabelOf({ kind: 'reminder_upcoming', taskId: 't1', dedupeKey: 'student_upcoming:t1:student' }) === 'Reminder: due soon')
  check('a reminder about a task, pressed from the task, keeps its name', kindLabelOf({ kind: 'reminder_upcoming', taskId: 't1' }) === 'Reminder: due soon')
  check('a late reminder is never renamed', kindLabelOf({ kind: 'reminder_late' }) === 'Reminder: late')
  check('a message the counselor typed is a "Message", to a parent or a student', kindLabelOf({ kind: 'parent_report', note: TYPED_NOTE }) === 'Message' && kindLabelOf({ kind: 'weekly_text', note: TYPED_NOTE }) === 'Message')
  check('a parent report and a weekly text keep their names', kindLabelOf({ kind: 'parent_report' }) === 'Parent report' && kindLabelOf({ kind: 'weekly_text', note: 'Sent from your own phone' }) === 'Weekly text')
  check('every other kind is called what it was', (Object.keys(KIND_LABEL) as OutboxKind[]).every((kind) => kind === 'reminder_upcoming' || kindLabelOf({ kind }) === KIND_LABEL[kind]))
  const store = readFileSync(new URL('../src/store/templates.ts', import.meta.url), 'utf8')
  check('the note the store puts on a typed message is the one read here', store.includes(`'${TYPED_NOTE}'`))
  const tools = readFileSync(new URL('../server/agent/tools.ts', import.meta.url), 'utf8')
  check('the assistant still stores its messages as the kind read here', tools.includes("outboxKind: 'reminder_upcoming'"))
  const seed = buildSeed()
  check('every reminder in the queue has a task and a key, so none is called "Message"', reminderQueue(seed).every((r) => kindLabelOf(r.message) !== 'Message'))
}

// ── A rule's reminder to a parent ───────────────────────────────────────────
{
  const student = { firstName: 'Kevin', lastName: 'Zhang', localName: '张凯文' } as Student
  const plain = { firstName: 'Sofia', lastName: 'Marin' } as Student
  const parent = (over: Partial<Parent>): Parent => ({ id: 'p', name: 'Carlos Marin', relationship: 'Father', language: 'en', channel: 'email', isPrimary: true, ...over })
  const task = (title: string, category: Task['category'] = 'essay') => ({ id: 't', title, category, dueDate: '2026-12-10' }) as Task
  const kinds = ['upcoming', 'late', 'escalation'] as const

  const carlos = parent({})
  check('English: a parent is greeted by first name, never the full name', kinds.every((k) => { const text = parentText(k, 'en', carlos, plain, task('FAFSA form'), 3); return text.startsWith('Hello Carlos, ') && !text.includes('Carlos Marin') }), parentText('upcoming', 'en', carlos, plain, task('FAFSA form'), 0))
  const zhang = parent({ name: 'Zhang Wei', localName: '张伟', language: 'zh-Hans' })
  check('English: a parent with a Chinese name is Mr. or Ms. and the family name', parentHello(zhang) === 'Hello Mr. Zhang,' && parentHello(parent({ name: 'Chen Li', localName: '陈丽', relationship: 'Mother' })) === 'Hello Ms. Chen,')
  check('English: one name, or none', parentHello(parent({ name: 'Priya' })) === 'Hello Priya,' && parentHello(parent({ name: '  ' })) === 'Hello,')
  check('the English copy of a Chinese reminder does not use the full name either', !parentText('upcoming', 'en', zhang, student, task('UC PIQ 3 and 4'), 0).includes('Zhang Wei'))

  for (const lang of ['zh-Hans', 'zh-Hant'] as const) {
    const p = parent({ name: 'Zhang Wei', localName: lang === 'zh-Hans' ? '张伟' : '張偉', language: lang })
    const texts = kinds.map((k) => parentText(k, lang, p, student, task('UC PIQ 3 and 4'), 3))
    check(`${lang}: an English task title is not quoted as if it were Chinese`, texts.every((t) => !t.includes('「UC PIQ 3 and 4」')), texts[0])
    check(`${lang}: the sentence says in Chinese what kind of task it is`, texts.every((t) => t.includes(lang === 'zh-Hans' ? '文书' : '文書')))
    check(`${lang}: the title follows in full-width brackets, once`, texts.every((t) => t.split('（UC PIQ 3 and 4）').length === 2))
    check(`${lang}: greeted as 张先生, not by full name`, texts.every((t) => t.startsWith(lang === 'zh-Hans' ? '张先生您好，' : '張先生您好，')))
    check(`${lang}: no English word but the title and no half-width punctuation`, texts.every((t) => !/[A-Za-z]/.test(t.replace('UC PIQ 3 and 4', '')) && !/[,.!?()]/.test(t.replace('UC PIQ 3 and 4', ''))), texts.join(' | '))
    const own = kinds.map((k) => parentText(k, lang, p, student, task(lang === 'zh-Hans' ? '提交成绩单' : '提交成績單', 'application'), 3))
    check(`${lang}: a title already in Chinese is quoted as it always was`, own.every((t) => t.includes(lang === 'zh-Hans' ? '「提交成绩单」' : '「提交成績單」') && !t.includes('（')))
    const noLocal = kinds.map((k) => parentText(k, lang, parent({ name: 'Carlos Marin', language: lang }), student, task('FAFSA form', 'financial'), 3))
    check(`${lang}: a parent with no Chinese name is greeted with 您好 alone`, noLocal.every((t) => t.startsWith('您好，') && !t.includes('Carlos')))
    check(`${lang}: every category has a Chinese name`, (['essay', 'application', 'testing', 'recommendation', 'financial', 'planning'] as const).every((c) => !/undefined/.test(parentText('upcoming', lang, p, student, task('X', c), 0))))
  }
  check('Simplified and Traditional are each in their own script', !/[書項協麻煩於這邊學]/.test(parentText('late', 'zh-Hans', zhang, student, task('FAFSA', 'financial'), 2)) && !/[书项协烦于这边学]/.test(parentText('late', 'zh-Hant', zhang, student, task('FAFSA', 'financial'), 2)))

  const seed = buildSeed()
  const queued = reminderQueue(seed).filter((r) => r.message.toKind === 'parent')
  check('in the sample firm no queued reminder greets a parent by full name', queued.length > 0 && queued.every((r) => !r.message.body.includes(`Hello ${r.message.toName},`) && !(r.message.bodyEn ?? '').includes(`Hello ${r.message.toName},`)), `${queued.length} queued`)
}

// ── Which side of a two-language message was left behind ────────────────────
{
  const start = { local: '您好。', en: 'Hello.' }
  check('nothing changed: neither side is behind', staleSide(start, { ...start }) === undefined)
  check('only the English changed: the Chinese, which is what is sent, is behind', staleSide(start, { local: '您好。', en: 'Hello there.' }) === 'local')
  check('only the Chinese changed: the English is behind', staleSide(start, { local: '您好！', en: 'Hello.' }) === 'en')
  check('both changed: neither is called behind', staleSide(start, { local: '您好！', en: 'Hello!' }) === undefined)
  check('changed and changed back is not a change', staleSide(start, { local: '您好。 ', en: 'Hello.' }) === undefined)
  const card = readFileSync(new URL('../src/components/ApprovalCard.tsx', import.meta.url), 'utf8')
  check('every two-language editor in the Inbox says so', (card.match(/<SidesNote /g) ?? []).length === 4 && !card.includes('TwoSides'))
}

console.log(failed === 0 ? `\nAll ${count} fault checks passed.` : `\n${failed} of ${count} fault checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
