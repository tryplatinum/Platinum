// Drafts already on a meeting, and what an automatic run may write over
// (transcripts part 2, phase 4; docs/transcripts/PLAN-2.md section 7). Pure.
//
// - A meeting with no drafts: the run writes the full set.
// - Drafts from an earlier automatic run (ai.auto, e.g. a Zoom recording
//   replacing a microphone-only transcript): only drafts nobody has touched
//   are replaced. Touched means reviewed (approved or discarded), carrying an
//   approval or an `original`, or no longer matching the fingerprint taken
//   when it was written (an edit that keeps no `original`). Touched drafts
//   stay exactly as they are, and the new run is told not to repeat them.
// - Drafts the counselor made from their notes (ai without ai.auto): never
//   touched. The run writes no drafts at all, unless the counselor presses
//   "Draft again from the transcript" (notesAsKept): then all of them stay
//   and the run adds its drafts beside them.

import type { DraftParentUpdate, DraftPersonalNote, DraftTask, MeetingAI, MeetingAutoDrafts, ProfileChange, Recap } from '../../src/types.js'
import type { MeetingDrafts } from '../../src/lib/meetingDrafts.js'
import { sameTitle } from '../../src/lib/meetingDrafts.js'

/** A short, stable hash of a draft's content (FNV-1a, 32 bits), without its review state. */
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value, (key, v) => (['review', 'approval', 'original', 'notesOriginal', 'notesReview', 'notesApproval'].includes(key) ? undefined : v))
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

const notesPart = (ai: Pick<MeetingAI, 'decided' | 'progress' | 'watch' | 'notes'>) => ({ decided: ai.decided, progress: ai.progress, watch: ai.watch, notes: ai.notes })
const recapPart = (r: Recap) => ({ summary: r.summary, nextSteps: r.nextSteps, summaryEn: r.summaryEn, nextStepsEn: r.nextStepsEn })

/** Every draft's fingerprint, by id ('notes' and 'recap' for those parts). */
export function fingerprintsOf(drafts: MeetingDrafts): Record<string, string> {
  const out: Record<string, string> = { notes: fingerprint(notesPart(drafts.ai)) }
  if (drafts.recap) out.recap = fingerprint(recapPart(drafts.recap))
  for (const item of [...drafts.ai.draftTasks, ...drafts.ai.parentUpdates, ...drafts.ai.profileChanges, ...(drafts.ai.personalNotes ?? [])]) out[item.id] = fingerprint(item)
  return out
}

type Item = DraftTask | DraftParentUpdate | ProfileChange | DraftPersonalNote

/** What a run finds on the meeting. */
export type Existing = { kind: 'none' } | { kind: 'notes' } | { kind: 'auto'; ai: MeetingAI & { auto: MeetingAutoDrafts }; recap?: Recap }

export function existingOf(meeting: { ai?: MeetingAI | null; recap?: Recap | null }): Existing {
  const ai = meeting.ai
  if (!ai) return { kind: 'none' }
  if (!ai.auto || ai.auto.notesRedraft) return { kind: 'notes' }
  return { kind: 'auto', ai: ai as MeetingAI & { auto: MeetingAutoDrafts }, recap: meeting.recap ?? undefined }
}

/**
 * "Draft again from the transcript" on a meeting drafted from the counselor's
 * notes: the notes drafts read as if a run had written them, with no
 * fingerprints. Under the merge rule nothing without a fingerprint can be
 * shown untouched, so every one of them stays (and the model is told about
 * them); the run only adds drafts, and no task with a title already there.
 */
export function notesAsKept(meeting: { ai?: MeetingAI | null; recap?: Recap | null }): Existing {
  if (!meeting.ai) return { kind: 'none' }
  return { kind: 'auto', ai: { ...meeting.ai, auto: { transcriptId: '', at: '', fingerprints: {} } }, recap: meeting.recap ?? undefined }
}

const untouchedItem =(item: Item, prints: Record<string, string>): boolean =>
  item.review === 'pending' && !item.approval && !('original' in item && item.original) && prints[item.id] !== undefined && prints[item.id] === fingerprint(item)

/** What stays of the drafts on a meeting when a new automatic run writes: the touched ones. */
export interface Kept {
  notes?: Pick<MeetingAI, 'decided' | 'progress' | 'watch' | 'notes' | 'notesReview' | 'notesApproval' | 'notesOriginal'>
  recap?: Recap
  draftTasks: DraftTask[]
  parentUpdates: DraftParentUpdate[]
  profileChanges: ProfileChange[]
  personalNotes: DraftPersonalNote[]
  promises?: MeetingAI['promises']
  promisesAsked?: true
}

export function keptFrom(existing: Existing): Kept {
  if (existing.kind !== 'auto') return { draftTasks: [], parentUpdates: [], profileChanges: [], personalNotes: [] }
  const { ai, recap } = existing
  const prints = ai.auto.fingerprints ?? {}
  const notesTouched = ai.notesReview !== 'pending' || Boolean(ai.notesApproval) || Boolean(ai.notesOriginal) || prints.notes !== fingerprint(notesPart(ai))
  const recapTouched = recap && (recap.review !== 'pending' || Boolean(recap.approval) || Boolean(recap.original) || prints.recap !== fingerprint(recapPart(recap)))
  const touched = <T extends Item>(list: readonly T[] | undefined) => (list ?? []).filter((i) => !untouchedItem(i, prints))
  return {
    notes: notesTouched ? { decided: ai.decided, progress: ai.progress, watch: ai.watch, notes: ai.notes, notesReview: ai.notesReview, notesApproval: ai.notesApproval, notesOriginal: ai.notesOriginal } : undefined,
    recap: recapTouched ? recap : undefined,
    draftTasks: touched(ai.draftTasks),
    parentUpdates: touched(ai.parentUpdates),
    profileChanges: touched(ai.profileChanges),
    personalNotes: touched(ai.personalNotes),
    promises: ai.promises,
    promisesAsked: ai.promisesAsked,
  }
}

/** The kept drafts, as the model is told not to repeat them. */
export function keptTitles(kept: Kept): string[] {
  return [
    ...kept.draftTasks.map((t) => `Task: ${t.title}`),
    ...kept.profileChanges.map((c) => `Profile change: ${c.label} → ${c.to}`),
    ...kept.personalNotes.map((n) => `Thing to remember: ${n.text}`),
  ]
    .map((t) => t.slice(0, 300))
    .slice(0, 60)
}

/**
 * The new drafts merged with the kept ones: kept items first, as they were;
 * new items that repeat a kept one (a task of the same title, an update to the
 * same parent) are dropped. Fingerprints are taken of the new items only, so a
 * kept item, touched already, is never replaced later either.
 */
export function mergeDrafts(kept: Kept, fresh: MeetingDrafts, auto: Omit<MeetingAutoDrafts, 'fingerprints'>): MeetingDrafts {
  const keptTitles = new Set(kept.draftTasks.map((t) => sameTitle(t.title)))
  const keptParents = new Set(kept.parentUpdates.map((u) => u.parentId))
  const newTasks = fresh.ai.draftTasks.filter((t) => !keptTitles.has(sameTitle(t.title)))
  const newUpdates = fresh.ai.parentUpdates.filter((u) => !keptParents.has(u.parentId))
  const newChanges = fresh.ai.profileChanges.filter((c) => !kept.profileChanges.some((k) => k.label === c.label && k.to === c.to))
  const newNotes = (fresh.ai.personalNotes ?? []).filter((n) => !kept.personalNotes.some((k) => k.text === n.text))
  const recap = kept.recap ?? fresh.recap
  const notes = kept.notes ?? { decided: fresh.ai.decided, progress: fresh.ai.progress, watch: fresh.ai.watch, notes: fresh.ai.notes, notesReview: fresh.ai.notesReview }
  const merged: MeetingDrafts = {
    ai: {
      ...notes,
      source: fresh.ai.source,
      draftTasks: [...kept.draftTasks, ...newTasks],
      parentUpdates: [...kept.parentUpdates, ...newUpdates],
      profileChanges: [...kept.profileChanges, ...newChanges],
      personalNotes: [...kept.personalNotes, ...newNotes],
      ...(kept.promises ? { promises: kept.promises } : {}),
      ...(kept.promisesAsked ? { promisesAsked: kept.promisesAsked } : {}),
    },
    recap,
  }
  // Only what this run wrote is fingerprinted: the kept parts are already the counselor's.
  const prints = fingerprintsOf({ ai: { ...merged.ai, draftTasks: newTasks, parentUpdates: newUpdates, profileChanges: newChanges, personalNotes: newNotes }, recap: kept.recap ? undefined : fresh.recap })
  if (kept.notes) delete prints.notes
  merged.ai.auto = { ...auto, fingerprints: prints }
  if (!merged.ai.auto.familyLeftOut) delete merged.ai.auto.familyLeftOut
  return merged
}

/**
 * "Draft messages too": the recap and parent updates from a run asked for
 * messages only, added where the meeting has none (the recap when there is no
 * recap, an update for each parent who has none). Everything else stays.
 */
export function addFamilyMessages(ai: MeetingAI & { auto: MeetingAutoDrafts }, recap: Recap | undefined, fresh: MeetingDrafts, auto: Omit<MeetingAutoDrafts, 'fingerprints'>): MeetingDrafts {
  const have = new Set(ai.parentUpdates.map((u) => u.parentId))
  const added = fresh.ai.parentUpdates.filter((u) => !have.has(u.parentId))
  const newRecap = recap ?? fresh.recap
  const prints = { ...ai.auto.fingerprints, ...fingerprintsOf({ ai: { ...fresh.ai, decided: [], progress: [], watch: [], notes: [], draftTasks: [], profileChanges: [], personalNotes: [], parentUpdates: added }, recap: recap ? undefined : fresh.recap }) }
  // The notes fingerprint is the earlier run's: these messages do not change the notes.
  if (ai.auto.fingerprints.notes) prints.notes = ai.auto.fingerprints.notes
  else delete prints.notes
  const next: MeetingAI = { ...ai, parentUpdates: [...ai.parentUpdates, ...added], auto: { ...auto, fingerprints: prints } }
  if (!next.auto?.familyLeftOut) delete next.auto?.familyLeftOut
  return { ai: next, recap: newRecap }
}
