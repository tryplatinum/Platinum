// One essay's facts for the lists: what the store holds (the names, the
// college, the status, the limit's number, whether it is shared) put together
// with what only the server knows (shared/essayWorkspace.ts, EssayServerFacts).
// Pure: the screens call it with the store's data and the server's answer, and
// hand the result to essayProgress.ts.
//
// An essay the server said nothing about (before the migration, or offline)
// is still listed, from the store alone: its count from its last draft, no
// plan, no dated changes.

import { wordCount } from '../../shared/essays.js'
import type { EssayFacts, EssayServerFacts } from '../../shared/essayWorkspace'
import type { CollegeApp, Student, StudentDocument } from '../types'

export function essayFacts(input: { student: Pick<Student, 'id' | 'firstName' | 'lastName'>; documents: readonly StudentDocument[]; colleges: readonly CollegeApp[]; server: readonly EssayServerFacts[] }): EssayFacts[] {
  const { student } = input
  const known = new Map(input.server.map((f) => [f.id, f]))
  const colleges = input.colleges.filter((c) => c.studentId === student.id)
  return input.documents
    .filter((d) => d.kind === 'essay' && d.studentId === student.id)
    .map((d): EssayFacts => {
      const s = known.get(d.id)
      const target = d.target?.trim()
      const college = (d.collegeId && colleges.find((c) => c.id === d.collegeId)) || (target ? colleges.find((c) => c.name.trim().toLowerCase() === target.toLowerCase()) : undefined)
      const deadline = s?.deadline ?? college?.deadline
      const unit = s?.limitUnit ?? 'words'
      const lastDraft = d.drafts?.at(-1)?.text ?? ''
      return {
        id: d.id,
        studentId: student.id,
        studentFirstName: student.firstName,
        studentName: `${student.firstName} ${student.lastName}`.trim(),
        name: d.name,
        ...(d.essayPrompt ? { prompt: d.essayPrompt } : {}),
        ...(s?.promptKind ? { promptKind: s.promptKind } : {}),
        ...(college ? { collegeId: college.id } : {}),
        ...(college?.name || target ? { forName: college?.name ?? target } : {}),
        ...(d.status ? { status: d.status } : {}),
        limit: { unit, ...(d.wordLimit ? { max: d.wordLimit } : {}) },
        ...(deadline ? { deadline } : {}),
        // An essay whose text is an old pasted draft has no version for the server to count.
        count: s && (s.count > 0 || !lastDraft.trim()) ? s.count : unit === 'characters' ? lastDraft.length : wordCount(lastDraft),
        hasPlan: s?.hasPlan ?? false,
        ...(s?.plan ? { plan: s.plan } : {}),
        ...(s?.step ? { step: s.step } : {}),
        versions: s?.versions ?? [],
        ...(s?.planSavedAt ? { planSavedAt: s.planSavedAt } : {}),
        ...(s?.startedFrom ? { startedFrom: s.startedFrom } : {}),
        ...(s?.seenAt ? { seenAt: s.seenAt } : {}),
        ...(s?.seenVersionId ? { seenVersionId: s.seenVersionId } : {}),
        ...(s?.question ? { question: s.question } : {}),
        ...(s?.reviewFinished ? { reviewFinished: s.reviewFinished } : {}),
        ...(s?.stepFinishedAt ? { stepFinishedAt: s.stepFinishedAt } : {}),
        shared: d.sharedWithStudent === true,
      }
    })
}
