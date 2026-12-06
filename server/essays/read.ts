// Reading essays on the server, always with the counselor's own client, so
// row level security decides what comes back (an owner-only folder's essay is
// not read for a counselor). Used by the essay tab's AI (server/essays/ai.ts)
// and by the assistant's essay tools (server/agent/essayTools.ts).
//
// Nothing here writes, and nothing here is logged.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../src/lib/database.types.js'

type Db = SupabaseClient<Database>

export type EssayDoc = {
  id: string
  studentId: string
  name: string
  prompt: string
  wordLimit?: number
  status?: string
  currentVersionId?: string
}

export type VersionRow = { id: string; document_id: string; student_id: string; body: string; word_count: number; source: string; author_user: string | null; created_at: string }

export class EssayReadError extends Error {
  constructor(
    readonly code: 'not_found' | 'database',
    message: string,
  ) {
    super(message)
  }
}

const VERSION_COLUMNS = 'id, document_id, student_id, body, word_count, source, author_user, created_at'

/** One essay of the caller's firm, or EssayReadError('not_found'). */
export async function readEssayDoc(client: Db, firmId: string, documentId: string): Promise<EssayDoc> {
  const { data, error } = await client
    .from('documents')
    .select('id, student_id, kind, name, essay_prompt, word_limit, status, current_version_id')
    .eq('firm_id', firmId)
    .eq('id', documentId)
    .maybeSingle()
  if (error) throw new EssayReadError('database', 'The essay could not be read.')
  const row = data as { id: string; student_id: string | null; kind: string; name: string; essay_prompt: string | null; word_limit: number | null; status: string | null; current_version_id: string | null } | null
  if (!row || row.kind !== 'essay' || !row.student_id) throw new EssayReadError('not_found', 'That essay was not found.')
  return {
    id: row.id,
    studentId: row.student_id,
    name: row.name,
    prompt: row.essay_prompt ?? '',
    wordLimit: row.word_limit ?? undefined,
    status: row.status ?? undefined,
    currentVersionId: row.current_version_id ?? undefined,
  }
}

/** One version of that essay, or EssayReadError('not_found'). */
export async function readVersion(client: Db, firmId: string, doc: Pick<EssayDoc, 'id' | 'studentId'>, versionId: string): Promise<VersionRow> {
  const { data, error } = await client.from('essay_versions').select(VERSION_COLUMNS).eq('firm_id', firmId).eq('id', versionId).maybeSingle()
  if (error) throw new EssayReadError('database', 'The essay could not be read.')
  const row = data as VersionRow | null
  if (!row || row.document_id !== doc.id || row.student_id !== doc.studentId) throw new EssayReadError('not_found', 'That version was not found.')
  return row
}

/** Every version of one essay, oldest first. */
export async function readVersions(client: Db, firmId: string, documentId: string, limit = 500): Promise<VersionRow[]> {
  const { data, error } = await client.from('essay_versions').select(VERSION_COLUMNS).eq('firm_id', firmId).eq('document_id', documentId).order('created_at', { ascending: true }).limit(limit)
  if (error) throw new EssayReadError('database', 'The essay could not be read.')
  return (data ?? []) as VersionRow[]
}

/**
 * The text of every essay of one student the caller can read: each essay's
 * current version (or its latest), and the newest old-style draft. For the
 * guard only: what the AI and a message must not repeat. A table not there yet
 * is no text, not a failure.
 */
export async function studentEssayTexts(client: Db, firmId: string, studentId: string): Promise<string[]> {
  const { data: docs, error } = await client.from('documents').select('id, drafts, current_version_id').eq('firm_id', firmId).eq('student_id', studentId).eq('kind', 'essay').limit(200)
  if (error) throw new EssayReadError('database', 'The student’s essays could not be read.')
  const rows = (docs ?? []) as { id: string; drafts: unknown; current_version_id?: string | null }[]
  const texts: string[] = []
  for (const d of rows) {
    const drafts = Array.isArray(d.drafts) ? (d.drafts as { n?: number; text?: unknown }[]) : []
    const latest = drafts.filter((x) => typeof x?.text === 'string').sort((a, b) => (b.n ?? 0) - (a.n ?? 0))[0]
    if (latest) texts.push(String(latest.text))
  }
  if (rows.length) {
    const { data: versions, error: versionError } = await client
      .from('essay_versions')
      .select('id, document_id, body, created_at')
      .eq('firm_id', firmId)
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .limit(400)
    // A check against only some of the essays is no check: the caller refuses.
    if (versionError) throw new EssayReadError('database', 'The student’s essays could not be read.')
    const seen = new Set<string>()
    const current = new Set(rows.map((d) => d.current_version_id).filter(Boolean))
    // An essay copied many times can push another essay's current version past the newest 400: those are read by id.
    const got = new Set(((versions ?? []) as { id: string }[]).map((v) => v.id))
    const missing = [...current].filter((id): id is string => typeof id === 'string' && !got.has(id))
    if (missing.length) {
      const rest = await client.from('essay_versions').select('id, body').eq('firm_id', firmId).eq('student_id', studentId).in('id', missing)
      if (rest.error) throw new EssayReadError('database', 'The student’s essays could not be read.')
      for (const v of (rest.data ?? []) as { body: string }[]) texts.push(v.body)
    }
    for (const v of (versions ?? []) as { id: string; document_id: string; body: string }[]) {
      // Each essay's current version, or its newest when none is named.
      if (current.has(v.id) || !seen.has(v.document_id)) texts.push(v.body)
      seen.add(v.document_id)
    }
  }
  return texts.filter((t) => t.trim())
}
