// How one Activity row is written out: one sentence that names the person once.
//
// A stored row is a finished sentence and an actor. Some were written by the
// browser ("Sarah approved a new task: …"), some by the database and the
// sender, which name the message by its stored kind with the underscore taken
// out ("Approved a reminder upcoming to Aaron Lin.") and have no subject, and
// some by the counselor's phone, which say "you" to whoever is reading. No
// stored row is changed: this rewrites the known patterns when the row is
// drawn. A sentence it does not recognise is shown as it was stored.

import type { ActivityEvent, OutboxMessage } from '../types'
import { kindLabelOf } from './conversations.js'

/** The stored kinds as the database writes them into a sentence, and what each is called. */
const KIND_WORDS: Record<string, OutboxMessage['kind']> = {
  'parent report': 'parent_report',
  'reminder upcoming': 'reminder_upcoming',
  'reminder late': 'reminder_late',
  'meeting recap': 'meeting_recap',
  'essay feedback': 'essay_feedback',
  'weekly text': 'weekly_text',
  'meeting notice': 'meeting_notice',
  invoice: 'invoice',
  'billing note': 'billing_note',
}

/** "a reminder", "a parent update", "an invoice", "a message": the screen's label in lower case, with its article. */
export function kindPhrase(m: Pick<OutboxMessage, 'kind' | 'taskId' | 'dedupeKey' | 'note'>): string {
  const label = kindLabelOf(m).replace(/:.*$/, '').toLowerCase()
  return label === 'essay feedback' ? label : `${/^[aeiou]/.test(label) ? 'an' : 'a'} ${label}`
}

/** What the assistant's kinds of draft are called inside a sentence. */
const PROPOSAL_PHRASE: Record<string, string> = {
  message: 'a message',
  parent_update: 'a parent update',
  task: 'a task',
  profile_change: 'a profile change',
  meeting_times: 'meeting times',
  schedule_meeting: 'a meeting',
  apply_template: 'a template',
  task_change: 'a change to a task',
  add_college: 'a college',
}

export interface LineContext {
  /** The counselor's name as the firm has it, and their first name. */
  counselorName: string
  counselorFirstName: string
  /** Every member's name by sign-in id (Firm.members), so a line is shown under the member who wrote it, not the reader. */
  members?: Readonly<Record<string, string>>
  /** The messages the browser holds, to tell a typed or drafted "message" from a reminder, and to name who approved it. */
  outbox?: readonly OutboxMessage[]
}

const KIND_IN_LINE = new RegExp(`\\ban? (${Object.keys(KIND_WORDS).join('|')})\\b(?: to (.+?))?(?=\\.? \\(Preview|: | before your phone| from your phone| but did not|\\.$|\\.\\s|$)`)

/** The message a stored line is about: same student, kind and recipient, nearest in time. */
function messageFor(event: Pick<ActivityEvent, 'studentId' | 'at'>, kind: OutboxMessage['kind'], toName: string | undefined, outbox: readonly OutboxMessage[]): OutboxMessage | undefined {
  const at = Date.parse(event.at)
  let best: OutboxMessage | undefined
  let gap = Infinity
  for (const m of outbox) {
    if (m.studentId !== event.studentId || m.kind !== kind || (toName !== undefined && m.toName !== toName)) continue
    const distance = Math.abs(at - Date.parse(m.approvedAt ?? m.sentAt))
    if (distance < gap) {
      best = m
      gap = distance
    }
  }
  return best
}

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
const firstNameOf = (name: string | undefined) => name?.trim().split(/\s+/)[0] || undefined

/** Who wrote a counselor's line: the member it names, "A former member" when they have left, else the reader as before. */
function writerOf(event: Pick<ActivityEvent, 'actorUser'>, ctx: LineContext, reader: string): string {
  if (!event.actorUser || !ctx.members) return reader
  const name = ctx.members[event.actorUser]
  return name === undefined ? 'A former member' : firstNameOf(name) || 'A counselor'
}

/** The one sentence shown for an Activity row. */
export function activityLine(event: Pick<ActivityEvent, 'actor' | 'text' | 'studentId' | 'at' | 'actorUser'>, ctx: LineContext): string {
  let text = event.text.trim()
  const reader = ctx.counselorFirstName.trim() || firstNameOf(ctx.counselorName) || 'A counselor'
  // A line the browser wrote starts with its writer's name, or with none; it is never the reader's to claim.
  const first = event.actor === 'counselor' ? writerOf(event, ctx, reader) : reader

  // A name written twice: "Sarah Lindqvist Sarah approved…", "Sarah Sarah approved…".
  const writerFull = event.actor === 'counselor' && event.actorUser ? ctx.members?.[event.actorUser]?.trim() : undefined
  for (const name of [writerFull || ctx.counselorName.trim(), first]) {
    if (name && text.startsWith(`${name} ${first} `)) text = text.slice(name.length + 1)
  }

  // The stored kind, as a counselor reads it elsewhere.
  let who = first
  const found = KIND_IN_LINE.exec(text)
  if (found) {
    const kind = KIND_WORDS[found[1]]
    const message = messageFor(event, kind, found[2], ctx.outbox ?? [])
    who = firstNameOf(message?.approval?.by) ?? first
    const phrase = kindPhrase(message ?? { kind, taskId: 'unknown' })
    text = `${text.slice(0, found.index)}${phrase}${found[2] ? ` to ${found[2]}` : ''}${text.slice(found.index + found[0].length)}`
  }

  // Sentences from the database, the sender and the phone: give each its subject, and never "you".
  const rules: [RegExp, (m: RegExpExecArray) => string][] = [
    [/^Approved (.+)$/, (m) => `${who} approved ${m[1]}`],
    [/^Cancelled (.+) before your phone took it\.?$/, (m) => `${who} cancelled ${m[1]} before the phone took it.`],
    [/^Cancelled (.+)$/, (m) => `${who} cancelled ${m[1]}`],
    [/^Discarded (.+)$/, (m) => `${who} discarded ${m[1]}`],
    [/^Sent (.+) from your phone\.?$/, (m) => `${upperFirst(m[1])} was sent from ${who}’s phone.`],
    [/^You confirmed your phone sent (.+)$/, (m) => `${who} confirmed the phone sent ${m[1]}`],
    [/^Your phone confirmed, late, that it sent (.+)$/, (m) => `${who}’s phone confirmed, late, that it sent ${m[1]}`],
    [/^Your phone (took|did not answer for) (.+)$/, (m) => `${who}’s phone ${m[1]} ${m[2]}`],
    [/^Failed to send (.+?)(?:: (.+))?$/, (m) => `${upperFirst(m[1])} was not sent${m[2] ? `: ${m[2].replace(/\byour phone\b/gi, 'the phone')}` : '.'}`],
    [/^Sent (.+)$/, (m) => `Platinum sent ${m[1]}`],
  ]
  for (const [pattern, write] of rules) {
    const hit = pattern.exec(text)
    if (hit) {
      text = write(hit)
      break
    }
  }

  // The browser's own lines that start with what was done and not who did it.
  if (event.actor === 'counselor') {
    const draft = /^(approved|discarded) assistant draft \((\w+)\)\.?$/i.exec(text.replace(new RegExp(`^${escape(first)} `), ''))
    if (draft) text = `${first} ${draft[1].toLowerCase()} ${PROPOSAL_PHRASE[draft[2]] ?? 'a draft'} the assistant drafted`
    else if (/^Profile updated: /.test(text)) text = `${first} updated the profile: ${text.slice('Profile updated: '.length)}`
    else if (/^(?:Skipped|Added|Recorded|Gave|Assigned|Removed) /.test(text)) text = `${first} ${lowerFirst(text)}`
    text = text.replace(/ approved profile change from the assistant/, ' approved a profile change from the assistant').replace(/ skipped reminder about /, ' skipped a reminder about ')
  }

  return /[.!?。](?:\s*\(.*\))?$/.test(text) ? text : `${text}.`
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
