// Automatic drafting from a ready transcript (transcripts part 2, phase 4;
// docs/transcripts/PLAN-2.md sections 3 and 4). Reached through POST /api/ai
// as three server-run features (shared/transcriptDrafts.ts), each by any
// member of the transcript's firm, while RECORDING is on:
//
//   transcriptDraftRun     claims one queued job of the caller's firm (the one
//                          asked for, else the oldest; or a claim left for 3
//                          minutes) and runs it as far as the route's time
//                          allows. Driven by the browser: the page that got
//                          "ready" back, the 15-second transcript poll, app
//                          load. With every tab closed nothing runs.
//   transcriptDraftRetry   failed or skipped_budget → queued (Try again,
//                          Draft follow-ups after the allowance came back).
//                          With force ("Draft again from the transcript"):
//                          claimed and run at once on a meeting drafted from
//                          notes, adding the transcript's drafts beside them.
//   transcriptDraftFamily  "Draft messages too": the recap and parent updates
//                          a run left out (an old meeting, essay text), added
//                          where the meeting has none.
//
// One run: claim → read the transcript and its meeting → condense when long
// (condense.ts) → the record as the caller (row level security) → one unit of
// the allowance → the transcriptDraft feature → shape (grounding, dates, the
// 14-day rule, languages, the essay guard) → merge with drafts already there
// (merge.ts) → save_transcript_drafts, one transaction for the drafts, "what
// was agreed" and the status → the "drafts are ready" Activity line as the
// caller. Beside the draft call, a second unit and the meetingAgreements
// feature (agreements.ts, phase 5) list what was agreed; any agreement whose
// quote is not in the transcript is dropped. A failed or unpaid agreements call
// leaves the agreements empty and never fails the drafts. Nothing is
// written to the meeting before that last step, so a failure leaves nothing
// half-written (the condensed notes, which are not drafts, are saved as they
// finish). Drafts are pending: nothing here reaches the outbox, a transport
// or the dispatcher.
//
// Every unit taken for a transcript (condensing, drafting, agreements, "Draft
// messages too") is added to its ai_units as it is taken, before the call, by
// add_transcript_ai_units(), so a run that stops short, fails or is retried
// still counts it. Only Settings' owner line reads the total.
//
// Logged: counts and codes only, never transcript text, a name or a draft.

import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { transcriptDraftFromModel, type FeatureInput, type FeatureOutput, type StudentFacts, type TranscriptDraft } from '../../shared/contract.js'
import { transcriptSegment, type TranscriptAgreement, type TranscriptCapture, type TranscriptSegment } from '../../shared/transcripts.js'
import type { DraftAnswer } from '../../shared/transcriptDrafts.js'
import { loadCaseload } from '../../shared/caseload.js'
import { buildFacts } from '../../src/lib/facts.js'
import { studentLanguage } from '../../src/lib/language.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import type { ISODate } from '../../src/lib/dates.js'
import type { MeetingAI, Recap, Student } from '../../src/types.js'
import { takeAi, type AiWho } from '../aiBudget.js'
import { AiError, runFeature } from '../claude.js'
import { env } from '../env.js'
import { firmToday } from '../firmTime.js'
import { log } from '../log.js'
import { profileBlock, profileFor } from '../profilePrompt.js'
import { studentEssayTexts } from '../essays/read.js'
import { serviceClient, serviceConfigured } from '../supabase.js'
import { HttpError } from '../http.js'
import { keepAgreements } from './agreements.js'
import { condenseTranscript, saveCondensed } from './condense.js'
import { addFamilyMessages, existingOf, keptFrom, keptTitles, mergeDrafts, notesAsKept, type Existing } from './merge.js'
import { queueMissed } from './queue.js'
import { oldMeeting, shapeTranscriptDrafts } from './shape.js'

type Db = SupabaseClient<Database>

/** Who asks: a member of the firm, acting as themselves for reads. */
export interface DraftCaller {
  firmId: string
  userId: string
  client: Db
}

/** A claim older than this is taken over: the run that held it was cut off. */
export const STALE_CLAIM_MS = 3 * 60_000
/** The route's own limit is 120 seconds; a run stops starting work after this. */
export const RUN_BUDGET_MS = 110_000
/** The draft call is started only with this much of the run left (the model client's two tries fit). */
export const DRAFT_MIN_LEFT_MS = 60_000

/** The model, the allowance, the clock and the reads, in one place so the checks can stand in for them. */
export const draftDeps = {
  service: (): Db => serviceClient(),
  /** The model's "" and [] are null again before anything else reads the draft (shared/contract.ts, GRAMMAR SIZE). */
  run: async (input: FeatureInput<'transcriptDraft'>, profile: string): Promise<{ draft: TranscriptDraft; model: string }> => {
    const result = await runFeature('transcriptDraft', input, profile ? { profile } : undefined)
    return { draft: transcriptDraftFromModel(result.draft), model: result.model }
  },
  /** "What was agreed" (phase 5): low effort, no profile, the model client's own time limit. */
  agreements: (input: FeatureInput<'meetingAgreements'>): Promise<{ draft: FeatureOutput<'meetingAgreements'> }> => runFeature('meetingAgreements', input),
  take: (firmId: string, who: AiWho): Promise<boolean> => takeAi(firmId, who),
  now: (): number => Date.now(),
  today: (firmId: string): Promise<ISODate> => firmToday(firmId),
  /** The student's record as the caller may read it, as the drafting facts. */
  record: async (caller: DraftCaller, studentId: string, today: ISODate): Promise<{ student: Student; facts: StudentFacts } | undefined> => {
    const data = await loadCaseload(caller.client, caller.firmId, caller.userId)
    const student = data.students.find((s) => s.id === studentId)
    if (!student) return undefined
    return { student, facts: { ...buildFacts(data, student), today } }
  },
  essays: (caller: DraftCaller, studentId: string): Promise<string[]> => studentEssayTexts(caller.client, caller.firmId, studentId),
  /** How the meeting's counselor writes (Q3): their own profile, for their own meeting. */
  profile: async (db: Db, firmId: string, counselorId: string, languages: StudentFacts['parents'][number]['language'][]): Promise<string> =>
    profileBlock(await profileFor({ client: db, firmId, userId: counselorId }), 'meeting', { language: [...new Set(['en' as const, ...languages])] }),
  /** The saved "Drafts from … are ready for review" line, as the caller (the function needs auth.uid()). */
  announce: async (caller: DraftCaller, meetingId: string): Promise<void> => {
    const { error } = await caller.client.rpc('log_meeting_drafts_ready', { meeting: meetingId })
    if (error) log.error('drafts ready line not written', { code: error.code ?? 'unknown' })
  },
}

const TRANSCRIPT_READ = 'id, firm_id, student_id, meeting_id, source, status, capture, body, segments, condensed, created_by, draft_status, drafted_at'
const MEETING_READ = 'id, student_id, title, date, status, ai, recap, counselor_id, updated_at'

interface TranscriptRow {
  id: string
  firm_id: string
  student_id: string
  meeting_id: string
  source: string
  status: string
  capture: string | null
  body: string | null
  segments: unknown
  condensed: string | null
  created_by: string | null
  draft_status: string | null
  drafted_at: string | null
}

interface MeetingRow {
  id: string
  student_id: string
  title: string
  date: string
  status: string
  ai: unknown
  recap: unknown
  counselor_id: string | null
  updated_at: string
}

function needOn(): void {
  if (!env.recording()) throw new HttpError(409, 'recording_off', 'Recording is off on this server.')
  if (!serviceConfigured()) throw new HttpError(503, 'not_configured', 'The server cannot draft from transcripts right now.')
}

/** Adds units to the transcript's ai_units. Never fails a run: an error is logged as a code. */
export async function addUnits(db: Db, transcriptId: string, units: number): Promise<void> {
  const { error } = await db.rpc('add_transcript_ai_units', { p_transcript: transcriptId, p_units: units })
  if (error) log.error('transcript ai units not recorded', { code: error.code ?? 'unknown' })
}

/** One unit of the allowance for this transcript, recorded on it when taken. */
async function takeFor(db: Db, firmId: string, who: AiWho, transcriptId: string): Promise<boolean> {
  if (!(await draftDeps.take(firmId, who))) return false
  await addUnits(db, transcriptId, 1)
  return true
}

const segmentsOf = (value: unknown): TranscriptSegment[] => (Array.isArray(value) ? value.flatMap((s) => (transcriptSegment.safeParse(s).success ? [s as TranscriptSegment] : [])) : [])

/** A short code for what went wrong, never model text. */
export function errorCode(error: unknown): string {
  if (error instanceof AiError) {
    if (error.code === 'max_tokens') return 'unreadable_answer'
    if (error.code === 'refusal') return 'refused'
    if (error.code === 'rate_limited') return 'model_busy'
    if (/did not match/i.test(error.message)) return 'unreadable_answer'
    if (/could not reach/i.test(error.message)) return 'timeout'
    return 'model_failed'
  }
  return 'server_error'
}

// ── The claim ───────────────────────────────────────────────────────────────

async function claim(db: Db, firmId: string, transcriptId: string | undefined, now: number): Promise<TranscriptRow | undefined> {
  let q = db.from('meeting_transcripts').select('id, draft_status, drafted_at').eq('firm_id', firmId).eq('status', 'ready').in('draft_status', ['queued', 'drafting'])
  if (transcriptId) q = q.eq('id', transcriptId)
  const { data, error } = await q.order('ready_at').limit(10)
  if (error) throw new Error(`reading drafting jobs failed: ${error.code ?? 'unknown'}`)
  const stale = new Date(now - STALE_CLAIM_MS).toISOString()
  const stamp = new Date(now).toISOString()
  for (const job of data ?? []) {
    let take = db.from('meeting_transcripts').update({ draft_status: 'drafting', drafted_at: stamp }).eq('id', job.id).eq('firm_id', firmId).eq('status', 'ready')
    if (job.draft_status === 'queued') take = take.eq('draft_status', 'queued')
    else if (job.drafted_at && job.drafted_at < stale) take = take.eq('draft_status', 'drafting').eq('drafted_at', job.drafted_at)
    else continue
    const taken = await take.select(TRANSCRIPT_READ)
    if (taken.error) throw new Error(`claiming a drafting job failed: ${taken.error.code ?? 'unknown'}`)
    if (taken.data?.length) return taken.data[0] as unknown as TranscriptRow
  }
  return undefined
}

/** The claimed row back to `status` (queued, failed, skipped_budget), only while this run still holds it. */
async function release(db: Db, row: TranscriptRow, claimedAt: string, status: 'queued' | 'failed' | 'skipped_budget', code?: string): Promise<void> {
  const { error } = await db
    .from('meeting_transcripts')
    .update({ draft_status: status, draft_error: status === 'failed' ? (code ?? 'server_error') : null, ...(status === 'queued' ? { drafted_at: null } : {}) })
    .eq('id', row.id)
    .eq('firm_id', row.firm_id)
    .eq('draft_status', 'drafting')
    .eq('drafted_at', claimedAt)
  if (error) log.error('drafting state not saved', { code: error.code ?? 'unknown' })
}

async function readMeeting(db: Db, firmId: string, meetingId: string): Promise<MeetingRow | undefined> {
  const { data, error } = await db.from('meetings').select(MEETING_READ).eq('firm_id', firmId).eq('id', meetingId).maybeSingle()
  if (error) throw new Error(`reading the meeting failed: ${error.code ?? 'unknown'}`)
  return (data ?? undefined) as MeetingRow | undefined
}

const asMeeting = (m: MeetingRow) => ({ ai: (m.ai ?? undefined) as MeetingAI | undefined, recap: (m.recap ?? undefined) as Recap | undefined })

type Saved = 'saved' | 'gone' | 'changed'

async function save(db: Db, transcriptId: string, meeting: MeetingRow, ai: MeetingAI | null, recap: Recap | undefined, agreements?: TranscriptAgreement[]): Promise<Saved> {
  const { error } = await db.rpc('save_transcript_drafts', {
    p_transcript: transcriptId,
    p_meeting_updated_at: meeting.updated_at,
    p_ai: ai as unknown as Json,
    p_recap: (recap ?? null) as unknown as Json,
    // Undefined (not asked, unpaid or failed): the agreements already stored stay.
    p_agreements: (agreements ?? null) as unknown as Json,
    p_complete_meeting: meeting.status === 'scheduled',
  })
  if (!error) return 'saved'
  if (error.code === 'PT409') return 'changed'
  if (error.code === '22023' || error.code === 'P0002') return 'gone'
  throw new Error(`saving the drafts failed: ${error.code ?? 'unknown'}`)
}

/**
 * "What was agreed": one unit of the allowance, then the meetingAgreements
 * call on the drafting source; kept only where the quote is in the transcript.
 * Undefined when the allowance is used up or the call failed (logged as a
 * code): the drafts go ahead without them.
 */
async function agreementsFor(db: Db, firmId: string, who: AiWho, row: TranscriptRow, meeting: MeetingRow, source: { text: string; condensed: boolean }): Promise<TranscriptAgreement[] | undefined> {
  if (!(await takeFor(db, firmId, who, row.id))) {
    log.info('agreements left for later', { outcome: 'budget' })
    return undefined
  }
  try {
    const { draft } = await draftDeps.agreements({ meeting: { title: meeting.title, date: meeting.date }, source: source.text, condensed: source.condensed })
    const kept = keepAgreements(draft.agreements, { body: row.body, segments: segmentsOf(row.segments) })
    log.info('agreements listed', { count: kept.agreements.length, dropped: kept.dropped })
    return kept.agreements
  } catch (error) {
    log.error('agreements not listed', { code: errorCode(error) })
    return undefined
  }
}

// ── One run ─────────────────────────────────────────────────────────────────

/**
 * Claims one job of the caller's firm and runs it. Answers where it stands;
 * `state: 'idle'` when there was nothing to do.
 */
export async function transcriptDraftRun(caller: DraftCaller, input: { transcriptId?: string }, started = draftDeps.now()): Promise<DraftAnswer> {
  needOn()
  const db = draftDeps.service()
  const deadline = started + RUN_BUDGET_MS
  if (!input.transcriptId) await queueMissed(db, caller.firmId, draftDeps.now())
  const row = await claim(db, caller.firmId, input.transcriptId, draftDeps.now())
  if (!row) return idle(db, caller.firmId, input.transcriptId)
  const claimedAt = row.drafted_at as string
  const answer = (state: DraftAnswer['state'], extra: Partial<DraftAnswer> = {}): DraftAnswer => ({ state, transcriptId: row.id, meetingId: row.meeting_id, ...extra })
  try {
    return await runJob(caller, db, row, deadline, answer, { put: (status, code) => release(db, row, claimedAt, status, code) })
  } catch (error) {
    const code = errorCode(error)
    log.error('transcript drafting failed', { code }, error instanceof AiError ? undefined : error)
    await release(db, row, claimedAt, 'failed', code)
    return answer('failed', { error: code })
  }
}

/** Nothing claimed: where the asked-for transcript stands, or idle. */
async function idle(db: Db, firmId: string, transcriptId: string | undefined): Promise<DraftAnswer> {
  if (!transcriptId) return { state: 'idle' }
  const { data } = await db.from('meeting_transcripts').select('id, meeting_id, draft_status, draft_error').eq('firm_id', firmId).eq('id', transcriptId).maybeSingle()
  if (!data) throw new HttpError(404, 'not_found', 'That transcript is not here.')
  const status = data.draft_status as DraftAnswer['state'] | null
  return { state: status ?? 'idle', transcriptId: data.id, meetingId: data.meeting_id, ...(data.draft_error ? { error: data.draft_error } : {}) }
}

/** Where the row goes when a run stops short of drafts: queued, failed or skipped_budget (a forced run puts it back as it was). */
type Put = (status: 'queued' | 'failed' | 'skipped_budget', code?: string) => Promise<void>

async function runJob(
  caller: DraftCaller,
  db: Db,
  row: TranscriptRow,
  deadline: number,
  answer: (state: DraftAnswer['state'], extra?: Partial<DraftAnswer>) => DraftAnswer,
  { put, force = false }: { put: Put; force?: boolean },
): Promise<DraftAnswer> {
  const today = await draftDeps.today(caller.firmId)
  let meeting = await readMeeting(db, caller.firmId, row.meeting_id)
  if (!meeting) {
    await put('failed', 'meeting_gone')
    return answer('failed', { error: 'meeting_gone' })
  }
  if (meeting.date > today) {
    await put('failed', 'future')
    return answer('failed', { error: 'future' })
  }

  // "Draft again from the transcript" (force): drafts from notes are read as if a run had written them, with no
  // fingerprints, so under the merge rule every one of them stays and only new drafts are added.
  const existingNow = (m: MeetingRow): Existing => {
    const found = existingOf(asMeeting(m))
    return force && found.kind === 'notes' ? notesAsKept(asMeeting(m)) : found
  }
  let existing = existingNow(meeting)
  const who: AiWho = meeting.counselor_id ?? row.created_by ?? 'server'
  const condensed = await condenseTranscript(
    { firmId: caller.firmId, body: row.body, segments: segmentsOf(row.segments), capture: row.capture as TranscriptCapture | null, condensed: row.condensed },
    { who, deadline, save: (text) => saveCondensed(db, caller.firmId, row.id, text), spent: (units) => addUnits(db, row.id, units) },
  )
  const sourceText = (text: string) => (text.length >= 20 ? text : `${text}\n(The transcript is very short.)`)

  // Drafts the counselor made from their notes are theirs: no draft call, only "what was agreed", and the transcript is marked done.
  if (existing.kind === 'notes') {
    if (condensed.state === 'stopped' && condensed.reason === 'time') {
      await put('queued')
      return answer('queued')
    }
    const agreements = condensed.state === 'ready' ? await agreementsFor(db, caller.firmId, who, row, meeting, { text: sourceText(condensed.text), condensed: condensed.condensed }) : undefined
    const saved = await save(db, row.id, meeting, null, undefined, agreements)
    log.info('transcript drafting left notes drafts alone', { outcome: saved })
    return saved === 'saved' ? answer('ready', { drafted: false }) : answer('idle')
  }

  if (condensed.state === 'stopped') {
    await put(condensed.reason === 'budget' ? 'skipped_budget' : 'queued')
    return answer(condensed.reason === 'budget' ? 'skipped_budget' : 'queued')
  }
  if (deadline - draftDeps.now() < DRAFT_MIN_LEFT_MS) {
    await put('queued')
    return answer('queued')
  }

  const record = await draftDeps.record(caller, row.student_id, today)
  if (!record) {
    await put('failed', 'student_gone')
    return answer('failed', { error: 'student_gone' })
  }
  const essays = await draftDeps.essays(caller, row.student_id)
  const familyMessages = !oldMeeting(meeting.date, today)
  const language = studentLanguage(record.student)
  const kept = keptFrom(existing)
  const profile = meeting.counselor_id ? await draftDeps.profile(db, caller.firmId, meeting.counselor_id, record.facts.parents.map((p) => p.language)) : ''

  // One unit before the call.
  if (!(await takeFor(db, caller.firmId, who, row.id))) {
    await put('skipped_budget')
    return answer('skipped_budget')
  }
  const source = sourceText(condensed.text)
  // The drafts and "what was agreed" at once: one route's time holds both calls. The agreements take their own unit.
  const [result, agreements] = await Promise.all([
    draftDeps.run({ facts: record.facts, meeting: { title: meeting.title, date: meeting.date }, source, condensed: condensed.condensed, familyMessages, studentLanguage: language, alreadyDrafted: keptTitles(kept) }, profile),
    agreementsFor(db, caller.firmId, who, row, meeting, { text: source, condensed: condensed.condensed }),
  ])

  const shaped = shapeTranscriptDrafts(
    result.draft,
    record.student,
    {
      today,
      // Random, not the clock: two runs in the same millisecond (or a retry) must never reuse a draft's id.
      newId: (prefix) => `${prefix}-${randomUUID()}`,
      openTaskTitles: record.facts.openTasks.map((t) => t.title),
      meetingDate: meeting.date,
      nextMeeting: record.facts.nextMeeting?.date,
      segments: segmentsOf(row.segments),
      studentLanguage: language,
      familyMessages,
      essays,
    },
    { kind: 'claude', model: result.model },
  )
  const auto = { transcriptId: row.id, at: new Date(draftDeps.now()).toISOString(), ...(shaped.familyLeftOut ? { familyLeftOut: shaped.familyLeftOut } : {}) }

  // Saved all at once; if the meeting changed meanwhile, merged again with what it holds now, once.
  for (let attempt = 0; attempt < 2; attempt++) {
    const drafts = mergeDrafts(attempt === 0 ? kept : keptFrom(existing), shaped.drafts, auto)
    const saved = await save(db, row.id, meeting, drafts.ai, drafts.recap, agreements)
    if (saved === 'saved') {
      log.info('transcript drafted', { count: drafts.ai.draftTasks.length, kind: shaped.familyLeftOut ?? 'all', step: condensed.condensed ? 'condensed' : 'direct' })
      await draftDeps.announce(caller, meeting.id).catch((error: unknown) => log.error('drafts ready line not written', {}, error))
      return answer('ready', { drafted: true })
    }
    if (saved === 'gone') return answer('idle')
    const again = await readMeeting(db, caller.firmId, row.meeting_id)
    if (!again) break
    meeting = again
    existing = existingNow(meeting)
    if (existing.kind === 'notes') {
      const left = await save(db, row.id, meeting, null, undefined, agreements)
      return left === 'saved' ? answer('ready', { drafted: false }) : answer('idle')
    }
  }
  await put('failed', 'meeting_changed')
  return answer('failed', { error: 'meeting_changed' })
}

// ── Try again ───────────────────────────────────────────────────────────────

/**
 * A failed or skipped transcript back in the queue. The page then runs it.
 *
 * With `force` ("Draft again from the transcript", on a meeting drafted from
 * the counselor's notes): the row is claimed and run here, in this request,
 * with the notes drafts read as kept under the merge rule (notesAsKept), so
 * the run adds the transcript's drafts beside them. Every other rule of a run
 * holds. A forced run that stops short (time, allowance, a failure) puts the
 * row back as it was, so a later ordinary run never drafts over the notes;
 * the answer says why, and the page may press again.
 */
export async function transcriptDraftRetry(caller: DraftCaller, input: { transcriptId: string; force?: boolean }, started = draftDeps.now()): Promise<DraftAnswer> {
  needOn()
  const db = draftDeps.service()
  const { data, error } = await db.from('meeting_transcripts').select('id, meeting_id, status, draft_status, drafted_at, draft_error').eq('firm_id', caller.firmId).eq('id', input.transcriptId).maybeSingle()
  if (error) throw new Error(`reading the transcript failed: ${error.code ?? 'unknown'}`)
  if (!data || data.status !== 'ready') throw new HttpError(404, 'not_found', 'That transcript is not here.')
  if (input.force) return forcedRun(caller, db, data, started)
  if (data.draft_status === null || data.draft_status === 'failed' || data.draft_status === 'skipped_budget') {
    const moved = await db
      .from('meeting_transcripts')
      .update({ draft_status: 'queued', draft_error: null })
      .eq('id', data.id)
      .eq('firm_id', caller.firmId)
      .eq('status', 'ready')
      .in('draft_status', ['failed', 'skipped_budget'])
      .select('id')
    if (moved.error) throw new Error(`queueing the transcript failed: ${moved.error.code ?? 'unknown'}`)
    // Never queued (ready before automatic drafting): queued now, once.
    if (!moved.data?.length && data.draft_status === null) {
      const fresh = await db.from('meeting_transcripts').update({ draft_status: 'queued' }).eq('id', data.id).eq('firm_id', caller.firmId).eq('status', 'ready').is('draft_status', null).select('id')
      if (fresh.error) throw new Error(`queueing the transcript failed: ${fresh.error.code ?? 'unknown'}`)
    }
    return { state: 'queued', transcriptId: data.id, meetingId: data.meeting_id }
  }
  return { state: data.draft_status as DraftAnswer['state'], transcriptId: data.id, meetingId: data.meeting_id }
}

/** "Draft again from the transcript": claims the row from where it stands (not while a run holds it) and runs it with force. */
async function forcedRun(
  caller: DraftCaller,
  db: Db,
  was: { id: string; meeting_id: string; draft_status: string | null; drafted_at: string | null; draft_error: string | null },
  started: number,
): Promise<DraftAnswer> {
  if (was.draft_status === 'queued' || was.draft_status === 'drafting') throw new HttpError(409, 'drafting', 'Drafting from this transcript is already under way.')
  const stamp = new Date(draftDeps.now()).toISOString()
  let take = db.from('meeting_transcripts').update({ draft_status: 'drafting', drafted_at: stamp, draft_error: null }).eq('id', was.id).eq('firm_id', caller.firmId).eq('status', 'ready')
  take = was.draft_status === null ? take.is('draft_status', null) : take.eq('draft_status', was.draft_status)
  take = was.drafted_at === null ? take.is('drafted_at', null) : take.eq('drafted_at', was.drafted_at)
  const taken = await take.select(TRANSCRIPT_READ)
  if (taken.error) throw new Error(`claiming the transcript failed: ${taken.error.code ?? 'unknown'}`)
  const row = taken.data?.[0] as unknown as TranscriptRow | undefined
  if (!row) throw new HttpError(409, 'conflict', 'This transcript changed just now. Try again.')
  // Back as it was before the press, only while this run still holds it.
  const putBack = async (): Promise<void> => {
    const { error } = await db
      .from('meeting_transcripts')
      .update({ draft_status: was.draft_status, drafted_at: was.drafted_at, draft_error: was.draft_error })
      .eq('id', row.id)
      .eq('firm_id', caller.firmId)
      .eq('draft_status', 'drafting')
      .eq('drafted_at', stamp)
    if (error) log.error('drafting state not saved', { code: error.code ?? 'unknown' })
  }
  const answer = (state: DraftAnswer['state'], extra: Partial<DraftAnswer> = {}): DraftAnswer => ({ state, transcriptId: row.id, meetingId: row.meeting_id, ...extra })
  try {
    return await runJob(caller, db, row, started + RUN_BUDGET_MS, answer, { put: putBack, force: true })
  } catch (error) {
    const code = errorCode(error)
    log.error('transcript drafting failed', { code, kind: 'force' }, error instanceof AiError ? undefined : error)
    await putBack()
    return answer('failed', { error: code })
  }
}

// ── Draft messages too ──────────────────────────────────────────────────────

/** The recap and parent updates a run left out, drafted now and added where the meeting has none. */
export async function transcriptDraftFamily(caller: DraftCaller, input: { meetingId: string }, started = draftDeps.now()): Promise<DraftAnswer> {
  needOn()
  const db = draftDeps.service()
  const meeting = await readMeeting(db, caller.firmId, input.meetingId)
  if (!meeting) throw new HttpError(404, 'not_found', 'That meeting is not here.')
  const existing: Existing = existingOf(asMeeting(meeting))
  if (existing.kind !== 'auto') throw new HttpError(409, 'not_drafted', 'This meeting has no drafts from its transcript.')
  const { data: row, error } = await db.from('meeting_transcripts').select(TRANSCRIPT_READ).eq('firm_id', caller.firmId).eq('id', existing.ai.auto.transcriptId).eq('status', 'ready').maybeSingle()
  if (error) throw new Error(`reading the transcript failed: ${error.code ?? 'unknown'}`)
  if (!row) throw new HttpError(409, 'transcript_gone', 'The transcript these drafts came from is no longer here.')
  const t = row as unknown as TranscriptRow
  const answer = (state: DraftAnswer['state'], extra: Partial<DraftAnswer> = {}): DraftAnswer => ({ state, transcriptId: t.id, meetingId: meeting.id, ...extra })
  const today = await draftDeps.today(caller.firmId)
  const who: AiWho = meeting.counselor_id ?? t.created_by ?? 'server'
  const condensed = await condenseTranscript(
    { firmId: caller.firmId, body: t.body, segments: segmentsOf(t.segments), capture: t.capture as TranscriptCapture | null, condensed: t.condensed },
    { who, deadline: started + RUN_BUDGET_MS, save: (text) => saveCondensed(db, caller.firmId, t.id, text), spent: (units) => addUnits(db, t.id, units) },
  )
  if (condensed.state === 'stopped') return answer(condensed.reason === 'budget' ? 'skipped_budget' : 'queued')
  const record = await draftDeps.record(caller, t.student_id, today)
  if (!record) throw new HttpError(404, 'not_found', 'That student is not here.')
  const essays = await draftDeps.essays(caller, t.student_id)
  const language = studentLanguage(record.student)
  const profile = meeting.counselor_id ? await draftDeps.profile(db, caller.firmId, meeting.counselor_id, record.facts.parents.map((p) => p.language)) : ''
  if (!(await takeFor(db, caller.firmId, who, t.id))) return answer('skipped_budget')
  const result = await draftDeps.run({ facts: record.facts, meeting: { title: meeting.title, date: meeting.date }, source: condensed.text, condensed: condensed.condensed, familyMessages: true, studentLanguage: language, alreadyDrafted: keptTitles(keptFrom(existing)) }, profile)
  const shaped = shapeTranscriptDrafts(
    result.draft,
    record.student,
    { today, newId: (prefix) => `${prefix}-${randomUUID()}`, openTaskTitles: [], meetingDate: meeting.date, nextMeeting: record.facts.nextMeeting?.date, segments: segmentsOf(t.segments), studentLanguage: language, familyMessages: true, essays },
    { kind: 'claude', model: result.model },
  )
  const auto = { transcriptId: t.id, at: new Date(draftDeps.now()).toISOString(), ...(shaped.familyLeftOut ? { familyLeftOut: shaped.familyLeftOut } : {}) }
  const drafts = addFamilyMessages(existing.ai, existing.recap, shaped.drafts, auto)
  const saved = await save(db, t.id, meeting, drafts.ai, drafts.recap)
  if (saved === 'changed') throw new HttpError(409, 'conflict', 'Someone changed this meeting just now. Try again.')
  if (saved === 'gone') throw new HttpError(409, 'transcript_gone', 'The transcript these drafts came from is no longer here.')
  log.info('transcript family messages drafted', { count: drafts.ai.parentUpdates.length, kind: shaped.familyLeftOut ?? 'all' })
  return answer('ready', { drafted: true })
}

