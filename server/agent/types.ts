import type { SupabaseClient } from '@supabase/supabase-js'
import type { AgentProposalKind, AgentProposalSource } from '../../shared/agent.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import type { AppData } from '../../src/types.js'
import { log } from '../log.js'

export type Db = SupabaseClient<Database>

export interface AgentContext {
  firmId: string
  counselorId: string
  counselorName: string
  counselorFirstName: string
  firmName: string
  /** Null = general / roster thread. */
  studentId: string | null
  studentName?: string
  studentGradYear?: number
  threadId: string
  /** Counselor's own client — RLS applies. */
  user: Db
  /** Service role — inserts messages and proposals after membership is known. */
  service: Db
  /** Today's date in the firm's time zone, read once a turn (server/firmTime.ts). Absent only in checks: then the default zone's date. */
  today?: string
  /** Where the assistant was opened, checked on the server (run.ts). Absent means caseload. */
  mode?: import('../../shared/agent.js').AgentMode
  /** Essay mode: the essay it was opened on, read as the counselor before the turn began. */
  essay?: { id: string; name: string; studentId: string }
  /** Essay mode: the words the counselor has selected and the paragraph around them, as their editor sent them. Data. */
  selection?: { text: string; paragraph: string }
  /** Proposals created in this request. */
  createdProposals: CreatedProposal[]
  /** How this counselor works, read once a request as them (server/profilePrompt.ts). Absent means nothing is known. */
  profile?: import('../profile.js').ServerProfile
  /** The firm's caseload as the counselor can read it, loaded at most once a request (server/agent/tools.ts). */
  caseload?: Promise<AppData>
}

export interface CreatedProposal {
  id: string
  kind: AgentProposalKind
  studentId: string
  rationale: string
  sources: AgentProposalSource[]
  payload: Json
}

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string }

/** A database read in a tool failed. The model gets a plain sentence; the real error is logged here only. */
export function readFailed(tool: string, error: { message?: string }): ToolResult {
  log.error('agent tool read failed', { tool }, error)
  return { ok: false, error: 'Could not read that from the record.' }
}
