// A firm's rows grouped by student, made once per list.
//
// Many screens ask "this student's tasks" (or colleges, meetings) once per
// student. Filtering the whole list each time is a pass over every task for
// every student: 300 students and 3,000 tasks is 900,000 steps on every render
// of the roster. The store never changes a list in place (every change makes a
// new array), so a grouping kept against the array itself stays right for as
// long as that array is the firm's, and is dropped with it.

import type { ID } from '../types.js'

const groups = new WeakMap<readonly object[], Map<ID, readonly object[]>>()

/** The rows of `list` for each student, in the list's own order. */
export function byStudent<T extends { studentId: ID }>(list: readonly T[]): ReadonlyMap<ID, readonly T[]> {
  let found = groups.get(list)
  if (!found) {
    const made = new Map<ID, T[]>()
    for (const row of list) {
      const rows = made.get(row.studentId)
      if (rows) rows.push(row)
      else made.set(row.studentId, [row])
    }
    found = made as Map<ID, readonly object[]>
    groups.set(list, found)
  }
  return found as unknown as ReadonlyMap<ID, readonly T[]>
}

/** One student's rows of `list`, as a new array the caller may sort or change. */
export const rowsOf = <T extends { studentId: ID }>(list: readonly T[], studentId: ID): T[] => [...(byStudent(list).get(studentId) ?? [])]

const ids = new WeakMap<readonly object[], Map<string, object>>()

/** Each row of `list` by its id, made once per list. The first row wins if two share an id. */
export function byId<T extends { id: string }>(list: readonly T[]): ReadonlyMap<string, T> {
  let found = ids.get(list)
  if (!found) {
    const made = new Map<string, T>()
    for (const row of list) if (!made.has(row.id)) made.set(row.id, row)
    found = made as Map<string, object>
    ids.set(list, found)
  }
  return found as unknown as ReadonlyMap<string, T>
}
