// Starting an essay from another of the same student's: the other essay's
// current text becomes the new essay's first version, and the two are linked
// ("Started from Why Halden"). The text is the student's own writing, carried
// over as it is by the counselor's press; nothing here asks a model for
// anything, and nothing is written when the other essay has no text.
//
// The new essay must have no version yet: the first version is saved only over
// "nothing", so a second press, or a press on an essay someone has already
// written in, changes nothing.

import { wordCount } from '../../shared/essays'
import type { EssayBackend, Writer } from './essays'
import type { LinksBackend } from './essayLinks'

export type StartAnswer =
  /** The text was carried over and the link made. */
  | { kind: 'started'; versionId: string; words: number }
  /** The other essay has no text: the new essay starts empty, and no link is made. */
  | { kind: 'nothing_to_start_from' }
  /** The new essay already has text. */
  | { kind: 'already_written' }
  | { kind: 'failed' }

export async function startEssayFrom(essays: EssayBackend, links: LinksBackend, who: Writer, input: { studentId: string; essayId: string; fromEssayId: string; newId?: () => string }): Promise<StartAnswer> {
  if (input.essayId === input.fromEssayId) return { kind: 'failed' }
  const [from, to] = await Promise.all([essays.load(who.firmId, input.fromEssayId), essays.load(who.firmId, input.essayId)])
  if (from === 'missing' || from === 'failed' || to === 'missing' || to === 'failed') return { kind: 'failed' }
  if (to.currentVersionId || to.versions.length > 0) return { kind: 'already_written' }
  const current = from.versions.find((v) => v.id === from.currentVersionId) ?? from.versions.at(-1)
  if (!current?.body.trim()) return { kind: 'nothing_to_start_from' }
  // Both essays must be this student's: the backend reads by firm only.
  if (current.studentId !== input.studentId) return { kind: 'failed' }
  const id = (input.newId ?? (() => crypto.randomUUID()))()
  const saved = await essays.addVersion(who, { id, studentId: input.studentId, documentId: input.essayId, body: current.body, wordCount: wordCount(current.body), source: 'import' })
  if (saved.kind === 'conflict') return { kind: 'already_written' }
  if (saved.kind !== 'saved') return { kind: 'failed' }
  try {
    await links.add({ kind: 'essay', id: input.essayId }, { kind: 'essay', id: input.fromEssayId }, 'started_from')
  } catch {
    // The text is there; the link can be made by hand from the Linked list.
  }
  return { kind: 'started', versionId: saved.version.id, words: saved.version.wordCount }
}
