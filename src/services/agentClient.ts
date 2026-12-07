// The browser's view of the assistant. The panel calls this and nothing else.
// The default is POST/GET /api/agent. Set VITE_AGENT_MOCK=true to use the canned
// client for offline UI work. The assistant proposes. This client never approves.

import { AGENT_ENDPOINT } from '../../shared/constants'
import { AI_BUDGET_MESSAGE } from '../../shared/contract'
import { AgentHistorySchema, AgentResponseSchema, type AgentDay, type AgentHistory, type AgentResponse, type AgentPage } from '../../shared/agent'
import { z } from 'zod'
import { accessToken } from '../store/session'
import { mockAgentClient } from './agentClient.mock'
import { withRef } from '../lib/requestRef'

export type { AgentHistory, AgentHistoryMessage, AgentHistoryProposal, AgentProposalKind, AgentProposalOut, AgentProposalStatus, AgentResponse, AgentTurnSource } from '../../shared/agent'

/** The server answered. The panel shows `message` inline. Retry is for 5xx only. */
export class AgentRequestError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'AgentRequestError'
    this.status = status
  }
}

/** The request never got a response. The panel shows this with Retry. */
export class AgentNetworkError extends Error {
  constructor(message = 'The assistant could not be reached.') {
    super(message)
    this.name = 'AgentNetworkError'
  }
}

export interface EssayModeOptions {
  essayId: string
  selection?: { text: string; paragraph: string }
}

export interface AgentClient {
  /** Send one counselor message. `studentId` null is the general thread. `requestId` lets the panel poll progress. */
  send(studentId: string | null, message: string, requestId?: string, page?: AgentPage, /** Ids of the counselor's own observations the assistant may know of (at most three). */ noticed?: string[], /** Essay mode: the essay the Assistant tab is on, and what is selected in it. The server checks the essay. */ essay?: EssayModeOptions): Promise<AgentResponse>
  /** The saved thread for this page. Empty when this counselor has not written here yet. */
  /** With `day`, only that day of the thread ("today" or a date in the firm's zone) and the earlier days it has. */
  loadThread(studentId: string | null, day?: AgentDay): Promise<AgentHistory>
  /** The step label for a request still running, or null. */
  progress(requestId: string): Promise<string | null>
}

const TIMEOUT_MS = 120_000

async function withToken(run: (token: string) => Promise<Response>): Promise<Response> {
  const token = await accessToken()
  if (!token) throw new AgentRequestError(401, 'Sign in again to use the assistant.')
  let response: Response
  try {
    response = await run(token)
  } catch {
    throw new AgentNetworkError()
  }
  if (response.status !== 401) return response
  const fresh = await accessToken(true)
  if (!fresh) throw new AgentRequestError(401, 'Sign in again to use the assistant.')
  try {
    return await run(fresh)
  } catch {
    throw new AgentNetworkError()
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function messageOf(status: number, body: unknown): string {
  if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' && body.message.trim()) return body.message
  if (status === 429) return AI_BUDGET_MESSAGE
  if (status === 401) return 'Sign in again to use the assistant.'
  return 'Something went wrong in the assistant. Please try again.'
}

/** The answer when it is a success of the expected shape; otherwise the sentence for the failure. */
function asOk<T extends { ok: true }>(status: number, body: unknown, schema: z.ZodType<T>): T {
  if (body && typeof body === 'object' && 'ok' in body && body.ok === true) {
    // Checked against the schema, then handed on as it came, so a field the schema does not name is not lost.
    if (schema.safeParse(body).success) return body as T
    throw new AgentRequestError(status, 'The assistant answered in a shape the app cannot read. Try again.')
  }
  throw new AgentRequestError(status, withRef(messageOf(status, body), { status, headers: new Headers() }, body))
}

const realAgentClient: AgentClient = {
  async send(studentId, message, requestId, page, noticed, essay) {
    const response = await withToken((token) =>
      fetch(AGENT_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        // `page` is a route from a fixed list and at most one record's id. The server looks the record up itself.
        body: JSON.stringify({ studentId, message, requestId, page, ...(noticed?.length ? { noticed } : {}), ...(essay ? { mode: 'essay', essayId: essay.essayId, ...(essay.selection ? { selection: essay.selection } : {}) } : {}) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    )
    return asOk(response.status, await readJson(response), AgentResponseSchema)
  },

  async progress(requestId) {
    const response = await withToken((token) =>
      fetch(`${AGENT_ENDPOINT}?progress=${encodeURIComponent(requestId)}`, {
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    )
    const body = asOk(response.status, await readJson(response), z.object({ ok: z.literal(true), step: z.string().nullable() }))
    return body.step
  },

  async loadThread(studentId, day) {
    const query = `studentId=${encodeURIComponent(studentId ?? 'null')}${day ? `&day=${encodeURIComponent(day)}` : ''}`
    const response = await withToken((token) =>
      fetch(`${AGENT_ENDPOINT}?${query}`, {
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    )
    return asOk(response.status, await readJson(response), AgentHistorySchema)
  },
}

/** `VITE_AGENT_MOCK=true` keeps the canned client for offline UI work. Never in a production build. */
export const AGENT_MOCK = import.meta.env.VITE_AGENT_MOCK === 'true' && !import.meta.env.PROD
const agentClient: AgentClient = AGENT_MOCK ? mockAgentClient : realAgentClient

/** English for one approval card. The server reuses a stored translation when it has one. */
export async function translateProposal(proposalId: string): Promise<string> {
  if (AGENT_MOCK) return 'English translation.'
  const response = await withToken((token) =>
    fetch('/api/translate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ proposalId }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
  )
  const body = asOk(response.status, await readJson(response), z.object({ ok: z.literal(true), bodyEn: z.string() }))
  return body.bodyEn
}

export default agentClient
export { agentClient }
