// One daily AI allowance per firm, with a share per person.
//
// Every model call the server makes for a firm takes one unit from that firm's
// allowance for the UTC day (AI_DAILY_LIMIT), through take_ai_budget() in the
// database (migration 20261215000012_ai_budget). In a firm with more than one
// member, one person may use only AI_MEMBER_SHARE percent of it, so one cannot
// use up the day for everyone; the student link and a Drive sync each count as
// one "person". The assistant's calls also count against its own daily number,
// AGENT_DAILY_LIMIT, which keeps the meaning it had.
//
// While the migration is not applied, the server does what it did before: the
// assistant counts against reserve_agent_call alone, and nothing else is
// counted. That is logged once.

import { AiError } from './claude.js'
import { env } from './env.js'
import { serviceClient } from './supabase.js'
import { AI_BUDGET_MESSAGE } from '../shared/contract.js'

/** Who a call is for: a member's user id, or one of the starts no person made. */
export type AiWho = string | 'student-link' | 'drive' | 'server'

/** The answer when the allowance is spent. The same sentence on every screen that calls AI. */
export class AiBudgetSpent extends AiError {
  constructor() {
    super('rate_limited', AI_BUDGET_MESSAGE, 429)
  }
}

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }> }

let warned = false
/** For checks: the client the allowance is taken with (the service client otherwise), and the warning reset. */
export const aiBudget = {
  client: undefined as Rpc | undefined,
  reset() {
    warned = false
    this.client = undefined
  },
}

const missing = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === 'PGRST202' || error.code === '42883' || /take_ai_budget/.test(error.message ?? '')))

/**
 * Takes one unit for `firmId` on behalf of `who`. True when it was taken.
 * `assistant` also takes one of the assistant's own daily calls.
 * A database error other than "not there yet" is not a reason to refuse: the call goes ahead, and the error is logged.
 */
export async function takeAi(firmId: string, who: AiWho, options: { assistant?: boolean; units?: number; client?: unknown } = {}): Promise<boolean> {
  const db = (aiBudget.client ?? (options.client as Rpc | undefined) ?? (serviceClient() as unknown as Rpc))
  const { data, error } = await db.rpc('take_ai_budget', {
    firm: firmId,
    who: String(who).slice(0, 64),
    units: options.units ?? 1,
    assistant: Boolean(options.assistant),
    firm_limit: env.aiDailyLimit(),
    share_percent: env.aiMemberShare(),
    assistant_limit: env.agentDailyLimit(),
  })
  if (!error) return data === true
  if (missing(error)) {
    if (!warned) {
      warned = true
      console.warn('[ai-budget] take_ai_budget is not in the database yet; counting the assistant only, as before.')
    }
    return options.assistant ? legacyAssistantCall(db, firmId) : true
  }
  console.error('[ai-budget] taking a unit failed:', error.code ?? '', error.message ?? '')
  return options.assistant ? legacyAssistantCall(db, firmId) : true
}

/** Before the migration: the assistant's own daily number, as reserve_agent_call kept it. */
async function legacyAssistantCall(db: Rpc, firmId: string): Promise<boolean> {
  const { data, error } = await db.rpc('reserve_agent_call', { firm: firmId, day_limit: env.agentDailyLimit() })
  if (error) throw new Error(`reserving a model call: ${error.message ?? 'unknown'}`)
  return data === true
}

/** takeAi, or throws AiBudgetSpent. */
export async function spendAi(firmId: string, who: AiWho, options: { assistant?: boolean; units?: number; client?: unknown } = {}): Promise<void> {
  if (!(await takeAi(firmId, who, options))) throw new AiBudgetSpent()
}
