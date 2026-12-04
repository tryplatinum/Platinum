// Who the Log meeting form opens on.

import type { ID } from '../types'

/** Why Log meeting's button cannot be pressed with nobody chosen. */
export const CHOOSE_STUDENT = 'Choose a student first.'

/**
 * A student named by the page the form was opened from; else the student whose
 * unsaved notes are on this device; else the only student of a firm with one.
 * With more than one and nobody named it is nobody: the form asks, and never
 * takes the first in the list.
 */
export function startingStudent(named: ID | undefined, unsaved: ID | undefined, students: ID[]): ID {
  return named ?? unsaved ?? (students.length === 1 ? students[0] : '')
}
