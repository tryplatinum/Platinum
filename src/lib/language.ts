// Labels and small helpers for languages and channels.

import type { Channel, Language, Parent, Student } from '../types'

export const LANGUAGE_LABEL: Record<Language, string> = {
  en: 'English',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
}

export const LANGUAGE_NATIVE: Record<Language, string> = {
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
}

export const CHANNEL_LABEL: Record<Channel, string> = {
  email: 'Email',
  wechat: 'WeChat',
  line: 'LINE',
  text: 'Text',
}

/** "张先生" / "刘女士". Falls back to the romanised name. */
export function zhGreeting(parent: Parent): string {
  if (!parent.localName) return parent.name
  const surname = parent.localName[0]
  return surname + (parent.relationship === 'Father' ? '先生' : '女士')
}

/** The student's given name in Chinese ("凯文"), or their English first name. */
export function zhGiven(student: Student): string {
  return student.localName ? student.localName.slice(1) : student.firstName
}

/** The language of messages to this student. Missing or anything else is English. */
export function studentLanguage(student: { language?: Language | null }): Language {
  return student.language === 'zh-Hans' || student.language === 'zh-Hant' ? student.language : 'en'
}

/**
 * Which side of a two-language message has been left behind in this edit:
 * the one that was not changed while the other was. Undefined when neither
 * or both were changed. Spaces at the ends do not count as a change.
 */
export function staleSide(start: { local: string; en: string }, now: { local: string; en: string }): 'local' | 'en' | undefined {
  const localChanged = now.local.trim() !== start.local.trim()
  const enChanged = now.en.trim() !== start.en.trim()
  if (localChanged === enChanged) return undefined
  return localChanged ? 'en' : 'local'
}
