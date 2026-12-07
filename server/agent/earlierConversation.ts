// The assistant's own earlier days in this thread. The panel opens on today's
// conversation only, so each morning starts clear; nothing is deleted, and the
// assistant can still say where it and the counselor left off.
//
//   get_earlier_conversation   without a day: the earlier days, newest first,
//                              each with the counselor's first question. With a
//                              day: that day's questions and answers, text only,
//                              in order. Read with the counselor's own client
//                              (row level security), this thread only. Read only.

import { DEFAULT_TIME_ZONE, dayIn } from '../../shared/consent.js'
import { earlierDays, firmZone, windowAround } from './days.js'
import { textFromContent } from './sources.js'
import { readFailed, type AgentContext, type ToolResult } from './types.js'

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** Days listed without a day. */
const DAYS_LISTED = 14
/** Turns given for one day, the newest kept. */
const TURNS_MAX = 40
/** The longest stretch of one turn the model is given. */
const TEXT_MAX = 1_200
const FIRST_MAX = 160

export const EARLIER_CONVERSATION_TOOLS = [
  {
    name: 'get_earlier_conversation',
    description:
      'Your earlier conversations with this counselor in this thread, from days before today (the panel shows the counselor only today’s). Without day: the earlier days, newest first, each with the counselor’s first question. With day ("2026-12-05"): that day’s questions and your answers, in order. Use it when the counselor asks where you left off or about an earlier day.',
    input_schema: {
      type: 'object',
      properties: { day: { type: 'string', description: 'A date, as "2026-12-05". Left out: the list of earlier days.' } },
      additionalProperties: false,
    },
  },
] as const

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

export async function getEarlierConversation(ctx: AgentContext, input: Record<string, unknown>): Promise<ToolResult> {
  const zone = await firmZone(ctx.user, ctx.firmId)
  const today = ctx.today ?? dayIn(zone)
  const asked = typeof input.day === 'string' ? input.day.trim() : ''

  if (!asked) {
    let days: string[]
    try {
      days = (await earlierDays(ctx.user, ctx.threadId, zone, today)).slice(0, DAYS_LISTED)
    } catch (error) {
      return readFailed('get_earlier_conversation', error as { message?: string })
    }
    if (days.length === 0) return { ok: true, data: { today, days: [], note: 'No conversation in this thread before today.' } }
    const list = []
    for (const day of days) {
      const turns = await turnsOn(ctx, zone, day)
      if ('error' in turns) return turns.error
      const first = turns.rows.find((t) => t.from === 'counselor')
      list.push({ day, questions: turns.rows.filter((t) => t.from === 'counselor').length, firstQuestion: first ? clip(first.text, FIRST_MAX) : '' })
    }
    return { ok: true, data: { today, days: list } }
  }

  if (!DAY.test(asked) || Number.isNaN(Date.parse(`${asked}T00:00:00Z`))) return { ok: false, error: 'day must be a date such as 2026-12-05.' }
  if (asked >= today) return { ok: false, error: 'Today’s conversation is already in front of you; ask for a day before today.' }
  const turns = await turnsOn(ctx, zone, asked)
  if ('error' in turns) return turns.error
  if (turns.rows.length === 0) return { ok: true, data: { day: asked, turns: [], note: 'No conversation in this thread that day.' } }
  return { ok: true, data: { day: asked, turns: turns.rows.slice(-TURNS_MAX).map((t) => ({ ...t, text: clip(t.text, TEXT_MAX) })) } }
}

type Turn = { from: 'counselor' | 'assistant'; time: string; text: string }

async function turnsOn(ctx: AgentContext, zone: string, day: string): Promise<{ rows: Turn[] } | { error: ToolResult }> {
  const [from, to] = windowAround(day)
  const { data, error } = await ctx.user
    .from('agent_messages')
    .select('role, content, created_at')
    .eq('thread_id', ctx.threadId)
    .in('role', ['user', 'assistant'])
    .gte('created_at', from)
    .lt('created_at', to)
    .order('created_at', { ascending: true })
    .limit(400)
  if (error) return { error: readFailed('get_earlier_conversation', error) }
  const time = clockIn(zone)
  const rows: Turn[] = []
  for (const row of data ?? []) {
    const at = new Date(row.created_at)
    if (dayIn(zone, at) !== day) continue
    const text = textFromContent(row.content).trim()
    if (!text) continue
    rows.push({ from: row.role === 'user' ? 'counselor' : 'assistant', time: time.format(at), text })
  }
  return { rows }
}

function clockIn(zone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: DEFAULT_TIME_ZONE, hour: 'numeric', minute: '2-digit' })
  }
}
