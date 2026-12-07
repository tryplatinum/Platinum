// The counselor-facing assistant: one thread per student (plus general), tool
// rounds, proposals only, history + cost guard. Nothing is written or sent
// except pending proposals and message rows.

import Anthropic from '@anthropic-ai/sdk'
import type { AgentProposalOut, AgentTiming, AgentTurnSource } from '../../shared/agent.js'
import { modelName } from '../claude.js'
import { agentSystemPrompt } from '../prompts.js'
import type { Json } from '../../src/lib/database.types.js'
import type { AgentPage } from '../../shared/agent.js'
import { pageLine } from './page.js'
import { clearProgress, setProgress, stepFor } from './progress.js'
import { dedupeSources, sourcesFromTool } from './sources.js'
import { MENTION_TOOL, MENTION_TOOL_NAME, noticedFor, onlyMentions, recordMention } from '../observations.js'
import { profileBlock, profileFor } from '../profilePrompt.js'
import { buildStudentHeader } from './summary.js'
import { DEFAULT_TIME_ZONE, dayIn } from '../../shared/consent.js'
import { formatAnswer } from './format.js'
import { ESSAY_ECHO_NOTE, removeEssayEcho } from '../../shared/essayGuard.js'
import { joinAssistantText } from './text.js'
import { AGENT_TOOLS, runTool } from './tools.js'
import { essaysToGuard, modeSection, offered, toolsFor } from './essayMode.js'
import { readEssayDoc } from '../essays/read.js'
import type { AgentMode } from '../../shared/agent.js'
import type { AgentContext, CreatedProposal, Db } from './types.js'
import { env } from '../env.js'
import { log } from '../log.js'
import { AGENT_MIN_ROUND_MS, AGENT_TURN_MS, MODEL_CLIENT } from '../timeouts.js'
import { anthropicClient } from '../anthropicClient.js'
import { takeAi } from '../aiBudget.js'
import { AI_BUDGET_MESSAGE } from '../../shared/contract.js'

/** What the counselor reads when the model declines a request. */
export const REFUSED_REPLY = 'The assistant declined this request, so nothing was drafted. Ask it another way, or write it yourself.'

export class AgentHttpError extends Error {
  status: number
  code: string
  constructor(code: string, message: string, status: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** What the browser is told when the server fails. The real error is logged here only. */
export const AGENT_SERVER_MESSAGE = 'Something went wrong. Try again.'

/** Logs what failed and returns the fixed error for the browser. Database text never reaches the caller. */
export function agentServerError(doing: string, error?: { message?: string } | null): AgentHttpError {
  log.error(`agent ${doing}`, {}, error ?? undefined)
  return new AgentHttpError('server', AGENT_SERVER_MESSAGE, 500)
}

/** Tool calls run in one turn, across every round. A turn that asks for more is told to answer with what it has. */
export const MAX_TOOL_CALLS_PER_TURN = 24

export const FULL_REPLY_TOKENS = 4_000
const SHORT_REPLY_TOKENS = 200

/** True when the reply ran out of room while it was still writing a tool call. Such a call must not be run. */
export function cutOffInToolCall(response: Pick<Anthropic.Message, 'stop_reason' | 'content'>): boolean {
  return response.stop_reason === 'max_tokens' && response.content.some((block) => block.type === 'tool_use')
}

const maxRounds = () => env.agentMaxRounds()

/**
 * Takes one model call from the firm's daily AI allowance, as the counselor who asked, and one of the
 * assistant's own calls (AGENT_DAILY_LIMIT). False when either is spent (server/aiBudget.ts).
 */
async function reserveCall(service: Db, firmId: string, counselorId: string): Promise<boolean> {
  try {
    return await takeAi(firmId, counselorId, { assistant: true, client: service })
  } catch (error) {
    throw agentServerError('reserving a model call', error instanceof Error ? error : null)
  }
}

async function loadCounselorName(user: Db, userId: string): Promise<{ name: string; firstName: string }> {
  const { data } = await user.from('firm_members').select('display_name').eq('user_id', userId).maybeSingle()
  const name = data?.display_name?.trim() || 'Counselor'
  const firstName = name.split(/\s+/)[0] || name
  return { name, firstName }
}

/** The firm's name and time zone, in one read. An unknown or missing zone is the default, never UTC. */
async function loadFirm(user: Db, firmId: string): Promise<{ name: string; timeZone: string }> {
  try {
    const { data, error } = await user.from('firms').select('name, time_zone').eq('id', firmId).maybeSingle()
    if (error || !data) return { name: '', timeZone: DEFAULT_TIME_ZONE }
    const zone = typeof data.time_zone === 'string' && data.time_zone ? data.time_zone : DEFAULT_TIME_ZONE
    return { name: data.name?.trim() || '', timeZone: zone }
  } catch {
    return { name: '', timeZone: DEFAULT_TIME_ZONE }
  }
}

async function ensureThread(service: Db, firmId: string, counselorId: string, studentId: string | null): Promise<string> {
  let q = service.from('agent_threads').select('id').eq('firm_id', firmId).eq('counselor_id', counselorId)
  q = studentId ? q.eq('student_id', studentId) : q.is('student_id', null)
  const existing = await q.maybeSingle()
  if (existing.error) throw agentServerError('finding the thread', existing.error)
  if (existing.data?.id) return existing.data.id
  const title = studentId ? null : 'General'
  const { data, error } = await service
    .from('agent_threads')
    .insert({ firm_id: firmId, counselor_id: counselorId, student_id: studentId, title })
    .select('id')
    .single()
  if (error || !data) throw agentServerError('opening the thread', error)
  return data.id
}

/** How many stored rows of a thread a turn is given. */
const HISTORY_ROWS = 80

async function loadHistory(service: Db, threadId: string, day?: { zone: string; today: string }): Promise<Anthropic.MessageParam[]> {
  // The newest rows, then put back in order. Taking the oldest instead meant a
  // long thread stopped at its 80th row for good: the assistant never saw
  // anything later, and when that row was a tool call whose result was the
  // 81st, every later turn was refused by the API.
  const { data, error } = await service
    .from('agent_messages')
    .select('role, content, created_at')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
    .limit(HISTORY_ROWS)
  if (error) throw agentServerError('loading the history', error)
  const messages: Anthropic.MessageParam[] = []
  for (const row of [...(data ?? [])].reverse()) {
    const content = row.content as Anthropic.MessageParam['content']
    // Tool rows are stored separately. The API expects them as the next user message.
    if (row.role === 'tool') messages.push({ role: 'user', content })
    else if (row.role === 'user') messages.push({ role: 'user', content: day ? withDayMark(content, row.created_at, day) : content })
    else if (row.role === 'assistant') {
      const kept = withoutThinking(content)
      if (typeof kept === 'string' ? kept : kept.length > 0) messages.push({ role: 'assistant', content: kept })
    }
  }
  return wellFormedHistory(messages)
}

/**
 * A question from an earlier day, marked with its date. The panel shows the
 * counselor only today's conversation, so the assistant must know which turns
 * the counselor no longer sees. Only the request is marked; nothing stored changes.
 */
export function withDayMark(content: Anthropic.MessageParam['content'], at: string, day: { zone: string; today: string }): Anthropic.MessageParam['content'] {
  const on = dayIn(day.zone, new Date(at))
  if (on >= day.today) return content
  const mark = { type: 'text' as const, text: `[Earlier conversation, ${on}]` }
  return typeof content === 'string' ? [mark, { type: 'text', text: content }] : [mark, ...content]
}

const blocksOf = (message: Anthropic.MessageParam) => (Array.isArray(message.content) ? message.content : [])
const toolUseIds = (message: Anthropic.MessageParam) => blocksOf(message).flatMap((block) => (block.type === 'tool_use' ? [block.id] : []))
const toolResultIds = (message: Anthropic.MessageParam) => blocksOf(message).flatMap((block) => (block.type === 'tool_result' ? [block.tool_use_id] : []))

/**
 * A history the API will accept, whatever was stored. It starts at something
 * the counselor said, and every tool call is followed at once by its results.
 * A call left without its result (the window cut between them, or a request
 * that died after the call was saved) loses the call and keeps its words; a
 * result without its call is dropped. One broken row never locks a thread.
 */
export function wellFormedHistory(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const start = messages.findIndex((message) => message.role === 'user' && toolResultIds(message).length === 0)
  if (start < 0) return []
  const out: Anthropic.MessageParam[] = []
  const rows = messages.slice(start)
  for (let i = 0; i < rows.length; i++) {
    const message = rows[i]
    if (message.role === 'assistant') {
      const calls = toolUseIds(message)
      if (calls.length === 0) {
        out.push(message)
        continue
      }
      const next = rows[i + 1]
      const answered = next?.role === 'user' ? toolResultIds(next) : []
      if (calls.every((id) => answered.includes(id)) && answered.every((id) => calls.includes(id))) {
        out.push(message, next)
        i += 1
        continue
      }
      const words = blocksOf(message).filter((block) => block.type !== 'tool_use')
      if (words.length > 0) out.push({ role: 'assistant', content: words })
      continue
    }
    // A user row: results with no call before them are dropped (a matched pair was taken above).
    if (toolResultIds(message).length > 0) continue
    out.push(message)
  }
  return out
}

/**
 * An assistant turn without its thinking blocks. A thinking block is signed
 * against the system prompt it was made under, and that prompt carries a live
 * summary of the student, so a finished turn's thinking cannot be replayed
 * once the record changes. Only the request that made it may send it back,
 * while its own tool loop continues.
 */
function withoutThinking<C extends Anthropic.MessageParam['content'] | Anthropic.ContentBlock[]>(content: C): C {
  if (!Array.isArray(content)) return content
  return content.filter((block) => block.type !== 'thinking' && block.type !== 'redacted_thinking') as C
}

async function saveMessage(
  service: Db,
  args: {
    threadId: string
    firmId: string
    role: 'user' | 'assistant' | 'tool'
    content: unknown
    inputTokens?: number
    outputTokens?: number
    /** The essay a turn was sent in, in essay mode. Left off otherwise, so a database without that column is untouched. */
    essayId?: string
  },
): Promise<void> {
  const { error } = await service.from('agent_messages').insert({
    thread_id: args.threadId,
    firm_id: args.firmId,
    role: args.role,
    content: args.content as Json,
    input_tokens: args.inputTokens ?? null,
    output_tokens: args.outputTokens ?? null,
    ...(args.essayId ? { essay_id: args.essayId } : {}),
  })
  if (error) throw agentServerError('saving a message', error)
}

function textFrom(content: Anthropic.ContentBlock[]): string {
  return joinAssistantText(content.filter((block): block is Anthropic.TextBlock => block.type === 'text').map((block) => block.text))
}

/** The essay text a get_essay call gave the model, from its result; none when it failed or gave no text. */
export function essayTextOf(name: string, result: { ok: boolean; data?: unknown }): string | undefined {
  if ((name !== 'get_essay' && name !== 'get_student_essays') || !result.ok) return undefined
  const data = result.data as { text?: unknown; textOf?: { text?: unknown } } | undefined
  const text = name === 'get_essay' ? data?.text : data?.textOf?.text
  // The text comes inside its data tag; the guard reads the words alone.
  const words = typeof text === 'string' ? text.replace(/^<essay_text>\n?/, '').replace(/\n?<\/essay_text>$/, '') : ''
  return words.trim() ? words : undefined
}

/**
 * The model's text blocks with every run of essay text taken out
 * (removeEssayEcho), once get_essay has run this turn. Other blocks are kept
 * as they are. `removed` says whether anything was taken out.
 */
export function withoutEssayEcho(content: Anthropic.ContentBlock[], essays: readonly string[]): { content: Anthropic.ContentBlock[]; removed: boolean } {
  if (!essays.length) return { content, removed: false }
  let removed = false
  const next = content.map((block) => {
    if (block.type !== 'text') return block
    const clean = removeEssayEcho(block.text, essays)
    if (!clean.removed) return block
    removed = true
    return { ...block, text: clean.text }
  })
  return { content: next, removed }
}

export interface AgentRunResult {
  threadId: string
  reply: string
  proposals: AgentProposalOut[]
  /** Records the tools returned this turn. Not taken from the model's text. */
  sources: AgentTurnSource[]
  timing: AgentTiming
}

export async function runAgent(args: {
  user: Db
  service: Db
  firmId: string
  counselorId: string
  studentId: string | null
  message: string
  requestId?: string
  /** Where the counselor is. Already checked against the fixed list of routes; the item is looked up again here. */
  page?: AgentPage
  /** Ids of the caller's own observations the assistant may know of. Read here as the caller; never text from the browser. */
  noticed?: string[]
  /** Where the assistant was opened. 'essay' needs the essay's id; both are checked here, never trusted from the browser. */
  mode?: AgentMode
  essayId?: string
  selection?: { text: string; paragraph: string }
  /** The model client. Only offline checks pass one (a stand-in that answers as the model would); the server makes its own. */
  anthropic?: Pick<Anthropic, 'messages'>
}): Promise<AgentRunResult> {
  if (!env.anthropicKey()) {
    throw new AgentHttpError('no_key', 'Drafting with AI is not working on this server right now. Please try again later.', 503)
  }

  // The budget is taken before anything is written and before the model is called.
  // Opening the thread is the first write, and it waits for that reservation.
  // The firm read stays in this batch. Its date is worked out from that row, once, before the header.
  const started = Date.now()
  const [reserved, counselor, firm, page, profile] = await Promise.all([
    reserveCall(args.service, args.firmId, args.counselorId),
    loadCounselorName(args.user, args.counselorId),
    loadFirm(args.user, args.firmId),
    pageLine(args.user, args.firmId, args.page, args.studentId).catch(() => ''),
    profileFor({ client: args.user, firmId: args.firmId, userId: args.counselorId }),
  ])
  if (!reserved) {
    throw new AgentHttpError('rate_limited', AI_BUDGET_MESSAGE, 429)
  }
  const firmName = firm.name
  const today = dayIn(firm.timeZone)

  const note = (step: string) => {
    if (args.requestId) setProgress(args.requestId, args.counselorId, step)
  }

  // The firm's date, not the server's: on a server in UTC a US evening is already tomorrow.
  // The thread is opened only after the student is known to be in this firm, so a
  // refused request for another firm's student leaves no thread behind.
  const packed = args.studentId ? await buildStudentHeader(args.user, args.firmId, args.counselorId, args.studentId, today) : null
  let studentName: string | undefined
  let studentGradYear: number | undefined
  let studentOnboarded: string | undefined
  let header = ''
  if (args.studentId) {
    if (!packed?.student) throw new AgentHttpError('not_found', 'Student not found.', 404)
    studentName = `${packed.student.first_name} ${packed.student.last_name}`
    studentGradYear = packed.student.grad_year
    studentOnboarded = packed.student.onboarded_on
    header = packed.text
  }
  // Essay mode is checked before anything is written: the essay must be one this counselor can read, and this student's.
  const mode: AgentMode = args.mode === 'essay' ? 'essay' : 'caseload'
  let essay: { id: string; name: string; studentId: string; prompt?: string; wordLimit?: number; status?: string } | undefined
  if (mode === 'essay') {
    if (!args.essayId || !args.studentId) throw new AgentHttpError('bad_request', 'Essay mode needs the essay and its student.', 400)
    const doc = await readEssayDoc(args.user, args.firmId, args.essayId).catch(() => undefined)
    if (!doc || doc.studentId !== args.studentId) throw new AgentHttpError('not_found', 'Essay not found.', 404)
    essay = { id: doc.id, name: doc.name, studentId: doc.studentId, prompt: doc.prompt || undefined, wordLimit: doc.wordLimit, status: doc.status }
  }
  const threadId = await ensureThread(args.service, args.firmId, args.counselorId, args.studentId)

  const ctx: AgentContext = {
    firmId: args.firmId,
    counselorId: args.counselorId,
    counselorName: counselor.name,
    counselorFirstName: counselor.firstName,
    firmName,
    studentId: args.studentId,
    studentName,
    studentGradYear,
    threadId,
    user: args.user,
    service: args.service,
    createdProposals: [],
    today,
    mode,
    ...(essay ? { essay: { id: essay.id, name: essay.name, studentId: essay.studentId } } : {}),
    ...(essay && args.selection?.text.trim() ? { selection: args.selection } : {}),
  }
  // In essay mode every answer passes the echo guard, whether or not a tool read the essay this turn.
  // The words selected in the editor go in too: a Google Doc's newest words can be ahead of Platinum's last copy.
  let guarded: string[] = []
  if (essay) {
    try {
      guarded = [...(await essaysToGuard(ctx, essay.studentId)), ...(args.selection ? [args.selection.text, args.selection.paragraph].filter((t) => t.trim()) : [])]
    } catch {
      throw new AgentHttpError('server', 'The essay could not be read just now, so the assistant did not answer. Try again.', 503)
    }
  }

  ctx.profile = profile
  const caller = { client: args.user, firmId: args.firmId, userId: args.counselorId }
  const [history, noticed] = await Promise.all([
    loadHistory(args.service, threadId, { zone: firm.timeZone, today }),
    noticedFor(caller, args.noticed, ctx.profile),
    saveMessage(args.service, {
      threadId,
      firmId: args.firmId,
      role: 'user',
      content: [{ type: 'text', text: args.message }],
      essayId: essay?.id,
    }),
  ])

  const messages: Anthropic.MessageParam[] = [...history, { role: 'user', content: args.message }]
  const turn = { handles: noticed.handles, mentioned: new Set<string>(), proposed: false }
  const offeredTools = toolsFor(mode, AGENT_TOOLS)
  const tools = noticed.text ? [...offeredTools, MENTION_TOOL] : offeredTools
  const system = agentSystemPrompt({
    counselorName: counselor.name,
    counselorFirstName: counselor.firstName,
    student: args.studentId
      ? { name: studentName!, gradYear: studentGradYear!, onboardedOn: studentOnboarded, header }
      : null,
    page,
    today,
    profile: profileBlock(ctx.profile, 'assistant', { studentId: args.studentId ?? undefined, today }),
    observations: noticed.text,
    mode: modeSection(mode, essay),
  })

  const startupMs = Date.now() - started
  const client = args.anthropic ?? anthropicClient()
  const model = modelName()
  const rounds = maxRounds()
  let reply = ''
  let hitRoundCap = false
  let outOfBudget = false
  let outOfTime = false
  // The whole turn must answer inside the route's 120 seconds (server/timeouts.ts).
  const turnEnds = Date.now() + AGENT_TURN_MS
  const turnSources: AgentTurnSource[] = []
  let toolCalls = 0
  const timing: AgentTiming = { rounds: 0, models: [], tools: [] }
  // The essay text get_essay gave the model this turn. Once there is any, every reply is checked against it before it is saved or returned.
  const essaysRead: string[] = [...guarded]
  let essayRemoved = false

  try {
  for (let round = 0; round < rounds; round++) {
    if (round > 0 && turnEnds - Date.now() < AGENT_MIN_ROUND_MS) {
      outOfTime = true
      break
    }
    if (round > 0 && !(await reserveCall(args.service, args.firmId, args.counselorId))) {
      outOfBudget = true
      break
    }
    note('Writing a reply…')
    let response: Anthropic.Message
    const modelStarted = Date.now()
    // After a proposal, the reply is one or two sentences. A long cap is what
    // made the model restate the message and translate it.
    const shortCap = ctx.createdProposals.length > 0
    const ask = (maxTokens: number) =>
      client.messages.create({
        model,
        max_tokens: maxTokens,
        // The loop picks tools and writes short drafts. Thinking made a 50-word
        // draft cost over 1,000 output tokens and most of the wait. On this model
        // "between_tools" is thinking off: no thinking before a reply, only short
        // notes between tool calls, which come back as thinking blocks.
        thinking: { type: 'between_tools' },
        system,
        tools,
        messages,
      }, { timeout: Math.min(MODEL_CLIENT.timeout, Math.max(5_000, turnEnds - Date.now())), maxRetries: 0 })
    try {
      response = await ask(shortCap ? SHORT_REPLY_TOKENS : FULL_REPLY_TOKENS)
      // A counselor can ask for several drafts in one turn. The next draft does
      // not fit in the short cap, so it arrives cut off with fields missing and
      // the tool refuses it, round after round. Ask again with room to finish.
      if (shortCap && cutOffInToolCall(response)) {
        log.debug('agent tool call cut off by the short cap; asking again with the full one')
        response = await ask(FULL_REPLY_TOKENS)
      }
    } catch (error) {
      log.error('agent claude error', {}, error)
      throw new AgentHttpError('upstream', 'The assistant could not reach Claude. Please try again.', 502)
    }
    const modelMs = Date.now() - modelStarted
    timing.rounds += 1
    timing.models.push({
      ms: modelMs,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    })
    log.debug('agent model round', { round: round + 1, ms: modelMs, tokensIn: response.usage.input_tokens, tokensOut: response.usage.output_tokens })

    // After a round in which get_essay ran, the reply may not repeat the essay. Taken out before it is saved, so the thread never shows it either.
    const checked = withoutEssayEcho(response.content, essaysRead)
    if (checked.removed) {
      essayRemoved = true
      response = { ...response, content: checked.content }
    }

    // Thinking is never saved: a later turn could not send it back (see withoutThinking).
    await saveMessage(args.service, {
      threadId,
      firmId: args.firmId,
      role: 'assistant',
      content: withoutThinking(response.content),
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    })

    messages.push({ role: 'assistant', content: response.content })
    reply = textFrom(response.content) || reply
    // The model declined. Say so, rather than the empty-turn line that reads as if it had finished.
    if (response.stop_reason === 'refusal') {
      reply = REFUSED_REPLY
      break
    }

    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
    if (toolUses.length === 0 || response.stop_reason === 'end_turn') break

    // A proposal in this reply, or earlier in the turn, means no noticed line may be recorded as said.
    if (toolUses.some((use) => use.name.startsWith('propose_')) || ctx.createdProposals.length > 0) turn.proposed = true
    // The reply that adds an "Also, …" sentence and records it is the answer: its call is run and closed, and no further round is asked for.
    const mentionOnly = onlyMentions(toolUses.map((use) => use.name))

    if (round === rounds - 1 && !mentionOnly) {
      hitRoundCap = true
      break
    }

    note(stepFor(toolUses.map((use) => use.name)))
    const settled = await Promise.all(
      toolUses.map(async (use) => {
        const started = Date.now()
        // At most MAX_TOOL_CALLS_PER_TURN calls are run in one turn, however many the model asks for. The rest are answered, not run.
        toolCalls += 1
        const result =
          toolCalls > MAX_TOOL_CALLS_PER_TURN
            ? { ok: false as const, error: `Stopped: at most ${MAX_TOOL_CALLS_PER_TURN} tool calls in one turn. Answer with what you have.` }
            : use.name === MENTION_TOOL_NAME
              ? await recordMention(caller, turn, use.input)
              : !offered(mode, use.name)
                ? { ok: false as const, error: mode === 'essay' ? 'That is done from Today, not from an essay. Say so in one line and offer propose_follow_up.' : 'That is done on the essay’s page. Say so and point to it: "Open in the essay".' }
                : await runTool(ctx, use.name, use.input)
        const ms = Date.now() - started
        return { use, result, ms }
      }),
    )
    const toolResults: Anthropic.ToolResultBlockParam[] = []
    for (const { use, result, ms } of settled) {
      timing.tools.push({ name: use.name, ms })
      log.debug('agent tool', { tool: use.name, ms, outcome: result.ok ? 'ok' : 'failed' })
      if (result.ok) turnSources.push(...sourcesFromTool(use.name, result.data))
      const essayText = essayTextOf(use.name, result)
      if (essayText) essaysRead.push(essayText)
      const body = result.ok ? result.data : { error: result.error }
      toolResults.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: JSON.stringify(body),
        is_error: !result.ok,
      })
    }

    await saveMessage(args.service, {
      threadId,
      firmId: args.firmId,
      role: 'tool',
      content: toolResults,
    })
    messages.push({ role: 'user', content: toolResults })
    if (mentionOnly) break

    // A brief, a brainstorm or a drafted message's confirmation is the reply. Skip the model call that would restate it.
    if (settled.length === 1 && settled[0].result.ok) {
      const answer = formatAnswer(settled[0].use.name, settled[0].result.data)
      const cleaned = answer && essaysRead.length ? removeEssayEcho(answer, essaysRead) : undefined
      if (cleaned?.removed) essayRemoved = true
      const formatted = cleaned ? cleaned.text : answer
      if (formatted) {
        reply = formatted
        await saveMessage(args.service, {
          threadId,
          firmId: args.firmId,
          role: 'assistant',
          content: [{ type: 'text', text: formatted }],
        })
        messages.push({ role: 'assistant', content: formatted })
        break
      }
    }
  }

  if (hitRoundCap || outOfBudget || outOfTime) {
    const note = outOfBudget
      ? `${AI_BUDGET_MESSAGE} Check the Inbox for anything I drafted before it ran out.`
      : outOfTime
        ? 'I ran out of time for this turn before I could finish. Ask me to continue, or narrow the question.'
        : 'I hit the tool-round limit for this turn before I could finish. Ask me to continue, or narrow the question.'
    reply = reply ? `${reply}\n\n${note}` : note
    // A tool call that was not run still has to be closed, or the next turn is rejected.
    const last = messages[messages.length - 1]
    if (last?.role === 'assistant' && Array.isArray(last.content)) {
      const pending = last.content.filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
      if (pending.length > 0) {
        const closed: Anthropic.ToolResultBlockParam[] = pending.map((use) => ({
          type: 'tool_result',
          tool_use_id: use.id,
          content: JSON.stringify({ error: 'Stopped: tool-round limit for this turn.' }),
          is_error: true,
        }))
        await saveMessage(args.service, { threadId, firmId: args.firmId, role: 'tool', content: closed })
      }
    }
    await saveMessage(args.service, {
      threadId,
      firmId: args.firmId,
      role: 'assistant',
      content: [{ type: 'text', text: note }],
    })
  }

  if (essayRemoved) {
    reply = reply.trim() ? `${reply}\n\n${ESSAY_ECHO_NOTE}` : ESSAY_ECHO_NOTE
    await saveMessage(args.service, { threadId, firmId: args.firmId, role: 'assistant', content: [{ type: 'text', text: ESSAY_ECHO_NOTE }] })
  }

  if (!reply) reply = 'I have nothing further to add. Check the Inbox if I drafted anything.'

  const modelMs = timing.models.reduce((sum, row) => sum + row.ms, 0)
  const toolMs = timing.tools.reduce((sum, row) => sum + row.ms, 0)
  log.debug('agent timing', { round: timing.rounds, startupMs, modelMs, toolMs, tools: timing.tools.map((row) => row.name) })

  await args.service.from('agent_threads').update({ updated_at: new Date().toISOString() }).eq('id', threadId)

  return {
    threadId,
    reply,
    proposals: ctx.createdProposals.map(toOut),
    sources: dedupeSources(turnSources),
    timing,
  }
  } finally {
    if (args.requestId) clearProgress(args.requestId)
  }
}

function toOut(p: CreatedProposal): AgentProposalOut {
  return {
    id: p.id,
    kind: p.kind,
    studentId: p.studentId,
    rationale: p.rationale,
    sources: p.sources,
    payload: p.payload,
  }
}
