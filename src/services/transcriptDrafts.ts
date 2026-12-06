// Driving automatic drafting from ready transcripts (transcripts part 2,
// phase 4). The drafting itself runs on the server (POST /api/ai
// transcriptDraftRun, server/transcriptDrafts/run.ts), one job a call; the
// server keeps where each stands in meeting_transcripts.draft_status. A
// browser only asks it to run:
//
//   - the page that got "ready" back (the recorder's last part, a transcript
//     file, a paste on Log a meeting) asks at once;
//   - the 15-second transcript poll asks while one is queued, or its claim
//     was left by a tab that closed (services/transcripts.ts);
//   - "Draft follow-ups", Try again, "Draft messages too" and "Draft again
//     from the transcript" ask and wait.
//
// One request at a time in this tab, and a lease in localStorage so two tabs
// of the same person do not both drive. When drafts are written, the firm's
// data is read again quietly so the meeting's review and the Inbox show them.
// Nothing here writes a meeting or reads a transcript's text.

import { draftErrorLine, type DraftAnswer } from '../../shared/transcriptDrafts'
import { useStore } from '../store/store'
import { AiFailure, AiUnavailable, callTranscriptDrafts } from './aiClient'
import { refreshTranscripts } from './transcripts'

const LEASE_KEY = 'platinum.transcriptDrafts.lease'
/** A run takes at most the route's 120 seconds. */
const LEASE_MS = 130_000

let running: Promise<DraftAnswer | undefined> | undefined

function leaseFree(now = Date.now()): boolean {
  try {
    const until = Number(localStorage.getItem(LEASE_KEY) ?? 0)
    return !Number.isFinite(until) || until < now
  } catch {
    return true
  }
}

function setLease(until: number): void {
  try {
    if (until) localStorage.setItem(LEASE_KEY, String(until))
    else localStorage.removeItem(LEASE_KEY)
  } catch {
    // Storage off: this tab still runs one at a time.
  }
}

/** After a run wrote drafts: the meeting and the transcript rows, read again. */
export async function showDrafted(): Promise<void> {
  await Promise.all([useStore.getState().reload(true), refreshTranscripts()])
}

/**
 * Asks the server to run one drafting job (this transcript's, else the
 * oldest). Quiet: a failure answers undefined. `force` runs even when another
 * tab holds the lease (a press waiting on screen).
 */
export function runDrafting(transcriptId?: string, force = false): Promise<DraftAnswer | undefined> {
  if (running) return running
  if (!force && !leaseFree()) return Promise.resolve(undefined)
  setLease(Date.now() + LEASE_MS)
  running = callTranscriptDrafts('transcriptDraftRun', transcriptId ? { transcriptId } : {})
    .then(async (answer) => {
      if (answer.state === 'ready' && answer.drafted) await showDrafted()
      else if (answer.state !== 'idle') void refreshTranscripts()
      return answer
    })
    .catch(() => undefined)
    .finally(() => {
      running = undefined
      setLease(0)
    })
  return running
}

/** How long a press waits on the server before saying it took too long. */
const WAIT_MS = 150_000
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Drafts one transcript's follow-ups on the server and waits: queued again
 * first when it failed, waited on the allowance or was never queued, then run
 * until it is ready, failed or out of allowance. Throws a sentence fit to
 * show on failure.
 */
export async function draftTranscriptNow(transcriptId: string): Promise<DraftAnswer> {
  const ends = Date.now() + WAIT_MS
  let answer = await callTranscriptDrafts('transcriptDraftRetry', { transcriptId })
  while (Date.now() < ends) {
    if (answer.state === 'queued' || answer.state === 'drafting' || answer.state === 'idle') {
      if (answer.state === 'drafting') await wait(5_000)
      const next = await runDrafting(transcriptId, true)
      if (!next) throw new AiFailure('server', 'The assistant could not be reached.')
      answer = next
      if (answer.state === 'idle') return answer
      continue
    }
    break
  }
  if (answer.state === 'ready') return answer
  if (answer.state === 'skipped_budget') throw new AiFailure('rate_limited', 'The firm has used today’s AI allowance. The follow-ups wait in the Inbox for tomorrow.')
  if (answer.state === 'failed') throw new AiFailure('upstream', 'The assistant could not draft from this transcript.')
  throw new AiFailure('server', 'The assistant took too long to answer.')
}

/** Try again on a failed run, or Draft follow-ups after the allowance came back. Throws a sentence fit to show. */
export async function retryDrafting(transcriptId: string): Promise<void> {
  try {
    await draftTranscriptNow(transcriptId)
  } catch (error) {
    if (error instanceof AiFailure || error instanceof AiUnavailable) throw new Error(error.message, { cause: error })
    throw new Error('The drafts were not written. Check your connection and try again.', { cause: error })
  } finally {
    void refreshTranscripts()
  }
}

/**
 * "Draft again from the transcript" on a meeting drafted from the counselor's
 * notes: the server adds the transcript's drafts beside the notes drafts
 * (transcriptDraftRetry with force). A long transcript can take more than one
 * request; each one goes on from what the last saved. Throws a sentence fit to show.
 */
export async function draftAgainFromTranscript(transcriptId: string): Promise<void> {
  const ends = Date.now() + WAIT_MS
  try {
    let answer = await callTranscriptDrafts('transcriptDraftRetry', { transcriptId, force: true })
    while (answer.state === 'queued' && Date.now() < ends) answer = await callTranscriptDrafts('transcriptDraftRetry', { transcriptId, force: true })
    if (answer.state === 'ready') return await showDrafted()
    if (answer.state === 'skipped_budget') throw new Error('The firm has used today’s AI allowance. Try again tomorrow.')
    if (answer.state === 'failed') throw new Error(`${draftErrorLine(answer.error)} The drafts here are unchanged.`)
    throw new Error('The assistant took too long to answer. The drafts here are unchanged.')
  } catch (error) {
    if (error instanceof AiFailure || error instanceof AiUnavailable) throw new Error(error.message, { cause: error })
    throw error instanceof Error ? error : new Error('The drafts were not written. Check your connection and try again.', { cause: error })
  } finally {
    void refreshTranscripts()
  }
}

/** "Draft messages too": the recap and parent updates a run left out. Throws a sentence fit to show. */
export async function draftFamilyMessages(meetingId: string): Promise<void> {
  try {
    const answer = await callTranscriptDrafts('transcriptDraftFamily', { meetingId })
    if (answer.state === 'skipped_budget') throw new Error('The firm has used today’s AI allowance. Try again tomorrow.')
    if (answer.state !== 'ready') throw new Error('The messages were not drafted. Try again.')
    await showDrafted()
  } catch (error) {
    if (error instanceof AiFailure || error instanceof AiUnavailable) throw new Error(error.message, { cause: error })
    throw error instanceof Error ? error : new Error('The messages were not drafted. Try again.', { cause: error })
  }
}
