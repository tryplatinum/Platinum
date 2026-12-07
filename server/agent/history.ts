// GET /api/agent. One counselor's thread, read with that person's token so
// row-level security applies. Tool rows stay in the database (the next turn
// needs them) and are left out of the response. Their results become the
// reply's source chips. Proposal status is the row's current status.

import { dayIn } from '../../shared/consent.js'
import { isEssayProposal, proposalSummary, type AgentDay, type AgentHistory, type AgentHistoryMessage, type AgentHistoryProposal, type AgentTurnSource } from '../../shared/agent.js'
import type { Json } from '../../src/lib/database.types.js'
import { earlierDays, firmZone, windowAround } from './days.js'
import { agentServerError } from './run.js'
import { dedupeSources, sourcesFromStoredTools, textFromContent, toolNamesIn } from './sources.js'
import type { Db } from './types.js'

const RAW_LIMIT = 400
const VISIBLE_LIMIT = 50

type RawMessage = { id: string; role: string; content: Json; created_at: string; essay_id?: string | null }
type RawProposal = {
  id: string
  kind: string
  student_id: string
  rationale: string
  payload: Json
  status: string
  created_at: string
}

/**
 * The thread, as the panel shows it. With `day`, only that day's turns (the
 * firm's own date): the panel opens on "today", so each morning starts clear,
 * and nothing is deleted. The assistant still has every earlier turn (run.ts
 * loadHistory, and get_earlier_conversation). Without `day`, the newest turns
 * of every day, as the essay's Assistant tab reads them.
 */
export async function loadAgentThread(user: Db, firmId: string, counselorId: string, studentId: string | null, day?: AgentDay): Promise<AgentHistory> {
  let lookup = user.from('agent_threads').select('id').eq('firm_id', firmId).eq('counselor_id', counselorId)
  lookup = studentId ? lookup.eq('student_id', studentId) : lookup.is('student_id', null)
  const thread = await lookup.maybeSingle()
  if (thread.error) throw agentServerError('finding the thread', thread.error)
  if (!day) {
    if (!thread.data) return { ok: true, threadId: null, messages: [] }
    return loadAll(user, firmId, thread.data.id)
  }
  const zone = await firmZone(user, firmId)
  const today = dayIn(zone)
  const shown = day === 'today' ? today : day
  if (!thread.data) return { ok: true, threadId: null, messages: [], day: shown, today, earlierDays: [] }
  const threadId = thread.data.id
  const onDay = (at: string) => dayIn(zone, new Date(at)) === shown
  // A UTC window wide enough for any zone around the day, then each row by its own local date.
  const [from, to] = windowAround(shown)
  const [messages, proposals, earlier] = await Promise.all([
    readMessages(user, threadId, { from, to }),
    user.from('agent_proposals').select('id, kind, student_id, rationale, payload, status, created_at').eq('thread_id', threadId).gte('created_at', from).lt('created_at', to).order('created_at', { ascending: true }),
    earlierDays(user, threadId, zone, today).catch((error: { message?: string }) => {
      throw agentServerError('loading the earlier days', error)
    }),
  ])
  if (messages.error) throw agentServerError('loading the history', messages.error)
  if (proposals.error) throw agentServerError('loading the proposals', proposals.error)
  const rows = ((messages.data ?? []) as RawMessage[]).filter((r) => onDay(r.created_at)).reverse()
  const visible = assemble(rows, (proposals.data ?? []).filter((p) => onDay(p.created_at)), await essayNames(user, firmId, rows))
  return { ok: true, threadId, messages: visible.slice(-VISIBLE_LIMIT), day: shown, today, earlierDays: earlier }
}

async function loadAll(user: Db, firmId: string, threadId: string): Promise<AgentHistory> {
  const thread = { data: { id: threadId } }
  const [messages, proposals] = await Promise.all([
    readMessages(user, thread.data.id),
    user.from('agent_proposals').select('id, kind, student_id, rationale, payload, status, created_at').eq('thread_id', thread.data.id).order('created_at', { ascending: true }),
  ])
  if (messages.error) throw agentServerError('loading the history', messages.error)
  if (proposals.error) throw agentServerError('loading the proposals', proposals.error)

  const rows = (messages.data ?? []).slice().reverse() as RawMessage[]
  const visible = assemble(rows, proposals.data ?? [], await essayNames(user, firmId, rows))
  return { ok: true, threadId: thread.data.id, messages: visible.slice(-VISIBLE_LIMIT) }
}

/** The essays some turns were sent in, by name, for the caption "In Personal statement". */
async function essayNames(user: Db, firmId: string, rows: RawMessage[]): Promise<Map<string, string>> {
  const essayIds = [...new Set(rows.map((r) => r.essay_id).filter((id): id is string => Boolean(id)))]
  const names = new Map<string, string>()
  if (essayIds.length) {
    const docs = await user.from('documents').select('id, name').eq('firm_id', firmId).in('id', essayIds)
    for (const d of (docs.data ?? []) as { id: string; name: string }[]) names.set(d.id, d.name)
  }
  return names
}

/** The thread's rows, newest first, with the essay each was sent in where the database has that column (the essay workspace's migration). */
async function readMessages(user: Db, threadId: string, window?: { from: string; to: string }) {
  const within = <Q extends { gte: (c: string, v: string) => Q; lt: (c: string, v: string) => Q }>(q: Q): Q => (window ? q.gte('created_at', window.from).lt('created_at', window.to) : q)
  const withEssay = await within(user.from('agent_messages').select('id, role, content, created_at, essay_id').eq('thread_id', threadId)).order('created_at', { ascending: false }).limit(RAW_LIMIT)
  if (!withEssay.error) return withEssay
  return within(user.from('agent_messages').select('id, role, content, created_at').eq('thread_id', threadId)).order('created_at', { ascending: false }).limit(RAW_LIMIT)
}

function assemble(rows: RawMessage[], proposals: RawProposal[], essays: ReadonlyMap<string, string> = new Map()): AgentHistoryMessage[] {
  const pending = [...proposals].sort((a, b) => a.created_at.localeCompare(b.created_at))
  let cursor = 0
  const takeUntil = (at: string): AgentHistoryProposal[] => {
    const taken: AgentHistoryProposal[] = []
    while (cursor < pending.length && pending[cursor]!.created_at <= at) {
      const row = pending[cursor]!
      cursor += 1
      if (!isKind(row.kind) || !isStatus(row.status)) continue
      taken.push({
        id: row.id,
        kind: row.kind,
        studentId: row.student_id,
        summary: proposalSummary({ kind: row.kind, rationale: row.rationale, payload: row.payload }),
        status: row.status,
        ...(isEssayProposal(row.kind) ? { payload: row.payload } : {}),
      })
    }
    return taken
  }

  const out: AgentHistoryMessage[] = []
  let toolNames = new Map<string, string>()
  let sources: AgentTurnSource[] = []
  // An answer belongs to the essay its question was sent in.
  let essay: { id: string; name: string } | undefined

  for (const row of rows) {
    if (row.role === 'tool') {
      sources.push(...sourcesFromStoredTools(row.content, toolNames))
      continue
    }
    if (row.role === 'user') {
      const text = textFromContent(row.content)
      essay = row.essay_id && essays.has(row.essay_id) ? { id: row.essay_id, name: essays.get(row.essay_id)! } : undefined
      if (text) out.push({ id: row.id, role: 'user', text, sources: [], proposals: [], at: row.created_at, ...(essay ? { essay } : {}) })
      toolNames = new Map()
      sources = []
      continue
    }
    if (row.role !== 'assistant') continue
    toolNames = toolNamesIn(row.content)
    const text = textFromContent(row.content)
    if (!text) continue
    out.push({
      id: row.id,
      role: 'assistant',
      text,
      sources: dedupeSources(sources),
      proposals: takeUntil(row.created_at),
      at: row.created_at,
      ...(essay ? { essay } : {}),
    })
    sources = []
  }

  // A tool round can finish after the reply text was already stored. Hang the
  // leftover records and proposals on that reply, which is what POST returns.
  const last = out[out.length - 1]
  if (last?.role === 'assistant' && (sources.length > 0 || cursor < pending.length)) {
    last.sources = dedupeSources([...last.sources, ...sources])
    last.proposals = [...last.proposals, ...takeUntil('9999')]
  }
  return out
}

function isKind(value: string): value is AgentHistoryProposal['kind'] {
  return value === 'message' || value === 'parent_update' || value === 'task' || value === 'profile_change' || value === 'meeting_times' || isEssayProposal(value)
}

function isStatus(value: string): value is AgentHistoryProposal['status'] {
  return value === 'pending' || value === 'approved' || value === 'discarded'
}
