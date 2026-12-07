// Making a new essay from the `New essay` dialog, wherever the dialog was
// opened: a student's Essays tab, or `Essays` in the sidebar with the student
// chosen in the dialog. Nothing here calls a model: it saves what the
// counselor typed, and "Start from" carries the other essay's own text over.
// An essay made from an essay template starts its plan page with the
// template's starter, saved as the counselor's own words; nothing is built.

import { docFromText, type PromptKind } from '../../../../shared/essayWorkspace'
import type { NewEssayInput } from '../../../components/essays/workspace/contract'
import { stageOf } from '../../../lib/essayProgress'
import { essayFactsBackend } from '../../../services/essayFacts'
import { linksBackend } from '../../../services/essayLinks'
import { planBackend } from '../../../services/essayPlan'
import { essayBackend } from '../../../services/essays'
import { startEssayFrom } from '../../../services/essayStart'
import type { NewDocument } from '../../../store/store'

/** How far along an essay is, for choosing which to start from: the furthest along first. */
const STAGE_ORDER = ['final', 'revising', 'drafting', 'planning', 'not_started']

type Fact = Parameters<typeof stageOf>[0] & { id: string; name: string; promptKind?: PromptKind; count: number }

/** Another essay of this kind that has text, the furthest along first: what the dialog's one checkbox offers. */
export function startFromAmong(essays: readonly Fact[], kind: PromptKind): { id: string; name: string } | undefined {
  const same = essays.filter((e) => e.promptKind === kind && e.count > 0).sort((a, b) => STAGE_ORDER.indexOf(stageOf(a)) - STAGE_ORDER.indexOf(stageOf(b)))
  return same[0] && { id: same[0].id, name: same[0].name }
}

/**
 * Saves the essay and what the dialog asked for. `note` is set when the essay
 * was made but something beside it was not; without one the essay's own page
 * (`essayPath`) is where the person goes next.
 */
export async function createEssay(o: {
  studentId: string
  who: { firmId: string; userId: string }
  colleges: readonly { id: string; studentId: string; name: string }[]
  addDocument: (input: NewDocument) => string
  input: NewEssayInput
  /** From an essay template: the lines its plan page starts with. */
  planStarter?: string
}): Promise<{ id: string; note?: string }> {
  const { input, studentId } = o
  const college = input.collegeId ? o.colleges.find((c) => c.id === input.collegeId && c.studentId === studentId) : undefined
  const id = o.addDocument({
    studentId,
    name: input.name,
    kind: 'essay',
    addedBy: 'counselor',
    essayGroup: 'college',
    ...(college ? { collegeId: college.id, target: college.name } : {}),
    essayPrompt: input.prompt || undefined,
    wordLimit: input.limit,
  })
  let note: string | undefined
  try {
    await essayFactsBackend().setDetails(id, { promptKind: input.promptKind, limitUnit: input.limitUnit, ...(input.deadline ? { deadline: input.deadline } : {}) })
  } catch {
    note = 'The essay was made. Its prompt kind and deadline could not be saved; set them again from the essay.'
  }
  const starter = o.planStarter?.trim()
  if (starter) {
    try {
      // Saved as the page a person wrote, through the same save as `Save plan`, without the build that follows it there.
      await planBackend().savePage(id, docFromText(starter, () => crypto.randomUUID()))
    } catch {
      note = 'The essay was made. Its plan page could not be started from the template; open the plan and type it in.'
    }
  }
  if (input.startFromId) {
    const started = await startEssayFrom(essayBackend(), linksBackend(), o.who, { studentId, essayId: id, fromEssayId: input.startFromId })
    if (started.kind === 'failed') note = 'The essay was made, but the other essay’s draft could not be carried over. Open it and paste the text in.'
    else if (started.kind === 'nothing_to_start_from') note = 'The essay was made empty: the other essay has no text now.'
  }
  return { id, ...(note ? { note } : {}) }
}

/** A new essay opens on its own page: the empty draft, the rail on Plan, and its Google Doc made. */
export const newEssayPath = (studentId: string, essayId: string): string => `/app/students/${studentId}/essays/${essayId}?tab=plan&new=1`
