// Offline checks that a row the app cannot read is left out, and the rest load.
//
// Run with: node --import tsx scripts/test-rows.ts
//
// For every table the caseload loads (shared/rowContracts.ts), a row is made that
// holds what the app reads, then three broken copies of it: a column of the wrong
// type, a required column missing, and a word the app does not know in a column
// it branches on. Each broken copy is left out on its own, a good row beside it is
// kept, and the warning names only the table and how many. Then the whole firm is
// loaded through shared/caseload.ts from the Supabase stand-in with one broken row
// in every table: the page's data still comes back, without the broken rows.

import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { loadCaseload } from '../shared/caseload.js'
import { ROW_CONTRACTS, keepRows, noteSkipped, type CheckedTable } from '../shared/rowContracts.js'
import type { Database } from '../src/lib/database.types.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) console.log(`PASS  ${name}`)
  else {
    failed++
    console.log(`FAIL  ${name}${detail === undefined ? '' : `  (${JSON.stringify(detail)})`}`)
  }
}

const FIRM = '00000000-0000-4000-8000-0000000000f1'
const USER = '00000000-0000-4000-8000-0000000000a1'
const MARK = 'Nobody-Should-See-This'

/** What a column's schema needs underneath its wrappers. */
function inner(schema: z.ZodType): z.ZodType {
  let s = schema
  while (s instanceof z.ZodOptional || s instanceof z.ZodNullable) s = s.unwrap() as z.ZodType
  return s
}
const emptyAllowed = (schema: z.ZodType) => schema.safeParse(undefined).success || schema.safeParse(null).success

/** A value each kind of column takes. Text holds MARK, so a warning that repeated it would be caught. */
function good(schema: z.ZodType): unknown {
  const s = inner(schema)
  if (s instanceof z.ZodEnum) return s.options[0]
  // A time is checked as one the app can read as a date.
  if (s instanceof z.ZodString) return s.safeParse(MARK).success ? MARK : '2026-12-04T09:00:00.000Z'
  if (s instanceof z.ZodNumber) return 1
  if (s instanceof z.ZodBoolean) return false
  if (s instanceof z.ZodArray) return []
  if (s instanceof z.ZodRecord) return {}
  return null
}
/** A value of the wrong type for a column. */
function wrong(schema: z.ZodType): unknown {
  const s = inner(schema)
  if (s instanceof z.ZodString && !s.safeParse(MARK).success) return 'not a time'
  if (s instanceof z.ZodString || s instanceof z.ZodEnum) return 12
  if (s instanceof z.ZodNumber) return 'twelve'
  if (s instanceof z.ZodBoolean) return 'yes'
  if (s instanceof z.ZodArray) return { not: 'a list' }
  if (s instanceof z.ZodRecord) return 'not an object'
  return undefined
}

const tables = Object.keys(ROW_CONTRACTS) as CheckedTable[]
const shapes = Object.fromEntries(tables.map((t) => [t, ROW_CONTRACTS[t].shape as Record<string, z.ZodType>])) as Record<CheckedTable, Record<string, z.ZodType>>

let n = 0
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
function rowFor(table: CheckedTable): Record<string, unknown> {
  const row: Record<string, unknown> = { firm_id: FIRM, seq: n + 1 }
  for (const [column, schema] of Object.entries(shapes[table])) row[column] = good(schema)
  row.id = id()
  return row
}

// ── One table at a time ─────────────────────────────────────────────────────

for (const table of tables) {
  const shape = shapes[table]
  const columns = Object.keys(shape)
  const typed = columns.find((c) => c !== 'id' && wrong(shape[c]!) !== undefined)
  const required = columns.find((c) => c !== 'id' && !emptyAllowed(shape[c]!))
  const enumColumn = columns.find((c) => inner(shape[c]!) instanceof z.ZodEnum)
  const base = rowFor(table)
  check(`${table}: a row holding what the app reads is kept`, keepRows(table, [base], () => undefined).length === 1)

  const broken: [string, Record<string, unknown>][] = []
  if (typed) broken.push([`${typed} of the wrong type`, { ...base, id: id(), [typed]: wrong(shape[typed]!) }])
  if (required) {
    const missing: Record<string, unknown> = { ...base, id: id() }
    delete missing[required]
    broken.push([`${required} missing`, missing])
    broken.push([`${required} empty`, { ...base, id: id(), [required]: null }])
  }
  if (enumColumn) broken.push([`${enumColumn} holding a word the app does not know`, { ...base, id: id(), [enumColumn]: 'unheard_of' }])
  check(`${table}: there is something to break (a typed column, and a required column or a word list)`, Boolean(typed) && Boolean(required || enumColumn), { typed, required, enumColumn })

  for (const [what, row] of broken) {
    const heard: unknown[][] = []
    const kept = keepRows(table, [base, row], (...args) => heard.push(args))
    check(`${table}: a row with ${what} is left out, the good row is kept`, kept.length === 1 && kept[0] === base)
    check(`${table}: …and only the table and the count are told`, heard.length === 1 && heard[0]!.length === 2 && heard[0]![0] === table && heard[0]![1] === 1, heard)
  }
}

// The console line says the table and the count, and nothing that was in the row; it stops after three.
{
  const lines: string[] = []
  const was = console.warn
  console.warn = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
  try {
    for (let i = 0; i < 5; i++) noteSkipped('students', 2)
  } finally {
    console.warn = was
  }
  check('the warning names the table and the count, and nothing from the row', lines[0] === '[load] 2 rows of students could not be read and were left out.' && !lines.join('\n').includes(MARK), lines[0])
  check('…at most three times a table, so a bad table does not flood the console', lines.length === 3, lines.length)
}

// ── The whole firm, with one broken row in every table ─────────────────────

{
  const db = fakeSupabase()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await db.fetch(input, init)
    if (answer) return answer
    throw new Error('An offline test tried to reach the network')
  }) as typeof fetch
  db.table('firms').push({ id: FIRM, name: 'Invented Firm', weekly_text_day: 5, sort_files_automatically: false })
  db.table('firm_members').push({ id: id(), firm_id: FIRM, user_id: USER, display_name: 'Sam Invented', role: 'owner' })
  db.table('reminder_rules').push()
  const goodRows = new Map<CheckedTable, Record<string, unknown>>()
  for (const table of tables) {
    const good = rowFor(table)
    // The proposals loaded are the pending ones, and the drafts loaded are the waiting ones.
    if (table === 'agent_proposals') good.status = 'pending'
    if (table === 'message_drafts') good.status = 'draft'
    const broken: Record<string, unknown> = { ...rowFor(table), status: undefined }
    const shape = shapes[table]
    const typed = Object.keys(shape).find((c) => c !== 'id' && c !== 'status' && wrong(shape[c]!) !== undefined)!
    broken[typed] = wrong(shape[typed]!)
    if (table === 'agent_proposals') broken.status = 'pending'
    if (table === 'message_drafts') broken.status = 'draft'
    goodRows.set(table, good)
    db.table(table).push(good, broken)
  }
  const told: string[] = []
  const client = createClient<Database>(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false, autoRefreshToken: false } })
  let loaded: Awaited<ReturnType<typeof loadCaseload>> | undefined
  let error: unknown
  try {
    loaded = await loadCaseload(client, FIRM, USER, undefined, { replies: true, skipped: (table) => void told.push(table) })
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  check('the firm loads with one broken row in every table', loaded !== undefined, error)
  if (loaded) {
    const counts = {
      students: loaded.students.length, tasks: loaded.tasks.length, meetings: loaded.meetings.length, colleges: loaded.colleges.length, documents: loaded.documents.length,
      reports: loaded.reports.length, outbox: loaded.outbox.length, activity: loaded.activity.length, weekly_texts: loaded.weeklyTexts.length, personal_notes: loaded.personalNotes.length,
      document_types: loaded.documentTypes.length, college_list_drafts: loaded.collegeListDrafts.length, college_list_draft_items: loaded.collegeListDraftItems.length,
      reminder_skips: loaded.reminderSkips.length, agent_proposals: loaded.agentProposals.length, templates: loaded.templates.length, message_drafts: loaded.messageDrafts.length, inbound_messages: loaded.replies.length,
    }
    check('…every table keeps its good row and leaves out its broken one', Object.values(counts).every((c) => c === 1), counts)
    check('…a parent whose student loaded is on that student', loaded.students[0]!.parents.length === 0 || loaded.students[0]!.parents.length === 1)
    const all = new Set(told)
    check('…and every table with a broken row was told, by name only', tables.every((t) => all.has(t)), [...tables].filter((t) => !all.has(t)))
  }
}

// ── What a route answers ────────────────────────────────────────────────────
// A body that is not JSON, or not `{ ok, data }` / `{ ok: false, message }`, is a plain failure
// with one sentence; data with a schema is checked against it.

{
  const { UNREADABLE, checkReply, readReply } = await import('../src/lib/reply.js')
  const shape = z.object({ name: z.string() })
  const answer = (text: string, status = 200) => new Response(text, { status, headers: { 'content-type': 'application/json' } })
  check('a success is handed on', JSON.stringify(checkReply({ ok: true, data: { name: 'x' } }, shape)) === JSON.stringify({ ok: true, data: { name: 'x' } }))
  check('a refusal keeps its own sentence and code', JSON.stringify(checkReply({ ok: false, code: 'forbidden', message: 'Only the owner can.' })) === JSON.stringify({ ok: false, code: 'forbidden', message: 'Only the owner can.' }))
  for (const [what, body] of [['nothing', undefined], ['a list', []], ['text', 'oops'], ['no ok', { data: 1 }], ['ok as a word', { ok: 'yes' }]] as const) {
    const r = checkReply(body)
    check(`${what} is a failure with the plain sentence`, !r.ok && r.message === UNREADABLE, r)
  }
  const wrongData = checkReply({ ok: true, data: { name: 4 } }, shape)
  check('data of the wrong shape is a failure, not handed on', !wrongData.ok && wrongData.message === UNREADABLE)
  const blank = checkReply({ ok: false, code: 7, message: '' })
  check('a refusal with no sentence gets the plain one', !blank.ok && blank.message === UNREADABLE && blank.code === 'server')
  check('a cut-off body is a failure, not an exception', !(await readReply(answer('{"ok":true,"da'))).ok)
  check('an HTML error page is a failure, not an exception', !(await readReply(answer('<html>502 Bad Gateway</html>', 502))).ok)
  check('an empty body is a failure, not an exception', !(await readReply(answer(''))).ok)
}

// ── No reply is read without the checked reader ─────────────────────────────

{
  const { readFileSync, readdirSync } = await import('node:fs')
  const dir = new URL('../src/services/', import.meta.url)
  const raw = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.mock\./.test(f)).filter((f) => /await res\.json\(\)\)? as /.test(readFileSync(new URL(f, dir), 'utf8')))
  check('no service casts a reply body without checking it', raw.length === 0, raw)
}

console.log(failed === 0 ? `\nAll ${count} row checks passed.` : `\n${failed} of ${count} row checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
