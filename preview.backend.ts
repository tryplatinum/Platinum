// The preview's stand-in for the database and the dispatcher. PREVIEW ONLY:
// preview.tsx imports this, and nothing under src/ may. The production build
// starts from index.html and never sees it (scripts/test-notes.ts checks).
//
// The store saves by calling Supabase: apply_changes for edits, queue_message
// and cancel_message for sends, the two proposal functions, and the reminder
// skip writes. Here each of those is answered in memory with success, so a
// counselor's whole path can be clicked through with no project: approve a
// draft, watch the hold, undo it or let it go, and see it in Messages and
// Activity. When the hold is over the "dispatcher" marks the message sent. It
// calls no transport: nothing leaves the page.

import { BILLING_KINDS, UNDO_SECONDS } from './shared/outbox'
import { useStore } from './src/store/store'

type Row = Record<string, unknown>

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const now = () => new Date().toISOString()

/** Messages queued in this session, as the database would hold them. */
const outbox = new Map<string, Row>()

const activity = (studentId: unknown, actor: string, text: string): Row => ({ id: crypto.randomUUID(), firm_id: 'f', student_id: studentId ?? null, at: now(), actor, text, actor_user: actor === 'counselor' ? 'u' : null })
const words = (kind: unknown) => String(kind).replaceAll('_', ' ')
/** An invoice or a billing note: as in the database, no Activity line, since every member reads Activity. */
const billing = (kind: unknown) => (BILLING_KINDS as readonly unknown[]).includes(kind)

/** The students' in-app conversation, as student_messages would hold it. Two invented messages from the first student. */
let inApp: Row[] | undefined
function inAppRows(): Row[] {
  if (inApp) return inApp
  const student = useStore.getState().data.students[0]
  // `&activity=none`: a day with nothing since the last working day, so the messages are from four days before.
  const shift = new URLSearchParams(location.search).get('activity') === 'none' ? 4 * 24 * 60 : 0
  const ago = (min: number) => new Date(Date.now() - (min + shift) * 60_000).toISOString()
  const row = (body: string, min: number, kind: 'student' | 'counselor'): Row => ({ id: crypto.randomUUID(), firm_id: 'f', student_id: student?.id, author_kind: kind, author_user: kind === 'counselor' ? 'u' : null, body, created_at: ago(min), read_by_student_at: kind === 'counselor' ? ago(min - 5) : null, read_by_firm_at: null })
  inApp = student ? [row('I uploaded my activities list. Is the order right?', 180, 'student'), row('Thanks, I will look tonight.', 150, 'counselor'), row('I also started the second draft of my main essay.', 25, 'student')] : []
  return inApp
}

/** Saves that added more than one student, for `&savefail=`. */
let studentSaves = 0

function rpc(name: string, args: Row): Response {
  switch (name) {
    // Every edit the store makes. The store already holds the new state; this only says it was saved.
    case 'apply_changes': {
      // `&savefail=2`: the second save that adds students is refused, to see an import fail partway. Later ones pass.
      const failAt = Number(new URLSearchParams(location.search).get('savefail') ?? 0)
      const adds = ((args.changes as { upsert?: { students?: unknown[] } } | undefined)?.upsert?.students?.length ?? 0) > 1
      if (failAt > 0 && adds && ++studentSaves === failAt) return json({ code: 'XX000', message: 'The connection dropped.', details: null, hint: null }, 500)
      return json(null)
    }
    case 'queue_message': {
      const p = (args.payload ?? {}) as Row
      // As the database: a meeting notice names a meeting of the same student, and no other kind names one.
      const meetingId = typeof args.p_meeting_id === 'string' ? args.p_meeting_id : null
      const meeting = meetingId ? useStore.getState().data.meetings.find((m) => m.id === meetingId) : undefined
      if (p.kind === 'meeting_notice' && (!meeting || meeting.studentId !== p.studentId)) return json({ code: '22023', message: 'The meeting notice needs a meeting of this student.', details: null, hint: null }, 400)
      if (p.kind !== 'meeting_notice' && meetingId) return json({ code: '22023', message: 'Only a meeting notice names a meeting.', details: null, hint: null }, 400)
      const at = now()
      const row: Row = {
        id: p.id, firm_id: 'f', student_id: p.studentId, sent_at: at, to_kind: p.toKind, to_name: p.toName, parent_id: p.parentId ?? null,
        channel: p.channel, language: p.language, kind: p.kind, body: p.body, body_en: p.bodyEn ?? null, trigger: p.trigger ?? 'approved',
        task_id: p.taskId ?? null, note: p.note ?? null, dedupe_key: p.dedupeKey ?? null, approval: { by: p.approvedBy ?? 'Counselor', byId: 'u', at },
        status: 'queued', send_after: new Date(Date.now() + UNDO_SECONDS * 1000).toISOString(), approved_by: 'u', approved_at: at,
        provider_message_id: null, error: null, delivery_detail: null, meeting_id: meetingId,
      }
      outbox.set(String(p.id), row)
      return json({ message: row, activity: billing(p.kind) ? null : activity(p.studentId, 'counselor', `Approved a ${words(p.kind)} to ${String(p.toName)}.`) })
    }
    case 'cancel_message': {
      const row = outbox.get(String(args.id))
      if (!row || row.status !== 'queued') return json({ code: '42501', message: 'That message can no longer be undone.', details: null, hint: null }, 403)
      row.status = 'cancelled'
      return json({ message: row, activity: billing(row.kind) ? null : activity(row.student_id, 'counselor', `Cancelled a ${words(row.kind)} to ${String(row.to_name)}.`) })
    }
    case 'decide_agent_proposal':
    case 'edit_agent_proposal':
      return json(true)
    case 'log_meeting_drafts_ready': {
      const meeting = useStore.getState().data.meetings.find((m) => m.id === args.meeting)
      return json(activity(meeting?.studentId, 'ai', `Drafts from “${meeting?.title ?? 'the meeting'}” are ready for review`))
    }
    case 'owner_only_file_count':
      return json(0)
    // Share with student: the folder rule the database's trigger keeps, then the store's copy.
    case 'mark_student_messages_read': {
      const at = now()
      const unread = inAppRows().filter((r) => r.student_id === args.p_student && r.author_kind === 'student' && !r.read_by_firm_at)
      for (const r of unread) r.read_by_firm_at = at
      return json(unread.length)
    }
    case 'set_document_shared': {
      const data = useStore.getState().data
      const doc = data.documents.find((d) => d.id === args.p_document)
      const folder = data.documentTypes.find((t) => t.id === doc?.typeId)
      if (args.p_shared && folder && folder.sensitivity !== 'standard') return json({ code: '42501', message: 'A file in an owner-only folder cannot be shared with the student.', details: null, hint: null }, 403)
      return json(Boolean(args.p_shared))
    }
    default:
      return json({ code: 'PGRST202', message: `The preview has no stand-in for ${name}.`, details: null, hint: null }, 404)
  }
}

/** The "dispatcher": a message whose hold is over is marked sent, here and in the store. No transport is called. */
function dispatch(): Response {
  const due = [...outbox.values()].filter((row) => row.status === 'queued' && Date.parse(String(row.send_after)) <= Date.now())
  if (due.length > 0) {
    const at = now()
    for (const row of due) Object.assign(row, { status: 'sent', sent_at: at, provider_message_id: `preview_${String(row.id).slice(0, 8)}` })
    const sent = new Set(due.map((row) => String(row.id)))
    useStore.setState((s) => ({
      data: {
        ...s.data,
        outbox: s.data.outbox.map((m) => (sent.has(m.id) ? { ...m, status: 'sent' as const, sentAt: at, providerMessageId: `preview_${m.id.slice(0, 8)}` } : m)),
        activity: [...due.filter((row) => !billing(row.kind)).map((row) => ({ id: crypto.randomUUID(), at, studentId: String(row.student_id), actor: 'system' as const, text: `Sent a ${words(row.kind)} to ${String(row.to_name)}. (Preview: nothing left this page.)` })), ...s.data.activity],
      },
    }))
  }
  // Zero "processed", so the app does not go on to reload from a database that is not there.
  return json({ ok: true, processed: 0, sent: 0, failed: 0, waiting: 0, swept: 0 })
}

/** An answer for a request the store makes when saving, or undefined for anything else. */
export function previewBackend(url: string, init?: RequestInit): Response | undefined {
  const method = (init?.method ?? 'GET').toUpperCase()
  if (url.includes('/api/dispatch')) return dispatch()
  const rest = url.split('/rest/v1/')[1]
  if (rest === undefined) return undefined
  const [path] = rest.split('?')
  const body = (() => {
    try {
      return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Row
    } catch {
      return {}
    }
  })()
  if (path.startsWith('rpc/')) return rpc(path.slice(4), body)
  // Skipping a reminder: the old skip for that key is deleted, then the new one is inserted and read back.
  if (path === 'reminder_skips' && method === 'POST') return json({ id: crypto.randomUUID(), firm_id: 'f', skipped_at: now(), ...body }, 201)
  // A student link is made the first time a text that carries one is copied or opened in Messages. Only its row is answered:
  // the token is made in the browser and its hash is never kept here.
  if (path === 'student_links' && (method === 'POST' || method === 'PATCH')) {
    return json({ id: crypto.randomUUID(), firm_id: 'f', student_id: body.student_id ?? useStore.getState().data.students[0]?.id, created_by: 'u', created_at: now(), updated_at: now(), revoked_at: null, expires_at: new Date(Date.now() + 90 * 86_400_000).toISOString() }, method === 'POST' ? 201 : 200)
  }
  // The in-app conversation: read the firm's, or post a counselor's reply. Nothing leaves the page.
  if (path === 'student_messages' && method === 'GET') return json([...inAppRows()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))))
  if (path === 'student_messages' && method === 'POST') {
    const row: Row = { id: crypto.randomUUID(), created_at: now(), read_by_student_at: null, read_by_firm_at: null, ...body, author_kind: 'counselor', author_user: 'u' }
    inAppRows().push(row)
    return json(row, 201)
  }
  // Any other table: a write is accepted, a read finds nothing. The preview's data is the store's.
  return json(method === 'GET' || method === 'HEAD' ? [] : null)
}
