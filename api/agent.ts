// /api/agent — counselor-facing assistant. Authenticated; reads with the
// counselor's token (RLS); inserts messages and proposals with the service role
// after membership is checked. Every write that affects students is a pending
// proposal. Nothing is sent from here.
//
//   GET  ?studentId=     this counselor's thread for one student, or the general one
//   GET  ?studentId=&day= only one day of it ("today" or 2026-12-06, the firm's date), with the earlier days listed
//   GET  ?progress=      what the running request is doing, for the panel
//   POST { studentId, message, requestId?, page?, noticed? }
//
// The front door (server/http.ts) caps the body, checks it is JSON and has no
// key the request does not take, limits by address and by person, and shapes
// every refusal.

import { z } from 'zod'
import { AgentDaySchema, AgentRequestSchema, type AgentErrorCode } from '../shared/agent.js'
import { loadAgentThread } from '../server/agent/history.js'
import { readProgress } from '../server/agent/progress.js'
import { AGENT_SERVER_MESSAGE, AgentHttpError, runAgent } from '../server/agent/run.js'
import { HttpError, failure, member, ok, route } from '../server/http.js'
import { serviceClient } from '../server/supabase.js'

export const config = { maxDuration: 120 }

const MAX_PER_USER = 40
const MAX_PER_ADDRESS = 120
const MAX_BYTES = 20_000
/** Thread loads and progress polls per person per five minutes. The panel polls about once a second while it waits. */
const MAX_READS_PER_USER = 600

const errors = (error: unknown) => (error instanceof AgentHttpError ? failure(error.status, error.code as AgentErrorCode, error.message) : undefined)
const NOT_CONFIGURED: [string, string] = ['not_configured', 'The server has no Supabase settings, so it cannot run the assistant.']

const QUERY = z.object({
  studentId: z.string().max(64).optional(),
  progress: z.uuid().optional(),
  day: AgentDaySchema.optional(),
})

/** This counselor's thread for one student, or the general thread when studentId is null. */
export const GET = route(
  {
    name: 'agent',
    method: 'GET',
    query: QUERY,
    limit: { address: MAX_READS_PER_USER * 2, key: 'agent-read-addr' },
    needs: ['auth'],
    messages: { notConfigured: NOT_CONFIGURED, invalid: ['bad_request', 'Invalid request: studentId or day.'], server: ['server', AGENT_SERVER_MESSAGE] },
    errors,
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_READS_PER_USER, userKey: 'agent-read', unauthorized: 'Sign in again to use the assistant.' })
    if (ctx.query.progress) return ok({ ok: true, step: readProgress(ctx.query.progress, caller.userId) })
    const raw = ctx.query.studentId
    let studentId: string | null = null
    if (raw !== undefined && raw !== '' && raw !== 'null') {
      const parsed = AgentRequestSchema.shape.studentId.safeParse(raw)
      if (!parsed.success || parsed.data === null) throw new HttpError(400, 'bad_request', 'Invalid request: studentId.')
      studentId = parsed.data
    }
    return ok(await loadAgentThread(caller.client, caller.firmId, caller.userId, studentId, ctx.query.day))
  },
)

export const POST = route(
  {
    name: 'agent',
    method: 'POST',
    maxBytes: MAX_BYTES,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth', 'service'],
    messages: {
      tooLarge: ['bad_request', 'That message is too long.'],
      notConfigured: NOT_CONFIGURED,
      rateLimited: ['rate_limited', 'Too many assistant requests. Wait a few minutes and try again.'],
      server: ['server', AGENT_SERVER_MESSAGE],
    },
    errors,
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'user', unauthorized: 'Sign in again to use the assistant.' })
    const parsed = AgentRequestSchema.safeParse(ctx.raw)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      throw new HttpError(400, 'bad_request', `Invalid request: ${first?.path.join('.') || 'body'}.`)
    }
    const body = ctx.body(AgentRequestSchema, { invalid: ['bad_request', 'Invalid request: a field the assistant does not take.'] })

    const result = await runAgent({
      user: caller.client,
      service: serviceClient(),
      firmId: caller.firmId,
      counselorId: caller.userId,
      studentId: body.studentId,
      message: body.message.trim(),
      requestId: body.requestId,
      page: body.page,
      noticed: body.noticed,
      mode: body.mode,
      essayId: body.essayId,
      selection: body.selection,
    })
    return ok({ ok: true, threadId: result.threadId, reply: result.reply, proposals: result.proposals, sources: result.sources, timing: result.timing })
  },
)
