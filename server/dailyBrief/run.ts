// The morning summary on Today (docs/daily-brief/PLAN.md sections 5 and 7).
// Reached through POST /api/ai as the server-run action todayBrief, by an
// owner or a counselor, for their own Today only.
//
// One request: the firm's day → the caller's row for that day (daily_briefs,
// read and written with the service role, only ever the caller's own row) →
// answered as stored, unless there is none yet, or this is "Write again" with
// writes left. Then: claim the row ("writing"; a second tab answers
// "writing" and asks again) → remove the caller's rows older than 14 days →
// read the caseload as the caller (row level security) → the facts → none:
// no_facts, no unit → one unit of the allowance from the caller's share →
// none left: allowance → the dailyBrief feature (effort low, the fast model
// when one is set) → the lines (shape.ts: a line with an invented ref, name or
// number is dropped) → fewer than 2 left after a drop: failed (the quiet line)
// → stored, ready.
//
// A "Write again" that does not write (allowance, failure, no facts) keeps
// the lines written before, and says why in `again`. Only a call that took a
// unit counts toward the day's three writes.
//
// Never an error box: every failure is a state with a quiet line. The table
// missing (migration not pushed), DAILY_BRIEF=off, no key, or no service role
// answer `off`, and Today shows the count lines as before.
//
// Logged: counts and codes only, never a name, a fact or a line.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { FeatureInput, FeatureOutput } from '../../shared/contract.js'
import { BRIEF_KEEP_DAYS, BRIEF_LINES, BRIEF_MIN_LINES, BRIEF_STALE_MS, BRIEF_WRITES, isBriefHref, type BriefState, type DailyBriefAnswer, type StoredBriefLine } from '../../shared/dailyBrief.js'
import type { Database, Json } from '../../src/lib/database.types.js'
import { addDays } from '../../src/lib/dates.js'
import { takeAi } from '../aiBudget.js'
import { AiError, fastModelName, hasAnthropicKey, modelName, runFeature } from '../claude.js'
import { env } from '../env.js'
import { firmToday } from '../firmTime.js'
import { log } from '../log.js'
import { serviceClient, serviceConfigured } from '../supabase.js'
import { gatherBriefFacts, type FactsInput, type Gathered } from './facts.js'
import { readBriefInput, type BriefCaller } from './read.js'
import { shapeBriefLines } from './shape.js'

type Db = SupabaseClient<Database>

/** Room for five short lines and a little low-effort thinking. */
export const BRIEF_MAX_TOKENS = 2_000

/** A day's row as the server reads it. */
export interface BriefRow {
  state: Exclude<BriefState, 'off'>
  lines: StoredBriefLine[]
  model: string
  writes: number
  written_at: string | null
  updated_at: string
}

/** Where the rows live. The service client in production; an in-memory stand-in in the checks. */
export interface BriefStore {
  /** The caller's row for the day; null when there is none; 'missing' when the table is not there. */
  read(firmId: string, userId: string, day: string): Promise<BriefRow | null | 'missing'>
  /** A new row in state writing, unless one is there already (on conflict do nothing). The row when this request made it. */
  claimNew(firmId: string, userId: string, day: string): Promise<BriefRow | null>
  /** The row back to writing, only while it is still as read (its updated_at). The row when this request took it. */
  claimAgain(firmId: string, userId: string, day: string, was: BriefRow): Promise<BriefRow | null>
  /** The claimed row finished, only while this request still holds it. */
  finish(firmId: string, userId: string, day: string, held: BriefRow, next: Partial<Omit<BriefRow, 'updated_at'>>): Promise<BriefRow | null>
  /** Rows of a day before `before` removed: the caller's, or (no user) the whole firm's. The count removed. */
  cleanup(firmId: string, userId: string | undefined, before: string): Promise<number>
}

const COLUMNS = 'state, lines, model, writes, written_at, updated_at'
const tableMissing = (error: { code?: string; message?: string } | null) => Boolean(error && (error.code === 'PGRST205' || error.code === '42P01' || /daily_briefs/.test(error.message ?? '')))

const rowOf = (data: unknown): BriefRow => {
  const r = data as Record<string, unknown>
  const lines = Array.isArray(r.lines) ? (r.lines as StoredBriefLine[]).filter((l) => l && typeof l.text === 'string' && typeof l.href === 'string') : []
  return { state: r.state as BriefRow['state'], lines, model: String(r.model ?? ''), writes: Number(r.writes ?? 0), written_at: (r.written_at as string | null) ?? null, updated_at: String(r.updated_at ?? '') }
}

/** daily_briefs through the service role. Every statement names the firm, the member and the day. */
export function serviceStore(db: () => Db = () => serviceClient()): BriefStore {
  return {
    async read(firmId, userId, day) {
      const { data, error } = await db().from('daily_briefs').select(COLUMNS).eq('firm_id', firmId).eq('user_id', userId).eq('day', day).maybeSingle()
      if (tableMissing(error)) return 'missing'
      if (error) throw new Error(`reading the daily brief failed: ${error.code ?? 'unknown'}`)
      return data ? rowOf(data) : null
    },
    async claimNew(firmId, userId, day) {
      const { data, error } = await db().from('daily_briefs').upsert({ firm_id: firmId, user_id: userId, day, state: 'writing' }, { onConflict: 'firm_id,user_id,day', ignoreDuplicates: true }).select(COLUMNS)
      if (error) throw new Error(`claiming the daily brief failed: ${error.code ?? 'unknown'}`)
      return data?.length ? rowOf(data[0]) : null
    },
    async claimAgain(firmId, userId, day, was) {
      const { data, error } = await db().from('daily_briefs').update({ state: 'writing' }).eq('firm_id', firmId).eq('user_id', userId).eq('day', day).eq('updated_at', was.updated_at).select(COLUMNS)
      if (error) throw new Error(`claiming the daily brief failed: ${error.code ?? 'unknown'}`)
      return data?.length ? rowOf(data[0]) : null
    },
    async finish(firmId, userId, day, held, next) {
      const { data, error } = await db()
        .from('daily_briefs')
        .update({ ...next, lines: next.lines === undefined ? undefined : (next.lines as unknown as Json) })
        .eq('firm_id', firmId)
        .eq('user_id', userId)
        .eq('day', day)
        .eq('state', 'writing')
        .eq('updated_at', held.updated_at)
        .select(COLUMNS)
      if (error) throw new Error(`saving the daily brief failed: ${error.code ?? 'unknown'}`)
      return data?.length ? rowOf(data[0]) : null
    },
    async cleanup(firmId, userId, before) {
      let q = db().from('daily_briefs').delete().eq('firm_id', firmId).lt('day', before)
      if (userId) q = q.eq('user_id', userId)
      const { data, error } = await q.select('day')
      if (tableMissing(error)) return 0
      if (error) throw new Error(`removing old daily briefs failed: ${error.code ?? 'unknown'}`)
      return data?.length ?? 0
    },
  }
}

/** The model, the allowance, the clock, the store and the reads, in one place so the checks can stand in for them. */
export const briefDeps = {
  on: (): boolean => env.dailyBrief() && hasAnthropicKey() && serviceConfigured(),
  /** The service role is set: the sweep can remove old rows even with the feature off. */
  service: (): boolean => serviceConfigured(),
  store: (): BriefStore => serviceStore(),
  today: (firmId: string): Promise<string> => firmToday(firmId),
  now: (): number => Date.now(),
  read: (caller: BriefCaller, today: string): Promise<FactsInput> => readBriefInput(caller, today),
  take: (firmId: string, userId: string): Promise<boolean> => takeAi(firmId, userId),
  run: async (input: FeatureInput<'dailyBrief'>): Promise<{ draft: FeatureOutput<'dailyBrief'>; model: string }> =>
    runFeature('dailyBrief', input, { model: fastModelName() || modelName(), maxTokens: BRIEF_MAX_TOKENS }),
}

/** The day before which rows are removed. */
export const keepFrom = (day: string): string => addDays(day, -BRIEF_KEEP_DAYS)

const OFF: DailyBriefAnswer = { state: 'off', day: '', lines: [], writesLeft: 0 }

function answer(day: string, row: BriefRow, again?: DailyBriefAnswer['again']): DailyBriefAnswer {
  const show = row.state === 'ready' || row.state === 'writing' || Boolean(again)
  return {
    state: row.state,
    day,
    lines: show ? row.lines.slice(0, BRIEF_LINES).filter((l) => isBriefHref(l.href)).map((l) => ({ text: l.text, href: l.href })) : [],
    ...(row.written_at && show ? { writtenAt: row.written_at } : {}),
    writesLeft: Math.max(0, BRIEF_WRITES - row.writes),
    ...(again ? { again } : {}),
  }
}

/** The caller's summary for the firm's day: as stored, or written now. */
export async function todayBrief(caller: BriefCaller, input: { again?: true }): Promise<DailyBriefAnswer> {
  if (!briefDeps.on()) return OFF
  const { firmId, userId } = caller
  const store = briefDeps.store()
  const day = await briefDeps.today(firmId)
  const row = await store.read(firmId, userId, day)
  if (row === 'missing') return OFF

  const stale = (r: BriefRow) => r.state === 'writing' && briefDeps.now() - Date.parse(r.updated_at) > BRIEF_STALE_MS
  if (row && row.state === 'writing' && !stale(row)) return answer(day, row)
  if (row && row.state !== 'writing' && !input.again) return answer(day, row)
  if (row && input.again && row.writes >= BRIEF_WRITES) return answer(day, row)

  // This request writes: claim the row first, so a second tab does not write too.
  const held = row ? await store.claimAgain(firmId, userId, day, row) : await store.claimNew(firmId, userId, day)
  if (!held) {
    const now = await store.read(firmId, userId, day)
    return now && now !== 'missing' ? answer(day, now) : { ...OFF, state: 'writing', day, writesLeft: BRIEF_WRITES }
  }
  // Had lines before (a "Write again"): a write that does not happen keeps them.
  const before = row && row.state === 'ready' ? row : undefined

  try {
    const removed = await store.cleanup(firmId, userId, keepFrom(day))
    if (removed) log.info('daily briefs removed', { count: removed, kind: 'member' })
  } catch (error) {
    log.error('daily briefs not removed', { code: codeOf(error) })
  }

  const settle = async (state: Exclude<BriefState, 'off' | 'writing'>, next: Partial<Omit<BriefRow, 'updated_at'>>): Promise<DailyBriefAnswer> => {
    const keep = before && state !== 'ready'
    const saved = await store.finish(firmId, userId, day, held, keep ? { state: 'ready', writes: next.writes ?? held.writes } : { state, ...next })
    const shown = saved ?? { ...held, state: keep ? 'ready' : state, ...next }
    return answer(day, shown as BriefRow, keep ? (state as DailyBriefAnswer['again']) : undefined)
  }

  let gathered: Gathered
  try {
    gathered = gatherBriefFacts(await briefDeps.read(caller, day))
  } catch (error) {
    log.error('daily brief failed', { code: 'read_failed', step: codeOf(error) })
    return settle('failed', {})
  }
  if (!gathered.facts.length) {
    log.info('daily brief written', { status: 'no_facts', facts: 0 })
    return settle('no_facts', before ? {} : { lines: [] })
  }

  if (!(await briefDeps.take(firmId, userId))) {
    log.info('daily brief written', { status: 'allowance', facts: gathered.facts.length })
    return settle('allowance', {})
  }
  const writes = held.writes + 1

  try {
    const { draft, model } = await briefDeps.run({ today: day, facts: gathered.facts, more: gathered.more })
    const shaped = shapeBriefLines(draft, gathered, day)
    if (shaped.lines.length < BRIEF_MIN_LINES && shaped.dropped + shaped.unmatched > 0) {
      // The grounding check dropped a sentence and too little is left: no summary, the count lines and the quiet line instead.
      // A summary the model wrote as one sentence, with nothing dropped, shows as is (Q15).
      log.info('daily brief written', { status: 'too_few', facts: gathered.facts.length, lines: shaped.lines.length, dropped: shaped.dropped, unmatched: shaped.unmatched, writes })
      return settle('failed', { writes })
    }
    log.info('daily brief written', { status: 'ready', facts: gathered.facts.length, lines: shaped.lines.length, dropped: shaped.dropped, unmatched: shaped.unmatched, writes })
    return settle('ready', { lines: shaped.lines, model: model.slice(0, 80), writes, written_at: new Date(briefDeps.now()).toISOString() })
  } catch (error) {
    log.error('daily brief failed', { code: errorCode(error), writes })
    return settle('failed', { writes })
  }
}

/**
 * The dispatcher's sweep: the firm's rows older than 14 days. By the UTC day (a day either way does
 * not matter here, and it saves reading the firm's time zone on every dispatch). Never throws; a
 * missing table removes nothing.
 */
export async function sweepDailyBriefs(firmId: string, day?: string): Promise<number> {
  if (!briefDeps.service()) return 0
  try {
    const removed = await briefDeps.store().cleanup(firmId, undefined, keepFrom(day ?? new Date(briefDeps.now()).toISOString().slice(0, 10)))
    if (removed) log.info('daily briefs removed', { count: removed, kind: 'firm' })
    return removed
  } catch (error) {
    log.error('daily briefs not removed', { code: codeOf(error) })
    return 0
  }
}

/** A short code for what went wrong with the model call, never model text. */
export function errorCode(error: unknown): string {
  if (error instanceof AiError) {
    if (error.code === 'max_tokens' || /did not match/i.test(error.message)) return 'unreadable_answer'
    if (error.code === 'refusal') return 'refused'
    if (error.code === 'rate_limited') return 'model_busy'
    if (/could not reach/i.test(error.message)) return 'timeout'
    return 'model_failed'
  }
  return 'server_error'
}

const codeOf = (error: unknown): string => {
  const m = error instanceof Error ? /failed: ([\w-]+)$/.exec(error.message) : null
  return m?.[1] ?? 'server_error'
}
