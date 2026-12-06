// What the lists say about a student's essays, as far as only the server
// knows it (server/essays/facts.ts), and the three things `New essay` asks
// that the store does not save. The preview puts its own answers in this
// file's place.

import type { EssayServerFacts, PromptKind } from '../../shared/essayWorkspace'
import { callDocuments } from './files'

export interface EssayDetailsInput {
  promptKind?: PromptKind | null
  limitUnit?: 'words' | 'characters' | null
  /** YYYY-MM-DD. */
  deadline?: string | null
}

export interface EssayFactsBackend {
  forStudent(studentId: string): Promise<EssayServerFacts[]>
  setDetails(essayId: string, details: EssayDetailsInput): Promise<void>
}

const server: EssayFactsBackend = {
  forStudent: (studentId) => callDocuments<EssayServerFacts[]>('essay_facts', { studentId }),
  setDetails: async (essayId, details) => void (await callDocuments('essay_details', { documentId: essayId, ...details })),
}

let backend: EssayFactsBackend = server
export const essayFactsBackend = (): EssayFactsBackend => backend
export function setEssayFactsBackend(next: EssayFactsBackend): void {
  backend = next
}

/** A student's essay facts, or none when they cannot be read (before the migration, or offline). Never throws. */
export async function readEssayFacts(studentId: string): Promise<EssayServerFacts[]> {
  try {
    return await backend.forStudent(studentId)
  } catch {
    return []
  }
}
