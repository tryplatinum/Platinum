// What the History tab says about each version: who saved it, when, how many
// words, and how many words it added and removed against the one before.
// Pure, so the checks run it without a page.

import { diffCounts, wordDiff, type EssayComment, type EssayVersion } from '../../../shared/essays'

/** "Imported", "Student" (or the student's first name), the member's name, or "A counselor" when the name is not known. */
/**
 * A member by name. "Former counselor" only when the firm's list was read and
 * they are not on it (they left); "A counselor" when the list could not be read.
 */
export function memberName(id: string | undefined, members: Readonly<Record<string, string>> | undefined): string {
  if (!members) return 'A counselor'
  return (id && members[id]) || 'Former counselor'
}

export function versionAuthor(v: Pick<EssayVersion, 'source' | 'authorUser'>, members: Readonly<Record<string, string>> | undefined, studentFirstName?: string): string {
  if (v.source === 'import') return 'Imported'
  if (v.source === 'student') return studentFirstName ? `${studentFirstName} (student)` : 'Student'
  return memberName(v.authorUser, members)
}

/** Who wrote a comment: the member, the student's first name, or "AI". */
export function commentAuthor(c: Pick<EssayComment, 'kind' | 'authorUser'>, members: Readonly<Record<string, string>> | undefined, studentFirstName: string): string {
  if (c.kind === 'student') return studentFirstName
  if (c.kind === 'ai') return 'AI'
  return memberName(c.authorUser, members)
}

export interface HistoryRow {
  version: EssayVersion
  /** 1 for the first version. */
  n: number
  who: string
  added: number
  removed: number
}

/** Newest first. Each row's +/- words are against the version saved before it. */
export function historyRows(versions: readonly EssayVersion[], members: Readonly<Record<string, string>> | undefined, studentFirstName?: string): HistoryRow[] {
  const oldestFirst = [...versions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return oldestFirst
    .map((version, i) => {
      const before = oldestFirst[i - 1]
      const counts = before ? diffCounts(wordDiff(before.body, version.body)) : { added: version.wordCount, removed: 0 }
      return { version, n: i + 1, who: versionAuthor(version, members, studentFirstName), ...counts }
    })
    .reverse()
}

/** "+12 / −3 words". */
export const changeWords = (row: Pick<HistoryRow, 'added' | 'removed'>): string => `+${row.added} / −${row.removed} words`

const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
/** "Dec 5, 4:12 PM". */
export const whenSaved = (iso: string): string => WHEN.format(new Date(iso))

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
/** In a chat: the time alone for something of today ("9:21 PM"), the date and the time for anything older. */
export const whenInChat = (iso: string, now = new Date()): string => {
  const at = new Date(iso)
  return at.toDateString() === now.toDateString() ? TIME.format(at) : WHEN.format(at)
}
