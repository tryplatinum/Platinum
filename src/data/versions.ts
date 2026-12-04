// What this page last saw of the rows two people may be editing at once, so a
// save can say "I am changing the version I read". The database refuses the
// save when the row has changed since (save_changes, migration 20261215000010),
// and the page then shows the other person's version instead of erasing it.
//
// Kept in memory only: it is filled from each load and from each save's answer.

import type { ID } from '../types'

/** The records where a later save must not silently erase an earlier one. */
export const GUARDED = ['students', 'parents', 'tasks', 'meetings', 'templates', 'documents'] as const
export type Guarded = (typeof GUARDED)[number]

const seen = new Map<string, string>()
const key = (table: string, id: ID) => `${table}:${id}`

/** Forgets everything: a new load is about to say what is there now. */
export function forgetVersions(): void {
  seen.clear()
}

/** Remembers the updated_at of rows just read. Rows without one are passed over. */
export function sawRows(table: Guarded, rows: readonly { id?: unknown; updated_at?: unknown; kind?: unknown }[]): void {
  for (const row of rows) {
    if (typeof row.id !== 'string' || typeof row.updated_at !== 'string') continue
    // A stored file's row is changed by the server as it sorts and as it is opened; only an essay is edited by people.
    if (table === 'documents' && row.kind !== 'essay') continue
    seen.set(key(table, row.id), row.updated_at)
  }
}

/** Remembers what a save answered: table, then id, then its new updated_at. */
export function sawSaved(versions: unknown): void {
  if (!versions || typeof versions !== 'object') return
  for (const [table, rows] of Object.entries(versions as Record<string, unknown>)) {
    if (!(GUARDED as readonly string[]).includes(table) || !rows || typeof rows !== 'object') continue
    for (const [id, at] of Object.entries(rows as Record<string, unknown>)) if (typeof at === 'string') seen.set(key(table, id), at)
  }
}

/**
 * For the rows a save changes, the version this page read: what the database
 * checks has not moved. A row this page has not read (a new one) is not named.
 */
export function expectedFor(upsert: Partial<Record<string, object[]>>): Partial<Record<Guarded, Record<ID, string>>> | undefined {
  const out: Partial<Record<Guarded, Record<ID, string>>> = {}
  let any = false
  for (const table of GUARDED) {
    for (const row of (upsert[table] ?? []) as { id?: unknown; kind?: unknown }[]) {
      if (typeof row.id !== 'string') continue
      if (table === 'documents' && row.kind !== undefined && row.kind !== 'essay') continue
      const at = seen.get(key(table, row.id))
      if (!at) continue
      ;(out[table] ??= {})[row.id] = at
      any = true
    }
  }
  return any ? out : undefined
}
