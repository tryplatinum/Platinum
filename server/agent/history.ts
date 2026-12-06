// GET /api/agent. One counselor's thread, read with that person's token so
// row-level security applies. Tool rows stay in the database (the next turn
// needs them) and are left out of the response. Their results become the
// reply's source chips. Proposal status is the row's current status.

import { isEssayProposal, proposalSummary, type AgentHistory, type AgentHistoryMessage, type AgentHistoryProposal, type AgentTurnSource } from '../../shared/agent.js'
import type { Json } from '../../src/lib/database.types.js'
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

export async function loadAgentThread(user: Db, firmId: string, counselorId: string, studentId: string | null): Promise<AgentHistory> {
  let lookup = user.from('agent_threads').select('id').eq('firm_id', firmId).eq('counselor_id', counselorId)
  lookup = studentId ? lookup.eq('student_id', studentId) : lookup.is('student_id', null)
  const thread = await lookup.maybeSingle()
  if (thread.error) throw agentServerError('finding the thread', thread.error)
  if (!thread.data) return { ok: true, threadId: null, messages: [] }

  const [messages, proposals] = await Promise.all([
    readMessages(user, thread.data.id),
    user.from('agent_proposals').select('id, kind, student_id, rationale, payload, status, created_at').eq('thread_id', thread.data.id).order('created_at', { ascending: true }),
  ])
  if (messages.error) throw agentServerError('loading the history', messages.error)
  if (proposals.error) throw agentServerError('loading the proposals', proposals.error)

  const rows = (messages.data ?? []).slice().reverse() as RawMessage[]
  // The essays some turns were sent in, by name, for the caption "In Personal statement".
  const essayIds = [...new Set(rows.map((r) => r.essay_id).filter((id): id is string => Boolean(id)))]
  const names = new Map<string, string>()
  if (essayIds.length) {
    const docs = await user.from('documents').select('id, name').eq('firm_id', firmId).in('id', essayIds)
    for (const d of (docs.data ?? []) as { id: string; name: string }[]) names.set(d.id, d.name)
  }
  const visible = assemble(rows, proposals.data ?? [], names)
  return { ok: true, threadId: thread.data.id, messages: visible.slice(-VISIBLE_LIMIT) }
}

/** The thread's rows, with the essay each was sent in where the database has that column (the essay workspace's migration). */
async function readMessages(user: Db, threadId: string) {
  const withEssay = await user.from('agent_messages').select('id, role, content, created_at, essay_id').eq('thread_id', threadId).order('created_at', { ascending: false }).limit(RAW_LIMIT)
  if (!withEssay.error) return withEssay
  return user.from('agent_messages').select('id, role, content, created_at').eq('thread_id', threadId).order('created_at', { ascending: false }).limit(RAW_LIMIT)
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
      if (text) out.push({ id: row.id, role: 'user', text, sources: [], proposals: [], ...(essay ? { essay } : {}) })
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
