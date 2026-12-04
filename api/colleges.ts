// POST /api/colleges with { action, ... }: the college directory, for signed-in
// members of a firm. This file is only the HTTP handler: who is asking, how
// often, and which action. What each action does lives in server/collegeTools.ts.
//
// Who may call it: the same check as /api/ai. The request must carry
//   Authorization: Bearer <Supabase access token>
// which is verified with Supabase on every call. Everything is then done as
// that person, so row level security applies. The service role is never used here.
//
// Each action's body is checked against its own schema before anything runs:
// an unknown action or an unknown key is refused.

import { z } from 'zod'
import { CollegeToolError, bandCollegesForStudent, draftCollegeList, getCollege, searchColleges, searchCollegesInput, type CollegeToolErrorCode } from '../server/collegeTools.js'
import { HttpError, failure, limit, member, ok, route, type Member } from '../server/http.js'

/** Room for a list draft, which calls the model. */
export const config = { maxDuration: 120 }

/** Requests per person per five minutes. Type-ahead search makes many small ones. */
const MAX_PER_USER = 300
/** Requests per address per five minutes, counted before sign-in is checked. */
const MAX_PER_ADDRESS = 600
const MAX_BODY_BYTES = 20_000
/** List drafts per person per five minutes. */
const MAX_DRAFTS_PER_USER = 10

/** The envelope of every action. The fields are checked again, in full, by the action itself. */
const BODIES = {
  /** { action: 'search', filters } → { colleges, total } */
  search: z.object({ action: z.literal('search'), filters: searchCollegesInput.optional() }),
  /** { action: 'get', college: unitid or name } → { found, college } or { found: false, candidates } */
  get: z.object({ action: z.literal('get'), college: z.union([z.number().int(), z.string().min(1).max(120)]) }),
  /** { action: 'band', studentId, unitids } → [{ unitid, name, fit, basis, reason }]: bands by the rules, no model. */
  band: z.object({ action: z.literal('band'), studentId: z.uuid(), unitids: z.array(z.number().int()).min(1).max(100) }),
  /** { action: 'draft', studentId, preferences } → { draftId, items, byModel }. Saves a draft; never writes to the college list. */
  draft: z.object({ action: z.literal('draft'), studentId: z.uuid(), preferences: z.record(z.string(), z.unknown()) }),
}
type Action = keyof typeof BODIES

const RUN: { [K in Action]: (caller: Member, body: z.infer<(typeof BODIES)[K]>) => Promise<unknown> } = {
  search: (caller, body) => searchColleges(caller.client, body.filters ?? {}),
  get: (caller, body) => getCollege(caller.client, body.college),
  band: (caller, body) => bandCollegesForStudent(caller.client, body.studentId, body.unitids),
  draft: (caller, body) => draftCollegeList(caller.client, body.studentId, body.preferences, { userId: caller.userId }),
}

const STATUS: Record<CollegeToolErrorCode, number> = { bad_input: 400, not_found: 404, not_built: 501, database: 502, rate_limited: 429 }

export const POST = route(
  {
    name: 'colleges',
    method: 'POST',
    maxBytes: MAX_BODY_BYTES,
    limit: { address: MAX_PER_ADDRESS, key: 'addr' },
    needs: ['auth'],
    messages: {
      invalid: ['bad_request', 'Unknown action.'],
      notConfigured: ['not_configured', 'The server has no Supabase settings, so it cannot check who is asking.'],
    },
    errors: (error) => (error instanceof CollegeToolError ? failure(STATUS[error.code], error.code === 'bad_input' ? 'bad_request' : error.code, error.message) : undefined),
  },
  async (ctx) => {
    const caller = await member(ctx, { perUser: MAX_PER_USER, userKey: 'colleges', unauthorized: 'Sign in again to look up colleges.' })
    const name = (ctx.raw as { action?: unknown } | null)?.action
    // Only the actions listed: never a property every object has ("constructor", "toString").
    if (typeof name !== 'string' || !Object.hasOwn(BODIES, name)) throw new HttpError(400, 'bad_request', 'Unknown action.')
    const action = name as Action
    const body: unknown = ctx.body(BODIES[action] as z.ZodType<unknown>, { invalid: ['bad_request', 'That request was not understood.'] })
    // Each draft is one or two model calls, so it is counted apart from the type-ahead searches.
    if (action === 'draft') await limit(ctx, `list-draft:${caller.userId}`, MAX_DRAFTS_PER_USER, undefined, ['rate_limited', 'Too many list drafts. Wait a few minutes and try again.'])
    const run = RUN[action] as (caller: Member, body: unknown) => Promise<unknown>
    return ok({ ok: true, data: await run(caller, body) })
  },
)
