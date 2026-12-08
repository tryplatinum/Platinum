// POST /api/ai with { feature, input } returns that feature's draft from
// Claude. Deploys as a Vercel function next to the static site; in local dev
// the Vite server mounts it (vite.config.ts).
//
// Who may call it: a signed-in member of a firm. The request must carry
//   Authorization: Bearer <Supabase access token>
// which is verified with Supabase on every call. The front door
// (server/http.ts) caps the body, checks it is JSON, limits by address, and
// gives every refusal the same shape; this file limits by person.
//
// Nothing is stored here. The request carries the facts, the response carries
// the draft, and neither is logged. This function never writes to the database,
// except through the server-run actions below (automatic drafting, and the
// morning summary on Today, todayBrief, in server/dailyBrief/run.ts), whose
// facts are read on the server, never sent.
// The plan page's essay features (shared/essayAi.ts, server/essays/ai.ts:
// planIdeas, planMissing, planDig, planThreads) read the essay as the caller
// and save nothing.

import { z } from 'zod'
import { FEATURES, INPUTS, MAX_REQUEST_BYTES, SERVER_ONLY_FEATURES, type AiStatus, type Feature, type FeatureInput, type FeatureOutput } from '../shared/contract.js'
import { AiError, hasAnthropicKey, modelName, runFeature } from '../server/claude.js'
import { HttpError, failure, limit, member, ok, route } from '../server/http.js'
import { PROFILE_FEATURE, profileBlock, profileContextOf, profileFor } from '../server/profilePrompt.js'
import { keepQuotes } from '../server/promisePrompt.js'
import { spendAi } from '../server/aiBudget.js'
import { authConfigured } from '../server/supabase.js'
import { isEssayAiFeature } from '../shared/essayAi.js'
import { runEssayAi } from '../server/essays/ai.js'
import { TRANSCRIPT_DRAFT_INPUTS, isTranscriptDraftFeature } from '../shared/transcriptDrafts.js'
import { transcriptDraftFamily, transcriptDraftRetry, transcriptDraftRun } from '../server/transcriptDrafts/run.js'
import { DAILY_BRIEF_INPUTS, isDailyBriefFeature } from '../shared/dailyBrief.js'
import { todayBrief } from '../server/dailyBrief/run.js'

/** Vercel: allow time for a long draft. */
export const config = { maxDuration: 120 }

/** AI requests per person per five minutes. */
const MAX_PER_USER = 30
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 120
/** Automatic drafting runs per person per five minutes (inside MAX_PER_USER): the 15-second poll of one tab is 20. */
const DRAFT_RUNS_PER_USER = 25
/** Morning summary asks per person per five minutes (inside MAX_PER_USER): a second tab polls every 4 s, at most 5 times. */
const BRIEF_ASKS_PER_USER = 12

/** The envelope. Each feature's input has its own schema in shared/contract.ts. */
const ENVELOPE = z.object({ feature: z.string().max(40), input: z.unknown() })

/**
 * Tells a signed-in member whether real drafts are available, so the screen can
 * say so. Anyone else learns nothing: not whether a key is set, nor the model.
 */
export const GET = route(
  { name: 'ai', method: 'GET', query: z.object({}), limit: { address: MAX_PER_ADDRESS, key: 'addr' }, needs: ['auth'] },
  async (ctx) => {
    await member(ctx, { perUser: MAX_PER_USER * 2, userKey: 'ai-status' })
    const status: AiStatus = { ok: true, hasKey: hasAnthropicKey(), hasAuth: authConfigured(), model: modelName() }
    return ok(status)
  },
)

export const POST = route(
  {
    name: 'ai',
    method: 'POST',
    maxBytes: MAX_REQUEST_BYTES,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      tooLarge: ['too_large', 'That is too much text for one request. Shorten the notes and try again.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
      server: ['server', 'Something went wrong while drafting. Please try again.'],
    },
    errors: (error) => (error instanceof AiError ? failure(error.status, error.code, error.message) : undefined),
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'user', unauthorized: 'Sign in again to use AI drafts.' })
    const body = ctx.body(ENVELOPE, { invalid: ['bad_request', 'Unknown AI feature.'] })
    // The morning summary on Today, the caller's own: read or written on the server from their own caseload.
    // Never an error for the page to show: no key, the feature off or the table missing answer state "off".
    if (isDailyBriefFeature(body.feature)) {
      const parsed = DAILY_BRIEF_INPUTS[body.feature].safeParse(body.input ?? {})
      if (!parsed.success) throw new HttpError(400, 'bad_request', `The request for ${body.feature} is missing or has an invalid field.`)
      await limit(ctx, `daily-brief:${caller.userId}`, BRIEF_ASKS_PER_USER)
      const answer = await todayBrief(caller, parsed.data.again ? { again: true } : {})
      return ok({ ok: true, feature: body.feature, draft: answer, model: '' })
    }
    if (!hasAnthropicKey()) return failure(503, 'no_key', 'Drafting with AI is not working on this server right now. Please try again later.')

    // Automatic drafting from a ready transcript: run, try again, draft messages too. Each takes its own units.
    if (isTranscriptDraftFeature(body.feature)) {
      const parsed = TRANSCRIPT_DRAFT_INPUTS[body.feature].safeParse(body.input)
      if (!parsed.success) throw new HttpError(400, 'bad_request', `The request for ${body.feature} is missing or has an invalid field.`)
      await limit(ctx, `transcript-drafts:${caller.userId}`, DRAFT_RUNS_PER_USER)
      const input = parsed.data as Record<string, string> & { force?: true }
      const answer =
        body.feature === 'transcriptDraftRun'
          ? await transcriptDraftRun(caller, { transcriptId: input.transcriptId })
          : body.feature === 'transcriptDraftRetry'
            ? await transcriptDraftRetry(caller, { transcriptId: input.transcriptId, ...(input.force ? { force: true } : {}) })
            : await transcriptDraftFamily(caller, { meetingId: input.meetingId })
      return ok({ ok: true, feature: body.feature, draft: answer, model: modelName() })
    }
    // The essay tab: read and checked on the server, inside the same allowance (spent there, once a request).
    if (isEssayAiFeature(body.feature)) {
      const draft = await runEssayAi(caller, body.feature, body.input)
      return ok({ ok: true, feature: body.feature, draft, model: modelName() })
    }
    if (!FEATURES.includes(body.feature as Feature) || SERVER_ONLY_FEATURES.includes(body.feature as Feature)) throw new HttpError(400, 'bad_request', 'Unknown AI feature.')
    const feature = body.feature as Feature
    const input = INPUTS[feature].safeParse(body.input)
    if (!input.success) {
      const first = input.error.issues[0]
      throw new HttpError(400, 'bad_request', `The request for ${feature} is missing or has an invalid field: ${first?.path.join('.') || 'input'}.`)
    }
    // Inside `input`, a key the feature does not know is dropped by Zod and never reaches the prompt.

    // The cast is safe: `input.data` was just validated against this feature's schema.
    // How this counselor works, for the features that write in their voice. It is the caller's own
    // profile, read as them; a feature with no use for it reads nothing, and a slow read is skipped.
    const uses = PROFILE_FEATURE[feature]
    const profile = uses ? profileBlock(await profileFor(caller), uses, profileContextOf(feature, input.data as never)) : ''
    // One unit of the firm's daily AI allowance, as this person (server/aiBudget.ts). Spent: a 429 with the one calm sentence.
    await spendAi(caller.firmId, caller.userId)
    const result = await runFeature(feature, input.data as never, profile ? { profile } : undefined)
    // A promise is a quote from the notes or nothing: anything the notes do not hold word for word is dropped here.
    const draft = feature === 'promises' ? keepQuotes((input.data as FeatureInput<'promises'>).notes, result.draft as FeatureOutput<'promises'>) : result.draft
    return ok({ ok: true, feature, draft, model: result.model })
  },
)
