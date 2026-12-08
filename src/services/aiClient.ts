// Talks to the AI server function, /api/ai. Only services/ai.ts uses this.
//
// Each request carries the signed-in person's Supabase access token, which the
// server verifies. The Anthropic API key is never in the browser: it lives in
// the server's environment.

import { AI_ENDPOINT } from '../../shared/constants'
import { OUTPUTS, type AiErrorCode, type AiStatus, type Feature, type FeatureInput, type FeatureOutput } from '../../shared/contract'
import { ESSAY_AI_REPLIES, type EssayAiFeature, type EssayAiInput, type EssayAiReply } from '../../shared/essayAi'
import type { DraftAnswer, TRANSCRIPT_DRAFT_INPUTS, TranscriptDraftFeature } from '../../shared/transcriptDrafts'
import { BRIEF_LINES, BRIEF_WRITES, isBriefHref, type DAILY_BRIEF_INPUTS, type DailyBriefAnswer } from '../../shared/dailyBrief'
import { bodyOf } from '../lib/reply'
import { z } from 'zod'
import { accessToken } from '../store/session'
import { withRef } from '../lib/requestRef'

const TIMEOUT_MS = 120_000

const statusReply = z.object({ ok: z.literal(true), hasKey: z.boolean(), hasAuth: z.boolean(), model: z.string() })
const failureReply = z.object({ ok: z.literal(false), code: z.string(), message: z.string() })
const draftReply = z.object({ ok: z.literal(true), draft: z.unknown(), model: z.string() })

/** A failure from a reachable, configured endpoint. Screens show `message` to the counselor. */
export class AiFailure extends Error {
  code: AiErrorCode
  constructor(code: AiErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Thrown when real drafts are not available at all: no endpoint (static
 * preview), or a server with no API key or no Supabase settings.
 * services/ai.ts catches this and falls back to a labelled placeholder.
 */
export class AiUnavailable extends Error {}

export async function fetchStatus(): Promise<AiStatus | undefined> {
  try {
    // The server tells only a signed-in member of a firm whether drafts are real.
    const token = await accessToken()
    if (!token) return undefined
    const res = await fetch(AI_ENDPOINT, { headers: { accept: 'application/json', authorization: `Bearer ${token}` } })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return undefined
    const body = statusReply.safeParse(await bodyOf(res))
    return body.success ? body.data : undefined
  } catch {
    return undefined
  }
}

async function post(token: string, body: string): Promise<Response> {
  try {
    return await fetch(AI_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new AiFailure('upstream', 'The AI took too long to answer. Please try again.')
    }
    throw new AiUnavailable('The AI endpoint could not be reached.')
  }
}

export async function callAi<F extends Feature>(feature: F, input: FeatureInput<F>): Promise<{ draft: FeatureOutput<F>; model: string }> {
  const token = await accessToken()
  if (!token) throw new AiFailure('unauthorized', 'Sign in again to use AI drafts.')

  const payload = JSON.stringify({ feature, input })
  let res = await post(token, payload)
  // The token may have expired since the page loaded: get a fresh one and try once more.
  if (res.status === 401) {
    const fresh = await accessToken(true)
    if (fresh) res = await post(fresh, payload)
  }

  // A static host answers /api/ai with the app's HTML (or a 404/405). That means there is no endpoint.
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new AiUnavailable('This deployment has no AI endpoint.')
  }

  // The draft is checked against the same contract the server held the model to, before any screen shows it.
  const body = await bodyOf(res)
  const done = draftReply.safeParse(body)
  if (done.success) {
    // Checked, then handed on as it came, exactly as before.
    if ((OUTPUTS[feature] as z.ZodType).safeParse(done.data.draft).success) return { draft: done.data.draft as FeatureOutput<F>, model: done.data.model }
    throw new AiFailure('server', 'The draft came back in a shape the app cannot read. Try again.')
  }
  const failure = failureReply.safeParse(body)
  if (!failure.success) throw new AiFailure('server', withRef('The server did not answer as expected. Try again.', res))
  if (failure.data.code === 'no_key' || failure.data.code === 'not_configured') throw new AiUnavailable(failure.data.message)
  throw new AiFailure(failure.data.code as AiErrorCode, withRef(failure.data.message, res))
}

/**
 * One of the essay tab's features (shared/essayAi.ts). The same sign-in, the
 * same envelope and the same failures as callAi; the reply is checked against
 * the essay feature's own shape.
 */
export async function callEssayAi<F extends EssayAiFeature>(feature: F, input: EssayAiInput<F>): Promise<EssayAiReply<F>> {
  const token = await accessToken()
  if (!token) throw new AiFailure('unauthorized', 'Sign in again to use AI drafts.')
  const payload = JSON.stringify({ feature, input })
  let res = await post(token, payload)
  if (res.status === 401) {
    const fresh = await accessToken(true)
    if (fresh) res = await post(fresh, payload)
  }
  if (!res.headers.get('content-type')?.includes('application/json')) throw new AiUnavailable('This deployment has no AI endpoint.')
  const body = await bodyOf(res)
  const done = draftReply.safeParse(body)
  if (done.success) {
    const shaped = (ESSAY_AI_REPLIES[feature] as z.ZodType).safeParse(done.data.draft)
    if (shaped.success) return shaped.data as EssayAiReply<F>
    throw new AiFailure('server', 'The answer came back in a shape the app cannot read. Try again.')
  }
  const failure = failureReply.safeParse(body)
  if (!failure.success) throw new AiFailure('server', withRef('The server did not answer as expected. Try again.', res))
  if (failure.data.code === 'no_key' || failure.data.code === 'not_configured') throw new AiUnavailable(failure.data.message)
  throw new AiFailure(failure.data.code as AiErrorCode, withRef(failure.data.message, res))
}

const draftAnswer = z.object({
  state: z.enum(['queued', 'drafting', 'ready', 'failed', 'skipped_budget', 'idle']),
  transcriptId: z.string().optional(),
  meetingId: z.string().optional(),
  drafted: z.boolean().optional(),
  error: z.string().max(40).optional(),
})

/**
 * Automatic drafting from a ready transcript (shared/transcriptDrafts.ts): run
 * one job, try again, or draft messages too. The same sign-in, envelope and
 * failures as callAi; the answer says where drafting stands, never a draft.
 */
export async function callTranscriptDrafts<F extends TranscriptDraftFeature>(feature: F, input: z.infer<(typeof TRANSCRIPT_DRAFT_INPUTS)[F]>): Promise<DraftAnswer> {
  const token = await accessToken()
  if (!token) throw new AiFailure('unauthorized', 'Sign in again to use AI drafts.')
  const payload = JSON.stringify({ feature, input })
  let res = await post(token, payload)
  if (res.status === 401) {
    const fresh = await accessToken(true)
    if (fresh) res = await post(fresh, payload)
  }
  if (!res.headers.get('content-type')?.includes('application/json')) throw new AiUnavailable('This deployment has no AI endpoint.')
  const body = await bodyOf(res)
  const done = draftReply.safeParse(body)
  if (done.success) {
    const shaped = draftAnswer.safeParse(done.data.draft)
    if (shaped.success) return shaped.data
    throw new AiFailure('server', 'The answer came back in a shape the app cannot read. Try again.')
  }
  const failure = failureReply.safeParse(body)
  if (!failure.success) throw new AiFailure('server', withRef('The server did not answer as expected. Try again.', res))
  if (failure.data.code === 'no_key' || failure.data.code === 'not_configured' || failure.data.code === 'recording_off') throw new AiUnavailable(failure.data.message)
  throw new AiFailure(failure.data.code as AiErrorCode, withRef(failure.data.message, res))
}

const briefAnswer = z.object({
  state: z.enum(['writing', 'ready', 'no_facts', 'allowance', 'failed', 'off']),
  day: z.string().max(10),
  lines: z.array(z.object({ text: z.string().max(400), href: z.string().max(300) })).max(BRIEF_LINES),
  writtenAt: z.string().max(40).optional(),
  writesLeft: z.number().int().min(0).max(BRIEF_WRITES),
  again: z.enum(['failed', 'allowance', 'no_facts']).optional(),
})

/**
 * The morning summary on Today (shared/dailyBrief.ts): the caller's own, read or
 * written on the server. The same sign-in, envelope and failures as callAi; a
 * line whose link leaves /app loses its link here too.
 */
export async function callDailyBrief(input: z.infer<(typeof DAILY_BRIEF_INPUTS)['todayBrief']>): Promise<DailyBriefAnswer> {
  const token = await accessToken()
  if (!token) throw new AiFailure('unauthorized', 'Sign in again to use AI drafts.')
  const payload = JSON.stringify({ feature: 'todayBrief', input })
  let res = await post(token, payload)
  if (res.status === 401) {
    const fresh = await accessToken(true)
    if (fresh) res = await post(fresh, payload)
  }
  if (!res.headers.get('content-type')?.includes('application/json')) throw new AiUnavailable('This deployment has no AI endpoint.')
  const body = await bodyOf(res)
  const done = draftReply.safeParse(body)
  if (done.success) {
    const shaped = briefAnswer.safeParse(done.data.draft)
    if (shaped.success) return { ...shaped.data, lines: shaped.data.lines.map((l) => (isBriefHref(l.href) ? l : { ...l, href: '' })) }
    throw new AiFailure('server', 'The answer came back in a shape the app cannot read. Try again.')
  }
  const failure = failureReply.safeParse(body)
  if (!failure.success) throw new AiFailure('server', withRef('The server did not answer as expected. Try again.', res))
  if (failure.data.code === 'no_key' || failure.data.code === 'not_configured') throw new AiUnavailable(failure.data.message)
  throw new AiFailure(failure.data.code as AiErrorCode, withRef(failure.data.message, res))
}
