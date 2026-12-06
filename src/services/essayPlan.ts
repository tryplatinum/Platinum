// An essay's plan, read and saved through /api/documents as the signed-in
// member (server/essays/plan.ts): the page a person wrote and what the
// assistant built from it. Saving the page calls no model; the build is its
// own request, which only a member's press starts. The preview puts its own
// answers in this file's place.

import type { EssayDoc, EssayPlan } from '../../shared/essayWorkspace'
import { callDocuments } from './files'

export interface PlanBackend {
  get(essayId: string): Promise<EssayPlan>
  /** Saves the page. `base` is the page as it was read, so someone else's paragraphs saved since are kept. */
  savePage(essayId: string, page: EssayDoc, base?: EssayDoc): Promise<EssayPlan>
  /** The build: `Save plan` (after the save), `Rebuild`, `Try again`. Answers the plan as it then stands; `buildProblem` says why nothing was built. */
  build(essayId: string): Promise<EssayPlan>
  /** Opening an essay: the build when the page changed since the last one, else a check of the points against a new draft, else nothing. */
  refresh(essayId: string): Promise<EssayPlan>
  addPoint(essayId: string, text: string): Promise<EssayPlan>
  editPoint(pointId: string, change: { text?: string; inDraft?: boolean; state?: 'tracked' | 'set_aside' }): Promise<EssayPlan>
  removePoint(pointId: string): Promise<EssayPlan>
  setStep(essayId: string, step: { what: string; whose: 'student' | 'counselor'; due?: string }): Promise<EssayPlan>
  finishStep(essayId: string): Promise<EssayPlan>
}

const server: PlanBackend = {
  get: (essayId) => callDocuments<EssayPlan>('plan_get', { documentId: essayId }),
  savePage: (essayId, page, base) => callDocuments<EssayPlan>('plan_save', { documentId: essayId, page, ...(base ? { base } : {}) }),
  build: (essayId) => callDocuments<EssayPlan>('plan_build', { documentId: essayId }),
  refresh: (essayId) => callDocuments<EssayPlan>('plan_refresh', { documentId: essayId }),
  addPoint: (essayId, text) => callDocuments<EssayPlan>('point_add', { documentId: essayId, text }),
  editPoint: (pointId, change) => callDocuments<EssayPlan>('point_edit', { pointId, ...change }),
  removePoint: (pointId) => callDocuments<EssayPlan>('point_remove', { pointId }),
  setStep: (essayId, step) => callDocuments<EssayPlan>('step_set', { documentId: essayId, ...step }),
  finishStep: (essayId) => callDocuments<EssayPlan>('step_done', { documentId: essayId }),
}

let backend: PlanBackend = server
export const planBackend = (): PlanBackend => backend
export function setPlanBackend(next: PlanBackend): void {
  backend = next
}

/** An essay's plan, or undefined when it cannot be read (before the migration, or offline). Never throws. */
export async function readPlan(essayId: string): Promise<EssayPlan | undefined> {
  try {
    return await backend.get(essayId)
  } catch {
    return undefined
  }
}
