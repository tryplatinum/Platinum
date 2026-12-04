import type { AgentProposalKind, AgentProposalSource } from '../../shared/agent.js'
import type { Json } from '../../src/lib/database.types.js'
import type { AgentContext, CreatedProposal } from './types.js'
import { log } from '../log.js'

/**
 * Inserts a pending proposal with the service role, after the student has been
 * found with the counselor's own client in the counselor's firm. A student id
 * from anywhere else is refused before anything is written.
 */
export async function insertProposal(
  ctx: AgentContext,
  args: {
    kind: AgentProposalKind
    studentId: string
    payload: unknown
    rationale: string
    sources: AgentProposalSource[]
  },
): Promise<{ confirmation: string; proposal: CreatedProposal }> {
  if (ctx.studentId && args.studentId !== ctx.studentId) {
    throw new Error('This thread is for one student. Stay with that student, or open the general thread.')
  }
  const student = await ctx.user.from('students').select('id').eq('id', args.studentId).eq('firm_id', ctx.firmId).maybeSingle()
  if (student.error) {
    log.error('agent proposal student lookup failed', {}, student.error)
    throw new Error('Could not check that student. Nothing was saved.')
  }
  if (!student.data) throw new Error('That student is not in this firm. Nothing was saved.')
  // A parent a draft names must be one of this student's, read as the counselor. The database checks the same on write.
  for (const parentId of parentsNamed(args.payload)) {
    const parent = await ctx.user.from('parents').select('id').eq('id', parentId).eq('student_id', student.data.id).eq('firm_id', ctx.firmId).maybeSingle()
    if (parent.error) throw new Error('Could not check that parent. Nothing was saved.')
    if (!parent.data) throw new Error('That parent is not on this student’s record. Nothing was saved.')
  }

  const { data, error } = await ctx.service
    .from('agent_proposals')
    .insert({
      firm_id: ctx.firmId,
      student_id: student.data.id,
      thread_id: ctx.threadId,
      kind: args.kind,
      payload: args.payload as Json,
      rationale: args.rationale,
      sources: args.sources as unknown as Json,
      status: 'pending',
    })
    .select('id')
    .single()
  if (error || !data) {
    log.error('agent proposal insert failed', {}, error ?? 'no row')
    // 23514: the database's check on kind refused it, so this database has not had the migration
    // that added the kind (20261211000001_agent_proposal_kinds). Trying again cannot help.
    if (error?.code === '23514') {
      throw new Error(`This database does not accept a "${args.kind}" card yet: a migration has not been applied. Nothing was saved. Do not try again. Tell the counselor exactly that, and that they can do this themselves on the screen for now.`)
    }
    throw new Error('Could not save the proposal. Nothing was saved.')
  }
  const proposal: CreatedProposal = {
    id: data.id,
    kind: args.kind,
    studentId: args.studentId,
    rationale: args.rationale,
    sources: args.sources,
    payload: args.payload as Json,
  }
  ctx.createdProposals.push(proposal)
  return {
    confirmation: `Proposal saved for the counselor to review in the Inbox (${args.kind}). id=${proposal.id}`,
    proposal,
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Every parent a draft's payload names: parentId, ownerParentId, and a task change's patch.ownerParentId. A value that is not an id is named too, so it is refused. */
export function parentsNamed(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return []
  const p = payload as Record<string, unknown>
  const patch = p.patch && typeof p.patch === 'object' ? (p.patch as Record<string, unknown>) : {}
  return [p.parentId, p.ownerParentId, patch.ownerParentId].filter((v) => v !== undefined && v !== null && v !== '').map((v) => (typeof v === 'string' && UUID.test(v) ? v : '00000000-0000-0000-0000-000000000000'))
}
