// One row for every table in the offline database: the parts the isolation sweep
// (scripts/test-isolation-offline.ts) and the access check (scripts/test-access.ts)
// share. Each check keeps its own overrides, since what a row must say depends on
// what that check tries with it.

import { randomBytes, randomUUID } from 'node:crypto'

export type Column = { name: string; udt: string; notnull: boolean; hasDefault: boolean }
export type Fk = { table: string; cols: string[]; refSchema: string; refTable: string; refCols: string[] }

/** References that are not foreign keys but name a row of another table. Each is filled from that table's row. */
export const SOFT_REFS: Array<{ table: string; col: string; refTable: string }> = [
  { table: 'reports', col: 'parent_id', refTable: 'parents' },
  { table: 'message_drafts', col: 'parent_id', refTable: 'parents' },
  { table: 'outbox', col: 'parent_id', refTable: 'parents' },
  { table: 'outbox', col: 'task_id', refTable: 'tasks' },
  { table: 'document_events', col: 'document_id', refTable: 'documents' },
  // A link's two ends are a kind and an id: seeded as an essay that uses a story.
  { table: 'workspace_links', col: 'from_id', refTable: 'documents' },
  { table: 'workspace_links', col: 'to_id', refTable: 'student_stories' },
]

/**
 * Foreign keys that point forward in time: the row they name is made after this
 * one (an essay's current version is saved after the essay). They are left empty
 * when seeding and do not order the tables.
 */
export const LATER_REFS: Array<{ table: string; col: string }> = [
  { table: 'documents', col: 'current_version_id' },
  // The parent who agreed to recording: students come before their parents.
  { table: 'students', col: 'recording_consent_parent_id' },
]
const later = (f: Fk) => LATER_REFS.some((l) => l.table === f.table && f.cols.includes(l.col))

const hex64 = () => randomBytes(32).toString('hex')

/**
 * A value for a required column no foreign key fills, that the table's own check
 * constraints accept. `key` ("A", "B") tells two firms' rows apart.
 */
export function valueFor(checks: readonly string[] | undefined, table: string, col: Column, key: string): unknown {
  const defs = (checks ?? []).filter((d) => new RegExp(`\\b${col.name}\\b`).test(d))
  const listed = defs.map((d) => d.match(new RegExp(`${col.name}\\)? = ANY \\(ARRAY\\['([^']*)'`))).find(Boolean)
  if (listed) return listed[1]
  const equals = defs.map((d) => d.match(new RegExp(`\\(${col.name} = '([^']*)'::text\\)`))).find(Boolean)
  if (equals) return equals[1]
  const equalsNumber = defs.map((d) => d.match(new RegExp(`\\(${col.name} = (\\d+)\\)`))).find(Boolean)
  if (equalsNumber) return Number(equalsNumber[1])
  if (defs.some((d) => d.includes('{64}'))) return hex64()
  if (defs.some((d) => d.includes('{1,32}'))) return randomBytes(8).toString('hex')
  if (defs.some((d) => d.includes('[0-2][0-9]:'))) return '10:00'
  if (defs.some((d) => d.includes('\\+[0-9]'))) return '+15555550100'
  if (defs.some((d) => d.includes('[0-9]{4}$'))) return '1107'
  if (defs.some((d) => d.includes('[A-Z]{2}'))) return 'CA'
  switch (col.udt) {
    case 'uuid': return randomUUID()
    case 'text': case 'varchar': return col.name.includes('email') || col.name.includes('address') ? `${col.name.replace(/_/g, '-')}-${key.toLowerCase()}@firm.example` : `${col.name} ${key}`
    case 'jsonb': case 'json': return defs.some((d) => d.includes(`jsonb_typeof(${col.name}) = 'array'`)) ? [] : {}
    case 'date': return '2026-12-04'
    case 'timestamptz': case 'timestamp': return new Date().toISOString()
    case 'bool': return false
    case 'int2': case 'int4': case 'int8': return col.name === 'grad_year' ? 2027 : 1
    case 'numeric': case 'float8': case 'float4': return 1
    case '_text': return []
    default: throw new Error(`no value for ${table}.${col.name} (${col.udt})`)
  }
}

/** An insert of `values` into `table` that returns the row. Objects, and lists in json columns, go as JSON. */
export function insertRow(table: string, values: Record<string, unknown>, columns: readonly Column[]): { sql: string; params: unknown[] } {
  const names = Object.keys(values)
  const sql = `insert into public.${table} (${names.map((n) => `"${n}"`).join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning *`
  const params = names.map((n) => {
    const v = values[n]
    if (v === null || typeof v !== 'object' || v instanceof Date) return v
    if (!Array.isArray(v)) return JSON.stringify(v)
    const udt = columns.find((c) => c.name === n)?.udt
    return udt === 'jsonb' || udt === 'json' ? JSON.stringify(v) : v
  })
  return { sql, params }
}

/** The tables in an order where each comes after every table it points at. */
export function seedOrder(tables: readonly string[], fks: readonly Fk[]): string[] {
  const order: string[] = []
  const deps = (t: string) => [...new Set([...fks.filter((f) => f.table === t && f.refSchema === 'public' && f.refTable !== t && !later(f)).map((f) => f.refTable), ...SOFT_REFS.filter((s) => s.table === t).map((s) => s.refTable)])]
  const visit = (t: string, path: string[] = []) => {
    if (order.includes(t) || path.includes(t)) return
    for (const d of deps(t)) visit(d, [...path, t])
    order.push(t)
  }
  for (const t of tables) visit(t)
  return order
}
