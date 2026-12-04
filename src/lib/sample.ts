// Telling an invented sample student from one a counselor entered.
//
// The sample caseload (data/seed.ts) is saved with fresh ids, so nothing in the
// database marks its rows. What does survive a reload is what the row says: a
// sample student is one whose first name, last name and email are all exactly
// those of a student in the seed. The addresses are at example.com, a domain
// kept for examples, so a real student cannot have one by accident.
//
// It errs towards "real": a sample student whose name or email a counselor has
// changed counts as real from then on, and so does one whose email was removed.
// That hides "Reset demo", which is the safe side. A scripts/test-screens.ts
// check fails if this list and the seed ever disagree.

import type { Student } from '../types'

/** `first last email`, lower case, for each student in the seed. */
const SAMPLE = new Set(
  [
    ['Kevin', 'Zhang'],
    ['Emily', 'Chen'],
    ['Sophia', 'Martinez'],
    ['Jason', 'Wu'],
    ['Aarav', 'Patel'],
    ['Mia', 'Lin'],
    ['Daniel', 'Kim'],
    ['Chloe', 'Wang'],
    ['Ethan', 'Nguyen'],
    ['Grace', 'Huang'],
  ].map(([first, last]) => `${first} ${last} ${first}.${last}@example.com`.toLowerCase()),
)

type Named = Pick<Student, 'firstName' | 'lastName' | 'email'>

/** True for a student the sample caseload added and nobody has renamed since. */
export const isSampleStudent = (student: Named) => SAMPLE.has(`${student.firstName.trim()} ${student.lastName.trim()} ${(student.email ?? '').trim()}`.toLowerCase())

/** True when the firm holds at least one invented student. */
export const hasSampleStudents = (students: readonly Named[]) => students.some(isSampleStudent)

/**
 * True when the firm has students and every one is invented. False for a firm
 * with none: there is no demo to reset there, and an empty firm is offered the
 * sample from Today instead.
 */
export const allSampleStudents = (students: readonly Named[]) => students.length > 0 && students.every(isSampleStudent)

/** What the confirm says: how many go, and that the counselor's own stay. */
export function removeInventedQuestion(invented: number, own: number): string {
  const going = `${invented} invented ${invented === 1 ? 'student' : 'students'}`
  const staying = own === 0 ? 'You have added no students of your own.' : `The ${own === 1 ? 'student' : `${own} students`} you added ${own === 1 ? 'stays' : 'stay'}.`
  return `This removes the ${going} with their parents, tasks, meetings, files and drafts. ${staying} It cannot be undone.`
}
