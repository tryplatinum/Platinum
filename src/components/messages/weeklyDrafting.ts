// Drafting this week's texts: one student's, or the whole caseload's one at a
// time. The work is the same as it always was (services/workflows.ts); it is
// held here, outside any one screen, because the "Draft all" button is on the
// conversation list while each text is read in its own thread. Nothing here
// sends: a weekly text is sent only by Copy or "Open in Messages".

import { create } from 'zustand'
import { parentCopyChoice, parentCopyTask, type WeeklyTextRow } from '../../lib/derive'
import { draftWeeklyParentCopy, draftWeeklyText, type WeeklyDraftOptions } from '../../services/workflows'
import { useStore } from '../../store/store'
import type { AppData, ID } from '../../types'

interface Drafting {
  /** Why a student's draft could not be prepared, by student. */
  errors: Record<ID, string>
  busy: Record<ID, boolean>
  /** "Also tell parent" where the counselor changed it from how it started. */
  tell: Record<ID, boolean>
  /** Set while "Draft all" runs. */
  progress?: { done: number; total: number; failed: number }
}

export const useWeeklyDrafting = create<Drafting>()(() => ({ errors: {}, busy: {}, tell: {} }))

/**
 * Whether "Also tell parent" is offered for a row, and ticked. Before a draft
 * exists it follows the student's setting; after, it shows whether there is a copy.
 */
export function parentChoice(data: AppData, row: WeeklyTextRow, tell: Record<ID, boolean>) {
  const choice = parentCopyChoice(data, row.student)
  const offered = choice.offered && Boolean(parentCopyTask(row.items))
  const ticked = offered && (row.draft?.parentCopy ? true : (tell[row.student.id] ?? (row.draft ? false : choice.ticked)))
  return { offered, ticked, parent: choice.parent }
}

/** Runs one piece of drafting for a student, showing its progress and any failure on that student's row. */
async function work(studentId: ID, job: () => Promise<void>): Promise<boolean> {
  useWeeklyDrafting.setState((s) => {
    const { [studentId]: _cleared, ...errors } = s.errors
    return { busy: { ...s.busy, [studentId]: true }, errors }
  })
  try {
    await job()
    return true
  } catch (error) {
    useWeeklyDrafting.setState((s) => ({ errors: { ...s.errors, [studentId]: error instanceof Error ? error.message : 'The draft could not be prepared. Try again.' } }))
    return false
  } finally {
    useWeeklyDrafting.setState((s) => ({ busy: { ...s.busy, [studentId]: false } }))
  }
}

export const draftWeekly = (row: WeeklyTextRow, options: WeeklyDraftOptions = {}) =>
  work(row.student.id, () => draftWeeklyText(row.student.id, { tellParent: parentChoice(useStore.getState().data, row, useWeeklyDrafting.getState().tell).ticked, ...options }))

export function setTellParent(row: WeeklyTextRow, checked: boolean): void {
  useWeeklyDrafting.setState((s) => ({ tell: { ...s.tell, [row.student.id]: checked } }))
  if (!row.draft) return
  if (checked) void work(row.student.id, () => draftWeeklyParentCopy(row.student.id))
  else useStore.getState().setWeeklyParentCopy(row.student.id, row.weekStart, undefined)
}

/** One at a time, so the count is honest and one failure does not stop the rest. Resolves with what to tell the counselor. */
export async function draftAllWeekly(rows: WeeklyTextRow[]): Promise<string> {
  const todo = rows.filter((r) => !r.draft)
  let failed = 0
  useWeeklyDrafting.setState({ progress: { done: 0, total: todo.length, failed } })
  for (const [i, row] of todo.entries()) {
    if (!(await draftWeekly(row))) failed++
    useWeeklyDrafting.setState({ progress: { done: i + 1, total: todo.length, failed } })
  }
  useWeeklyDrafting.setState({ progress: undefined })
  return failed ? `${todo.length - failed} drafted, ${failed} could not be. Those conversations say why.` : `${todo.length} ${todo.length === 1 ? 'draft is' : 'drafts are'} ready to read.`
}
