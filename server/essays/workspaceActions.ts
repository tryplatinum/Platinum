// The essay workspace's actions on POST /api/documents: a student's stories,
// an essay's plan page, and what the lists say about a student's essays. Kept here so the route file stays a list. Each
// body is checked before anything runs; each action reads as the signed-in
// member first and writes with the server's client after (stories.ts, plan.ts).
//
// Nothing here calls a model: saving a plan page or a story stores what the
// person wrote and stops.

import { z } from 'zod'
import { POINT_TEXT_MAX, PROMPT_KINDS, STORY_BODY_MAX, STORY_TITLE_MAX, essayDoc } from '../../shared/essayWorkspace.js'
import { failure, type Member } from '../http.js'
import { serviceClient } from '../supabase.js'
import { FactsError, essayFactsFor, essayFactsForAll, setEssayDetails } from './facts.js'
import { addPoint, buildPlan, editPoint, finishStepAsMember, orderPoints, planWithStep, refreshPlan, removePoint, setStep } from './build.js'
import { env } from '../env.js'
import { GoogleError, googleAvailable } from '../google/connection.js'
import { DocsError, docConnection } from '../google/docs.js'
import { WriteRefused } from '../../shared/essayWrite.js'
import { REVIEW_LINE_MAX, REVIEW_TEXT_MAX } from '../../shared/essayWorkspace.js'
import { PlanError, savePlanPage } from './plan.js'
import { REVIEW_ITEMS_MAX, ReviewError, heldItem, reviewsFor, sendReview, settleItem, type ReviewCaller, type SendDeps } from './reviews.js'
import { StoryError, addStory, dropStory, editStory, keepStory, showStory, storiesFor, storyFor } from './stories.js'

const id = z.uuid()
const title = z.string().min(1).max(STORY_TITLE_MAX)
const body = z.string().max(STORY_BODY_MAX)
/** ISO time, as the server answered it. */
const stamp = z.string().min(10).max(40)
const pointText = z.string().min(1).max(POINT_TEXT_MAX)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const WORKSPACE_BODIES = {
  stories_list: z.object({ action: z.literal('stories_list'), studentId: id }),
  story_get: z.object({ action: z.literal('story_get'), storyId: id }),
  story_add: z.object({ action: z.literal('story_add'), studentId: id, title, body: body.optional(), bodyRich: essayDoc.optional(), studentCanSee: z.boolean().optional() }),
  story_edit: z.object({ action: z.literal('story_edit'), storyId: id, title: title.optional(), body: body.optional(), bodyRich: essayDoc.optional(), updatedAt: stamp.optional() }),
  story_keep: z.object({ action: z.literal('story_keep'), storyId: id }),
  story_drop: z.object({ action: z.literal('story_drop'), storyId: id }),
  story_show: z.object({ action: z.literal('story_show'), storyId: id, studentCanSee: z.boolean() }),
  plan_get: z.object({ action: z.literal('plan_get'), documentId: id }),
  // `base` is the page as the person read it: what someone else saved since is kept by paragraph.
  plan_save: z.object({ action: z.literal('plan_save'), documentId: id, page: essayDoc, base: essayDoc.optional() }),
  // The build: `Save plan` (after the save), `Rebuild` and `Try again`. One model call, inside the firm's allowance.
  plan_build: z.object({ action: z.literal('plan_build'), documentId: id }),
  // Opening an essay: the build when the page changed since the last one, else the scan when the draft has a new version, else nothing.
  plan_refresh: z.object({ action: z.literal('plan_refresh'), documentId: id }),
  point_add: z.object({ action: z.literal('point_add'), documentId: id, text: pointText, storyId: id.optional() }),
  point_edit: z.object({ action: z.literal('point_edit'), pointId: id, text: pointText.optional(), inDraft: z.boolean().optional(), state: z.enum(['tracked', 'set_aside']).optional() }),
  point_remove: z.object({ action: z.literal('point_remove'), pointId: id }),
  point_order: z.object({ action: z.literal('point_order'), documentId: id, ids: z.array(id).max(60) }),
  step_set: z.object({ action: z.literal('step_set'), documentId: id, what: z.string().min(1).max(200), whose: z.enum(['student', 'counselor']), due: day.optional() }),
  step_done: z.object({ action: z.literal('step_done'), documentId: id }),
  // An essay's reviews with their items, and the items made directly in Google Docs.
  reviews_get: z.object({ action: z.literal('reviews_get'), documentId: id }),
  // `Send review`: the counselor's held comments and suggested edits, as their own editor holds them, in the request they pressed.
  review_send: z.object({ action: z.literal('review_send'), documentId: id, line: z.string().max(REVIEW_LINE_MAX).optional(), items: z.array(heldItem).min(1).max(REVIEW_ITEMS_MAX) }),
  // Accept, Reject, Reply, Resolve, Reopen; or drop one of the caller's own that was never written.
  review_settle: z.object({ action: z.literal('review_settle'), itemId: id, act: z.enum(['accept', 'reject', 'reply', 'resolve', 'reopen', 'drop']), body: z.string().max(REVIEW_TEXT_MAX).optional() }),
  // What the lists say about a student's essays, as far as only the server knows it.
  essay_facts: z.object({ action: z.literal('essay_facts'), studentId: id }),
  // The same for every student the caller can read: the `Essays` queue.
  essay_queue: z.object({ action: z.literal('essay_queue') }),
  // The three things `New essay` asks that a whole-row save does not carry. Null clears one.
  essay_details: z.object({ action: z.literal('essay_details'), documentId: id, promptKind: z.enum(PROMPT_KINDS).nullable().optional(), limitUnit: z.enum(['words', 'characters']).nullable().optional(), deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }),
}
export type WorkspaceAction = keyof typeof WORKSPACE_BODIES

const who = (caller: Member) => ({ firmId: caller.firmId, userId: caller.userId, client: caller.client, service: serviceClient() })

/** The caller's own Google connection, when Google Docs are on. */
const reviewDeps = (): SendDeps => ({ newId: () => crypto.randomUUID().slice(0, 8), ...(env.essayDocs() && googleAvailable() ? { connection: (w: ReviewCaller) => docConnection({ userId: w.userId }, { userId: w.userId, firmId: w.firmId }) } : {}) })

/** What Google said, as a person is told it. */
async function withGoogle<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof GoogleError || error instanceof DocsError) {
      if (error.code === 'reconnect' || error.code === 'not_connected') throw new ReviewError('reconnect', 'Reconnect Google, then send the review again. Your comments are still here.')
      throw new ReviewError('refused', error.message)
    }
    if (error instanceof WriteRefused) throw new ReviewError('refused', error.message)
    throw error
  }
}

export const WORKSPACE_RUN: { [K in WorkspaceAction]: (caller: Member, body: z.infer<(typeof WORKSPACE_BODIES)[K]>) => Promise<unknown> } = {
  stories_list: (caller, b) => storiesFor(who(caller), b.studentId),
  story_get: (caller, b) => storyFor(who(caller), b.storyId),
  story_add: (caller, b) => addStory(who(caller), b),
  story_edit: (caller, b) => editStory(who(caller), b),
  story_keep: (caller, b) => keepStory(who(caller), b.storyId),
  story_drop: (caller, b) => dropStory(who(caller), b.storyId),
  story_show: (caller, b) => showStory(who(caller), b),
  plan_get: (caller, b) => planWithStep(who(caller), b.documentId),
  plan_save: async (caller, b) => {
    const saved = await savePlanPage(who(caller), b)
    return planWithStep(who(caller), saved.essayId)
  },
  plan_build: (caller, b) => buildPlan(who(caller), b.documentId),
  plan_refresh: (caller, b) => refreshPlan(who(caller), b.documentId),
  point_add: (caller, b) => addPoint(who(caller), b),
  point_edit: (caller, b) => editPoint(who(caller), b),
  point_remove: (caller, b) => removePoint(who(caller), b.pointId),
  point_order: (caller, b) => orderPoints(who(caller), b),
  step_set: (caller, b) => setStep(who(caller), b),
  step_done: (caller, b) => finishStepAsMember(who(caller), b.documentId),
  reviews_get: (caller, b) => reviewsFor(who(caller), b.documentId),
  review_send: (caller, b) => withGoogle(() => sendReview(who(caller), b, reviewDeps())),
  review_settle: (caller, b) => withGoogle(() => settleItem(who(caller), b, reviewDeps())),
  essay_facts: (caller, b) => essayFactsFor(who(caller), b.studentId),
  essay_queue: (caller) => essayFactsForAll(who(caller)),
  essay_details: (caller, b) => setEssayDetails(who(caller), b),
}

/** What a refusal from the stories or the plan is, as the route answers it. Undefined for anything else. */
export function workspaceFailure(error: unknown): Response | undefined {
  if (!(error instanceof StoryError) && !(error instanceof PlanError) && !(error instanceof FactsError) && !(error instanceof ReviewError)) return undefined
  if (error.code === 'reconnect') return failure(424, 'reconnect', error.message)
  if (error.code === 'not_found') return failure(404, 'not_found', error.message)
  if (error.code === 'refused') return failure(400, 'refused', error.message)
  if (error.code === 'changed') return failure(409, 'changed', error.message)
  return failure(500, 'server_error', error.message)
}
