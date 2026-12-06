// The transcriptDraft answer as a meeting's drafts (transcripts part 2,
// phase 4; docs/transcripts/PLAN-2.md sections 8 and 9). Pure: no database,
// no model.
//
// - Grounding: each task, profile change and thing to remember carries the
//   time (seconds) it was said. A quote found word for word in a segment
//   takes that segment's start (our code wins over the model); else the
//   model's [mm:ss] is kept when it falls inside the transcript; else none.
// - No invented dates: a task with no date said gets basis 'unsaid' and a
//   placeholder our code picks (the next meeting, else the meeting date plus
//   7 days, never before today), shown as "No date said".
// - The 14-day rule: a meeting more than 14 days before today gets no recap
//   and no parent update, whatever the model wrote.
// - Languages: parent updates follow each parent's language (the shared
//   mapping); the recap is in the student's language, with an English twin
//   when that is not English.
// - The essay guard: a recap or parent update carrying 8 or more words in a
//   row of the student's essays is left out, and the run says so.

import type { FeatureOutput } from '../../shared/contract.js'
import { refuseEssayText } from '../../shared/essayGuard.js'
import type { TranscriptSegment } from '../../shared/transcripts.js'
import { addDays, type ISODate } from '../../src/lib/dates.js'
import { toDraftNotes, toDraftTasks, toParentUpdates, toProfileChange, type DraftMapping, type MeetingDrafts } from '../../src/lib/meetingDrafts.js'
import type { AiSource, Language, Recap, Student } from '../../src/types.js'

/** A meeting this many days or more before today gets no message to the family. */
export const FAMILY_DAYS = 14

/** True when the meeting was more than 14 days before today (the firm's). */
export const oldMeeting = (meetingDate: ISODate, today: ISODate): boolean => meetingDate < addDays(today, -FAMILY_DAYS)

/** "12:40", "[12:40]", "1:02:09" → seconds; anything else → undefined. */
export function secondsOf(stamp: string | null | undefined): number | undefined {
  const m = /^\s*\[?(?:(\d{1,2}):)?(\d{1,3}):(\d{2})\]?\s*$/.exec(stamp ?? '')
  if (!m) return undefined
  const [h, mm, ss] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])]
  if (ss > 59 || (m[1] !== undefined && mm > 59)) return undefined
  return h * 3600 + mm * 60 + ss
}

const squash = (text: string) => text.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim()

/**
 * Where in the transcript `evidence` was said: the start of the segment (or
 * of two neighbouring segments) holding it word for word, else the model's
 * time when it is inside the transcript, else undefined.
 */
export function groundAt(evidence: string | null | undefined, at: string | null | undefined, segments: readonly TranscriptSegment[]): number | undefined {
  const quote = squash(evidence ?? '')
  if (quote.length >= 6 && segments.length) {
    const texts = segments.map((s) => squash(s.text))
    const one = texts.findIndex((t) => t.includes(quote))
    if (one >= 0) return Math.floor(segments[one].start)
    // A quote running over from one segment into the next.
    const two = texts.findIndex((t, i) => i + 1 < texts.length && `${t} ${texts[i + 1]}`.includes(quote))
    if (two >= 0) return Math.floor(segments[two].start)
  }
  const said = secondsOf(at)
  if (said === undefined || !segments.length) return undefined
  const end = Math.max(...segments.map((s) => s.end))
  return said <= end + 1 ? said : undefined
}

/** The date a task gets when none was said: the next meeting, else a week after this one, never before today. */
export function placeholderDate(meetingDate: ISODate, today: ISODate, nextMeeting?: ISODate): ISODate {
  if (nextMeeting && nextMeeting >= today && nextMeeting > meetingDate) return nextMeeting
  const week = addDays(meetingDate, 7)
  return week >= today ? week : addDays(today, 7)
}

export interface ShapeContext extends DraftMapping {
  meetingDate: ISODate
  nextMeeting?: ISODate
  segments: readonly TranscriptSegment[]
  studentLanguage: Language
  /** False: no recap and no parent update (the 14-day rule). */
  familyMessages: boolean
  /** The student's essays, for the guard. */
  essays: readonly string[]
}

export interface Shaped {
  drafts: MeetingDrafts
  /** Messages to the family that were not written, and why. */
  familyLeftOut?: 'old_meeting' | 'essay_text'
}

/** The model's answer as drafts for review, grounded, dated, and checked. */
export function shapeTranscriptDrafts(draft: FeatureOutput<'transcriptDraft'>, student: Student, ctx: ShapeContext, source: AiSource): Shaped {
  const tasks = toDraftTasks(
    draft.tasks.map((t) => ({ ...t, dueDate: t.dueDate ?? '', dueDateBasis: t.dueDate ? t.dueDateBasis : 'inferred' })),
    student,
    ctx,
  ).map((task, i) => {
    // toDraftTasks keeps the order of what it was given, less repeats: find the proposal by title.
    const proposed = draft.tasks.find((t) => t.title === task.title) ?? draft.tasks[i]
    const said = Boolean(proposed?.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(proposed.dueDate) && !Number.isNaN(Date.parse(proposed.dueDate)))
    const at = groundAt(proposed?.evidence, proposed?.at, ctx.segments)
    // A date that was said is kept as said, even before today (an old meeting); none said is never made up.
    return {
      ...task,
      dueDate: said ? (proposed.dueDate as ISODate) : placeholderDate(ctx.meetingDate, ctx.today, ctx.nextMeeting),
      dueDateBasis: said ? ('stated' as const) : ('unsaid' as const),
      ...(at !== undefined ? { at } : {}),
    }
  })

  const profileChanges = draft.profileChanges.flatMap((s) => {
    const change = toProfileChange(s, ctx.newId)
    if (!change) return []
    const at = groundAt(s.evidence, s.at, ctx.segments)
    return [at !== undefined ? { ...change, at } : change]
  })

  const personalNotes = toDraftNotes(draft.personalNotes, ctx.today, ctx.newId).map((note, i) => {
    const at = groundAt(draft.personalNotes[i]?.evidence, draft.personalNotes[i]?.at, ctx.segments)
    return at !== undefined ? { ...note, at } : note
  })

  let familyLeftOut: Shaped['familyLeftOut'] = ctx.familyMessages ? undefined : 'old_meeting'
  let parentUpdates = ctx.familyMessages ? toParentUpdates(draft.parentUpdates, student, ctx.newId) : []
  let recap: Recap | undefined
  if (ctx.familyMessages && draft.recap.summary.trim()) {
    const english = ctx.studentLanguage === 'en'
    recap = {
      summary: draft.recap.summary,
      nextSteps: draft.recap.nextSteps,
      review: 'pending',
      ...(english ? {} : { language: ctx.studentLanguage, summaryEn: draft.recap.summaryEn ?? undefined, nextStepsEn: draft.recap.nextStepsEn ?? undefined }),
    }
  }

  // The essay guard, on every message draft: a hit leaves that message out.
  const carriesEssay = (...texts: (string | undefined)[]) => texts.some((t) => t && refuseEssayText(t, ctx.essays))
  if (recap && carriesEssay(recap.summary, recap.nextSteps.join('\n'), recap.summaryEn, recap.nextStepsEn?.join('\n'))) {
    recap = undefined
    familyLeftOut = 'essay_text'
  }
  const kept = parentUpdates.filter((u) => !carriesEssay(u.bodyEn, u.bodyLocal))
  if (kept.length < parentUpdates.length) familyLeftOut = 'essay_text'
  parentUpdates = kept

  return {
    drafts: {
      ai: {
        source,
        decided: draft.summary.decided,
        progress: draft.summary.progress,
        watch: draft.summary.watch,
        notes: draft.notes,
        notesReview: 'pending',
        draftTasks: tasks,
        parentUpdates,
        profileChanges,
        personalNotes,
      },
      recap,
    },
    familyLeftOut,
  }
}
