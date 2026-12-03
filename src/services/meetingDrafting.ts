// Writing the drafts from a saved meeting's notes, in a way a screen can
// follow: it is under way, it produced drafts, or it could not.
//
// The meeting is saved before this is called and nothing here touches it
// unless drafts come back. One request a meeting at a time; an answer that
// arrives after the time limit, or after the counselor has begun reviewing
// what is there, is dropped. The attempt is remembered on this device
// (lib/drafting.ts) so a reload still says what happened.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { reviewSections } from '../lib/derive'
import { DRAFT_TIME_LIMIT_MS, attemptsVersion, draftingState, readAttempt, subscribeAttempts, writeAttempt, type DraftMode, type DraftingState } from '../lib/drafting'
import { useStore } from '../store/store'
import type { ID } from '../types'
import { AiFailure, draftFromMeeting, draftTasksOnly } from './ai'

const running = new Map<ID, Promise<boolean>>()

let limit = DRAFT_TIME_LIMIT_MS
/** PREVIEW ONLY (preview.tsx): a short limit, to see a request that never answers. */
export function setDraftTimeLimit(ms: number): void {
  limit = ms
}

class TookTooLong extends Error {}

/**
 * Drafts from the meeting's notes and stores them for review. Resolves true
 * when drafts were stored. Never rejects: a failure is recorded for the
 * meeting's review to show, with "Try again".
 */
export function draftMeetingNow(meetingId: ID, mode: DraftMode = 'full'): Promise<boolean> {
  const out = running.get(meetingId)
  if (out) return out
  const attempt = work(meetingId, mode).finally(() => running.delete(meetingId))
  running.set(meetingId, attempt)
  return attempt
}

async function work(meetingId: ID, mode: DraftMode): Promise<boolean> {
  const { data } = useStore.getState()
  const meeting = data.meetings.find((m) => m.id === meetingId)
  const student = data.students.find((s) => s.id === meeting?.studentId)
  if (!meeting || !student) return false
  // Drafting again over drafts that are there: if it fails, those stay and nothing is remembered.
  const again = Boolean(meeting.ai ?? meeting.recap)
  const at = Date.now()
  writeAttempt(meetingId, { status: 'drafting', mode, at })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const drafts = await Promise.race([
      mode === 'tasks' ? draftTasksOnly(data, meeting, student) : draftFromMeeting(data, meeting, student),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TookTooLong()), limit)
      }),
    ])
    // Drafts the counselor has started on are theirs: a late answer does not replace them.
    const now = useStore.getState().data.meetings.find((m) => m.id === meetingId)
    if (!now) return false
    if (reviewSections(now).some((s) => s.pending < s.total)) {
      writeAttempt(meetingId, undefined)
      return false
    }
    useStore.getState().setMeetingDrafts(meetingId, drafts)
    writeAttempt(meetingId, undefined)
    return true
  } catch (error) {
    // Only a sentence the server wrote for a counselor is kept. Anything else is not shown.
    const reason = error instanceof TookTooLong ? 'The assistant took too long to answer.' : error instanceof AiFailure ? error.message : undefined
    writeAttempt(meetingId, again ? undefined : { status: 'failed', mode, at, reason })
    return false
  } finally {
    clearTimeout(timer)
  }
}

// A reload or a closed tab ends the request with the page. Say so, so the next page does not wait for it.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const meetingId of running.keys()) {
      const attempt = readAttempt(meetingId)
      if (attempt?.status === 'drafting') writeAttempt(meetingId, { ...attempt, status: 'failed' })
    }
  })
}

/** What to show for one meeting's drafting: under way, failed, or nothing known. Turns to failed by itself at the time limit. */
export function useDrafting(meetingId: ID | undefined): DraftingState {
  useSyncExternalStore(subscribeAttempts, attemptsVersion, attemptsVersion)
  const [, tick] = useState(0)
  const state = meetingId ? draftingState(readAttempt(meetingId), Date.now(), running.has(meetingId), limit) : undefined
  const endsAt = state?.status === 'drafting' ? state.endsAt : undefined
  useEffect(() => {
    if (endsAt === undefined) return
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(0, endsAt - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [endsAt])
  return state
}
