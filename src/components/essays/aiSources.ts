// What the brainstorm may draw on, from the student's record as the browser
// holds it: activities, things to remember, and approved meeting recaps. Each
// gets a short handle ("s1") the model names, and a label for its chip. No
// React, so the checks read it.

import type { AngleSource } from '../../../shared/essayAi'
import type { AppData, Student } from '../../types'

const MAX_SOURCES = 40
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

export function angleSources(data: Pick<AppData, 'personalNotes' | 'meetings'>, student: Pick<Student, 'id' | 'activities'>): AngleSource[] {
  const out: Omit<AngleSource, 'id'>[] = []
  for (const a of student.activities ?? []) {
    out.push({ kind: 'activity', label: cut(a.role ? `${a.name}, ${a.role}` : a.name, 120), text: cut([a.name, a.role, a.detail].filter(Boolean).join('. '), 800) })
  }
  for (const n of data.personalNotes.filter((p) => p.studentId === student.id)) {
    out.push({ kind: 'note', label: cut(n.text, 120), text: cut(n.text, 800) })
  }
  const recaps = data.meetings
    .filter((m) => m.studentId === student.id && m.recap?.review === 'approved' && m.recap.summary.trim())
    .sort((a, b) => b.date.localeCompare(a.date))
  for (const m of recaps) {
    out.push({ kind: 'recap', label: cut(`${m.title}, ${m.date}`, 120), text: cut([m.recap!.summary, ...m.recap!.nextSteps].join(' '), 800) })
  }
  return out.slice(0, MAX_SOURCES).map((s, i) => ({ id: `s${i + 1}`, ...s }))
}

export const SOURCE_KIND_LABEL: Record<AngleSource['kind'], string> = { activity: 'Activity', note: 'Thing to remember', recap: 'Meeting recap' }
