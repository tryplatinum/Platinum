// What the student's own app shows, as pure functions the screens and the
// offline checks share: the tab bar, the Home lines, files by folder, and the
// one line under each essay. No React, no network.

import type { StudentEssaySummary, StudentFile, StudentHomeCounts, StudentThreadMessage } from '../../shared/studentApi'

export type StudentTab = 'home' | 'essays' | 'files' | 'messages' | 'account'

/** The bar at the bottom: the same five places under the link (/s) and the sign-in (/me). */
export function studentTabs(base: '/s' | '/me', counts?: StudentHomeCounts): { key: StudentTab; to: string; label: string; end: boolean; count?: number }[] {
  return [
    { key: 'home', to: base, label: 'Home', end: true },
    { key: 'essays', to: `${base}/essays`, label: 'Essays', end: false, count: counts?.essaysWithNewComments || undefined },
    { key: 'files', to: `${base}/files`, label: 'Files', end: false },
    { key: 'messages', to: `${base}/messages`, label: 'Messages', end: false, count: counts?.unreadMessages || undefined },
    { key: 'account', to: `${base}/account`, label: 'Account', end: false },
  ]
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Home's lines about essays, messages and files, each going to its place. Only what has something in it. */
export function homeLines(base: '/s' | '/me', counts: StudentHomeCounts | undefined): { key: string; text: string; to: string }[] {
  if (!counts) return []
  const lines: { key: string; text: string; to: string }[] = []
  if (counts.essaysWithNewComments > 0) lines.push({ key: 'essays', text: `${plural(counts.essaysWithNewComments, 'essay has', 'essays have')} new comments`, to: `${base}/essays` })
  if (counts.unreadMessages > 0) lines.push({ key: 'messages', text: plural(counts.unreadMessages, 'new message', 'new messages'), to: `${base}/messages` })
  if (counts.filesRequested > 0) lines.push({ key: 'files', text: `${plural(counts.filesRequested, 'file is', 'files are')} asked for`, to: `${base}/files` })
  return lines
}

const NOT_FILED = 'Not filed yet'

/** Files by folder, folders by name, "Not filed yet" last; newest first inside each. */
export function filesByFolderName(files: readonly StudentFile[]): { folder: string; files: StudentFile[] }[] {
  const groups = new Map<string, StudentFile[]>()
  for (const f of files) groups.set(f.folder, [...(groups.get(f.folder) ?? []), f])
  return [...groups.entries()]
    .sort(([a], [b]) => (a === NOT_FILED ? 1 : b === NOT_FILED ? -1 : a.localeCompare(b)))
    .map(([folder, list]) => ({ folder, files: [...list].sort((x, y) => y.addedOn.localeCompare(x.addedOn)) }))
}

const STATUS: Record<string, string> = {
  not_started: 'Not started',
  drafting: 'Drafting',
  waiting_on_student: 'Your turn',
  needs_feedback: 'With your counselor',
  revising: 'Revising',
  final: 'Final',
  submitted: 'Submitted',
}
/** The essay's status, as the student reads it. */
export const studentEssayStatus = (status: string): string => STATUS[status] ?? 'Drafting'

/** "Drafting · 420 of 650 words". */
export function essayLine(e: Pick<StudentEssaySummary, 'status' | 'wordCount' | 'wordLimit'>): string {
  return `${studentEssayStatus(e.status)} · ${e.wordCount}${e.wordLimit ? ` of ${e.wordLimit}` : ''} words`
}

/** The message thread, oldest first, with a day heading where the day changes. */
export function threadDays(messages: readonly StudentThreadMessage[], dayOf: (iso: string) => string): { day: string; messages: StudentThreadMessage[] }[] {
  const days: { day: string; messages: StudentThreadMessage[] }[] = []
  for (const m of [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const day = dayOf(m.createdAt)
    const last = days.at(-1)
    if (last && last.day === day) last.messages.push(m)
    else days.push({ day, messages: [m] })
  }
  return days
}

// ── The essay list: searched and sorted ─────────────────────────────────────

export type EssaySort = 'activity' | 'name'
export const ESSAY_SORTS: { key: EssaySort; label: string }[] = [
  { key: 'activity', label: 'Last activity' },
  { key: 'name', label: 'Name' },
]

/**
 * The essays whose name, college or prompt holds every word typed (any case),
 * newest activity first (an essay with none last, by name), or by name.
 */
export function essayList<T extends Pick<StudentEssaySummary, 'name' | 'target' | 'prompt' | 'lastActivityAt' | 'lastEditedAt'>>(essays: readonly T[], query: string, sort: EssaySort): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = essays.filter((e) => {
    const text = `${e.name} ${e.target ?? ''} ${e.prompt ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const byName = (a: T, b: T) => a.name.localeCompare(b.name)
  const at = (e: T) => e.lastActivityAt ?? e.lastEditedAt ?? ''
  return found.sort(sort === 'name' ? byName : (a, b) => at(b).localeCompare(at(a)) || byName(a, b))
}
