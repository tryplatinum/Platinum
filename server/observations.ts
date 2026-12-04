// What the app has noticed for the counselor who is asking, as lines for the
// assistant's prompt. The browser names at most three of the caller's own
// observations by id; this reads those rows as the caller (row level security
// hands back that person's rows and nobody else's), and writes each line here,
// from the stored fact and the fixed sentence for its kind. No text from the
// browser reaches the prompt.
//
// Never an error: no table (the migration not pushed), no rows or a failed
// read all answer with nothing, and the assistant carries on without them.

import { forModel, isStopped, rank } from '../src/lib/profile/notice.js'
import { inline } from './dataText.js'
import { OBSERVATION_KINDS, type ObservationKind } from '../src/lib/profile/types.js'
import type { AppData } from '../src/types.js'
import type { ServerProfile } from './profile.js'
import type { Caller } from './supabase.js'

type Who = Pick<Extract<Caller, { ok: true }>, 'client' | 'firmId' | 'userId'>

interface Row {
  id: string
  student_id: string | null
  kind: string
  fact: unknown
  key: string
  status: string
  snooze_until: string | null
  decided_at?: string | null
}

const KINDS = new Set<string>(OBSERVATION_KINDS)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The numbers and dates of a fact, and nothing else: no ids, no quoted text beyond what the sentence already holds. */
export function factNumbers(fact: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [name, value] of Object.entries(fact)) {
    if (/Id$|Ids$|^ids$|^key$|^quote$|^title$|^fromName$|^taskKey$|^without$/.test(name)) continue
    if (typeof value === 'number' && Number.isFinite(value)) parts.push(`${name} ${value}`)
    else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) parts.push(`${name} ${value}`)
  }
  return parts.join(', ')
}

/**
 * One line for the prompt: its handle, who it is about, the fixed sentence, the
 * offer, and the numbers it must keep. The handle (n1, n2, n3) is what the model
 * names when it brings the observation up (mention_observation); the row's id
 * never goes to the model.
 */
export function observationLine(said: { handle?: string; studentName?: string; sentence: string; offer: string; fact: Record<string, unknown> }): string {
  const numbers = factNumbers(said.fact)
  // Names, quotes and titles in the sentence come from the record: one line each, nothing that opens a tag.
  const about = said.studentName ? `about ${inline(said.studentName, 120)}` : 'about the caseload'
  return `- [${said.handle ? `${said.handle}, ` : ''}${about}] ${inline(said.sentence, 600)} Offer: ${inline(said.offer, 120)}.${numbers ? ` (${inline(numbers, 300)})` : ''}`
}

/** What the assistant is told it noticed: the lines, and which row each handle stands for. */
export interface Noticed {
  text: string
  /** Handle (n1, n2, n3) to the caller's own observation id. */
  handles: Record<string, string>
}

const NOTHING: Noticed = { text: '', handles: {} }

/**
 * The lines for `agentSystemPrompt({ observations })`, or an empty string.
 * Only rows that are the caller's own, still open, not put off, not already
 * brought up by the assistant, and not of a kind they stopped.
 */
export async function observationsFor(caller: Who, ids: readonly string[] | undefined, profile: ServerProfile | undefined, now = new Date()): Promise<string> {
  return (await noticedFor(caller, ids, profile, now)).text
}

/** The same lines, with the handle each one carries, for the assistant's turn. */
export async function noticedFor(caller: Who, ids: readonly string[] | undefined, profile: ServerProfile | undefined, now = new Date()): Promise<Noticed> {
  const wanted = [...new Set((ids ?? []).filter((id) => UUID.test(id)))].slice(0, 3)
  if (!wanted.length) return NOTHING
  try {
    const { data, error } = await caller.client.from('observations').select('id, student_id, kind, fact, key, status, snooze_until, decided_at').eq('firm_id', caller.firmId).eq('user_id', caller.userId).in('id', wanted)
    if (error || !data) return NOTHING
    const stated = { stopped: (profile?.stated.stopped ?? []) as { kind: ObservationKind; studentId?: string }[] }
    const open = (data as Row[]).filter((row) => {
      if (!KINDS.has(row.kind) || !row.fact || typeof row.fact !== 'object' || Array.isArray(row.fact)) return false
      if (row.status === 'acted' || row.status === 'dismissed') return false
      // Already brought up by the assistant (marked shown, with the time it was said): never again.
      if (row.status === 'shown' && row.decided_at) return false
      if (row.status === 'later' && (!row.snooze_until || Date.parse(row.snooze_until) > now.getTime())) return false
      return !isStopped(stated, row.kind as ObservationKind, row.student_id ?? undefined)
    })
    if (!open.length) return NOTHING
    const observations = rank(open.map((row) => ({ id: row.id, kind: row.kind as ObservationKind, fact: row.fact as Record<string, unknown>, key: row.key, studentId: row.student_id ?? undefined })))
    // The sentences name students by first name: only the students these observations are about are read.
    const about = [...new Set(observations.flatMap((o) => [o.studentId, ...(Array.isArray(o.fact.without) ? (o.fact.without as unknown[]) : [])]).filter((id): id is string => typeof id === 'string' && UUID.test(id)))]
    const names = new Map<string, string>()
    if (about.length) {
      const students = await caller.client.from('students').select('id, first_name').eq('firm_id', caller.firmId).in('id', about)
      for (const s of students.data ?? []) names.set(s.id, s.first_name)
    }
    const people = { students: [...names].map(([id, firstName]) => ({ id, firstName })) } as unknown as AppData
    const lines: string[] = []
    const handles: Record<string, string> = {}
    for (const o of observations) {
      const said = forModel(o, people)
      if (!said) continue
      const handle = `n${lines.length + 1}`
      handles[handle] = o.id
      lines.push(observationLine({ handle, studentName: o.studentId ? names.get(o.studentId) : undefined, sentence: said.sentence, offer: said.offer, fact: said.fact }))
    }
    return lines.length ? { text: lines.join('\n'), handles } : NOTHING
  } catch {
    return NOTHING
  }
}

// ── Saying one: recorded, so Today does not say it again ───────────────────

/**
 * The structured way the assistant says it brought one up. Offered only when
 * the prompt carries noticed lines. Its handle must be one of this turn's; the
 * row is marked shown, with the time, as the caller and only on their own row.
 */
export const MENTION_TOOL = {
  name: 'mention_observation',
  description:
    'Call this in the same reply as the one "Also, …" sentence you add from the noticed lines, with that line\'s handle. It records that you said it, so it is not said again. Call it at most once, and never in a reply that proposes something.',
  input_schema: {
    type: 'object' as const,
    properties: { handle: { type: 'string', description: 'The handle at the start of the noticed line you used, such as n1.' } },
    required: ['handle'],
  },
}

export const MENTION_TOOL_NAME = MENTION_TOOL.name

/** True when every tool the model called in a reply is the mention: then that reply is the answer, and no further round is asked for. */
export const onlyMentions = (names: readonly string[]): boolean => names.length > 0 && names.every((name) => name === MENTION_TOOL_NAME)

export type MentionResult = { ok: true; data: { recorded: true } } | { ok: false; error: string }

/**
 * Records that the assistant brought up one of this turn's observations. Refused
 * when the handle is not one of this turn's, when one was already brought up in
 * this turn, or when the same reply (or an earlier round of this turn) proposed
 * something. Never an error to the counselor: a refusal is a tool result.
 */
export async function recordMention(
  caller: Who,
  turn: { handles: Record<string, string>; mentioned: Set<string>; proposed: boolean },
  raw: unknown,
  now = new Date(),
): Promise<MentionResult> {
  const handle = raw && typeof raw === 'object' && typeof (raw as { handle?: unknown }).handle === 'string' ? (raw as { handle: string }).handle.trim() : ''
  const id = Object.hasOwn(turn.handles, handle) ? turn.handles[handle] : undefined
  if (!id) return { ok: false, error: 'No noticed line has that handle.' }
  if (turn.proposed) return { ok: false, error: 'Not in a reply that proposes something. Nothing was recorded.' }
  if (turn.mentioned.size > 0) return { ok: false, error: 'One noticed line a reply. Nothing more was recorded.' }
  turn.mentioned.add(id)
  try {
    // As the caller: row level security leaves them nothing but their own rows, and the filters name them too.
    await caller.client.from('observations').update({ status: 'shown', decided_at: now.toISOString() }).eq('id', id).eq('firm_id', caller.firmId).eq('user_id', caller.userId).in('status', ['new', 'shown'])
  } catch {
    // Not recorded: Today may say it once more. The reply is not held up for it.
  }
  return { ok: true, data: { recorded: true } }
}
