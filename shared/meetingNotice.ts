// The text of a meeting notice: the message to a student or a parent that a
// meeting was scheduled, moved or cancelled. Pure, and no model writes it, so
// what the counselor reads in the dialog is exactly what is queued.
//
// It says who the meeting is with, the day and the time with the firm's time
// zone written out, how long it runs, and the video link on a "Join:" line
// when there is one. It is signed with the counselor's name. A student's is in
// the student's language; a parent's is in the parent's. The link appears in no other message: this is the one place a
// meeting's video link leaves the firm's screens, and only once the counselor
// has pressed Schedule.

import { DEFAULT_TIME_ZONE } from './consent.js'
import type { QueueLanguage } from './outbox.js'

export type NoticeKind = 'scheduled' | 'moved' | 'cancelled'

export interface NoticeInput {
  kind: NoticeKind
  recipient: 'student' | 'parent'
  language: QueueLanguage
  counselorName: string
  /** The student's first name as this reader knows it: their English name, or their name in Chinese for a Chinese text. */
  studentFirstName: string
  /** "2026-12-05" */
  date: string
  /** 24h, "16:00" */
  time: string
  /** The firm's time zone, written out in this language (timeZoneName). */
  timeZoneName: string
  durationMinutes: number
  link?: string
  /** For the dialog only: the link will come once the meeting is made. `zoom` names Zoom; `true` names Google Meet. Never queued. */
  linkPending?: boolean | 'zoom'
  /** Recording will start by itself for this meeting (the counselor's switch, and the family's consent on record): one line says so. */
  recorded?: boolean
}

/** The line before the link. */
export const JOIN_LABEL: Record<QueueLanguage, string> = { en: 'Join: ', 'zh-Hans': '会议链接：', 'zh-Hant': '會議連結：' }

/** Shown in the dialog in place of a link that is still being made. The queued text never holds it. */
export const LINK_PENDING_LINE: Record<QueueLanguage, string> = {
  en: 'Google Meet link: added when the meeting is created',
  'zh-Hans': 'Google Meet 链接：会议创建后附上',
  'zh-Hant': 'Google Meet 連結：會議建立後附上',
}

/** Said when the meeting will be recorded by Platinum's recorder. */
export const RECORDED_LINE: Record<QueueLanguage, string> = {
  en: 'This meeting is recorded for notes.',
  'zh-Hans': '本次会面会录音，仅用于整理会谈记录。',
  'zh-Hant': '本次會面會錄音，僅用於整理會談紀錄。',
}

/** The same line when Zoom, not Google Meet, is making the link. */
export const ZOOM_PENDING_LINE: Record<QueueLanguage, string> = {
  en: 'Zoom link: added when the meeting is created',
  'zh-Hans': 'Zoom 链接：会议安排好后附上',
  'zh-Hant': 'Zoom 連結：會議安排好後附上',
}

const ZONE_NAMES: Record<string, Record<QueueLanguage, string>> = {
  'America/New_York': { en: 'Eastern Time', 'zh-Hans': '美国东部时间', 'zh-Hant': '美國東部時間' },
  'America/Detroit': { en: 'Eastern Time', 'zh-Hans': '美国东部时间', 'zh-Hant': '美國東部時間' },
  'America/Chicago': { en: 'Central Time', 'zh-Hans': '美国中部时间', 'zh-Hant': '美國中部時間' },
  'America/Denver': { en: 'Mountain Time', 'zh-Hans': '美国山地时间', 'zh-Hant': '美國山地時間' },
  'America/Phoenix': { en: 'Arizona Time', 'zh-Hans': '美国亚利桑那时间', 'zh-Hant': '美國亞利桑那時間' },
  'America/Los_Angeles': { en: 'Pacific Time', 'zh-Hans': '美国太平洋时间', 'zh-Hant': '美國太平洋時間' },
  'America/Anchorage': { en: 'Alaska Time', 'zh-Hans': '美国阿拉斯加时间', 'zh-Hant': '美國阿拉斯加時間' },
  'Pacific/Honolulu': { en: 'Hawaii Time', 'zh-Hans': '夏威夷时间', 'zh-Hant': '夏威夷時間' },
  'America/Puerto_Rico': { en: 'Atlantic Time', 'zh-Hans': '大西洋时间', 'zh-Hant': '大西洋時間' },
}

/** The firm's time zone written out: "Pacific Time", "美国太平洋时间". An unknown zone is the default one. */
export function timeZoneName(zone: string | undefined, language: QueueLanguage): string {
  return (ZONE_NAMES[zone ?? ''] ?? ZONE_NAMES[DEFAULT_TIME_ZONE])[language]
}

const WEEKDAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAY_ZH = '日一二三四五六'

/** The day as written on the calendar. A meeting's date has no time zone, so none is applied. */
function day(iso: string): { month: number; date: number; weekday: number } {
  const [y, m, d] = iso.split('-').map(Number)
  return { month: m, date: d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }
}

function clock(time: string): { hour: number; minute: string } {
  const [h, m] = time.split(':')
  return { hour: Number(h), minute: (m ?? '00').padStart(2, '0') }
}

function dateText(iso: string, language: QueueLanguage): string {
  const d = day(iso)
  if (language === 'en') return `${WEEKDAY_EN[d.weekday]}, ${MONTH_EN[d.month - 1]} ${d.date}`
  return `${d.month}月${d.date}日（星期${WEEKDAY_ZH[d.weekday]}）`
}

function timeText(time: string, language: QueueLanguage): string {
  const { hour, minute } = clock(time)
  const twelve = ((hour + 11) % 12) + 1
  if (language === 'en') return `${twelve}:${minute} ${hour >= 12 ? 'PM' : 'AM'}`
  const part = hour < 12 ? '上午' : hour === 12 ? '中午' : '下午'
  return `${part}${twelve}:${minute}`
}

const minutesEn = (n: number) => (n === 1 ? '1 minute' : `${n} minutes`)

function opening(input: NoticeInput, language: QueueLanguage): string {
  const { kind, counselorName: counselor, studentFirstName: first } = input
  const date = dateText(input.date, language)
  const time = timeText(input.time, language)
  const zone = input.timeZoneName
  const n = Math.max(1, Math.round(input.durationMinutes))
  if (language === 'zh-Hans') {
    if (input.recipient === 'student') {
      if (kind === 'scheduled') return `${first}你好，你和${counselor}的会面定在${date}${time}（${zone}），时长${n}分钟。`
      if (kind === 'moved') return `${first}你好，你和${counselor}的会面改到了${date}${time}（${zone}），时长${n}分钟。`
      return `${first}你好，你原定${date}${time}（${zone}）和${counselor}的会面取消了，新的时间我会再跟你约。`
    }
    if (kind === 'scheduled') return `您好，${first}和${counselor}的会面定在${date}${time}（${zone}），时长${n}分钟。`
    if (kind === 'moved') return `您好，${first}和${counselor}的会面改到了${date}${time}（${zone}），时长${n}分钟。`
    return `您好，${first}原定${date}${time}（${zone}）和${counselor}的会面取消了，新的时间我会再跟您约。`
  }
  if (language === 'zh-Hant') {
    if (input.recipient === 'student') {
      if (kind === 'scheduled') return `${first}你好，你和${counselor}的會面訂在${date}${time}（${zone}），時長${n}分鐘。`
      if (kind === 'moved') return `${first}你好，你和${counselor}的會面改到了${date}${time}（${zone}），時長${n}分鐘。`
      return `${first}你好，你原訂${date}${time}（${zone}）和${counselor}的會面取消了，新的時間我會再跟你約。`
    }
    if (kind === 'scheduled') return `您好，${first}和${counselor}的會面訂在${date}${time}（${zone}），時長${n}分鐘。`
    if (kind === 'moved') return `您好，${first}和${counselor}的會面改到了${date}${time}（${zone}），時長${n}分鐘。`
    return `您好，${first}原訂${date}${time}（${zone}）和${counselor}的會面取消了，新的時間我會再跟您約。`
  }
  const when = `${date} at ${time} ${zone}`
  if (input.recipient === 'student') {
    if (kind === 'scheduled') return `Hi ${first}, you have a meeting with ${counselor} on ${when}. It runs ${minutesEn(n)}.`
    if (kind === 'moved') return `Hi ${first}, your meeting with ${counselor} has moved to ${when}. It runs ${minutesEn(n)}.`
    return `Hi ${first}, your meeting with ${counselor} on ${when} is cancelled. I will be in touch about a new time.`
  }
  if (kind === 'scheduled') return `Hello, ${first} has a meeting with ${counselor} on ${when}. It runs ${minutesEn(n)}.`
  if (kind === 'moved') return `Hello, ${first}’s meeting with ${counselor} has moved to ${when}. It runs ${minutesEn(n)}.`
  return `Hello, ${first}’s meeting with ${counselor} on ${when} is cancelled. I will be in touch about a new time.`
}

/**
 * The exact text of one notice, in `language`. A cancellation has no link
 * line. `linkPending` (the dialog's preview only) puts the line saying the
 * Google Meet link will be added; it is ignored once there is a link.
 */
export function noticeText(input: NoticeInput): string {
  const language = input.language
  const lines = [opening(input, language)]
  if (input.kind !== 'cancelled') {
    const link = input.link?.trim()
    if (link) lines.push(`${JOIN_LABEL[language]}${link}`)
    else if (input.linkPending) lines.push(input.linkPending === 'zoom' ? ZOOM_PENDING_LINE[language] : LINK_PENDING_LINE[language])
    if (input.recorded) lines.push(RECORDED_LINE[language])
  }
  const name = input.counselorName.trim()
  return name ? `${lines.join('\n')}\n\n${name}` : lines.join('\n')
}

/**
 * A notice's text with its video link taken out, for anything that is not the
 * message itself (the assistant's tools). The "Join:" line goes, and any other
 * address with it.
 */
export function withoutMeetingLink(body: string): string {
  const labels = Object.values(JOIN_LABEL).map((l) => l.trim())
  return body
    .split('\n')
    .filter((line) => !labels.some((label) => line.trim().startsWith(label)))
    .join('\n')
    .replace(/\bhttps?:\/\/\S+/gi, '[link]')
}
