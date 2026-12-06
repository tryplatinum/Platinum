// Writing the drafts from a saved meeting's notes, in a way a screen can
// follow: it is under way, it produced drafts, or it could not. A meeting
// drafted from its ready transcript is drafted on the server instead
// (services/transcriptDrafts.ts); this waits for it the same way.
//
// The meeting is saved before this is called and nothing here touches it
// unless drafts come back. A meeting with no notes is drafted from its ready
// transcript, in compact form under the notes limit (shared/transcriptView.ts):
// the same drafting call, given that text for this request only. The
// transcript is never copied into the meeting's notes, so nothing else (the
// assistant included) can read it from there. One request a meeting at a time; an answer that
// arrives after the time limit, or after the counselor has begun reviewing
// what is there, is dropped. The attempt is remembered on this device
// (lib/drafting.ts) so a reload still says what happened.

import { useEffect, useState, useSyncExternalStore } from 'react'
import { reviewSections } from '../lib/derive'
import { DRAFT_TIME_LIMIT_MS, attemptsVersion, draftingState, readAttempt, subscribeAttempts, writeAttempt, type DraftMode, type DraftingState } from '../lib/drafting'
import { draftsReadyLine } from '../lib/notices'
import { notify } from '../lib/notify'
import { whereNow } from '../lib/where'
import { useStore } from '../store/store'
import type { ID } from '../types'
import { compactTranscript } from '../../shared/transcriptView'
import { todayISO } from '../lib/dates'
import { AiFailure, draftFromMeeting, draftTasksOnly } from './ai'
import { readyTranscriptOf, refreshTranscripts, useTranscripts } from './transcripts'
import { draftTranscriptNow } from './transcriptDrafts'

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
export function draftMeetingNow(
  meetingId: ID,
  mode: DraftMode = 'full',
  /** True while the caller is waiting on screen and will open the review itself (Log meeting). */ waiting: () => boolean = () => false,
  /** 'transcript': read the meeting's ready transcript even when it has notes ("Draft follow-ups" on a transcript). */ from?: 'transcript',
): Promise<boolean> {
  const out = running.get(meetingId)
  if (out) return out
  const attempt = work(meetingId, mode, from)
    .then((done) => {
      // Said only to a counselor who has gone to another page: on the review itself the drafts, or the sentence that they could not be written, are the sign.
      if (done === 'written' || done === 'failed') {
        const line = draftsReadyLine({ ok: done === 'written', firstName: nameOf(meetingId), studentId: studentOf(meetingId), where: whereNow(), waiting: waiting() })
        if (line) notify(line.message, { action: line.action })
      }
      return done === 'written'
    })
    .finally(() => running.delete(meetingId))
  running.set(meetingId, attempt)
  return attempt
}

const studentOf = (meetingId: ID) => useStore.getState().data.meetings.find((m) => m.id === meetingId)?.studentId ?? ''
const nameOf = (meetingId: ID) => useStore.getState().data.students.find((s) => s.id === studentOf(meetingId))?.firstName ?? 'the student'

/** `dropped`: a late answer the counselor's own decisions made unwanted. `gone`: the meeting is no longer there. */
async function work(meetingId: ID, mode: DraftMode, from?: 'transcript'): Promise<'written' | 'failed' | 'dropped' | 'gone'> {
  const { data } = useStore.getState()
  const found = data.meetings.find((m) => m.id === meetingId)
  const student = data.students.find((s) => s.id === found?.studentId)
  if (!found || !student) return 'gone'
  // Drafting again over drafts that are there: if it fails, those stay and nothing is remembered.
  const again = Boolean(found.ai ?? found.recap)
  const at = Date.now()
  writeAttempt(meetingId, { status: 'drafting', mode, at })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // From a ready transcript, the drafts are written on the server (transcripts part 2): one engine, and the
    // same drafts whether a press or the transcript becoming ready started them. "Tasks only" stays here.
    if (mode === 'full' && (from === 'transcript' || !found.transcript?.trim())) {
      if (!useTranscripts.getState().loaded) await refreshTranscripts()
      const shown = useTranscripts.getState().byMeeting[meetingId]
      if (shown?.status === 'ready') {
        const answer = await Promise.race([
          draftTranscriptNow(shown.id),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new TookTooLong()), limit)
          }),
        ])
        writeAttempt(meetingId, undefined)
        return answer.state === 'ready' && answer.drafted !== false ? 'written' : 'dropped'
      }
    }
    // No notes, or asked for: the ready transcript, compact, for this request only.
    let meeting = found
    if (from === 'transcript' || !found.transcript?.trim()) {
      const transcript = await readyTranscriptOf(meetingId).catch(() => undefined)
      if (transcript) meeting = { ...found, transcript: compactTranscript(transcript) }
    }
    const drafts = await Promise.race([
      mode === 'tasks' ? draftTasksOnly(data, meeting, student) : draftFromMeeting(data, meeting, student),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TookTooLong()), limit)
      }),
    ])
    // Drafts the counselor has started on are theirs: a late answer does not replace them.
    const now = useStore.getState().data.meetings.find((m) => m.id === meetingId)
    if (!now) return 'gone'
    if (reviewSections(now).some((s) => s.pending < s.total)) {
      writeAttempt(meetingId, undefined)
      return 'dropped'
    }
    useStore.getState().setMeetingDrafts(meetingId, drafts)
    writeAttempt(meetingId, undefined)
    return 'written'
  } catch (error) {
    // Only a sentence the server wrote for a counselor is kept. Anything else is not shown.
    const reason = error instanceof TookTooLong ? 'The assistant took too long to answer.' : error instanceof AiFailure ? error.message : undefined
    writeAttempt(meetingId, again ? undefined : { status: 'failed', mode, at, reason })
    return 'failed'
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

/**
 * "Draft follow-ups" on a ready transcript (Inbox, the transcript, the
 * meeting): a meeting still on the schedule is logged as held first (on its
 * day, never later than today), as Log a meeting does, so its review opens;
 * then the drafts are written from the transcript. Resolves true when drafts
 * were stored.
 */
export function draftFromTranscript(meetingId: ID): Promise<boolean> {
  const store = useStore.getState()
  const meeting = store.data.meetings.find((m) => m.id === meetingId)
  if (!meeting) return Promise.resolve(false)
  if (meeting.status === 'scheduled') store.completeMeeting(meetingId, '', meeting.date > todayISO() ? todayISO() : meeting.date)
  return draftMeetingNow(meetingId, 'full', () => false, 'transcript')
}
