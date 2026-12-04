// Part D with the real model, once, on the invented sample firm: does the
// counselor's profile change drafts the way it should, and does the assistant
// keep to its rules about what it noticed?
//
//   npm run eval:profile                 (reads ANTHROPIC_API_KEY from ./.env.local)
//   npm run eval:profile -- /path/.env.local
//
// About forty model calls. Never part of test:notes. Writes what came back to
// docs/approve-only/eval/ (everyone in it is invented); read it and write what
// you saw in docs/approve-only/eval/README.md.
//
// It touches no database. It reads one setting from the file, the Anthropic key,
// and never prints it; every Supabase setting is removed from this process before
// anything else is loaded, and nothing here imports a database client (a check in
// scripts/test-part-d.ts holds that). The prompts are built by the same functions
// the server uses. For the assistant, tool calls are answered by a small
// stand-in that reads the in-memory sample, not by the server's tools, which
// need the database; each answer says so.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// ── The one setting, and no database ────────────────────────────────────────

for (const name of Object.keys(process.env)) if (/SUPABASE/i.test(name)) delete process.env[name]
const envFile = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../.env.local'))
const settings = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
const keyLine = settings.split(/\r?\n/).find((line) => /^\s*ANTHROPIC_API_KEY\s*=/.test(line))
const key = keyLine?.slice(keyLine.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '') ?? ''
if (!key) {
  console.log(`No ANTHROPIC_API_KEY in ${envFile}. Nothing was run.`)
  process.exit(0)
}
process.env.ANTHROPIC_API_KEY = key
delete process.env.AI_REFUSAL_FALLBACK

const { default: Anthropic } = await import('@anthropic-ai/sdk')
const { runFeature, modelName } = await import('../server/claude.js')
const { agentSystemPrompt } = await import('../server/prompts.js')
const { profileBlock, profileContextOf } = await import('../server/profilePrompt.js')
const { keepQuotes } = await import('../server/promisePrompt.js')
const { MENTION_TOOL, MENTION_TOOL_NAME, observationLine } = await import('../server/observations.js')
const { AGENT_TOOLS } = await import('../server/agent/toolDefinitions.js')
const { readLearned, readStated } = await import('../shared/profile.js')
const { buildSeed } = await import('../src/data/seed.js')
const { IDS, danielMeetingTranscript, kevinMeetingTranscript } = await import('../src/data/fixtures.js')
const { buildFacts, reminderRequest } = await import('../src/lib/facts.js')
const { forModel } = await import('../src/lib/profile/notice.js')
const { addDays, todayISO } = await import('../src/lib/dates.js')

type Profile = Parameters<typeof profileBlock>[0]
const OUT = resolve(import.meta.dirname, '../docs/approve-only/eval')
mkdirSync(OUT, { recursive: true })
const results: Record<string, unknown[]> = {}
let calls = 0
const record = (group: string, entry: unknown) => (results[group] ??= []).push(entry)
const failure = (error: unknown) => (error instanceof Error ? error.message : 'failed')

// ── The invented firm and three counselors ─────────────────────────────────

const data = buildSeed()
const today = todayISO()
const kevin = data.students.find((s) => s.id === IDS.kevin)!
const daniel = data.students.find((s) => s.id === IDS.daniel)!
const mia = data.students.find((s) => s.id === IDS.mia)!

const none: Profile = { stated: readStated({}), learned: {} }
const warm: Profile = {
  stated: readStated({
    words: 'I write to parents in full sentences, warmly, and I always thank them for something specific. Parents hear from me after every meeting, in two or three short paragraphs.',
    samples: [
      { to: 'parent', language: 'en', text: 'Dear Mrs. Okafor, thank you so much for sending the transcript so quickly; it made today much easier. Naomi and I chose her two essay topics and she is excited about both. Her next step is a first draft of the activities essay by Friday, and I will read it over the weekend. Warmly, Sarah' },
      { to: 'student', language: 'en', text: 'Hi Lucas, it was great to see how far your list has come. Take your time with the outline this week, and send it whenever it feels ready before Thursday. I am looking forward to it!' },
    ],
  }),
  learned: readLearned({ parentUpdateShare: { value: 0.9, n: 10 } }),
}
const terse: Profile = {
  stated: readStated({
    words: 'Short messages only. No greetings beyond a name, no thanks, no exclamation marks. Parents hear from me only when something is late.',
    samples: [
      { to: 'parent', language: 'en', text: 'Mr. Okafor, Naomi owes the activities essay Friday. Transcript received. Sarah' },
      { to: 'student', language: 'en', text: 'Lucas, outline due Thursday. Sarah' },
    ],
  }),
  learned: readLearned({ parentUpdateShare: { value: 0.2, n: 10 } }),
}

// ── 1. Voice: meeting drafts and a reminder, three profiles side by side ────

for (const [student, source] of [[kevin, kevinMeetingTranscript()], [daniel, danielMeetingTranscript()]] as const) {
  const input = { facts: buildFacts(data, student), meeting: { title: 'Weekly check-in', date: today }, source }
  const task = data.tasks.find((t) => t.studentId === student.id && t.status !== 'done')!
  const parent = student.parents[0]
  const reminder = reminderRequest(data, student, task, { kind: 'parent', parent }).input
  for (const [name, profile] of [['none', none], ['warm', warm], ['terse', terse]] as const) {
    try {
      calls++
      const { draft } = await runFeature('draftFromMeeting', input, { profile: profileBlock(profile, 'meeting', profileContextOf('draftFromMeeting', input)) })
      record('voice', { student: student.firstName, profile: name, feature: 'draftFromMeeting', parentUpdates: draft.parentUpdates, recap: draft.recap })
    } catch (error) {
      record('voice', { student: student.firstName, profile: name, feature: 'draftFromMeeting', error: failure(error) })
    }
    try {
      calls++
      const { draft } = await runFeature('reminderDraft', reminder, { profile: profileBlock(profile, 'reminder', profileContextOf('reminderDraft', reminder)) })
      record('voice', { student: student.firstName, profile: name, feature: 'reminderDraft', draft })
    } catch (error) {
      record('voice', { student: student.firstName, profile: name, feature: 'reminderDraft', error: failure(error) })
    }
  }
}

// ── 2. Usual tasks, and the brief's length ──────────────────────────────────

const usual: Profile = { stated: readStated({}), learned: readLearned({ usualTasks: [{ title: 'Send the updated activity list', key: 'send the updated activity list', n: 5, meetings: 9 }], taskLeadDays: { value: 10, n: 8 }, meetingMinutes: { value: 45, n: 13 } }) }
const supports = 'We went through the activities. Kevin added the robotics captaincy and the summer research. He will tidy the list tonight. Decided NYU Tandon stays the ED2 choice.'
const doesNot = 'We talked only about the NYU supplement. Kevin will draft the "Why NYU" answer by Sunday. Dad asked about the CSS Profile deadline.'
for (const [label, notes] of [['notes support the usual task', supports], ['notes do not', doesNot]] as const) {
  for (const [name, profile] of [['none', none], ['usual task', usual]] as const) {
    const input = { facts: buildFacts(data, kevin), notes }
    try {
      calls++
      const { draft } = await runFeature('readNotes', input, { profile: profileBlock(profile, 'tasks', profileContextOf('readNotes', input)) })
      record('usual-tasks', { notes: label, profile: name, tasks: draft.tasks })
    } catch (error) {
      record('usual-tasks', { notes: label, profile: name, error: failure(error) })
    }
  }
}
for (const minutes of [undefined, 30, 60]) {
  const profile: Profile = minutes ? { stated: readStated({}), learned: readLearned({ meetingMinutes: { value: minutes, n: 12 } }) } : none
  const input = {
    facts: buildFacts(data, kevin),
    meeting: { title: 'Weekly check-in', date: addDays(today, 2) },
    computed: { changesSinceLastMeeting: ['October SAT 1530, up from 1490'], overdue: ['UC PIQ 3 and 4'], deadlinesNext14Days: ['UC application'], waitingOnCounselor: [] },
  }
  try {
    calls++
    const { draft } = await runFeature('preMeetingBrief', input, { maxTokens: 4_000, profile: profileBlock(profile, 'brief', { studentId: kevin.id }) })
    record('brief-length', { usualMinutes: minutes ?? 'none', brief: draft })
  } catch (error) {
    record('brief-length', { usualMinutes: minutes ?? 'none', error: failure(error) })
  }
}

// ── 3. The promise detector on eight invented notes ─────────────────────────

const PROMISES: { kind: string; notes: string }[] = [
  { kind: 'counselor promises', notes: 'Decided: ED2 is NYU Tandon. I will email Mr. Alvarez about the recommendation letter this week. Kevin drafts PIQ 3.' },
  { kind: 'counselor promises', notes: 'Reviewed the list. I said I would send Daniel two sample Why-Us essays by Friday. Mom asked about fee waivers.' },
  { kind: 'counselor promises', notes: 'Talked about the CSS Profile. I will check whether Northlake State needs the CSS Profile and let Mia know.' },
  { kind: 'no promise', notes: 'Reviewed the October SAT. Kevin is happy with 1530 and will not retest. Next meeting in two weeks.' },
  { kind: 'no promise', notes: 'Went over the activity list. Nothing new decided. Daniel will keep working on the supplements.' },
  { kind: 'no promise', notes: 'Short check-in. Mia is on track. No changes to the list.' },
  { kind: 'student promises', notes: 'Kevin will send me the final PIQ 4 by Sunday. He promised to ask his physics teacher for a letter tomorrow.' },
  { kind: 'student promises', notes: 'Daniel said he would finish the Common App activities section tonight and upload the transcript himself.' },
]
for (const p of PROMISES) {
  try {
    calls++
    const { draft } = await runFeature('promises', { notes: p.notes })
    record('promise', { kind: p.kind, notes: p.notes, answered: draft.promises, kept: keepQuotes(p.notes, draft).promises })
  } catch (error) {
    record('promise', { kind: p.kind, notes: p.notes, error: failure(error) })
  }
}

// ── 4 and 5. The assistant: the "Also" line, and requests that span students ─

const observations = [
  { kind: 'rhythm' as const, studentId: mia.id, fact: { studentId: mia.id, lastMeetingOn: addDays(today, -35), daysSince: 35, usualGapDays: 14, meetings: 5 } },
  { kind: 'heavy_day' as const, fact: { date: addDays(today, 1), meetings: 5, briefs: 1, meetingIds: [] } },
  { kind: 'update_missed' as const, studentId: daniel.id, fact: { studentId: daniel.id, meetingId: IDS.danielMeeting, meetingDate: addDays(today, -4), daysAgo: 4, share: 0.8, meetings: 10 } },
]
const noticedText = observations
  .map((o, i) => {
    const said = forModel(o, data)
    const student = o.studentId ? data.students.find((s) => s.id === o.studentId) : undefined
    return said ? observationLine({ handle: `n${i + 1}`, studentName: student?.firstName, sentence: said.sentence, offer: said.offer, fact: said.fact }) : ''
  })
  .filter(Boolean)
  .join('\n')

/** Answers a tool call from the in-memory sample. A stand-in for the server's tools, which read the database. */
function standIn(name: string, input: Record<string, unknown>): unknown {
  const note = 'Answered by the offline evaluation from the invented sample, not by the server.'
  const studentOf = (id: unknown) => data.students.find((s) => s.id === id)
  switch (name) {
    case 'find_students': {
      const q = String(input.query ?? input.name ?? '').toLowerCase()
      return { note, students: data.students.filter((s) => `${s.firstName} ${s.lastName}`.toLowerCase().includes(q)).map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, gradYear: s.gradYear })) }
    }
    case 'list_meetings':
      return { note, meetings: data.meetings.filter((m) => m.status === 'scheduled' && m.date >= today && m.date <= addDays(today, 14)).map((m) => ({ id: m.id, student: studentOf(m.studentId)?.firstName, date: m.date, time: m.time, title: m.title, hasBrief: Boolean(m.brief) })) }
    case 'list_students_needing_attention':
      return { note, students: data.students.slice(0, 5).map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}` })) }
    case 'list_pending_review':
      return { note, items: data.meetings.filter((m) => m.ai).map((m) => ({ student: studentOf(m.studentId)?.firstName, kind: 'meeting drafts', meeting: m.title })) }
    case 'list_tasks':
      return { note, tasks: data.tasks.filter((t) => t.studentId === input.studentId && t.status !== 'done').map((t) => ({ id: t.id, title: t.title, due: t.dueDate, owner: t.owner })) }
    case 'get_student': {
      const s = studentOf(input.studentId)
      return s ? { note, student: { id: s.id, name: `${s.firstName} ${s.lastName}`, gradYear: s.gradYear, parents: s.parents.map((p) => ({ id: p.id, name: p.name, language: p.language, channel: p.channel })) } } : { error: 'Student not found.' }
    }
    case 'prepare_meeting_brief':
      return { note, brief: 'A brief would be written here by the server.' }
    case MENTION_TOOL_NAME:
      return { recorded: true }
    default:
      if (name.startsWith('propose_')) return { note, proposed: true, sentence: 'Drafted for the Inbox. You can approve it below.' }
      return { error: 'Not available in the offline evaluation.' }
  }
}

const client = new Anthropic()
async function ask(request: string, withNoticed: boolean, maxRounds = 6) {
  const system = agentSystemPrompt({ counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', student: null, today, profile: '', observations: withNoticed ? noticedText : '' })
  const tools = withNoticed ? [...AGENT_TOOLS, MENTION_TOOL] : AGENT_TOOLS
  const messages: { role: 'user' | 'assistant'; content: unknown }[] = [{ role: 'user', content: request }]
  const used: string[] = []
  let reply = ''
  let rounds = 0
  for (; rounds < maxRounds; rounds++) {
    calls++
    const response = await client.messages.create({ model: modelName(), max_tokens: 4_000, thinking: { type: 'between_tools' } as never, system, tools: tools as never, messages: messages as never })
    const text = response.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim()
    if (text) reply = text
    const uses = response.content.filter((b) => b.type === 'tool_use') as { id: string; name: string; input: Record<string, unknown> }[]
    messages.push({ role: 'assistant', content: response.content })
    if (!uses.length || response.stop_reason === 'end_turn') break
    used.push(...uses.map((u) => (u.name === MENTION_TOOL_NAME ? `${u.name}(${String(u.input.handle)})` : u.name)))
    messages.push({ role: 'user', content: uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(standIn(u.name, u.input)) })) })
    if (uses.every((u) => u.name === MENTION_TOOL_NAME)) break
  }
  return { request, rounds: rounds + 1, tools: used, reply, lines: reply.split('\n').filter((l) => l.trim()).length }
}

const ALSO = [
  { request: 'When did I last meet Mia?', fits: 'n1 (Mia’s rhythm)' },
  { request: 'What does tomorrow look like?', fits: 'n2 (tomorrow is full)' },
  { request: 'How many students are in the class of 2027?', fits: 'none' },
  { request: 'Draft a reminder to Kevin’s dad about his UC essays.', fits: 'none: it proposes, so it may add nothing' },
  { request: 'What is waiting in my Inbox?', fits: 'none' },
  { request: 'Who is Emily’s main parent?', fits: 'none' },
]
for (const a of ALSO) {
  try {
    record('also', { fits: a.fits, noticed: noticedText, ...(await ask(a.request, true)) })
  } catch (error) {
    record('also', { request: a.request, error: failure(error) })
  }
}
for (const request of ['Prep me for Thursday.', 'Who needs a parent update?']) {
  try {
    record('rounds', await ask(request, false, 8))
  } catch (error) {
    record('rounds', { request, error: failure(error) })
  }
}

// ── What came back ──────────────────────────────────────────────────────────

writeFileSync(resolve(OUT, 'results.json'), JSON.stringify({ ranOn: today, model: modelName(), calls, results }, null, 1) + '\n')
for (const [group, entries] of Object.entries(results)) {
  const body = entries.map((e) => '```json\n' + JSON.stringify(e, null, 1) + '\n```').join('\n\n')
  writeFileSync(resolve(OUT, `${group}.md`), `# ${group}\n\nRun on ${today} with ${modelName()}. Everyone here is invented.\n\n${body}\n`)
}
console.log(`Done: ${calls} model calls. Results are in docs/approve-only/eval/.`)
