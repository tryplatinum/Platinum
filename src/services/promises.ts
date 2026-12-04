// When a meeting's notes are approved, ask once whether they say the counselor
// would do something, and keep the answer with the meeting's drafts. The
// answer is quotes from the notes or nothing (the server drops anything else).
//
// It never blocks the approval, says nothing when it fails, and is not tried
// again: the approval that starts it happens once, and a meeting that was
// asked in this tab is not asked twice. The detector that reads the answer is
// `promise` in src/lib/profile/notice.ts.

import { MAX_TEXT_CHARS } from '../../shared/constants'
import type { FeatureOutput } from '../../shared/contract'
import { onNotesApproved } from '../lib/profile/signals'
import { attempt, useStore } from '../store/store'
import type { ID, MeetingAI } from '../types'
import { callAi } from './aiClient'

/** The approved notes as the model is given them: the three short lists and the fuller notes, a line each. Nothing else about the meeting or the student. */
export function approvedNotesText(ai: Pick<MeetingAI, 'decided' | 'progress' | 'watch' | 'notes'>): string {
  return [...ai.decided, ...ai.progress, ...ai.watch, ...ai.notes]
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_TEXT_CHARS)
}

type Ask = (notes: string) => Promise<FeatureOutput<'promises'>>

const realAsk: Ask = async (notes) => (await callAi('promises', { notes })).draft
let ask: Ask = realAsk
/** For the offline checks: answer in place of the server. Pass nothing to put the real one back. */
export function setPromiseAsk(next?: Ask): void {
  ask = next ?? realAsk
}

const asked = new Set<ID>()

/** Asks about one meeting. Resolves when it is done either way; never rejects. */
export async function askPromises(meetingId: ID): Promise<void> {
  try {
    if (asked.has(meetingId)) return
    const meeting = useStore.getState().data.meetings.find((m) => m.id === meetingId)
    if (!meeting?.ai || meeting.ai.notesReview !== 'approved' || meeting.ai.promisesAsked) return
    const notes = approvedNotesText(meeting.ai)
    if (notes.length < 10) return
    asked.add(meetingId)
    const answer = await ask(notes)
    const quotes = (answer?.promises ?? []).map((p) => p.quote).filter((q): q is string => typeof q === 'string' && notes.replace(/\s+/g, ' ').includes(q.replace(/\s+/g, ' ').trim()) && q.trim().length > 0)
    // Saved quietly: when this save does not land the store puts things back and nobody is told.
    await attempt(() => useStore.getState().setMeetingPromises(meetingId, quotes, new Date().toISOString()))
  } catch {
    // No model, no connection, a refusal: the meeting is left without an answer, which the detector reads as nothing to say.
  }
}

/** For the offline checks: start again with no meeting remembered. */
export function resetPromisesAsked(): void {
  asked.clear()
}

onNotesApproved((meetingId) => void askPromises(meetingId))
