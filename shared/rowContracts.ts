// What a row read from the database must hold before the app uses it.
//
// One schema for each table the caseload loads (shared/caseload.ts), covering the
// columns its mapper reads: their type, whether they may be empty, and, where the
// app branches on a fixed set of words, that set. A row that does not fit is left
// out and the rest load; the page never meets it. Extra columns pass through.
//
// The schemas were written from src/lib/database.types.ts. The word sets below are
// checked against the app's own types at compile time (`all<T>()`), so a word
// added to one and not the other fails the typecheck.
//
// Json columns are checked for their outer shape only (an array where the app maps
// over it, an object where it reads fields); what is inside is the app's own
// writing, and the database's own checks hold the rest.

import { z } from 'zod'
import { AGENT_PROPOSAL_KINDS } from './agent.js'
import { TEMPLATE_KINDS } from './templates.js'
import type { Actor, Channel, CollegeFit, CollegeStatus, DocumentKind, FolderSensitivity, Language, OutboxKind, OutboxStatus, OwnerType, TaskCategory, TaskStatus } from '../src/types.js'

/** Every word of the union T, and nothing else: a missing or extra word fails the typecheck. */
const all =
  <T extends string>() =>
  <const A extends readonly [T, ...T[]]>(...values: A & ([T] extends [A[number]] ? unknown : never)) =>
    values

const CHANNELS = all<Channel>()('email', 'wechat', 'line', 'text')
const LANGUAGES = all<Language>()('en', 'zh-Hans', 'zh-Hant')
const RELATIONSHIPS = ['Mother', 'Father', 'Guardian'] as const
const TASK_STATUSES = all<TaskStatus>()('todo', 'in_progress', 'done')
const OWNERS = all<OwnerType>()('student', 'parent', 'counselor')
const TASK_CATEGORIES = all<TaskCategory>()('essay', 'application', 'testing', 'recommendation', 'financial', 'planning')
const MEETING_STATUSES = ['scheduled', 'completed'] as const
const COLLEGE_STATUSES = all<CollegeStatus>()('considering', 'in_progress', 'submitted', 'admitted', 'deferred', 'waitlisted', 'denied')
const FITS = all<CollegeFit>()('Reach', 'Target', 'Likely')
const DOCUMENT_KINDS = all<DocumentKind>()('essay', 'transcript', 'score_report', 'recommendation', 'resume', 'other')
const REPORT_STATUSES = ['draft', 'sent'] as const
const OUTBOX_STATUSES = all<OutboxStatus>()('queued', 'cancelled', 'sending', 'sent', 'failed')
const OUTBOX_KINDS = all<OutboxKind>()('parent_report', 'reminder_upcoming', 'reminder_late', 'meeting_recap', 'essay_feedback', 'weekly_text', 'meeting_notice', 'invoice', 'billing_note')
const TO_KINDS = ['student', 'parent'] as const
const TRIGGERS = ['automatic', 'approved'] as const
const ACTORS = all<Actor>()('student', 'parent', 'counselor', 'ai', 'system')
const WEEKLY_STATUSES = ['draft', 'sent', 'skipped'] as const
const SENSITIVITIES = all<FolderSensitivity>()('standard', 'restricted', 'firm_only')
const DECIDED_STATUSES = ['draft', 'approved', 'discarded'] as const
const PROPOSAL_STATUSES = ['pending', 'approved', 'discarded'] as const
const DRAFT_KINDS = ['parent_report', 'weekly_text'] as const

/** A time the app turns into a date: one it can read as a date, or the whole load would stop on it. */
const timestamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)))
/** A json column the app maps over: an array, or empty. */
const jsonArray = z.array(z.unknown()).nullish()
/** A json column the app reads fields from and cannot do without. */
const jsonObject = z.record(z.string(), z.unknown())
/** A json column whose inside the app reads with its own care. */
const jsonAny = z.unknown().optional()

export const ROW_CONTRACTS = {
  students: z.looseObject({
    activities: jsonArray,
    archived: z.boolean(),
    city: z.string(),
    counselor_notes: z.string(),
    email: z.string().nullish(),
    first_name: z.string(),
    gpa: z.number().nullish(),
    gpa_weighted: z.number().nullish(),
    grad_year: z.number(),
    id: z.string(),
    interests: jsonArray,
    language: z.enum(LANGUAGES).nullish(),
    last_name: z.string(),
    local_name: z.string().nullish(),
    majors: jsonArray,
    onboarded_on: z.string(),
    parent_copy: z.string(),
    phone: z.string().nullish(),
    preferred_channel: z.enum(CHANNELS).nullish(),
    report_settings: jsonAny,
    school: z.string(),
    tests: jsonAny,
    weekly_text: z.boolean(),
  }),
  parents: z.looseObject({
    channel: z.enum(CHANNELS),
    email: z.string().nullish(),
    id: z.string(),
    is_primary: z.boolean(),
    language: z.enum(LANGUAGES),
    line_id: z.string().nullish(),
    local_name: z.string().nullish(),
    name: z.string(),
    note: z.string().nullish(),
    phone: z.string().nullish(),
    relationship: z.enum(RELATIONSHIPS),
    student_id: z.string(),
    wechat_id: z.string().nullish(),
  }),
  tasks: z.looseObject({
    approval: jsonAny,
    attachments: jsonArray,
    category: z.enum(TASK_CATEGORIES),
    completed_by: z.string().nullish(),
    completed_on: z.string().nullish(),
    created_on: z.string(),
    detail: z.string().nullish(),
    due_date: z.string(),
    expects_document: z.string().nullish(),
    id: z.string(),
    meeting_id: z.string().nullish(),
    owner: z.enum(OWNERS),
    owner_parent_id: z.string().nullish(),
    progress_note: z.string().nullish(),
    source: z.string(),
    status: z.enum(TASK_STATUSES),
    student_id: z.string(),
    template_id: z.string().nullish(),
    title: z.string(),
  }),
  meetings: z.looseObject({
    agenda: jsonArray,
    ai: jsonAny,
    brief: jsonAny,
    date: z.string(),
    duration_min: z.number(),
    google_event_id: z.string().nullish(),
    google_sync: z.string().nullish(),
    id: z.string(),
    location: z.string().nullish(),
    recap: jsonAny,
    status: z.enum(MEETING_STATUSES),
    student_id: z.string(),
    time: z.string(),
    title: z.string(),
    transcript: z.string().nullish(),
    video_link: z.string().nullish(),
    video_provider: z.string().nullish(),
    video_external_id: z.string().nullish(),
  }),
  colleges: z.looseObject({
    deadline: z.string().nullish(),
    directory_unitid: z.number().nullish(),
    fit: z.enum(FITS),
    fit_reason: z.string().nullish(),
    fit_set_by: z.string().nullish(),
    id: z.string(),
    name: z.string(),
    note: z.string().nullish(),
    plan: z.string().nullish(),
    status: z.enum(COLLEGE_STATUSES),
    student_id: z.string(),
  }),
  documents: z.looseObject({
    added_by: z.string(),
    added_on: z.string(),
    ai_suggestion: jsonAny,
    category: z.string(),
    college_id: z.string().nullish(),
    content_hash: z.string().nullish(),
    drafts: jsonArray,
    drive_file_id: z.string().nullish(),
    drive_modified_at: z.string().nullish(),
    drive_url: z.string().nullish(),
    essay_group: z.string().nullish(),
    essay_prompt: z.string().nullish(),
    feedback: jsonAny,
    file_status: z.string().nullish(),
    id: z.string(),
    kind: z.enum(DOCUMENT_KINDS),
    mime_type: z.string().nullish(),
    name: z.string(),
    needs_check: z.boolean(),
    note: z.string().nullish(),
    opened_at: timestamp.nullish(),
    original_filename: z.string().nullish(),
    school_year: z.string().nullish(),
    size_bytes: z.number().nullish(),
    sorted_by: z.string().nullish(),
    source: z.string().nullish(),
    status: z.string().nullish(),
    storage_path: z.string().nullish(),
    student_id: z.string().nullish(),
    student_link_id: z.string().nullish(),
    target: z.string().nullish(),
    task_id: z.string().nullish(),
    title: z.string().nullish(),
    topic: z.string().nullish(),
    type_id: z.string().nullish(),
    uploaded_by_kind: z.string().nullish(),
    uploaded_by_user: z.string().nullish(),
    url: z.string().nullish(),
    word_limit: z.number().nullish(),
  }),
  reports: z.looseObject({
    approval: jsonAny,
    body_en: z.string(),
    body_local: z.string().nullish(),
    channel: z.enum(CHANNELS),
    created_on: z.string(),
    facts: jsonArray,
    id: z.string(),
    language: z.enum(LANGUAGES),
    meeting_id: z.string().nullish(),
    parent_id: z.string(),
    sent_on: z.string().nullish(),
    source: jsonAny,
    status: z.enum(REPORT_STATUSES),
    student_id: z.string(),
    subject: z.string(),
  }),
  outbox: z.looseObject({
    approval: jsonAny,
    approved_at: timestamp.nullish(),
    approved_by: z.string().nullish(),
    body: z.string(),
    body_en: z.string().nullish(),
    channel: z.enum(CHANNELS),
    dedupe_key: z.string().nullish(),
    delivery_detail: z.string().nullish(),
    error: z.string().nullish(),
    id: z.string(),
    kind: z.enum(OUTBOX_KINDS),
    language: z.enum(LANGUAGES),
    meeting_id: z.string().nullish(),
    note: z.string().nullish(),
    parent_id: z.string().nullish(),
    provider_message_id: z.string().nullish(),
    send_after: timestamp,
    sent_at: timestamp,
    status: z.enum(OUTBOX_STATUSES),
    student_id: z.string(),
    task_id: z.string().nullish(),
    to_kind: z.enum(TO_KINDS),
    to_name: z.string(),
    trigger: z.enum(TRIGGERS),
  }),
  activity: z.looseObject({
    actor: z.enum(ACTORS),
    actor_user: z.string().nullish(),
    at: timestamp,
    id: z.string(),
    student_id: z.string().nullish(),
    text: z.string(),
  }),
  weekly_texts: z.looseObject({
    approval: jsonAny,
    body: z.string(),
    facts: jsonArray,
    id: z.string(),
    lead: jsonAny,
    parent_copy: jsonAny,
    sent_via: z.string().nullish(),
    source: jsonAny,
    status: z.enum(WEEKLY_STATUSES),
    student_id: z.string(),
    used_note: jsonAny,
    week_start: z.string(),
  }),
  personal_notes: z.looseObject({
    approval: jsonAny,
    created_at: timestamp,
    event_date: z.string().nullish(),
    event_date_approx: z.boolean(),
    id: z.string(),
    meeting_id: z.string().nullish(),
    source: z.string(),
    student_id: z.string(),
    text: z.string(),
    uses: jsonArray,
  }),
  document_types: z.looseObject({
    archived_at: timestamp.nullish(),
    description: z.string(),
    id: z.string(),
    name: z.string(),
    position: z.number(),
    sensitivity: z.enum(SENSITIVITIES),
  }),
  college_list_drafts: z.looseObject({
    approved_at: timestamp.nullish(),
    approved_by: z.string().nullish(),
    approved_by_name: z.string().nullish(),
    created_at: timestamp,
    created_by: z.string().nullish(),
    id: z.string(),
    note: z.string().nullish(),
    preferences: jsonAny,
    source: jsonAny,
    status: z.enum(DECIDED_STATUSES),
    student_id: z.string(),
  }),
  college_list_draft_items: z.looseObject({
    ai_explained: z.boolean(),
    draft_id: z.string(),
    fit: z.enum(FITS),
    fit_basis: jsonAny,
    fit_set_by: z.string(),
    id: z.string(),
    kept: z.boolean(),
    position: z.number(),
    reason: z.string(),
    unitid: z.number(),
  }),
  reminder_skips: z.looseObject({
    dedupe_key: z.string(),
    id: z.string(),
    skipped_at: timestamp,
    skipped_by: z.string().nullish(),
    until: z.string().nullish(),
  }),
  agent_proposals: z.looseObject({
    created_at: timestamp,
    decided_at: timestamp.nullish(),
    decided_by: z.string().nullish(),
    id: z.string(),
    kind: z.enum(AGENT_PROPOSAL_KINDS),
    payload: jsonObject,
    rationale: z.string(),
    sources: jsonAny,
    status: z.enum(PROPOSAL_STATUSES),
    student_id: z.string(),
    thread_id: z.string(),
  }),
  templates: z.looseObject({
    archived: z.boolean(),
    content: jsonObject,
    created_by: z.string().nullish(),
    id: z.string(),
    kind: z.enum(TEMPLATE_KINDS),
    name: z.string(),
  }),
  message_drafts: z.looseObject({
    approval: jsonAny,
    batch_id: z.string(),
    body: z.string(),
    channel: z.enum(CHANNELS),
    created_at: timestamp,
    id: z.string(),
    kind: z.enum(DRAFT_KINDS),
    language: z.enum(LANGUAGES),
    parent_id: z.string().nullish(),
    status: z.enum(DECIDED_STATUSES),
    student_id: z.string(),
    subject: z.string().nullish(),
    template_id: z.string().nullish(),
    to_kind: z.enum(TO_KINDS),
    to_name: z.string(),
    untranslated: z.boolean(),
  }),
  inbound_messages: z.looseObject({
    attachments: z.number(),
    body: z.string(),
    from_address: z.string(),
    from_name: z.string().nullish(),
    id: z.string(),
    outbox_id: z.string(),
    received_at: timestamp,
    seen_at: timestamp.nullish(),
    student_id: z.string(),
  }),
}

export type CheckedTable = keyof typeof ROW_CONTRACTS

/**
 * The rows that fit their table's schema, in their order. `skipped` hears how many were
 * left out and of which table, never what was in them.
 */
export function keepRows<R>(table: CheckedTable, rows: readonly R[], skipped: (table: CheckedTable, count: number) => void = noteSkipped): R[] {
  const schema = ROW_CONTRACTS[table]
  const kept: R[] = []
  let bad = 0
  for (const row of rows) {
    if (schema.safeParse(row).success) kept.push(row)
    else bad++
  }
  if (bad > 0) skipped(table, bad)
  return kept
}

/** How often each table has been warned about in this process, so a bad table does not flood the console. */
const warned = new Map<string, number>()
const WARNINGS_PER_TABLE = 3

/** The default: one console line naming the table and the count, at most three times a table. */
export function noteSkipped(table: CheckedTable, count: number): void {
  const times = warned.get(table) ?? 0
  if (times >= WARNINGS_PER_TABLE) return
  warned.set(table, times + 1)
  console.warn(`[load] ${count} ${count === 1 ? 'row' : 'rows'} of ${table} could not be read and ${count === 1 ? 'was' : 'were'} left out.`)
}
