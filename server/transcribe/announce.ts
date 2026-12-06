// "Transcript ready for Kevin's meeting": the Activity line written when a
// transcript becomes ready (job.ts after the last part, upload.ts for a
// transcript file). The line holds the student's first name only, never a word
// of the transcript, the source's name or a link. Pasted notes get no line:
// their meeting was just logged, which has its own.
//
// Service role, after the caller's firm was checked. A line that cannot be
// written is logged without detail and never fails the transcript.

import type { SupabaseClient } from '@supabase/supabase-js'
import { readyLine } from '../../shared/transcriptView.js'
import type { Database } from '../../src/lib/database.types.js'
import { log } from '../log.js'

type Db = SupabaseClient<Database>

export async function announceReady(db: Db, row: { firm_id: string; student_id: string; source: string }): Promise<void> {
  if (row.source === 'paste') return
  try {
    const student = await db.from('students').select('first_name').eq('firm_id', row.firm_id).eq('id', row.student_id).maybeSingle()
    const { error } = await db.from('activity').insert({ firm_id: row.firm_id, student_id: row.student_id, actor: 'system', text: readyLine(student.data?.first_name ?? undefined) })
    if (error) log.error('transcript activity not written', { kind: row.source }, error)
  } catch (error) {
    log.error('transcript activity not written', { kind: row.source }, error)
  }
}
