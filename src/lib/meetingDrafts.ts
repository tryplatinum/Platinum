// A meeting's drafts from the model's answer: the one mapping, shared by the
// browser (drafting from a counselor's notes, src/services/ai.ts) and the
// server (drafting by itself from a ready transcript,
// server/transcriptDrafts/shape.ts). Pure: today's date and the way draft ids
// are made are passed in, so the server can use the firm's own today.
//
// Every id from the model is checked against the record: a parent update for
// a parent the student does not have is dropped, a "parent" task for a student
// with no parent goes to the counselor, a profile change we cannot apply is
// dropped. Nothing here saves anything.

import type { FeatureOutput, ProfileSuggestion, ProposedTask } from '../../shared/contract.js'
import type { AiSource, DraftParentUpdate, DraftPersonalNote, DraftTask, MeetingAI, ProfileChange, ProfilePatch, Recap, Student } from '../types'
import { addDays, daysBetween, type ISODate } from './dates.js'

export interface MeetingDrafts {
  ai: MeetingAI
  /** Absent when only tasks were read from the notes. */
  recap?: Recap
}

export interface DraftMapping {
  /** The day dates are checked against (the firm's today on the server). */
  today: ISODate
  /** A new id for a draft: "dt-…", "pc-…". */
  newId: (prefix: string) => string
  /** The titles of the student's open tasks: a proposal repeating one is dropped. */
  openTaskTitles: readonly string[]
}

/** A task title as compared for repeats: case, spacing and punctuation ignored. */
export const sameTitle = (title: string): string => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Model output → our draft tasks. Owners and dates are checked against the record. */
export function toDraftTasks(proposed: readonly ProposedTask[], student: Student, map: DraftMapping): DraftTask[] {
  // Backstop for the prompt's "do not repeat an open task" rule. Catches exact repeats only.
  const alreadyOpen = new Set(map.openTaskTitles.map(sameTitle))
  return proposed
    .filter((p) => !alreadyOpen.has(sameTitle(p.title)))
    .map((p) => {
      const parent = p.owner === 'parent' ? (student.parents.find((x) => x.id === p.parentId) ?? student.parents[0]) : undefined
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(p.dueDate) && p.dueDate >= map.today
      return {
        id: map.newId('dt'),
        title: p.title,
        detail: p.detail ?? undefined,
        category: p.category,
        // A "parent" task for a student with no parent on record goes to the counselor to sort out.
        owner: p.owner === 'parent' && !parent ? 'counselor' : p.owner,
        ownerParentId: parent?.id,
        dueDate: validDate ? p.dueDate : addDays(map.today, 7),
        dueDateBasis: validDate ? p.dueDateBasis : 'inferred',
        review: 'pending',
      }
    })
}

/** Model output → a profile change we know how to apply. Anything malformed is dropped. */
export function toProfileChange(s: ProfileSuggestion, newId: (prefix: string) => string): ProfileChange | undefined {
  let patch: ProfilePatch | undefined
  if (s.kind === 'sat' || s.kind === 'act' || s.kind === 'toefl' || s.kind === 'gpa') {
    if (typeof s.numberValue === 'number') patch = { kind: 'score', field: s.kind, value: s.numberValue }
  } else if (s.kind === 'add_activity') {
    if (s.activity) patch = { kind: 'addActivity', activity: { id: newId('act'), name: s.activity.name, role: s.activity.role, detail: s.activity.detail ?? undefined } }
  } else if (s.kind === 'set_majors') {
    if (s.listValue?.length) patch = { kind: 'setMajors', value: s.listValue }
  } else if (s.kind === 'add_interest') {
    if (s.listValue?.[0]) patch = { kind: 'addInterest', value: s.listValue[0] }
  }
  return patch && { id: newId('pc'), label: s.label, from: s.from, to: s.to, evidence: s.evidence, patch, review: 'pending' }
}

export const MAX_DRAFT_NOTES = 3
export const MAX_NOTE_CHARS = 300

/** Model output → "things to remember" for review. A date is kept only if it is a real date within a year of today. */
export function toDraftNotes(proposed: FeatureOutput<'draftFromMeeting'>['personalNotes'], today: ISODate, newId: (prefix: string) => string): DraftPersonalNote[] {
  return proposed
    .filter((p) => p.text.trim())
    .slice(0, MAX_DRAFT_NOTES)
    .map((p) => {
      const date = p.eventDate && /^\d{4}-\d{2}-\d{2}$/.test(p.eventDate) && !Number.isNaN(Date.parse(p.eventDate)) && Math.abs(daysBetween(today, p.eventDate)) <= 366 ? p.eventDate : undefined
      return { id: newId('pn'), text: p.text.trim().slice(0, MAX_NOTE_CHARS), evidence: p.evidence.trim(), eventDate: date, eventDateApprox: date && p.eventDateIsEstimate ? true : undefined, review: 'pending' }
    })
}

/** Model output → parent updates, each for a parent the student has, in that parent's language. */
export function toParentUpdates(updates: FeatureOutput<'draftFromMeeting'>['parentUpdates'], student: Student, newId: (prefix: string) => string): DraftParentUpdate[] {
  return updates.flatMap((u) => {
    const parent = student.parents.find((p) => p.id === u.parentId)
    if (!parent) return []
    return [{ id: newId('pu'), parentId: parent.id, bodyEn: u.bodyEn, bodyLocal: parent.language === 'en' ? undefined : (u.bodyLocal ?? undefined), review: 'pending' as const }]
  })
}

/** The draftFromMeeting answer as a meeting's drafts. */
export function meetingDraftsFrom(draft: FeatureOutput<'draftFromMeeting'>, student: Student, map: DraftMapping, source: AiSource): MeetingDrafts {
  return {
    ai: {
      source,
      decided: draft.summary.decided,
      progress: draft.summary.progress,
      watch: draft.summary.watch,
      notes: draft.notes,
      notesReview: 'pending',
      draftTasks: toDraftTasks(draft.tasks, student, map),
      parentUpdates: toParentUpdates(draft.parentUpdates, student, map.newId),
      profileChanges: draft.profileChanges.flatMap((s) => toProfileChange(s, map.newId) ?? []),
      personalNotes: toDraftNotes(draft.personalNotes, map.today, map.newId),
    },
    recap: { summary: draft.recap.summary, nextSteps: draft.recap.nextSteps, review: 'pending' },
  }
}
