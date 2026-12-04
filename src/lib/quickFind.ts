// Quick find, used by the command bar (⌘K or "/"): students, parents, open tasks, meetings and file names,
// searched in the data already loaded. Nothing is asked of the server and
// nothing a counselor types leaves the page.

import type { AppData } from '../types'
import { formatDate, formatTime } from './dates.js'
import { meetingName } from './meetingName.js'
import { activeStudents, fullName, isOpen, ownerLabel } from './derive.js'
import { fileTitle } from './files.js'

export interface Found {
  key: string
  label: string
  /** Whose it is, or when: the second line. */
  sub: string
  to: string
}

export interface FoundGroup {
  name: 'Students' | 'Parents' | 'Tasks' | 'Meetings' | 'Files'
  results: Found[]
  /** How many matched before the list was cut to `limit`. */
  total: number
}

/** Every word typed must be somewhere in the text, in any order. */
const matcher = (query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return (text: string) => {
    const hay = text.toLowerCase()
    return words.every((w) => hay.includes(w))
  }
}

/** Groups in a fixed order, each cut to `limit`. An empty query finds nothing. Archived students and what belongs to them are left out. */
export function quickFind(data: AppData, query: string, limit = 5): FoundGroup[] {
  if (!query.trim()) return []
  const has = matcher(query)
  const students = activeStudents(data)
  const byId = new Map(students.map((s) => [s.id, s]))
  const groups: FoundGroup[] = []
  const add = (name: FoundGroup['name'], all: Found[]) => {
    if (all.length > 0) groups.push({ name, results: all.slice(0, limit), total: all.length })
  }

  add(
    'Students',
    students.filter((s) => has(`${fullName(s)} ${s.localName ?? ''} ${s.school}`)).map((s) => ({ key: `s:${s.id}`, label: fullName(s), sub: `Class of ${s.gradYear} · ${s.school}`, to: `/app/students/${s.id}` })),
  )
  add(
    'Parents',
    students.flatMap((s) => s.parents.filter((p) => has(p.name)).map((p) => ({ key: `p:${p.id}`, label: p.name, sub: `${p.relationship} of ${fullName(s)}`, to: `/app/students/${s.id}?tab=profile` }))),
  )
  add(
    'Tasks',
    data.tasks
      .filter((t) => isOpen(t) && byId.has(t.studentId) && has(t.title))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((t) => {
        const s = byId.get(t.studentId)!
        return { key: `t:${t.id}`, label: t.title, sub: `${fullName(s)} · ${ownerLabel(t, s)} · due ${formatDate(t.dueDate)}`, to: `/app/students/${s.id}` }
      }),
  )
  add(
    'Meetings',
    data.meetings
      .filter((m) => byId.has(m.studentId) && has(`${m.title} ${fullName(byId.get(m.studentId)!)}`))
      // Newest first: what is coming, then what was held.
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
      .map((m) => ({ key: `m:${m.id}`, label: meetingName(m), sub: `${fullName(byId.get(m.studentId)!)} · ${formatDate(m.date)}, ${formatTime(m.time)}`, to: `/app/meetings?student=${m.studentId}` })),
  )
  add(
    'Files',
    data.documents
      .filter((d) => d.studentId && byId.has(d.studentId) && has(`${fileTitle(d)} ${d.originalFilename ?? ''}`))
      .sort((a, b) => b.addedOn.localeCompare(a.addedOn))
      .map((d) => ({ key: `f:${d.id}`, label: fileTitle(d), sub: `${fullName(byId.get(d.studentId)!)} · added ${formatDate(d.addedOn)}`, to: `/app/documents?student=${d.studentId}&q=${encodeURIComponent(fileTitle(d))}` })),
  )
  return groups
}
