// Reminders. The queue of reminders that are due is derived from tasks and the
// counselor's rules; nothing is stored until one "goes out" (see the store's
// sendReminder, which writes to the on-screen log).
//
// Reminders are fixed templates, not AI output. Each rule is on or off, and the
// firm has one switch, "Send reminders automatically", off by default. With the
// switch off a due reminder is a draft to approve. With it on, a reminder
// Platinum can deliver is queued without asking while the app is open (see
// services/automaticReminders.ts). How the switch is stored is in
// reminderSwitch below, and nowhere else.
//
// NOTE: Chinese templates need a native-speaker review.

import { draftWords } from '../../shared/draftLength.js'
import { STUDENT_LINK_PLACEHOLDER, STUDENT_LINK_PREVIEW } from '../../shared/dispatch.js'
import type { AppData, ID, Language, OutboxMessage, Parent, ReminderMode, ReminderRule, ReminderSkip, Student, Task } from '../types'
import { daysBetween, formatDate, formatDateLong, formatDateZh, formatTime, todayISO, type ISODate } from './dates.js'
import { BILLING_NOTE_KEY, billingNoteDrafts } from './billingNotes.js'
import { byId } from './byStudent.js'
import { canDeliver, canDeliverTo } from './delivery.js'
import { activeStudents, daysLate, fullName, isLate, isOpen, primaryParent, type WeeklyTextItems } from './derive.js'
import { studentLanguage, zhGiven, zhGreeting } from './language.js'
import { editFor, reminderEdits, type ReminderEdits } from './reminderEdits.js'

/** True when a skip still keeps this dedupe key out of the queue. */
export function skipIsActive(skip: Pick<ReminderSkip, 'until'>, today: ISODate = todayISO()): boolean {
  if (!skip.until) return true
  return daysBetween(today, skip.until) > 0
}

/** Active skips keyed by dedupe_key. */
export function activeSkipKeys(skips: ReminderSkip[], today: ISODate = todayISO()): Set<string> {
  return new Set(skips.filter((s) => skipIsActive(s, today)).map((s) => s.dedupeKey))
}

export interface ReminderDraft {
  /** Identifies this reminder (rule + task + recipient) so it is not sent twice. */
  key: string
  /** The rule that drafted it. `typed` for a reminder written from "Remind" on a task and given back by Undo; `billing` for a note Billing drafted for an owner (lib/billingNotes.ts). */
  ruleId: ReminderRule['id'] | 'typed' | 'billing'
  /** Written by the counselor from "Remind" on a task, not by a rule. Never sent by the switch. */
  typed?: true
  mode: ReminderMode
  studentId: ID
  /** The task it is about. A billing note is about none. */
  taskId?: ID
  taskTitle: string
  /** Set when the counselor changed the words before approving: the rule's own sentence, to tell the two apart. */
  ruleBody?: string
  ruleBodyEn?: string
  message: Omit<OutboxMessage, 'id' | 'sentAt' | 'status' | 'sendAfter' | 'approvedBy' | 'approvedAt' | 'providerMessageId' | 'error' | 'trigger'>
}

/**
 * The firm's one switch and each rule's on or off, read from the stored modes.
 * Nothing new is stored: a rule that is off is `off`; a rule that is on is
 * `needs_approval` while the switch is off and `automatic` while it is on.
 *
 * The switch reads as on only when at least one rule is on and every rule that
 * is on is `automatic`. A firm with a mix (from before there was a switch)
 * reads as off, and its `automatic` rules are treated as `needs_approval`
 * until the switch is flipped. Every place that needs a rule's mode asks here.
 */
export function reminderSwitch(rules: readonly Pick<ReminderRule, 'id' | 'mode'>[]) {
  const on = rules.filter((r) => r.mode !== 'off')
  const automatic = on.length > 0 && on.every((r) => r.mode === 'automatic')
  /** What is stored for a rule that is on (true) or off, with the switch as it is, or as `to` says. */
  const stored = (isOn: boolean, to: boolean = automatic): ReminderMode => (!isOn ? 'off' : to ? 'automatic' : 'needs_approval')
  return {
    /** "Send reminders automatically" is on. */
    automatic,
    /** At least one rule is on. With none, there is nothing for the switch to cover. */
    anyOn: on.length > 0,
    isOn: (rule: Pick<ReminderRule, 'mode'>): boolean => rule.mode !== 'off',
    /** The mode a rule acts with, whatever a mixed firm has stored. */
    modeOf: (rule: Pick<ReminderRule, 'mode'>): ReminderMode => stored(rule.mode !== 'off'),
    stored,
    /** Flipping the switch: the rules whose stored mode changes, for one save. Rules that are off stay off. */
    flipped: (to: boolean): { id: ReminderRule['id']; mode: ReminderMode }[] => on.filter((r) => r.mode !== stored(true, to)).map((r) => ({ id: r.id, mode: stored(true, to) })),
  }
}

/** A reminder that went out this recently is not queued again. */
export const REPEAT_AFTER_DAYS = 3

export type ReminderKind = 'upcoming' | 'late' | 'escalation'
type Kind = ReminderKind

const HAS_CHINESE = /[\u3400-\u9fff\uf900-\ufaff]/

const ZH_CATEGORY: Record<'zh-Hans' | 'zh-Hant', Record<Task['category'], string>> = {
  'zh-Hans': { essay: '文书', application: '申请', testing: '考试', recommendation: '推荐信', financial: '学费与助学金', planning: '升学规划' },
  'zh-Hant': { essay: '文書', application: '申請', testing: '考試', recommendation: '推薦信', financial: '學費與助學金', planning: '升學規劃' },
}

/**
 * How an English reminder greets a parent: never the full name. A parent with
 * a name in Chinese is "Mr. Chen" or "Ms. Chen", the same person the Chinese
 * text calls 陳先生 (their romanised name puts the family name first).
 * Anyone else is greeted by first name. With no name at all it is "Hello,".
 */
export function parentHello(p: Parent): string {
  const parts = p.name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Hello,'
  if (p.localName) return `Hello ${p.relationship === 'Father' ? 'Mr.' : 'Ms.'} ${parts[0]},`
  return `Hello ${parts[0]},`
}

/**
 * The fixed wording for a reminder to a parent. Also the placeholder when the AI is unavailable.
 *
 * In Chinese a task whose title is in English is not quoted as if it were
 * Chinese: the sentence says what kind of task it is, and the title follows in
 * brackets so the parent can match it to what their child sees. A title
 * already in Chinese is quoted as before. A parent with no Chinese name is
 * greeted with 您好 alone, not their romanised full name.
 */
export function parentText(kind: Kind, lang: Language, p: Parent, s: Student, t: Task, late: number): string {
  const title = t.title
  const inChinese = HAS_CHINESE.test(title)
  if (lang === 'zh-Hans') {
    const hi = p.localName ? `${zhGreeting(p)}您好，` : '您好，'
    const name = zhGiven(s)
    const cat = ZH_CATEGORY['zh-Hans'][t.category] ?? '升学'
    if (kind === 'upcoming') return inChinese ? `${hi}提醒您：${name}的升学事项「${title}」将于${formatDateZh(t.dueDate)}到期，麻烦您留意一下。谢谢！` : `${hi}提醒您：${name}有一项${cat}方面的事项将于${formatDateZh(t.dueDate)}到期（${title}），麻烦您留意一下。谢谢！`
    if (kind === 'late') return inChinese ? `${hi}「${title}」原定${formatDateZh(t.dueDate)}完成，目前已逾期${late}天。这一项需要您这边协助，方便的话请尽快处理，有困难可以随时告诉我。` : `${hi}有一项需要您协助的${cat}事项（${title}）原定${formatDateZh(t.dueDate)}完成，目前已逾期${late}天。方便的话请尽快处理，有困难可以随时告诉我。`
    return inChinese ? `${hi}跟您说一下：${name}的「${title}」已经逾期${late}天了。我这边会直接跟进，也麻烦您在家提醒一下。谢谢！` : `${hi}跟您说一下：${name}有一项${cat}事项（${title}）已经逾期${late}天了。我这边会直接跟进，也麻烦您在家提醒一下。谢谢！`
  }
  if (lang === 'zh-Hant') {
    const hi = p.localName ? `${zhGreeting(p)}您好，` : '您好，'
    const name = zhGiven(s)
    const cat = ZH_CATEGORY['zh-Hant'][t.category] ?? '升學'
    if (kind === 'upcoming') return inChinese ? `${hi}提醒您：${name}的升學事項「${title}」將於${formatDateZh(t.dueDate)}到期，再麻煩您留意。謝謝！` : `${hi}提醒您：${name}有一項${cat}方面的事項將於${formatDateZh(t.dueDate)}到期（${title}），再麻煩您留意。謝謝！`
    if (kind === 'late') return inChinese ? `${hi}「${title}」原訂${formatDateZh(t.dueDate)}完成，目前已逾期${late}天。這一項需要您這邊協助，方便的話請盡快處理，有任何困難歡迎隨時告訴我。` : `${hi}有一項需要您協助的${cat}事項（${title}）原訂${formatDateZh(t.dueDate)}完成，目前已逾期${late}天。方便的話請盡快處理，有任何困難歡迎隨時告訴我。`
    return inChinese ? `${hi}跟您說一聲：${name}的「${title}」已經逾期${late}天了。我這邊會直接跟進，也麻煩您在家提醒一下。謝謝！` : `${hi}跟您說一聲：${name}有一項${cat}事項（${title}）已經逾期${late}天了。我這邊會直接跟進，也麻煩您在家提醒一下。謝謝！`
  }
  const hello = parentHello(p)
  const days = `${late} ${late === 1 ? 'day' : 'days'}`
  if (kind === 'upcoming') return `${hello} a reminder: “${title}” for ${s.firstName} is due ${formatDate(t.dueDate)}. Thank you!`
  if (kind === 'late') return `${hello} “${title}” was due ${formatDate(t.dueDate)} and is now ${days} late. This one needs your help. Please take care of it when you can, and tell me if anything is in the way.`
  return `${hello} a heads-up: ${s.firstName}’s task “${title}” is ${days} overdue. I am following up directly, and a nudge at home would help. Thank you!`
}

/**
 * The fixed wording for a reminder to a student, in the student's language.
 * English is unchanged. In Chinese the sentence names the kind of task and,
 * when the title is not already Chinese, puts that English title in brackets.
 * The student is greeted by first name.
 */
export function studentText(kind: 'upcoming' | 'late', s: Student, t: Task, late: number, language: Language = studentLanguage(s)): string {
  if (language === 'zh-Hans' || language === 'zh-Hant') return studentTextZh(language, kind, s, t, late)
  if (kind === 'upcoming') {
    const n = daysBetween(todayISO(), t.dueDate)
    const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
    return `Hi ${s.firstName}, a reminder that “${t.title}” is due ${when} (${formatDate(t.dueDate)}). Reply here if you are stuck.`
  }
  return `Hi ${s.firstName}, “${t.title}” was due ${formatDate(t.dueDate)} and is now ${late} ${late === 1 ? 'day' : 'days'} late. Can you send what you have today?`
}

function studentTextZh(lang: 'zh-Hans' | 'zh-Hant', kind: 'upcoming' | 'late', s: Student, t: Task, late: number): string {
  const name = zhGiven(s)
  const title = t.title
  const inChinese = HAS_CHINESE.test(title)
  const cat = ZH_CATEGORY[lang][t.category] ?? (lang === 'zh-Hant' ? '升學' : '升学')
  const date = formatDateZh(t.dueDate)
  const hi = `${name}你好，`
  if (kind === 'upcoming') {
    const n = daysBetween(todayISO(), t.dueDate)
    const when = n <= 0 ? '今天' : n === 1 ? '明天' : lang === 'zh-Hant' ? `${n}天後` : `${n}天后`
    if (lang === 'zh-Hant') {
      return inChinese
        ? `${hi}提醒一下：「${title}」${when}到期（${date}）。如果卡住了，直接回我。`
        : `${hi}提醒一下：有一項${cat}方面的事項${when}到期（${title}，${date}）。如果卡住了，直接回我。`
    }
    return inChinese
      ? `${hi}提醒一下：「${title}」${when}到期（${date}）。如果卡住了，直接回我。`
      : `${hi}提醒一下：有一项${cat}方面的事项${when}到期（${title}，${date}）。如果卡住了，直接回我。`
  }
  if (lang === 'zh-Hant') {
    return inChinese
      ? `${hi}「${title}」原訂${date}完成，目前已逾期${late}天。今天可以把你已經做的發給我嗎？`
      : `${hi}有一項${cat}方面的事項（${title}）原訂${date}完成，目前已逾期${late}天。今天可以把你已經做的發給我嗎？`
  }
  return inChinese
    ? `${hi}「${title}」原定${date}完成，目前已逾期${late}天。今天可以把你已经做的发给我吗？`
    : `${hi}有一项${cat}方面的事项（${title}）原定${date}完成，目前已逾期${late}天。今天可以把你已经做的发给我吗？`
}

/** Every reminder that should go out now, given the tasks and the rules. */
export function reminderQueue(data: AppData, edits: ReminderEdits = reminderEdits()): ReminderDraft[] {
  const today = todayISO()
  const rule = (id: ReminderRule['id']) => data.reminderRules.find((r) => r.id === id)!
  const recentlySent = new Set(
    data.outbox
      .filter((o) => o.status !== 'cancelled' && o.dedupeKey && daysBetween(o.sentAt.slice(0, 10), today) < REPEAT_AFTER_DAYS)
      .map((o) => o.dedupeKey),
  )
  // A reminder about the task sent by hand (the "Remind" button, or one the assistant drafted)
  // carries no rule key. It still counts: the same person is not reminded of the same task twice
  // inside the repeat window.
  const about = (taskId: ID, parentId: ID | undefined) => `${taskId}:${parentId ?? 'student'}`
  const recentlyReminded = new Set(
    data.outbox
      .filter((o) => o.status !== 'cancelled' && o.taskId && daysBetween(o.sentAt.slice(0, 10), today) < REPEAT_AFTER_DAYS)
      .map((o) => about(o.taskId!, o.toKind === 'parent' ? o.parentId : undefined)),
  )
  const skipped = activeSkipKeys(data.reminderSkips ?? [], today)
  const firm = reminderSwitch(data.reminderRules)
  // A reminder that was queued automatically and then undone is not queued again by itself: it waits as a draft.
  const undone = new Set(data.outbox.filter((o) => o.status === 'cancelled' && o.trigger === 'automatic' && o.dedupeKey).map((o) => o.dedupeKey))
  const queue: ReminderDraft[] = []
  const escalated = new Set<ID>()
  const students = activeStudents(data)
  const studentOf = new Map(students.map((x) => [x.id, x]))

  const add = (r: ReminderRule, s: Student, t: Task, message: ReminderDraft['message']) => {
    const key = `${r.id}:${t.id}:${message.parentId ?? 'student'}`
    if (!firm.isOn(r) || recentlySent.has(key) || recentlyReminded.has(about(t.id, message.parentId)) || skipped.has(key)) return
    // Only what Platinum can deliver itself is ever sent without asking. WeChat and LINE stay drafts to send by hand,
    // and so does a reminder to someone with no number or address for their channel: queued, it could only fail.
    const reach = message.toKind === 'parent' ? s.parents.find((p) => p.id === message.parentId) : s
    // Words the counselor changed are theirs to approve: an edited reminder is never sent by the switch.
    const edit = editFor(edits, key, message.body)
    const mode: ReminderMode = firm.modeOf(r) === 'automatic' && canDeliver(message.channel) && canDeliverTo(message.channel, reach) && !undone.has(key) && !edit ? 'automatic' : 'needs_approval'
    const written = edit ? { ...message, body: edit.body, bodyEn: message.bodyEn === undefined ? undefined : (edit.bodyEn ?? message.bodyEn) } : message
    queue.push({ key, ruleId: r.id, mode, studentId: s.id, taskId: t.id, taskTitle: t.title, ...(edit ? { ruleBody: message.body, ruleBodyEn: message.bodyEn } : {}), message: { ...written, dedupeKey: key } })
  }

  const toParent = (kind: Kind, p: Parent, s: Student, t: Task, late: number): ReminderDraft['message'] => ({
    studentId: s.id,
    toKind: 'parent',
    toName: p.name,
    parentId: p.id,
    taskId: t.id,
    channel: p.channel,
    language: p.language,
    kind: kind === 'upcoming' ? 'reminder_upcoming' : 'reminder_late',
    body: parentText(kind, p.language, p, s, t, late),
    bodyEn: p.language === 'en' ? undefined : parentText(kind, 'en', p, s, t, late),
  })

  const open = data.tasks.filter(isOpen).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  for (const t of open) {
    const s = studentOf.get(t.studentId)
    if (!s) continue
    const late = daysLate(t, today)
    const until = daysBetween(today, t.dueDate)

    if (t.owner === 'student') {
      const lang = studentLanguage(s)
      const toStudent = (kind: 'upcoming' | 'late'): ReminderDraft['message'] => ({
        studentId: s.id,
        toKind: 'student',
        toName: fullName(s),
        taskId: t.id,
        channel: s.preferredChannel ?? 'text',
        language: lang,
        kind: kind === 'upcoming' ? 'reminder_upcoming' : 'reminder_late',
        body: studentText(kind, s, t, late, lang),
        bodyEn: lang === 'en' ? undefined : studentText(kind, s, t, late, 'en'),
      })
      if (isLate(t, today)) add(rule('student_late'), s, t, toStudent('late'))
      else if (until <= rule('student_upcoming').days) add(rule('student_upcoming'), s, t, toStudent('upcoming'))

      // One escalation per student, for their most overdue task, to the primary parent.
      const esc = rule('parent_escalation')
      const primary = primaryParent(s)
      if (primary && late >= esc.days && !escalated.has(s.id)) {
        escalated.add(s.id)
        add(esc, s, t, toParent('escalation', primary, s, t, late))
      }
    }

    if (t.owner === 'parent') {
      const p = s.parents.find((x) => x.id === t.ownerParentId)
      if (!p) continue
      if (isLate(t, today)) add(rule('parent_late'), s, t, toParent('late', p, s, t, late))
      else if (until <= rule('parent_upcoming').days) add(rule('parent_upcoming'), s, t, toParent('upcoming', p, s, t, late))
    }
  }
  queue.push(...typedReminders(data, today, students, edits))
  // Billing's notes, for an owner: never sent by the switch, since their mode is always needs_approval.
  queue.push(...billingNoteDrafts(data, today).map((r) => withEdit(r, edits)))
  return queue
}

/** A billing note with the owner's own words, when they changed them in the Inbox, as for a rule's reminder. */
function withEdit(r: ReminderDraft, edits: ReminderEdits): ReminderDraft {
  const edit = editFor(edits, r.key, r.message.body)
  if (!edit) return r
  const { body, bodyEn } = r.message
  return { ...r, ruleBody: body, ruleBodyEn: bodyEn, message: { ...r.message, body: edit.body, bodyEn: bodyEn === undefined ? undefined : (edit.bodyEn ?? bodyEn) } }
}

/** How long a reminder written from "Remind" and undone waits in the Inbox to be approved again or skipped. */
export const TYPED_REMINDER_DAYS = 14

/**
 * A reminder written from "Remind" on a task and undone in its 10 seconds. It
 * has no draft stored anywhere: the cancelled message is the record of its
 * words, so it comes back from there, as a draft to approve again or skip.
 * Only the newest such message for a task and a recipient, while the task is
 * open, nothing newer went to them about it, and it was not skipped.
 */
function typedReminders(data: AppData, today: ISODate, students: readonly Student[], edits: ReminderEdits): ReminderDraft[] {
  const out: ReminderDraft[] = []
  const skipped = new Set((data.reminderSkips ?? []).map((k) => k.dedupeKey))
  const sameAbout = (a: OutboxMessage, b: OutboxMessage) => a.taskId === b.taskId && a.toKind === b.toKind && (a.parentId ?? undefined) === (b.parentId ?? undefined)
  for (const o of data.outbox) {
    if (o.status !== 'cancelled' || o.trigger !== 'approved' || !o.taskId || (o.kind !== 'reminder_upcoming' && o.kind !== 'reminder_late')) continue
    // A rule's reminder comes back by itself, from its task. Only one written by hand, or given back before, is kept here.
    if (o.dedupeKey && !o.dedupeKey.startsWith(TYPED_KEY)) continue
    if (daysBetween(o.sentAt.slice(0, 10), today) > TYPED_REMINDER_DAYS) continue
    const key = `${TYPED_KEY}${o.id}`
    if (skipped.has(key)) continue
    const task = byId(data.tasks).get(o.taskId)
    const s = students.find((x) => x.id === o.studentId)
    if (!task || !isOpen(task) || !s) continue
    // Approved again, or undone again since: the newer one is what counts.
    if (data.outbox.some((x) => x.id !== o.id && sameAbout(x, o) && x.sentAt > o.sentAt)) continue
    // Reworded in the Inbox before it is approved again: the counselor's words, as for a rule's reminder.
    const edit = editFor(edits, key, o.body)
    out.push({
      key,
      ruleId: 'typed',
      typed: true,
      mode: 'needs_approval',
      studentId: s.id,
      taskId: task.id,
      taskTitle: task.title,
      ...(edit ? { ruleBody: o.body, ruleBodyEn: o.bodyEn } : {}),
      message: { studentId: o.studentId, toKind: o.toKind, toName: o.toName, parentId: o.parentId, taskId: o.taskId, channel: o.channel, language: o.language, kind: o.kind, body: edit ? edit.body : o.body, bodyEn: o.bodyEn === undefined ? undefined : (edit?.bodyEn ?? o.bodyEn), note: o.note, dedupeKey: key },
    })
  }
  return out
}

/** The key a typed reminder given back by Undo is approved again under, so the next Undo finds it. */
export const TYPED_KEY = 'typed:'

/**
 * The due reminders the switch covers: rule reminders (each carries its rule's
 * key) that Platinum can deliver, with the switch on. Nothing else is ever
 * returned, so a parent update, a recap, an assistant draft, a template message
 * or a typed message cannot be queued through here. `already` holds keys that
 * must not be queued again (this tab queued them, or the database has them).
 */
export function automaticReminders(data: AppData, already: ReadonlySet<string> = new Set()): ReminderDraft[] {
  if (!reminderSwitch(data.reminderRules).automatic) return []
  const active = new Set(activeStudents(data).map((s) => s.id))
  return reminderQueue(data).filter((r) => r.mode === 'automatic' && active.has(r.studentId) && r.message.dedupeKey === r.key && canDeliver(r.message.channel) && !already.has(r.key))
}

// ── The weekly text ─────────────────────────────────────────────────────────
// One short text per student per week. The facts below are computed here and
// must appear in the text unchanged, whether the AI words it or the fixed
// template does.

/** A text message this long still arrives as one conversation bubble on most phones. */
export const WEEKLY_TEXT_MAX = 480
/**
 * The same cap for a Chinese weekly text, in draft-words. Two Chinese
 * characters count as one word, so this is half the character cap.
 */
export const WEEKLY_TEXT_WORDS = WEEKLY_TEXT_MAX / 2
const WEEKLY_TEXT_MAX_ITEMS = 4

/** A student's address is this site, "/s#" and a 43-character token. */
const STUDENT_TOKEN_LENGTH = 43
const studentUrlLength = () => (typeof window === 'undefined' ? 0 : `${window.location.origin}/s#`.length + STUDENT_TOKEN_LENGTH)

/**
 * How much longer a text gets when the placeholders in it become the student's
 * real address. 0 without one. English counts characters. Any other language
 * counts draft-words, so a long address is one word and not one word per character.
 */
export const linkRoom = (text: string, language: Language = 'en'): number => {
  const characters = (text.split(STUDENT_LINK_PLACEHOLDER).length - 1) * Math.max(0, studentUrlLength() - STUDENT_LINK_PLACEHOLDER.length)
  if (language === 'en') return characters
  if (characters <= 0) return 0
  const standIn = 'a'.repeat(STUDENT_LINK_PLACEHOLDER.length + characters)
  return Math.max(0, draftWords(standIn) - draftWords(STUDENT_LINK_PLACEHOLDER))
}

export interface WeeklyTextFacts {
  firstName: string
  counselorFirstName: string
  /** "Tue, Nov 26 at 4:00 PM" */
  meeting?: string
  /**
   * Late tasks first, most overdue first. `late` reads "3 days late". `id` is a
   * short handle ("t1") the AI returns to say which task it put first;
   * `category` and `status` are there to help it judge, and are not written out.
   */
  late: { id: string; title: string; due: string; late: string; category: string; status: string }[]
  /** Then tasks due in the next 7 days. */
  due: { id: string; title: string; due: string; category: string; status: string }[]
  /** The next application deadlines, for judging what is most urgent. Never written into the text. */
  deadlines: { label: string; due: string; inDays: number }[]
  /** Tasks left out of the two lists, written as "and N more". 0 when none. */
  more: number
  /** The student's own no-login link to their tasks. */
  link?: string
}

/**
 * The facts for one student's text. At most four tasks are named (late ones
 * first); the rest become "and N more". Fewer are named when four would push
 * the fixed template past the length limit. `reserve` holds back that many
 * characters: pass WEEKLY_NOTE_ROOM when a personal line is on offer, so a
 * student with a long list still gets one, with a task moved into "and N more".
 */
export function weeklyTextFacts(student: Student, counselorFirstName: string, items: WeeklyTextItems, link?: string, today: ISODate = todayISO(), reserve = 0, language: Language = 'en'): WeeklyTextFacts {
  const all = [...items.late, ...items.due]
  /** "t1", "t2"… in the order the code ranks them: most overdue first, then soonest due. */
  const handle = (t: Task) => `t${all.indexOf(t) + 1}`
  const build = (count: number): WeeklyTextFacts => {
    const shown = new Set(all.slice(0, count).map((t) => t.id))
    return {
      firstName: student.firstName,
      counselorFirstName,
      meeting: items.meeting && `${formatDateLong(items.meeting.date)} at ${formatTime(items.meeting.time)}`,
      late: items.late.filter((t) => shown.has(t.id)).map((t) => {
        const n = daysLate(t, today)
        return { id: handle(t), title: t.title, due: formatDate(t.dueDate), late: `${n} ${n === 1 ? 'day' : 'days'} late`, category: t.category, status: t.status }
      }),
      due: items.due.filter((t) => shown.has(t.id)).map((t) => ({ id: handle(t), title: t.title, due: formatDate(t.dueDate), category: t.category, status: t.status })),
      deadlines: (items.deadlines ?? []).map((x) => ({ label: x.label, due: formatDate(x.date), inDays: daysBetween(today, x.date) })),
      more: all.length - shown.size,
      link,
    }
  }
  const fits = (text: string) =>
    language === 'en' ? text.length + linkRoom(text) + reserve <= WEEKLY_TEXT_MAX : draftWords(text) + linkRoom(text, language) + Math.ceil(reserve / 2) <= WEEKLY_TEXT_WORDS
  for (let count = Math.min(WEEKLY_TEXT_MAX_ITEMS, all.length); count > 0; count--) {
    const facts = build(count)
    if (fits(weeklyTextTemplate(facts, language))) return facts
  }
  return build(0)
}

/** The fixed wording. Used when the AI is unavailable or its draft dropped a fact. English is unchanged. */
export function weeklyTextTemplate(f: WeeklyTextFacts, language: Language = 'en'): string {
  if (language === 'zh-Hans' || language === 'zh-Hant') {
    const parts = [language === 'zh-Hant' ? `${f.firstName}你好，這是你這週的安排。` : `${f.firstName}你好，这是你这周的安排。`]
    if (f.meeting) parts.push(language === 'zh-Hant' ? `我們${f.meeting}見面。` : `我们${f.meeting}见面。`)
    if (f.late.length) parts.push(`逾期：${f.late.map((t) => `“${t.title}”（${t.due}，${t.late}）`).join('；')}。`)
    if (f.due.length) parts.push(`${language === 'zh-Hant' ? '即將到期' : '即将到期'}：${f.due.map((t) => `“${t.title}”（${t.due}）`).join('；')}。`)
    if (f.more) parts.push(`And ${f.more} more.`)
    if (f.link) parts.push(language === 'zh-Hant' ? `你的任務：${f.link}` : `你的任务：${f.link}`)
    return parts.join(' ')
  }
  const parts = [`Hi ${f.firstName}, here is your week.`]
  if (f.meeting) parts.push(`We meet ${f.meeting}.`)
  if (f.late.length) parts.push(`Late: ${f.late.map((t) => `“${t.title}” (was due ${t.due}, ${t.late})`).join('; ')}.`)
  if (f.due.length) parts.push(`Due soon: ${f.due.map((t) => `“${t.title}” (${t.due})`).join('; ')}.`)
  if (f.more) parts.push(`And ${f.more} more.`)
  if (f.link) parts.push(`Your tasks: ${f.link}`)
  return parts.join(' ')
}

/** Roughly what one personal line ("How did the golf tournament go on Saturday?") adds to a text. */
export const WEEKLY_NOTE_ROOM = 90

/**
 * Whether a text with these facts has room left for a personal line. When the
 * meeting, tasks and link already fill the text, no "thing to remember" is
 * offered, so the facts are never crowded out.
 */
export const weeklyTextHasRoomForNote = (f: WeeklyTextFacts, language: Language = 'en'): boolean => {
  const text = weeklyTextTemplate(f, language)
  if (language === 'en') return text.length + linkRoom(f.link ?? '') + WEEKLY_NOTE_ROOM <= WEEKLY_TEXT_MAX
  return draftWords(text) + linkRoom(f.link ?? '', language) + Math.ceil(WEEKLY_NOTE_ROOM / 2) <= WEEKLY_TEXT_WORDS
}

/** Every string that must appear in the text exactly as computed. */
export function weeklyTextRequired(f: WeeklyTextFacts): string[] {
  return [
    ...(f.meeting ? [f.meeting] : []),
    ...f.late.flatMap((t) => [t.title, t.due, t.late]),
    ...f.due.flatMap((t) => [t.title, t.due]),
    ...(f.more ? [`and ${f.more} more`] : []),
    ...(f.link ? [f.link] : []),
  ]
}

/** The required strings that `text` does not contain. "and N more" may start a sentence, so its case is ignored. */
export function weeklyTextMissing(text: string, f: WeeklyTextFacts): string[] {
  const lower = text.toLowerCase()
  return weeklyTextRequired(f).filter((fact) => (fact.startsWith('and ') ? !lower.includes(fact) : !text.includes(fact)))
}

/** Every task named in the text, in the code's own order. */
export const weeklyTextTasks = (f: WeeklyTextFacts): { id: string; title: string }[] => [...f.late, ...f.due]

/**
 * The task a text really leads with: the one whose title comes first. Used to
 * check the AI's claim about which task it put first against the text itself.
 */
export function weeklyTextFirstTask(text: string, f: WeeklyTextFacts): { id: string; title: string } | undefined {
  return weeklyTextTasks(f)
    .map((t) => ({ t, at: text.indexOf(t.title) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.t
}

/** The facts as lines for the counselor to read beside the draft. */
export function weeklyTextFactLines(f: WeeklyTextFacts): string[] {
  const linkLine = !f.link
    ? 'No link in this text'
    : f.link === STUDENT_LINK_PLACEHOLDER
      ? `Link: ${STUDENT_LINK_PREVIEW}`
      : `Link: ${f.link}`
  return [
    f.meeting ? `Next meeting: ${f.meeting}` : 'No meeting in the next 7 days',
    ...f.late.map((t) => `Late: ${t.title} (was due ${t.due}, ${t.late})`),
    ...f.due.map((t) => `Due: ${t.title} (${t.due})`),
    ...(f.more ? [`and ${f.more} more`] : []),
    ...f.deadlines.map((x) => `Application deadline (not in the text; used to judge what comes first): ${x.label}, ${x.due}`),
    linkLine,
  ]
}

/** A reminder a counselor skipped that is still held back, in words: which reminder, about which task, to whom. */
export interface SkippedReminder {
  skip: ReminderSkip
  studentId?: ID
  /** "Kevin Zhang · Upload 2025 tax return", or what is left when the task has gone. */
  about: string
  to: string
  rule: string
}

/**
 * Every skip that still keeps a reminder out of the queue, newest first. A skip
 * names its reminder by rule, task and recipient; a task or parent that has
 * since been deleted leaves a row that can still be turned back on.
 */
export function skippedReminders(data: AppData, today: ISODate = todayISO()): SkippedReminder[] {
  return (data.reminderSkips ?? [])
    // A skipped billing note names no task or rule: it stays skipped, and is not listed here.
    .filter((skip) => skipIsActive(skip, today) && !skip.dedupeKey.startsWith(BILLING_NOTE_KEY))
    .map((skip) => {
      const [ruleId, taskId, who] = skip.dedupeKey.split(':')
      const task = taskId === undefined ? undefined : byId(data.tasks).get(taskId)
      const student = task && byId(data.students).get(task.studentId)
      const parent = student?.parents.find((p) => p.id === who)
      return {
        skip,
        studentId: student?.id,
        about: task && student ? `${fullName(student)} · ${task.title}` : 'A task that is no longer here',
        to: who === 'student' ? (student ? student.firstName : 'the student') : (parent?.name ?? 'a parent'),
        rule: data.reminderRules.find((r) => r.id === ruleId)?.label ?? 'Reminder',
      }
    })
    .sort((a, b) => b.skip.skippedAt.localeCompare(a.skip.skippedAt))
}
