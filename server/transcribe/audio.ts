// Audio in the private `recordings` bucket, and taking it away again.
//
// Path: firm/meeting/transcript/chunk-PPP-NNN, PPP the part (10 minutes at
// most) and NNN the slice within it (about 60 seconds). Only the server
// (service role) reads, lists and removes here; a member never does.
//
// Audio is kept only while it is needed:
//   * removed as soon as its transcript is saved (job.ts), or the work is
//     cancelled, or consent is missing;
//   * kept 24 hours after a final failure, for a retry, then removed;
//   * removed when its transcript row goes another way (its meeting, student or
//     firm deleted): the database notes the row's prefix in
//     recordings_to_remove, and the sweep removes those objects and forgets
//     the note;
//   * removed whole, the firm's folder, when the firm is deleted.
//
// The contract with the code that makes rows (phase 4 and 5): a row that may
// hold audio has `parts` set (an empty list until the first part is known). The
// server sets `parts` to null once the row's audio is gone, so the sweep never
// looks at it again. There is no cron: sweepRecordings runs on every
// dispatcher run, which the app makes on load.
//
// Nothing here logs a path: it holds ids only, but they say which meeting.

import type { SupabaseClient } from '@supabase/supabase-js'
import { RECORDINGS_BUCKET } from '../../shared/transcripts.js'
import type { Database } from '../../src/lib/database.types.js'
import { log } from '../log.js'

type Db = SupabaseClient<Database>

/** How long audio is kept after a final failure, for a retry. */
export const FAILED_AUDIO_KEEP_MS = 24 * 60 * 60 * 1000
/** Rows and notes one sweep looks at, at most. */
export const SWEEP_ROWS = 50
/** Objects one prefix may hold before listing stops (100 parts of 30 slices is 3,000). */
const LIST_MAX = 5_000

const MISSING_TABLE = ['PGRST205', '42P01']

const pad = (n: number) => String(n).padStart(3, '0')

/** The folder one transcript's audio is in, with its closing slash. */
export const transcriptPrefix = (row: { firm_id: string; meeting_id: string; id: string }) => `${row.firm_id}/${row.meeting_id}/${row.id}/`

/** One slice's path. */
export function chunkPath(row: { firm_id: string; meeting_id: string; id: string }, part: number, slice: number): string {
  if (!Number.isInteger(part) || part < 0 || part > 999 || !Number.isInteger(slice) || slice < 0 || slice > 999) throw new Error('chunk number out of range')
  return `${transcriptPrefix(row)}chunk-${pad(part)}-${pad(slice)}`
}

const bucket = (db: Db) => db.storage.from(RECORDINGS_BUCKET)

/** Every object under a folder, read through storage's own listing (folders come back without an id). */
export async function listUnder(db: Db, prefix: string): Promise<string[]> {
  const out: string[] = []
  const folders = [prefix.replace(/\/+$/, '')]
  while (folders.length && out.length < LIST_MAX) {
    const folder = folders.shift()!
    for (let offset = 0; out.length < LIST_MAX; offset += 1000) {
      const { data, error } = await bucket(db).list(folder, { limit: 1000, offset })
      if (error) throw new Error(`listing recordings failed: ${error.message}`)
      for (const item of data) {
        const path = `${folder}/${item.name}`
        if (item.id === null) folders.push(path)
        else out.push(path)
      }
      if (data.length < 1000) break
    }
  }
  return out
}

/** Removes every object under a folder. Returns how many there were. */
export async function removePrefix(db: Db, prefix: string): Promise<number> {
  const paths = await listUnder(db, prefix)
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await bucket(db).remove(paths.slice(i, i + 100))
    if (error) throw new Error(`removing recordings failed: ${error.message}`)
  }
  return paths.length
}

/** One transcript's audio removed, and the row marked as holding none. */
export async function removeTranscriptAudio(db: Db, row: { firm_id: string; meeting_id: string; id: string }): Promise<number> {
  const removed = await removePrefix(db, transcriptPrefix(row))
  const { error } = await db.from('meeting_transcripts').update({ parts: null }).eq('id', row.id).eq('firm_id', row.firm_id)
  if (error) throw new Error(`marking audio removed failed: ${error.message}`)
  return removed
}

/** The whole firm's recordings folder. For deleting the firm. */
export const removeFirmRecordings = (db: Db, firmId: string) => removePrefix(db, `${firmId}/`)

/**
 * Removes audio whose transcript row is gone (noted by the database in
 * recordings_to_remove) and forgets the notes. A note is acted on only when its
 * prefix is this firm's and no transcript row with that id is left. With the
 * table missing (its migration not yet pushed) it does nothing.
 */
export async function removeRecordingsLeftBehind(db: Db, firmId: string): Promise<number> {
  const notes = await db.from('recordings_to_remove').select('id, prefix').eq('firm_id', firmId).order('id').limit(SWEEP_ROWS)
  if (notes.error) {
    if (MISSING_TABLE.includes(notes.error.code ?? '')) return 0
    throw new Error(`reading recordings left behind failed: ${notes.error.message}`)
  }
  if (notes.data.length === 0) return 0
  const own = notes.data.filter((n) => /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/$/i.test(n.prefix) && n.prefix.startsWith(`${firmId}/`))
  const ids = own.map((n) => n.prefix.split('/')[2])
  const held = ids.length ? await db.from('meeting_transcripts').select('id').eq('firm_id', firmId).in('id', ids) : { data: [], error: null }
  if (held.error) throw new Error(`reading recordings left behind failed: ${held.error.message}`)
  const kept = new Set((held.data ?? []).map((r) => r.id))
  let removed = 0
  for (const note of own) if (!kept.has(note.prefix.split('/')[2])) removed += await removePrefix(db, note.prefix)
  const forget = await db.from('recordings_to_remove').delete().eq('firm_id', firmId).in('id', notes.data.map((n) => n.id))
  if (forget.error) throw new Error(`forgetting recordings left behind failed: ${forget.error.message}`)
  return removed
}

/**
 * The sweep: audio of rows that no longer need it (ready, replaced, cancelled,
 * or failed more than 24 hours ago) and audio whose row is gone. Runs on the
 * dispatcher's run. Never throws for a missing table; one row's failure does
 * not stop the rest. Returns how many objects went.
 */
export async function sweepRecordings(db: Db, firmId: string, now: Date = new Date()): Promise<number> {
  let removed = await removeRecordingsLeftBehind(db, firmId)
  const rows = await db
    .from('meeting_transcripts')
    .select('id, firm_id, meeting_id, status, failed_at')
    .eq('firm_id', firmId)
    .in('status', ['ready', 'replaced', 'cancelled', 'failed'])
    .not('parts', 'is', null)
    .limit(SWEEP_ROWS)
  if (rows.error) {
    if (MISSING_TABLE.includes(rows.error.code ?? '')) return removed
    throw new Error(`reading transcripts to sweep failed: ${rows.error.message}`)
  }
  const cutoff = now.getTime() - FAILED_AUDIO_KEEP_MS
  for (const row of rows.data) {
    if (row.status === 'failed' && (!row.failed_at || Date.parse(row.failed_at) > cutoff)) continue
    try {
      removed += await removeTranscriptAudio(db, row)
    } catch (error) {
      log.error('recordings not removed', { kind: row.status }, error)
    }
  }
  return removed
}
