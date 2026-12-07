// Meeting transcripts, read as the signed-in member (row level security: the
// firm's own only). Nothing here writes a transcript but "Delete transcript",
// which asks the server (owner or maker). Recording consent is saved here,
// through the database's own function. Audio is never read here.
//
// `useTranscripts` holds, for each meeting, the one transcript its card shows
// (shared/transcriptView.ts), without its text: the text is read only when the
// transcript is opened or drafted from. It is read on app load, on focus, and
// every 15 seconds while one is under way. Transcripts put aside in the Inbox
// are remembered on this device, per firm and person. Since part 2 the list
// also says where each transcript's automatic drafting stands (draft_status),
// and the poll asks the server to run a job that waits (services/transcriptDrafts.ts).
// Since phase 5 each summary also carries "what was agreed" (agreements),
// for the meeting screens and the next meeting's brief: never the text itself.
// The meeting promises (services/meetingPromises.ts) are read with them.

import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { onDeviceCleared, scopedKey } from '../lib/deviceData'
import { useStore } from '../store/store'
import { AGREEMENT_COLUMNS, DRAFT_COLUMNS, TRANSCRIPT_COLUMNS, agreementsFromRows, meetingTranscriptRow, meetingTranscriptFrom, transcriptsFromRows, type MeetingAgreements, type MeetingTranscript, type RecordingConsent, type RecordingConsentMethod, type RecordingConsentParty } from '../../shared/transcripts'
import { byMeeting, draftWaiting, type TranscriptSummary } from '../../shared/transcriptView'
import { callDocuments } from './files'
import { runDrafting } from './transcriptDrafts'
import { refreshPromises, watchPromises } from './meetingPromises'

/** The most transcripts one download holds. */
const EXPORT_ROWS = 5_000

const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

/**
 * The firm's transcripts (or one student's) for "Download my data": text and
 * segments, never audio. An empty list before the table exists; undefined when
 * they could not be read.
 */
export async function transcriptsForExport(firmId: string, studentId?: string): Promise<MeetingTranscript[] | undefined> {
  try {
    let query = supabase.from('meeting_transcripts').select(TRANSCRIPT_COLUMNS).eq('firm_id', firmId)
    if (studentId) query = query.eq('student_id', studentId)
    const { data, error, status } = await query.order('created_at', { ascending: true }).limit(EXPORT_ROWS)
    if (error) return tableMissing(error, status) ? [] : undefined
    return transcriptsFromRows(data ?? [])
  } catch {
    return undefined
  }
}

/**
 * "What was agreed" in the firm's meetings (or one student's), for "Download
 * my data": the lists only, never the transcript's text. An empty list before
 * the table or its column exists; undefined when they could not be read.
 */
export async function agreementsForExport(firmId: string, studentId?: string): Promise<MeetingAgreements[] | undefined> {
  try {
    let query = supabase.from('meeting_transcripts').select(AGREEMENT_COLUMNS).eq('firm_id', firmId).not('agreements', 'is', null)
    if (studentId) query = query.eq('student_id', studentId)
    const { data, error, status } = await query.order('created_at', { ascending: true }).limit(EXPORT_ROWS)
    if (error) return tableMissing(error, status) || (error as { code?: string }).code === '42703' ? [] : undefined
    return agreementsFromRows(data ?? [])
  } catch {
    return undefined
  }
}

/**
 * Of these meetings, the ones with a transcript recording, transcribing or
 * ready: the recorder does not arm for them. An empty set before the table
 * exists or when it cannot be read (the server refuses a second recording anyway).
 */
export async function meetingsWithTranscript(firmId: string, meetingIds: readonly string[]): Promise<Set<string>> {
  if (meetingIds.length === 0) return new Set()
  try {
    const { data, error } = await supabase.from('meeting_transcripts').select('meeting_id').eq('firm_id', firmId).in('meeting_id', [...meetingIds]).in('status', ['recording', 'uploading', 'transcribing', 'ready'])
    if (error) return new Set()
    return new Set((data ?? []).map((r) => r.meeting_id))
  } catch {
    return new Set()
  }
}

/**
 * Records, changes or removes a family's consent to recording, as the
 * signed-in member (set_recording_consent: the database records who). `method`
 * undefined removes the consent. Answers the saved consent, or throws with a
 * sentence fit to show.
 */
export async function saveRecordingConsent(studentId: string, input: { method?: RecordingConsentMethod; at?: string; party?: RecordingConsentParty; parentId?: string; optOut: boolean }): Promise<RecordingConsent | undefined> {
  const agreed = Boolean(input.method)
  const { data, error } = await supabase.rpc('set_recording_consent', {
    p_student: studentId,
    p_method: input.method ?? null,
    p_at: agreed ? (input.at ?? null) : null,
    p_opt_out: input.optOut,
    p_party: agreed ? (input.party ?? null) : null,
    p_parent: agreed && input.party !== 'student_adult' ? (input.parentId ?? null) : null,
  })
  if (error) throw new Error(/not in your firm|future|written, verbal|who agreed|parent of this student/i.test(error.message) ? error.message : 'Recording consent was not saved. Check your connection and try again.')
  const row = (data ?? {}) as { recording_consent_at?: string | null; recording_consent_by?: string | null; recording_consent_method?: string | null; recording_consent_party?: string | null; recording_consent_parent_id?: string | null; recording_opt_out?: boolean }
  if (!row.recording_consent_at && !row.recording_opt_out) return undefined
  return { at: row.recording_consent_at ?? undefined, by: row.recording_consent_by ?? undefined, method: (row.recording_consent_method ?? undefined) as RecordingConsentMethod | undefined, party: (row.recording_consent_party ?? undefined) as RecordingConsentParty | undefined, parentId: row.recording_consent_parent_id ?? undefined, optOut: Boolean(row.recording_opt_out) }
}

// ── What each meeting's card shows ──────────────────────────────────────────

/** The columns of the list: everything but the text and the segments, and where drafting stands. */
const SUMMARY_COLUMNS = `${TRANSCRIPT_COLUMNS.replace(', body, segments', '')}, ${DRAFT_COLUMNS}`
/** The same before migration 22 is pushed (no drafting columns yet). */
const SUMMARY_COLUMNS_BEFORE_DRAFTS = TRANSCRIPT_COLUMNS.replace(', body, segments', '')
let draftColumns = true
/** Rows one read takes: the newest. */
const LIST_ROWS = 500
const LIVE_POLL_MS = 15_000

interface TranscriptsState {
  /** False until the first read answered (or failed). */
  loaded: boolean
  /** The read failed: the cards say nothing rather than something wrong. */
  failed: boolean
  byMeeting: Record<string, TranscriptSummary>
  /** Put aside in the Inbox on this device. */
  dismissed: ReadonlySet<string>
}

export const useTranscripts = create<TranscriptsState>(() => ({ loaded: false, failed: false, byMeeting: {}, dismissed: new Set() }))

// Signing out (or another person on this browser): nothing of the last one stays in memory.
onDeviceCleared(() => useTranscripts.setState({ loaded: false, failed: false, byMeeting: {}, dismissed: new Set() }))

const summaryFrom = (rows: readonly unknown[]): TranscriptSummary[] =>
  rows.flatMap((row) => {
    const parsed = meetingTranscriptRow.safeParse({ ...(row as object), body: null, segments: null })
    if (!parsed.success) return []
    const { body: _body, segments: _segments, ...summary } = meetingTranscriptFrom(parsed.data)
    return [summary]
  })

let reading: Promise<void> | undefined

/** Reads the firm's transcripts again. Quiet: a failure keeps what was there and marks it. */
export function refreshTranscripts(): Promise<void> {
  const account = useStore.getState().account
  if (account.status !== 'ready') return Promise.resolve()
  const firmId = account.firmId
  reading ??= (async () => {
    try {
      const read = (columns: string) => supabase.from('meeting_transcripts').select(columns).eq('firm_id', firmId).not('status', 'in', '(cancelled,replaced)').order('created_at', { ascending: false }).limit(LIST_ROWS)
      let { data, error, status } = await read(draftColumns ? SUMMARY_COLUMNS : SUMMARY_COLUMNS_BEFORE_DRAFTS)
      if (error && draftColumns && (error as { code?: string }).code === '42703') {
        draftColumns = false
        ;({ data, error, status } = await read(SUMMARY_COLUMNS_BEFORE_DRAFTS))
      }
      if (error) {
        useTranscripts.setState(tableMissing(error, status) ? { loaded: true, failed: false, byMeeting: {} } : { loaded: true, failed: true })
        return
      }
      const before = useTranscripts.getState().byMeeting
      const shown = byMeeting(summaryFrom((data ?? []) as unknown[]))
      useTranscripts.setState({ loaded: true, failed: false, byMeeting: shown })
      showServerDrafts(before, shown)
    } catch {
      useTranscripts.setState({ loaded: true, failed: true })
    }
  })().finally(() => {
    reading = undefined
  })
  return reading
}

/** Reloads per transcript, so a meeting that never shows its drafts is not read again and again. */
const reloads = new Map<string, number>()

/**
 * A transcript's drafting just finished, or this page does not yet hold the
 * drafts the server wrote: the firm's data is read again (quietly) so the
 * meeting's review and the Inbox show them.
 */
function showServerDrafts(before: Record<string, TranscriptSummary>, shown: Record<string, TranscriptSummary>): void {
  const meetings = useStore.getState().data.meetings
  const stale = Object.values(shown).filter((t) => {
    if (t.status !== 'ready' || t.draftStatus !== 'ready') return false
    const meeting = meetings.find((m) => m.id === t.meetingId)
    const justNow = before[t.meetingId]?.id === t.id && before[t.meetingId]?.draftStatus !== 'ready'
    const missing = meeting && (!meeting.ai || (meeting.ai.auto && meeting.ai.auto.transcriptId !== t.id))
    return justNow || missing
  })
  const due = stale.filter((t) => (reloads.get(t.id) ?? 0) < 3)
  if (due.length === 0) return
  for (const t of due) reloads.set(t.id, (reloads.get(t.id) ?? 0) + 1)
  // The drafting run also made the meeting's promises (save_transcript_drafts): read them with the drafts.
  void useStore.getState().reload(true).then(() => refreshPromises())
}

/** One meeting's shown transcript (undefined when none). */
export const useMeetingTranscript = (meetingId: string | undefined): TranscriptSummary | undefined => useTranscripts((s) => (meetingId ? s.byMeeting[meetingId] : undefined))

const dismissedKey = () => scopedKey('platinum.transcripts.dismissed.')

function readDismissed(): Set<string> {
  const key = dismissedKey()
  if (!key) return new Set()
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** "Not now" on a transcript in the Inbox: it leaves the Inbox on this device. Its meeting still shows it. */
export function dismissTranscript(id: string): void {
  const next = [...useTranscripts.getState().dismissed, id].slice(-200)
  try {
    const key = dismissedKey()
    if (key) localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // Storage is full or off: this tab still remembers.
  }
  useTranscripts.setState({ dismissed: new Set(next) })
}

/** Reads on load, on focus, and every 15 seconds while a transcript is under way. Returns the stop. For Layout. */
export function watchTranscripts(): () => void {
  useTranscripts.setState({ dismissed: readDismissed() })
  // Meeting promises are read with the transcripts: on load and on focus (services/meetingPromises.ts).
  const stopPromises = watchPromises()
  void refreshPromises()
  const look = () => {
    if (document.visibilityState === 'visible') void refreshTranscripts()
  }
  const lookAtPromises = () => {
    if (document.visibilityState === 'visible') void refreshPromises()
  }
  // Drafting that waits for someone to drive it (queued, or left by a tab that closed): run here.
  const drive = () => {
    if (document.visibilityState !== 'visible') return
    if (Object.values(useTranscripts.getState().byMeeting).some((t) => draftWaiting(t))) void runDrafting()
  }
  void refreshTranscripts().then(drive)
  const timer = setInterval(() => {
    const shown = Object.values(useTranscripts.getState().byMeeting)
    const live = shown.some((t) => t.status === 'recording' || t.status === 'uploading' || t.status === 'transcribing' || t.draftStatus === 'queued' || t.draftStatus === 'drafting')
    if (live) look()
    drive()
  }, LIVE_POLL_MS)
  addEventListener('focus', look)
  addEventListener('focus', lookAtPromises)
  return () => {
    clearInterval(timer)
    removeEventListener('focus', look)
    removeEventListener('focus', lookAtPromises)
    stopPromises()
  }
}

// ── One transcript, opened ──────────────────────────────────────────────────

/** The whole transcript, text and segments. Throws a sentence fit to show. */
export async function readTranscript(id: string): Promise<MeetingTranscript> {
  const account = useStore.getState().account
  if (account.status !== 'ready') throw new Error('Sign in again to read this transcript.')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('You are offline. The transcript opens once the connection is back.')
  const { data, error } = await supabase.from('meeting_transcripts').select(TRANSCRIPT_COLUMNS).eq('firm_id', account.firmId).eq('id', id).maybeSingle()
  if (error) throw new Error('The transcript could not be read. Check your connection and try again.')
  const [t] = transcriptsFromRows(data ? [data] : [])
  if (!t) throw new Error('This transcript is no longer here.')
  return t
}

/** A meeting's ready transcript, whole, or undefined when it has none. */
export async function readyTranscriptOf(meetingId: string): Promise<MeetingTranscript | undefined> {
  if (!useTranscripts.getState().loaded) await refreshTranscripts()
  const shown = useTranscripts.getState().byMeeting[meetingId]
  return shown?.status === 'ready' ? readTranscript(shown.id) : undefined
}

/** Deletes a transcript (the firm's owner or the person who made it; the server checks). Throws a sentence fit to show. */
export async function deleteTranscript(id: string): Promise<void> {
  await callDocuments('transcript_delete', { transcriptId: id })
  const { byMeeting: shown } = useTranscripts.getState()
  useTranscripts.setState({ byMeeting: Object.fromEntries(Object.entries(shown).filter(([, t]) => t.id !== id)) })
  void refreshTranscripts()
  // Its untouched promises went with it; the ones a counselor handled stay, with no transcript.
  void refreshPromises()
}
