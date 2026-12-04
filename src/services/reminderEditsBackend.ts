// Reworded reminders in the firm's `reminder_edits` table, so every device of
// the firm reads the same words (lib/reminderEdits.ts holds them in memory).
// Without the table (its migration not pushed) the load answers 'missing' and
// the edits stay on the device, as before. Nothing here throws.

import { supabase } from '../lib/supabase'
import { readEdit, ruleTextHash, type ReminderEdit, type ReminderEditsBackend } from '../lib/reminderEdits'

/** PostgREST and Postgres for "there is no such table". */
const tableMissing = (error: unknown, status?: number): boolean => {
  const e = (error ?? {}) as { code?: string; message?: string }
  return e.code === 'PGRST205' || e.code === '42P01' || status === 404 || /schema cache|does not exist/i.test(e.message ?? '')
}

export const databaseReminderEdits: ReminderEditsBackend = {
  async load(firmId) {
    try {
      const { data, error, status } = await supabase.from('reminder_edits').select('reminder_key, body, edited_at').eq('firm_id', firmId).limit(1000)
      if (error) return tableMissing(error, status) ? 'missing' : 'failed'
      const out: Record<string, ReminderEdit> = {}
      const now = Date.now()
      for (const row of data ?? []) {
        const body = (row.body ?? {}) as Record<string, unknown>
        const edit = readEdit({ ...body, at: row.edited_at }, now)
        if (edit) out[row.reminder_key] = edit
      }
      return out
    } catch {
      return 'failed'
    }
  },
  async save(firmId, key, edit) {
    try {
      if (!edit) {
        const { error } = await supabase.from('reminder_edits').delete().eq('firm_id', firmId).eq('reminder_key', key)
        return !error
      }
      const row = {
        firm_id: firmId,
        reminder_key: key,
        body: { base: edit.base, body: edit.body, ...(edit.bodyEn !== undefined ? { bodyEn: edit.bodyEn } : {}) },
        rule_text_hash: ruleTextHash(edit.base),
      }
      const { error } = await supabase.from('reminder_edits').upsert(row, { onConflict: 'firm_id,reminder_key' })
      return !error
    } catch {
      return false
    }
  },
}
