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

/** One line for the prompt: who it is about, the fixed sentence, the offer, and the numbers it must keep. */
export function observationLine(said: { studentName?: string; sentence: string; offer: string; fact: Record<string, unknown> }): string {
  const numbers = factNumbers(said.fact)
  return `- [${said.studentName ? `about ${said.studentName}` : 'about the caseload'}] ${said.sentence} Offer: ${said.offer}.${numbers ? ` (${numbers})` : ''}`
}

/**
 * The lines for `agentSystemPrompt({ observations })`, or an empty string.
 * Only rows that are the caller's own, still open, not put off and not of a
 * kind they stopped.
 */
export async function observationsFor(caller: Who, ids: readonly string[] | undefined, profile: ServerProfile | undefined, now = new Date()): Promise<string> {
  const wanted = [...new Set((ids ?? []).filter((id) => UUID.test(id)))].slice(0, 3)
  if (!wanted.length) return ''
  try {
    const { data, error } = await caller.client.from('observations').select('id, student_id, kind, fact, key, status, snooze_until').eq('firm_id', caller.firmId).eq('user_id', caller.userId).in('id', wanted)
    if (error || !data) return ''
    const stated = { stopped: (profile?.stated.stopped ?? []) as { kind: ObservationKind; studentId?: string }[] }
    const open = (data as Row[]).filter((row) => {
      if (!KINDS.has(row.kind) || !row.fact || typeof row.fact !== 'object' || Array.isArray(row.fact)) return false
      if (row.status === 'acted' || row.status === 'dismissed') return false
      if (row.status === 'later' && (!row.snooze_until || Date.parse(row.snooze_until) > now.getTime())) return false
      return !isStopped(stated, row.kind as ObservationKind, row.student_id ?? undefined)
    })
    if (!open.length) return ''
    const observations = rank(open.map((row) => ({ kind: row.kind as ObservationKind, fact: row.fact as Record<string, unknown>, key: row.key, studentId: row.student_id ?? undefined })))
    // The sentences name students by first name: only the students these observations are about are read.
    const about = [...new Set(observations.flatMap((o) => [o.studentId, ...(Array.isArray(o.fact.without) ? (o.fact.without as unknown[]) : [])]).filter((id): id is string => typeof id === 'string' && UUID.test(id)))]
    const names = new Map<string, string>()
    if (about.length) {
      const students = await caller.client.from('students').select('id, first_name').eq('firm_id', caller.firmId).in('id', about)
      for (const s of students.data ?? []) names.set(s.id, s.first_name)
    }
    const people = { students: [...names].map(([id, firstName]) => ({ id, firstName })) } as unknown as AppData
    const lines: string[] = []
    for (const o of observations) {
      const said = forModel(o, people)
      if (said) lines.push(observationLine({ studentName: o.studentId ? names.get(o.studentId) : undefined, sentence: said.sentence, offer: said.offer, fact: said.fact }))
    }
    return lines.join('\n')
  } catch {
    return ''
  }
}
