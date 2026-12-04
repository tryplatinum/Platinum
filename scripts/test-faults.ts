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
import { activityLine, kindPhrase } from '../src/lib/activityLine.js'
import { KIND_LABEL, TYPED_NOTE, kindLabelOf } from '../src/lib/conversations.js'
import { DRAFT_TIME_LIMIT_MS, draftingState, parseAttempt, type DraftAttempt } from '../src/lib/drafting.js'
import { staleSide } from '../src/lib/language.js'
import { pageName, reportHref, reportPath } from '../src/lib/report.js'
import { canDeliver } from '../src/lib/delivery.js'
import { automaticReminders, parentHello, parentText, reminderQueue, reminderSwitch } from '../src/lib/reminders.js'
import { buildSeed, DEFAULT_REMINDER_RULES } from '../src/data/seed.js'
import { AppUpdated, UPDATED_MESSAGE, isStaleChunk, loadPart } from '../src/lib/updated.js'
import type { OutboxKind, Parent, Student, Task } from '../src/types.js'
import { dayIn } from '../shared/consent.js'
import { untilNextDay } from '../src/lib/dates.js'
import { agentSystemPrompt } from '../server/prompts.js'
import { buildStudentHeader } from '../server/agent/summary.js'
import { runTool } from '../server/agent/tools.js'
import type { AgentContext, Db } from '../server/agent/types.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

// ── A tab left open across a deploy ─────────────────────────────────────────
{
  const gone = [
    new TypeError('Failed to fetch dynamically imported module: https://app.example.com/assets/meetings-i9d-Zund.js'),
    new TypeError('error loading dynamically imported module: https://app.example.com/assets/meetings-i9d-Zund.js'),
    new TypeError('Importing a module script failed.'),
    new Error('Unable to preload CSS for /assets/Landing-BXFU9D6N.css'),
    new TypeError("'text/html' is not a valid JavaScript MIME type."),
  ]
  check('a part of the app that is gone is recognised in Chrome, Firefox and Safari', gone.every(isStaleChunk), gone.filter((e) => !isStaleChunk(e)).map((e) => e.message).join(' | '))
  const other = [new Error('Sign in first.'), new TypeError('Failed to fetch'), new Error('NetworkError when attempting to fetch resource.'), undefined, null, 'no', { message: 'Failed to fetch dynamically imported module' }]
  check('…and nothing else is: a lost connection, a refused save, something that is not an error', other.every((e) => !isStaleChunk(e)))
  const caught = async (load: () => Promise<unknown>) => load().then(() => undefined, (e: unknown) => e)
  const updated = await caught(() => loadPart(() => Promise.reject(gone[0])))
  check('loading a part that is gone says "Platinum was updated. Reload to continue."', updated instanceof AppUpdated && updated.message === UPDATED_MESSAGE && UPDATED_MESSAGE === 'Platinum was updated. Reload to continue.' && isStaleChunk(updated))
  const offline = new TypeError('Failed to fetch')
  check('…any other failure is passed on as it was, and a part that loads is returned', (await caught(() => loadPart(() => Promise.reject(offline)))) === offline && (await loadPart(() => Promise.resolve({ ok: 1 }))).ok === 1)
  const src = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const store = src('store/store.ts')
  const approve = store.slice(store.indexOf('approveAgentProposal: async (id) => {'))
  check('approving an assistant draft loads nothing new: the app hands scheduleMeeting over as it loads', /provideScheduleMeeting\(scheduleMeeting\)/.test(src('lib/meetings.ts')) && src('appMain.tsx').includes("import './lib/meetings'") && approve.includes('const scheduleMeeting = scheduleFromMeetings') && !/import\('\.\.\/lib\/meetings'\)/.test(approve))
  check('…and if that function is missing, the draft is left pending and the card can offer Reload', approve.indexOf('new AppUpdated()') > 0 && approve.indexOf('new AppUpdated()') < approve.indexOf('applyProposal(proposal') && approve.indexOf('applyProposal(proposal') < approve.indexOf("decideAgentProposal(id, 'approved')"))
  const awaited = ['App.tsx', 'main.tsx', 'store/store.ts'].flatMap((file) => [...src(file).matchAll(/import\('\.[^']+'\)/g)].map((m) => `${file} ${m[0]}`))
  const guarded = ['App.tsx', 'store/store.ts'].every((file) => [...src(file).matchAll(/(.{0,20})import\('\.[^']+'\)/g)].every((m) => m[1].endsWith('loadPart(() => '))) && src('main.tsx').includes('if (!isStaleChunk(error)) throw error')
  check('every part loaded later is guarded: the landing page and the app’s own entry', awaited.length === 3 && guarded && !src('store/store.ts').includes("import('../lib/meetings')"), awaited.join(' | '))
  check('a page that fails that way shows the same sentence with Reload, and the card offers Reload beside it', src('components/ErrorBoundary.tsx').includes('updated ? UPDATED_MESSAGE') && /error === UPDATED_MESSAGE &&[\s\S]{0,200}onClick=\{reloadPage\}/.test(src('components/ApprovalCard.tsx')))
}

// ── What a message is called ────────────────────────────────────────────────
{
  check('a message the assistant drafted is a "Message", not a reminder', kindLabelOf({ kind: 'reminder_upcoming' }) === 'Message')
  check('a reminder a rule queued keeps its name', kindLabelOf({ kind: 'reminder_upcoming', taskId: 't1', dedupeKey: 'student_upcoming:t1:student' }) === 'Reminder: due soon')
  check('a reminder about a task, pressed from the task, keeps its name', kindLabelOf({ kind: 'reminder_upcoming', taskId: 't1' }) === 'Reminder: due soon')
  check('a late reminder is never renamed', kindLabelOf({ kind: 'reminder_late' }) === 'Reminder: late')
  check('a message the counselor typed is a "Message", to a parent or a student', kindLabelOf({ kind: 'parent_report', note: TYPED_NOTE }) === 'Message' && kindLabelOf({ kind: 'weekly_text', note: TYPED_NOTE }) === 'Message')
  check('what goes to a parent is a Parent update, and a weekly text keeps its name', kindLabelOf({ kind: 'parent_report' }) === 'Parent update' && kindLabelOf({ kind: 'weekly_text', note: 'Sent from your own phone' }) === 'Weekly text')
  // One name. The student page's tab ("Parent reports") and the email subject keep their words.
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const says = ['../src/lib/derive.ts', '../src/lib/conversations.ts', '../src/components/ui.tsx', '../src/components/ApprovalCard.tsx', '../src/screens/counselor/Activity.tsx', '../src/screens/counselor/Messages.tsx', '../src/components/messages/Queue.tsx', '../src/components/agent/AgentPanel.tsx'].filter((file) => /['"`>]Parent report\b(?!s)/.test(read(file)))
  check('no label a counselor reads says "Parent report": the Inbox, Messages, the Queue, Activity and the assistant’s cards say "Parent update"', says.length === 0, says.join())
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
  check('every two-language editor in the Inbox says so', (card.match(/<SidesNote /g) ?? []).length === 5 && !card.includes('TwoSides'))
}

// ── Drafts from a meeting: under way, failed, or never asked for ────────────
{
  const at = 1_000_000
  const out: DraftAttempt = { status: 'drafting', mode: 'full', at }
  check('no attempt on this device: nothing is claimed', draftingState(undefined, at) === undefined)
  check('a request this page holds is under way', draftingState(out, at + 1_000, true)?.status === 'drafting')
  check('a request another tab may hold is believed until the time limit', draftingState(out, at + DRAFT_TIME_LIMIT_MS - 1)?.status === 'drafting')
  check('…and is a failure from the limit on: the wait always ends', draftingState(out, at + DRAFT_TIME_LIMIT_MS)?.status === 'failed')
  const under = draftingState(out, at)
  check('the wait says when it ends', under?.status === 'drafting' && under.endsAt === at + DRAFT_TIME_LIMIT_MS)
  const failedState = draftingState({ status: 'failed', mode: 'tasks', at, reason: 'Daily limit reached.' }, at + 5)
  check('a failure keeps how it was asked and why, for "Try again"', failedState?.status === 'failed' && failedState.mode === 'tasks' && failedState.reason === 'Daily limit reached.')
  check('a failure stays a failure however old', draftingState({ status: 'failed', mode: 'full', at }, at + 10 * DRAFT_TIME_LIMIT_MS)?.status === 'failed')
  check('a stored attempt is read back', parseAttempt(JSON.stringify(out))?.at === at)
  check('anything unreadable is no attempt', [null, '', 'x', '{}', '{"status":"done","at":1}', '{"status":"failed"}', 'null'].every((raw) => parseAttempt(raw) === undefined))
  check('the time limit is longer than one request and shorter than three minutes', DRAFT_TIME_LIMIT_MS > 120_000 && DRAFT_TIME_LIMIT_MS < 180_000)

  const ai = readFileSync(new URL('../src/services/ai.ts', import.meta.url), 'utf8')
  const guard = 'if (!preparedTextFor(student)) throw new AiFailure('
  check('prepared text never stands in for a real student: meeting drafts, notes and essay feedback fail instead', (ai.match(/if \(!preparedTextFor\(student\)\) throw new AiFailure\(/g) ?? []).length === 3)
  check('…and each prepared text comes after that check', ['genericMeetingDrafts(student', 'sampleNoteResult()', 'genericEssayFeedback()'].every((use) => ai.lastIndexOf(guard, ai.indexOf(use)) > ai.lastIndexOf('withPlaceholder', ai.indexOf(use))))
  const callers = ['../src/App.tsx', '../src/appMain.tsx', '../src/main.tsx', '../src/store/store.ts', '../src/components/forms.tsx'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'))
  check('only the preview may allow prepared text for anyone', callers.every((text) => !text.includes('allowPreparedDrafts') && !text.includes('setDraftTimeLimit')) && readFileSync(new URL('../preview.tsx', import.meta.url), 'utf8').includes('allowPreparedDrafts()'))
  const review = readFileSync(new URL('../src/components/meeting/MeetingReview.tsx', import.meta.url), 'utf8')
  check('the review says "The drafts could not be written." and offers Try again', review.includes('The drafts could not be written.') && review.includes('Try again'))
  const form = readFileSync(new URL('../src/components/forms.tsx', import.meta.url), 'utf8')
  check('Log meeting drafts through the path that records a failure', form.includes('draftMeetingNow(') && !/\bdraftMeeting\(/.test(form))
}

// ── Report a problem ────────────────────────────────────────────────────────
{
  const to = 'help@firm.example'
  check('no address: no link', reportHref(undefined, '/app/today', '1.0') === undefined && reportHref('  ', '/app/today', '1.0') === undefined)
  check('something that is not one plain address: no link', ['not an address', 'a@b.example?cc=c@d.example', 'a@b.example,c@d.example', 'a@b'].every((bad) => reportHref(bad, '/app', '1') === undefined))
  const href = reportHref(to, '/app/students/abc-123', '0.0.0 (abc1234)') ?? ''
  const body = decodeURIComponent(href.split('&body=')[1] ?? '')
  check('the link is a mailto to that address', href.startsWith(`mailto:${to}?subject=`))
  check('the body has the page and the version', body.includes('Page: /app/students/abc-123') && body.includes('Version: 0.0.0 (abc1234)'))
  check('the subject names the page', decodeURIComponent(href).includes('A problem on Student'))
  check("a student's link never goes in: the token after /s/ is left out", reportPath('/s/SECRET_TOKEN_VALUE') === '/s' && !(reportHref(to, '/s/SECRET_TOKEN_VALUE', '1') ?? '').includes('SECRET'))
  check('nor an invitation, a query string or a fragment', reportPath('/join/abc') === '/join' && reportPath('/app/meetings?student=1#x') === '/app/meetings' && reportPath('/s#SECRET') === '/s')
  check('pages are called by the names in the sidebar', pageName('/app') === 'Inbox' && pageName('/app/today') === 'Today' && pageName('/app/students/import') === 'Import students' && pageName('/app/students/x') === 'Student' && pageName('/me') === 'Your page' && pageName('/s') === 'Your page' && pageName('/nowhere') === 'Platinum')
  const boundary = readFileSync(new URL('../src/components/ErrorBoundary.tsx', import.meta.url), 'utf8')
  check('the error screen shows nothing of the error and sends nothing', !/error\.(message|stack)|console\.|fetch\(/.test(boundary) && boundary.includes('Something went wrong on this page.'))
  const env = readFileSync(new URL('../.env.example', import.meta.url), 'utf8')
  check('no address is kept in the repository', /^VITE_CONTACT_EMAIL=$/m.test(env))
}

// ── "Send reminders automatically": one switch, stored in the rules' modes ──
{
  type Mode = 'automatic' | 'needs_approval' | 'off'
  const rules = (...modes: Mode[]) => modes.map((mode, i) => ({ id: DEFAULT_REMINDER_RULES[i].id, mode }))
  const seed = buildSeed()
  check('a new firm and the sample start with the switch off: no rule is stored as automatic', !reminderSwitch(DEFAULT_REMINDER_RULES).automatic && DEFAULT_REMINDER_RULES.every((r) => r.mode !== 'automatic') && !reminderSwitch(seed.reminderRules).automatic && seed.reminderRules.every((r) => r.mode !== 'automatic'))
  check('no sample message claims to have been sent automatically', seed.outbox.every((m) => m.trigger !== 'automatic'))
  const off = reminderSwitch(rules('needs_approval', 'needs_approval', 'off'))
  const on = reminderSwitch(rules('automatic', 'automatic', 'off'))
  const mixed = reminderSwitch(rules('automatic', 'needs_approval', 'off'))
  const none = reminderSwitch(rules('off', 'off', 'off'))
  check('the switch is on only when every rule that is on is automatic', !off.automatic && on.automatic && !mixed.automatic)
  check('with no rule on the switch reads as off', !none.automatic && !none.anyOn && on.anyOn)
  check('a rule is on unless it is stored off', on.isOn({ mode: 'automatic' }) && on.isOn({ mode: 'needs_approval' }) && !on.isOn({ mode: 'off' }))
  check('a mixed firm reads as off and its automatic rules act as needs_approval', mixed.modeOf({ mode: 'automatic' }) === 'needs_approval' && mixed.modeOf({ mode: 'needs_approval' }) === 'needs_approval' && mixed.modeOf({ mode: 'off' }) === 'off')
  check('a rule turned on is stored by the switch: needs_approval when off, automatic when on; turned off is off', off.stored(true) === 'needs_approval' && on.stored(true) === 'automatic' && off.stored(false) === 'off' && on.stored(false) === 'off')
  check('flipping on rewrites exactly the rules that are on, and leaves the off ones off', JSON.stringify(off.flipped(true)) === JSON.stringify([{ id: DEFAULT_REMINDER_RULES[0].id, mode: 'automatic' }, { id: DEFAULT_REMINDER_RULES[1].id, mode: 'automatic' }]))
  check('flipping off does the reverse', JSON.stringify(on.flipped(false)) === JSON.stringify([{ id: DEFAULT_REMINDER_RULES[0].id, mode: 'needs_approval' }, { id: DEFAULT_REMINDER_RULES[1].id, mode: 'needs_approval' }]))
  check('flipping a mixed firm on rewrites only the rule that was not automatic, and off only the one that was', mixed.flipped(true).length === 1 && mixed.flipped(true)[0].mode === 'automatic' && mixed.flipped(false).length === 1 && mixed.flipped(false)[0].mode === 'needs_approval')
  check('flipping to where it already is changes nothing', off.flipped(false).length === 0 && on.flipped(true).length === 0)

  const firmOff = seed
  const firmOn = { ...seed, reminderRules: seed.reminderRules.map((r) => ({ ...r, mode: r.mode === 'off' ? ('off' as const) : ('automatic' as const) })) }
  const firmMixed = { ...seed, reminderRules: seed.reminderRules.map((r, i) => ({ ...r, mode: i === 0 ? ('automatic' as const) : r.mode })) }
  const due = reminderQueue(firmOff)
  check('the sample has reminders due, on more than one channel', due.length > 2 && due.some((r) => canDeliver(r.message.channel)) && due.some((r) => !canDeliver(r.message.channel)), `${due.length}`)
  check('switch off: every due reminder is a draft to approve, and nothing is queued by itself', due.every((r) => r.mode === 'needs_approval') && automaticReminders(firmOff).length === 0)
  check('a mixed firm: the same', reminderQueue(firmMixed).every((r) => r.mode === 'needs_approval') && automaticReminders(firmMixed).length === 0)
  const auto = automaticReminders(firmOn)
  const onQueue = reminderQueue(firmOn)
  check('switch on: the same reminders are due, none added or dropped', onQueue.length === due.length && onQueue.every((r) => due.some((d) => d.key === r.key)))
  check('…the ones Platinum can deliver are queued without asking', auto.length > 0 && auto.length === due.filter((r) => canDeliver(r.message.channel)).length && auto.every((r) => canDeliver(r.message.channel)))
  check('…with the same key "Approve and send" would use', auto.every((r) => r.message.dedupeKey === r.key && r.key === `${r.ruleId}:${r.taskId}:${r.message.parentId ?? 'student'}`))
  {
    // Someone with no number or address for their channel: queued, the message could only fail.
    const one = auto[0]
    const bare = { ...firmOn, students: firmOn.students.map((st) => (st.id === one.studentId ? { ...st, phone: undefined, email: undefined, parents: st.parents.map((pa) => ({ ...pa, phone: undefined, email: undefined })) } : st)) }
    const theirs = reminderQueue(bare).filter((r) => r.studentId === one.studentId)
    check('…a reminder to someone with no number or address is never queued either: it stays a draft', theirs.length > 0 && theirs.every((r) => r.mode === 'needs_approval') && !automaticReminders(bare).some((r) => r.studentId === one.studentId))
  }
  check('…a reminder on WeChat or LINE is never queued: it stays a draft to send by hand', onQueue.filter((r) => !canDeliver(r.message.channel)).every((r) => r.mode === 'needs_approval' && !auto.some((a) => a.key === r.key)))
  check('…and only rule reminders: each is a reminder from a rule that is on', auto.every((r) => r.message.kind.startsWith('reminder_') && firmOn.reminderRules.some((rule) => rule.id === r.ruleId && rule.mode === 'automatic')))
  {
    // Everything else that can be sent is waiting in this firm too, and none of it comes through.
    const waiting = { reports: firmOn.reports.length, drafts: firmOn.messageDrafts.length, proposals: firmOn.agentProposals.length, meetings: firmOn.meetings.filter((m) => m.ai).length, weekly: firmOn.weeklyTexts.length }
    const bodies = new Set(auto.map((r) => r.message.body))
    const otherText = [...firmOn.reports.flatMap((r) => [r.bodyEn, r.bodyLocal ?? ""]), ...firmOn.messageDrafts.map((d) => d.body), ...firmOn.weeklyTexts.map((w) => w.body)].filter(Boolean)
    check('a parent update, a recap, an assistant draft, a template message, a typed message and a weekly text are never queued by the switch', waiting.reports + waiting.drafts + waiting.proposals + waiting.meetings > 0 && otherText.every((text) => !bodies.has(text)) && auto.every((r) => due.some((d) => d.key === r.key && d.message.body === r.message.body)), JSON.stringify(waiting))
  }
  const one = auto[0]
  const row = (status: 'queued' | 'sent' | 'cancelled', trigger: 'automatic' | 'approved') => ({ ...one.message, id: 'auto-1', sentAt: new Date().toISOString(), sendAfter: new Date().toISOString(), status, trigger })
  check('once queued it is not queued again: by this tab…', !automaticReminders(firmOn, new Set([one.key])).some((r) => r.key === one.key))
  check('…or after a reload, while its message is in the outbox', !automaticReminders({ ...firmOn, outbox: [row('queued', 'automatic'), ...firmOn.outbox] }).some((r) => r.key === one.key) && !automaticReminders({ ...firmOn, outbox: [row('sent', 'automatic'), ...firmOn.outbox] }).some((r) => r.key === one.key))
  {
    const undone = { ...firmOn, outbox: [row('cancelled', 'automatic'), ...firmOn.outbox] }
    check('one that was undone is not queued again: it waits as a draft', !automaticReminders(undone).some((r) => r.key === one.key) && reminderQueue(undone).find((r) => r.key === one.key)?.mode === 'needs_approval')
  }
  check('a skip wins: a skipped reminder is never queued', !automaticReminders({ ...firmOn, reminderSkips: [{ id: 'k', dedupeKey: one.key, skippedAt: new Date().toISOString() }] }).some((r) => r.key === one.key))
  check('an archived student gets none', !automaticReminders({ ...firmOn, students: firmOn.students.map((s) => (s.id === one.studentId ? { ...s, archived: true } : s)) }).some((r) => r.studentId === one.studentId))

  const src = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const service = src('services/automaticReminders.ts')
  check('the one place that queues without a press takes its list from automaticReminders and nothing else', (service.match(/sendMessage\(/g) ?? []).length === 1 && /for \(const r of go\)/.test(service) && /const due = automaticReminders\(/.test(service) && /trigger: 'automatic'/.test(service))
  check('…and asks the database which keys are taken before it queues', /await reminderKeysTaken\(/.test(service) && service.indexOf('reminderKeysTaken(') < service.indexOf('sendMessage('))
  const screens = ['components/messages/Queue.tsx', 'components/messages/Thread.tsx', 'components/ApprovalCard.tsx', 'screens/counselor/Approvals.tsx', 'screens/counselor/Messages.tsx', 'components/meeting/MeetingReview.tsx', 'components/agent/AgentPanel.tsx', 'components/messages/WriteMessage.tsx']
  check('no screen queues anything as automatic', screens.every((f) => !/trigger: 'automatic'/.test(src(f))))
  check('"Send now" and the scheduled strip are gone from the Queue', !/Send now|scheduled<|runDailySend/.test(src('components/messages/Queue.tsx')))
  const settings = src('components/ReminderSettings.tsx')
  check('the switch says what it does, off and on', settings.includes('Reminders are drafted for you. Nothing is sent until you approve it.') && settings.includes('Reminders from the rules below are sent without asking. They go from your account, while you have Platinum open. Messages written after a meeting always wait for you.'))
  check('turning it on asks once, in these words', settings.includes('Reminders will be sent without your approval. You can undo each one for 10 seconds, and turn this off at any time.') && settings.includes("action: 'Turn on'"))
  check('only the owner flips it, and a counselor is told so', settings.includes('Only the firm’s owner can change this.') && /disabled=\{!owner/.test(settings))
  check('flipping is one save, and a failed save says so', /attempt\(\(\) => setRuleModes\(state\.flipped\(to\)\)\)/.test(settings) && settings.includes('The switch was not changed.'))
}

// ── An Activity line is one sentence that names the person once ────────────
{
  const ctx = { counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', outbox: [] as never[] }
  const line = (text: string, actor: 'counselor' | 'system' | 'ai' | 'student' | 'parent' = 'counselor', extra: Partial<typeof ctx> = {}) => activityLine({ actor, text, studentId: 's1', at: '2026-12-03T10:00:00Z' }, { ...ctx, ...extra })
  check('a kind is called what the screens call it, in lower case with its article', kindPhrase({ kind: 'reminder_upcoming', taskId: 't' }) === 'a reminder' && kindPhrase({ kind: 'reminder_late' }) === 'a reminder' && kindPhrase({ kind: 'parent_report' }) === 'a parent update' && kindPhrase({ kind: 'meeting_recap' }) === 'a meeting recap' && kindPhrase({ kind: 'reminder_upcoming' }) === 'a message' && kindPhrase({ kind: 'weekly_text' }) === 'a weekly text' && kindPhrase({ kind: 'essay_feedback' }) === 'essay feedback')
  check('the live site’s line: "confirmed your phone sent a reminder upcoming to Aaron Lin"', line('You confirmed your phone sent a reminder upcoming to Aaron Lin.') === 'Sarah confirmed the phone sent a reminder to Aaron Lin.', line('You confirmed your phone sent a reminder upcoming to Aaron Lin.'))
  check('…and without its first word or its full stop', line('confirmed your phone sent a reminder upcoming to Aaron Lin').includes('a reminder to Aaron Lin') && !line('confirmed your phone sent a reminder upcoming to Aaron Lin').includes('upcoming'))
  check('a name written twice is written once', line('Sarah Lindqvist Sarah approved a new task: Draft the essay') === 'Sarah approved a new task: Draft the essay.' && line('Sarah Sarah logged the meeting “Check-in”') === 'Sarah logged the meeting “Check-in”.')
  check('a line the browser wrote with the name in it is left as it is, with a full stop', line('Sarah approved a new task: Draft the essay') === 'Sarah approved a new task: Draft the essay.' && line('Sarah imported 12 students from a spreadsheet') === 'Sarah imported 12 students from a spreadsheet.')
  check('the database’s lines get their subject and the screen’s name for the kind', line('Approved a parent report to Helen Vale.') === 'Sarah approved a parent update to Helen Vale.' && line('Cancelled a meeting recap to Nora.') === 'Sarah cancelled a meeting recap to Nora.' && line('Approved a reminder late to Zhang Wei.') === 'Sarah approved a reminder to Zhang Wei.')
  check('the sender’s lines say Platinum sent it, or that it was not sent and why', line('Sent a parent report to Helen Vale.', 'system') === 'Platinum sent a parent update to Helen Vale.' && line('Failed to send a weekly text to Nora: The address is not on the allowlist.', 'system') === 'A weekly text to Nora was not sent: The address is not on the allowlist.', line('Failed to send a weekly text to Nora: The address is not on the allowlist.', 'system'))
  check('the preview’s note after a send is kept', line('Sent a meeting recap to Nora. (Preview: nothing left this page.)', 'system') === 'Platinum sent a meeting recap to Nora. (Preview: nothing left this page.)', line('Sent a meeting recap to Nora. (Preview: nothing left this page.)', 'system'))
  check('the phone’s lines never say "you" or "your"', ['Your phone took a weekly text to Nora.', 'Your phone confirmed, late, that it sent a weekly text to Nora.', 'Sent a weekly text to Nora from your phone.', 'Failed to send a weekly text to Nora: your phone could not send it.', 'Your phone took a weekly text to Nora but did not confirm it.', 'Your phone did not answer for a weekly text to Nora.', 'Cancelled a weekly text to Nora before your phone took it.'].every((text) => !/\byou(r)?\b/i.test(line(text, 'system')) && line(text, 'system').toLowerCase().includes('a weekly text to nora')))
  check('…for example', line('Sent a weekly text to Nora from your phone.', 'system') === 'A weekly text to Nora was sent from Sarah’s phone.' && line('Cancelled a weekly text to Nora before your phone took it.') === 'Sarah cancelled a weekly text to Nora before the phone took it.')
  const typed = { id: 'o1', studentId: 's1', toKind: 'parent', toName: 'Helen Vale', kind: 'reminder_upcoming', sentAt: '2026-12-03T10:00:01Z', approval: { by: 'Marcus Oyelaran', at: '2026-12-03T10:00:00Z' } }
  check('a message the assistant drafted or a counselor typed is "a message", and the approver is who the line names', line('Approved a reminder upcoming to Helen Vale.', 'counselor', { outbox: [typed] as never[] }) === 'Marcus approved a message to Helen Vale.', line('Approved a reminder upcoming to Helen Vale.', 'counselor', { outbox: [typed] as never[] }))
  check('…a message to someone else, or another student’s, is not taken for it', line('Approved a reminder upcoming to Zhang Wei.', 'counselor', { outbox: [typed] as never[] }) === 'Sarah approved a reminder to Zhang Wei.')
  check('the browser’s lines that start with what was done get who did it', line('Approved assistant draft (parent_update)') === 'Sarah approved a parent update the assistant drafted.' && line('Discarded assistant draft (message)') === 'Sarah discarded a message the assistant drafted.' && line('Skipped reminder about “FAFSA” until turned back on.') === 'Sarah skipped a reminder about “FAFSA” until turned back on.' && line('Added 2 tasks from the “Onboarding” template.') === 'Sarah added 2 tasks from the “Onboarding” template.' && line('Profile updated: GPA → 3.9') === 'Sarah updated the profile: GPA → 3.9.' && line('Approved profile change from the assistant: GPA') === 'Sarah approved a profile change from the assistant: GPA.')
  check('a line from the AI, a student or a parent is not given the counselor’s name', line('Drafts from “Check-in” are ready for review', 'ai') === 'Drafts from “Check-in” are ready for review.' && line('Kevin marked “Send transcript” done', 'student') === 'Kevin marked “Send transcript” done.')
  // Two members: Sarah reads the log, Dana wrote some of it. A line is shown under its writer's name.
  const members = { 'u-sarah': 'Sarah Lindqvist', 'u-dana': 'Dana Whitlock' }
  const by = (text: string, actorUser?: string) => activityLine({ actor: 'counselor', text, studentId: 's1', at: '2026-12-03T10:00:00Z', actorUser }, { ...ctx, members })
  check('a line another member wrote is shown under their name, not the reader’s', by('Added 2 tasks from the “Onboarding” template.', 'u-dana') === 'Dana added 2 tasks from the “Onboarding” template.' && by('Skipped reminder about “FAFSA”.', 'u-dana') === 'Dana skipped a reminder about “FAFSA”.' && by('Approved assistant draft (message)', 'u-dana') === 'Dana approved a message the assistant drafted.' && by('Profile updated: GPA → 3.9', 'u-dana') === 'Dana updated the profile: GPA → 3.9.', by('Added 2 tasks from the “Onboarding” template.', 'u-dana'))
  check('…the reader’s own line keeps their name', by('Added 2 tasks from the “Onboarding” template.', 'u-sarah') === 'Sarah added 2 tasks from the “Onboarding” template.')
  check('…a line by someone no longer in the firm says "A former member"', by('Added a task: Draft the essay', 'u-gone') === 'A former member added a task: Draft the essay.', by('Added a task: Draft the essay', 'u-gone'))
  check('…a doubled name is taken off by the writer’s full name', by('Dana Whitlock Dana approved a new task: Draft the essay', 'u-dana') === 'Dana approved a new task: Draft the essay.', by('Dana Whitlock Dana approved a new task: Draft the essay', 'u-dana'))
  check('…a stored message line that names the writer is left as it is', by('Dana approved a new task: Draft the essay', 'u-dana') === 'Dana approved a new task: Draft the essay.')
  const caseloadSource = readFileSync(new URL('../shared/caseload.ts', import.meta.url), 'utf8')
  check('the firm loads every member’s name, for the log', /from\('firm_members'\)\.select\('user_id, display_name'\)/.test(caseloadSource) && /members: colleagues\.error \? undefined/.test(caseloadSource))
  const seed = buildSeed()
  const written = seed.activity.map((e) => activityLine(e, { counselorName: seed.firm.counselorName, counselorFirstName: seed.firm.counselorFirstName, outbox: seed.outbox }))
  const odd = written.filter((text) => /reminder (upcoming|late)|parent report|\byou(r)?\b|_/.test(text) || !/[.!?](\s*\(.*\))?$/.test(text) || new RegExp(`${seed.firm.counselorFirstName} ${seed.firm.counselorFirstName}\\b`).test(text))
  check('every line of the sample firm reads as a sentence, with no stored kind in it', written.length > 0 && odd.length === 0, odd.slice(0, 3).join(' | '))
  const page = readFileSync(new URL('../src/screens/counselor/Activity.tsx', import.meta.url), 'utf8')
  check('the Activity page writes each row through that one function, and has no separate name beside it', page.includes('activityLine(event') && !page.includes('whoDidIt'))
}

// ── The assistant's "today" is the firm's date, not the server's UTC one ─────
{
  // 7 PM in Los Angeles on Dec 3 is 3 AM on Dec 4 in UTC, where the server runs.
  const evening = new Date('2026-12-04T03:00:00Z')
  check('a firm’s today is its own date: Dec 3 in the Pacific evening, though UTC is already Dec 4', dayIn('America/Los_Angeles', evening) === '2026-12-03' && dayIn('America/New_York', evening) === '2026-12-03' && dayIn('Pacific/Honolulu', evening) === '2026-12-03', dayIn('America/Los_Angeles', evening))
  check('…an unknown zone counts as the default one, never as UTC', dayIn('Mars/Base', evening) === '2026-12-03')
  const agentFiles = ['server/agent/run.ts', 'server/agent/tools.ts', 'server/agent/brief.ts', 'server/agent/summary.ts']
  const utcToday = agentFiles.filter((f) => /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')))
  check('the assistant never takes today from the server’s clock in UTC', utcToday.length === 0, utcToday.join(", "))
  const run = readFileSync(new URL('../server/agent/run.ts', import.meta.url), 'utf8')
  check('…the turn computes that date once, from the firm row, and passes the same value on', /const today = dayIn\(firm\.timeZone\)/.test(run) && /buildStudentHeader\([^)]*, today\)/.test(run) && /today,/.test(run) && !/firmToday\(/.test(run))

  // 7 PM in Los Angeles on Dec 3. The header, the prompt and a tool must all use Dec 3, not Dec 4.
  const pacific = dayIn('America/Los_Angeles', evening)
  const user = fakeFirm({
    students: { first_name: 'Nora', last_name: 'Vale', grad_year: 2027, onboarded_on: '2026-01-01', school: null, gpa: null, activities: [] },
    parents: [],
    tasks: [
      { title: 'Due on the Pacific day', due_date: '2026-12-03', status: 'todo' },
      { title: 'Due the next UTC day', due_date: '2026-12-04', status: 'todo' },
    ],
    meetings: [],
  })
  const header = await buildStudentHeader(user, 'firm', 'counselor', 'student', pacific)
  const prompt = agentSystemPrompt({
    counselorName: 'A',
    counselorFirstName: 'A',
    student: { name: 'Nora Vale', gradYear: 2027, header: header.text },
    today: pacific,
  })
  const listed = await runTool(toolContext(pacific), 'list_meetings', {})
  const from = listed.ok && listed.data && typeof listed.data === 'object' && 'from' in listed.data ? String(listed.data.from) : ''
  check(
    '…a Pacific evening is Dec 3 in the header, the prompt and the tools, not the UTC date',
    pacific === '2026-12-03' && header.text.includes('Overdue: none.') && !header.text.includes('days late') && prompt.includes('Today is 2026-12-03.') && !prompt.includes('Today is 2026-12-04.') && from === '2026-12-03',
    `header=${header.text.includes('Overdue: none.')} prompt=${prompt.includes('Today is 2026-12-03.')} from=${from}`,
  )
}

/** A query that resolves to `{ data, error }` however it is filtered. Enough for the date checks. */
function fakeFirm(tables: Record<string, unknown>): Db {
  const answer = (data: unknown) => {
    const result = { data, error: null as null }
    const chain = {
      select: () => chain,
      eq: () => chain,
      gte: () => chain,
      lte: () => chain,
      order: () => chain,
      limit: () => chain,
      is: () => chain,
      not: () => chain,
      maybeSingle: () => Promise.resolve(result),
      then: (ok: (value: typeof result) => unknown, err?: (reason: unknown) => unknown) => Promise.resolve(result).then(ok, err),
    }
    return chain
  }
  return { from: (table: string) => answer(tables[table] ?? []) } as unknown as Db
}

function toolContext(today: string): AgentContext {
  return {
    firmId: 'firm',
    counselorId: 'counselor',
    counselorName: 'A',
    counselorFirstName: 'A',
    firmName: 'Firm',
    studentId: null,
    threadId: 'thread',
    user: fakeFirm({ students: [], meetings: [] }),
    service: fakeFirm({}),
    createdProposals: [],
    today,
  }
}

// ── A workspace left open past midnight moves to the new day ────────────────
{
  const late = new Date(2026, 11, 4, 23, 59, 50)
  const wait = untilNextDay(late)
  check('the next redraw is just after local midnight', wait >= 10_000 && wait <= 12_000, String(wait))
  check('…and a whole day ahead at one second past midnight', untilNextDay(new Date(2026, 11, 5, 0, 0, 1)) === 86_400_000, String(untilNextDay(new Date(2026, 11, 5, 0, 0, 1))))
  const watcher = readFileSync(new URL('../src/services/dayChange.ts', import.meta.url), 'utf8')
  const layout = readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8')
  check('the signed-in layout redraws every page when the date changes, and when the tab comes back on a new day', /useEffect\(\(\) => watchDayChange\(\), \[\]\)/.test(layout) && /setState\(\(s\) => \(\{ data: \{ \.\.\.s\.data \} \}\)\)/.test(watcher) && /visibilitychange/.test(watcher))
  check('…and saves nothing doing it', !/save|queue|apply|attempt\(/.test(watcher.replace(/\/\/.*$/gm, '')))
}

console.log(failed === 0 ? `\nAll ${count} fault checks passed.` : `\n${failed} of ${count} fault checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
