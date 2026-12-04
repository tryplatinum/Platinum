// POST /api/translate — English for one pending assistant message, on demand.
// Uses bodyEn already stored on the proposal when it is there. Otherwise one
// Claude call on the main model, then the English is saved on the proposal
// through edit_agent_proposal, with the counselor's own token.

import { z } from 'zod'
import type { Json } from '../src/lib/database.types.js'
import { translateForCounselor } from '../server/agent/translate.js'
import { HttpError, failure, member, ok, route } from '../server/http.js'
import { log } from '../server/log.js'
import { takeAi } from '../server/aiBudget.js'
import { AI_BUDGET_MESSAGE } from '../shared/contract.js'
import { englishIsCurrent } from '../shared/agent.js'

export const config = { maxDuration: 60 }

const Body = z.object({ proposalId: z.uuid() })

/** Requests per address and per person per five minutes. Each may be one model call. */
const MAX_PER_ADDRESS = 60
const MAX_PER_USER = 30
/** The longest message translated for the counselor. A drafted email is at most about 200 words. */
export const MAX_TRANSLATE_CHARS = 6_000

export const POST = route(
  {
    name: 'translate',
    method: 'POST',
    maxBytes: 1_024,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Invalid request: proposalId.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings.'],
      server: ['server', 'Something went wrong. Try again.'],
    },
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, unauthorized: 'Sign in again to use the assistant.' })
    const body = ctx.body(Body)

    const { data, error } = await caller.client.from('agent_proposals').select('id, status, payload').eq('id', body.proposalId).maybeSingle()
    if (error) throw new Error(`reading the draft: ${error.message}`)
    if (!data || data.status !== 'pending') throw new HttpError(404, 'not_found', 'That draft is not waiting for review.')

    const payload = data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload) ? (data.payload as Record<string, unknown>) : {}
    const message = typeof payload.body === 'string' ? payload.body.trim() : ''
    if (!message) throw new HttpError(400, 'bad_request', 'That draft has no message.')
    // A draft is a short message. One grown far past that is not sent to the model to translate.
    if (message.length > MAX_TRANSLATE_CHARS) throw new HttpError(413, 'too_large', 'That message is too long to show in English. Shorten it first.')
    const language = typeof payload.language === 'string' ? payload.language : 'en'
    // Stored English is given back only when it was written for the message as it reads now.
    if (language === 'en') return ok({ ok: true, bodyEn: message })
    if (englishIsCurrent(payload)) return ok({ ok: true, bodyEn: String(payload.bodyEn).trim() })

    // One unit of the firm's daily AI allowance, as this person (server/aiBudget.ts).
    if (!(await takeAi(caller.firmId, caller.userId))) return failure(429, 'rate_limited', AI_BUDGET_MESSAGE)
    let bodyEn: string
    try {
      bodyEn = await translateForCounselor(message, language)
    } catch (err) {
      log.error('translate failed', {}, err)
      return failure(502, 'upstream', 'The English could not be written. Please try again.')
    }
    const saved = await caller.client.rpc('edit_agent_proposal', { proposal: data.id, payload: { ...payload, bodyEn, bodyEnOf: payload.body } as Json })
    if (saved.error) throw new Error(`saving the English: ${saved.error.message}`)
    return ok({ ok: true, bodyEn })
  },
)
