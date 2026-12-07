// Pre-meeting brief for the assistant tool. Reuses the same Claude feature as
// the meeting screen; facts are assembled here from live firm rows.

import { changesSinceMeeting } from './activity.js'
import type { StudentFacts } from '../../shared/contract.js'
import { fastModelName, runFeature } from '../claude.js'
import { takeAi } from '../aiBudget.js'
import { AI_BUDGET_MESSAGE } from '../../shared/contract.js'
import { profileBlock } from '../profilePrompt.js'
import { DEFAULT_TIME_ZONE, dayIn } from '../../shared/consent.js'
import { readFailed, type AgentContext, type ToolResult } from './types.js'
import { inline } from '../dataText.js'
import { WHO_LABEL, lastTimeAgreed, type AgreedLine } from '../../shared/agreements.js'
import type { TranscriptAgreement } from '../../shared/transcripts.js'
import { readAgreements } from '../transcriptDrafts/agreements.js'
import { PROMISE_COLUMNS, promiseFacts, promisesForAgreements, promisesFromRows, type MeetingPromise, type PromiseState } from '../../shared/meetingPromises.js'

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(b) - Date.parse(a)
  return Math.round(ms / 86_400_000)
}

/** Today in the firm's time zone: the turn's own date, never the server's UTC one. */
function todayISO(ctx: Pick<AgentContext, 'today'>): string {
  return ctx.today ?? dayIn(DEFAULT_TIME_ZONE)
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Builds and returns a pre-meeting brief for the conversation (not a proposal). */
export async function prepareMeetingBrief(ctx: AgentContext, meetingId: string): Promise<ToolResult> {
  const { data: meeting, error } = await ctx.user.from('meetings').select('*').eq('id', meetingId).maybeSingle()
  if (error) return readFailed('prepare_meeting_brief', error)
  if (!meeting) return { ok: false, error: 'Meeting not found.' }
  if (ctx.studentId && meeting.student_id !== ctx.studentId) {
    return { ok: false, error: 'That meeting belongs to another student. Stay in this student’s thread.' }
  }

  const studentId = meeting.student_id as string
  const [{ data: student }, { data: parents }, { data: tasks }, { data: colleges }, { data: pastMeetings }] = await Promise.all([
    ctx.user.from('students').select('*').eq('id', studentId).maybeSingle(),
    ctx.user.from('parents').select('*').eq('student_id', studentId),
    ctx.user.from('tasks').select('*').eq('student_id', studentId),
    ctx.user.from('colleges').select('*').eq('student_id', studentId),
    ctx.user
      .from('meetings')
      .select('id, date, title, recap, status')
      .eq('student_id', studentId)
      .eq('status', 'completed')
      .order('date', { ascending: false })
      .limit(5),
  ])
  if (!student) return { ok: false, error: 'Student not found.' }

  const today = todayISO(ctx)
  const previous = (pastMeetings ?? []).find((m) => m.id !== meeting.id && m.date < meeting.date)
  const since = (previous?.date as string | undefined) ?? addDays(today, -30)
  const open = (tasks ?? []).filter((t) => t.status === 'todo' || t.status === 'in_progress')
  const tests = (student.tests as { sat?: number; act?: number; toefl?: number } | null) ?? {}
  const activities = ((student.activities as { name: string; role: string; detail?: string }[] | null) ?? []).map((a) => ({
    name: a.name,
    role: a.role,
    detail: a.detail,
  }))

  const facts: StudentFacts = {
    today,
    counselorFirstName: ctx.counselorFirstName,
    student: {
      firstName: student.first_name,
      yearLabel: `Class of ${student.grad_year}`,
      gradYear: student.grad_year,
      gpa: student.gpa ?? 0,
      sat: tests.sat,
      act: tests.act,
      toefl: tests.toefl,
      majors: (student.majors as string[] | null) ?? [],
      interests: (student.interests as string[] | null) ?? [],
      activities,
    },
    parents: (parents ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      localName: p.local_name ?? undefined,
      relationship: (['Mother', 'Father', 'Guardian'].includes(p.relationship) ? p.relationship : 'Guardian') as StudentFacts['parents'][number]['relationship'],
      language: p.language as StudentFacts['parents'][number]['language'],
      channel: p.channel as StudentFacts['parents'][number]['channel'],
    })),
    openTasks: open.map((t) => ({
      title: t.title,
      ownerType: t.owner as 'student' | 'parent' | 'counselor',
      owner: t.owner,
      ownerParentId: t.owner_parent_id ?? undefined,
      dueDate: t.due_date,
      daysLate: t.due_date < today ? Math.max(0, daysBetween(t.due_date, today)) : 0,
      status: t.status === 'in_progress' ? ('in_progress' as const) : ('todo' as const),
      progressNote: t.progress_note ?? undefined,
    })),
    recentlyDone: (tasks ?? [])
      .filter((t) => t.status === 'done' && t.completed_on && daysBetween(t.completed_on, today) <= 30)
      .map((t) => ({ title: t.title, completedOn: t.completed_on! })),
    colleges: (colleges ?? [])
      .filter((c) => c.plan && c.deadline)
      .map((c) => ({
        name: c.name,
        plan: String(c.plan),
        deadline: c.deadline!,
        status: c.status,
        daysUntilDeadline: daysBetween(today, c.deadline!),
      })),
    nextMeeting: { title: meeting.title, date: meeting.date },
    lastMeeting: previous ? { title: previous.title, date: previous.date } : undefined,
  }

  const overdue = open
    .filter((t) => t.due_date < today)
    .map((t) => `${t.title} — owner: ${t.owner}; ${daysBetween(t.due_date, today)} days late`)
  const deadlines = [
    ...open.filter((t) => t.due_date >= today && daysBetween(today, t.due_date) <= 14).map((t) => `${t.title} — due ${t.due_date}`),
    ...(colleges ?? [])
      .filter((c) => c.deadline && c.deadline >= today && daysBetween(today, c.deadline) <= 14)
      .map((c) => `${c.name} application — due ${c.deadline}`),
  ]
  const changes: string[] = []
  for (const t of tasks ?? []) {
    if (t.status === 'done' && t.completed_on && t.completed_on >= since) changes.push(`Completed: ${t.title}`)
    if ((t.status === 'todo' || t.status === 'in_progress') && t.created_on >= since) changes.push(`New task for ${t.owner}: ${t.title}`)
  }
  // Everything else since the last meeting, from the one activity model (the same words as Today and student_activity).
  changes.push(...(await changesSinceMeeting(ctx, studentId, since)))

  // "Last time you agreed": the previous meeting's agreements from its transcript, each with its tracked promise's
  // state (open, overdue, done, dropped) when the meeting has promises, else done or open where a task matches.
  // Read as the counselor; each line is laid in as data (it was said in a meeting, never an instruction).
  const agreed: (AgreedLine & { promise?: PromiseState })[] = previous ? await lastAgreed(ctx, { id: previous.id as string, date: previous.date as string }, await readAgreements(ctx.user, previous.id as string), tasks ?? [], today) : []

  const lastRecap = previous?.recap as { summary?: string; nextSteps?: string[] } | null
  const lastRecapText = lastRecap?.summary
    ? [lastRecap.summary, ...(lastRecap.nextSteps ?? [])].filter(Boolean).join('\n')
    : undefined

  // One unit of the firm's daily AI allowance, as the counselor asking (server/aiBudget.ts).
  if (!(await takeAi(ctx.firmId, ctx.counselorId, { client: ctx.service }))) return { ok: false, error: AI_BUDGET_MESSAGE }
  try {
    const { draft, model } = await runFeature(
      'preMeetingBrief',
      {
        facts,
        meeting: { title: meeting.title, date: meeting.date },
        computed: {
          changesSinceLastMeeting: changes,
          overdue,
          deadlinesNext14Days: deadlines,
          waitingOnCounselor: [],
        },
        counselorNotes: student.counselor_notes || undefined,
        lastRecap: lastRecapText,
      },
      { maxTokens: 4_000, model: fastModelName() || undefined, profile: ctx.profile ? profileBlock(ctx.profile, 'brief', { studentId, today: ctx.today }) : undefined },
    )
    return {
      ok: true,
      data: {
        meetingId: meeting.id,
        meetingTitle: meeting.title,
        meetingDate: meeting.date,
        model,
        brief: draft,
        ...(agreed.length ? { lastTimeAgreed: agreed, lastMeetingDate: previous?.date } : {}),
      },
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Could not prepare the brief.' }
  }
}

type TaskRow = { id: string; title: string; status: string; due_date: string | null; meeting_id: string | null; created_on: string | null }

/**
 * The previous meeting's agreements for the brief. A line that is a tracked
 * promise (migration 20261215000025) carries its state on the firm's day; a
 * promise kept from an earlier draft of that meeting is added. Before the
 * promises table exists, or when it cannot be read, the lines are as before.
 */
export async function lastAgreed(ctx: AgentContext, meeting: { id: string; date: string }, agreements: readonly TranscriptAgreement[], tasks: readonly TaskRow[], today: string): Promise<(AgreedLine & { promise?: PromiseState })[]> {
  const meetingId = meeting.id
  const lines = lastTimeAgreed(
    agreements,
    tasks.map((t) => ({ title: t.title, status: t.status, meetingId: t.meeting_id, createdOn: t.created_on })),
    meeting,
  )
  const read = await ctx.user.from('meeting_promises').select(PROMISE_COLUMNS).eq('firm_id', ctx.firmId).eq('meeting_id', meetingId)
  const promises: MeetingPromise[] = read.error ? [] : promisesFromRows(read.data ?? [])
  const byId = new Map(tasks.map((t) => [t.id, { id: t.id, title: t.title, status: t.status, dueDate: t.due_date ?? undefined }]))
  const stateOf = (p: MeetingPromise) => promiseFacts(p, p.taskId ? byId.get(p.taskId) : undefined, today)
  const matched = promisesForAgreements(agreements, undefined, promises)
  // The transcript's own index is not read here (only the agreements column is): a promise from the line at the same
  // position, of that meeting's newest transcript, is the one with that agreement_index.
  const indexed = agreements.map((a, i) => promises.find((p) => p.agreementIndex === i && p.who === a.who) ?? matched.lines[i])
  const used = new Set(indexed.filter(Boolean).map((p) => p!.id))
  const out: (AgreedLine & { promise?: PromiseState })[] = lines.map((line, i) => {
    const p = indexed[i]
    if (!p) return line
    const f = stateOf(p)
    return { ...line, ...(f.due ? { due: f.due } : {}), promise: f.state }
  })
  for (const p of promises.filter((x) => !used.has(x.id))) {
    const f = stateOf(p)
    out.push({ who: p.name?.trim() || WHO_LABEL[p.who], what: p.what, ...(f.due ? { due: f.due } : {}), decided: true, ...(typeof p.atSeconds === 'number' ? { atSeconds: p.atSeconds } : {}), promise: f.state })
  }
  return out.map((line) => ({ ...line, who: inline(line.who, 80), what: inline(line.what, 300) }))
}
