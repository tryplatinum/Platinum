// Makes inputs.json: one valid request for each AI feature that existed before
// PR 55, built from the invented sample firm, plus the assistant prompt's inputs.
// Run once; the file is frozen so the golden does not move with today's date.
//
//   node --import tsx scripts/fixtures/prompts-before-pr55/make-inputs.ts
//
// See README.md beside this file for how golden.json is made from these.

import { writeFileSync } from 'node:fs'
import { INPUTS, type Feature } from '../../../shared/contract.js'
import { buildSeed } from '../../../src/data/seed.js'
import { kevinMeetingTranscript, KEVIN_ESSAY_PROMPT, KEVIN_ESSAY_TEXT } from '../../../src/data/fixtures.js'
import { buildFacts, parentReportInput, reminderRequest } from '../../../src/lib/facts.js'

const data = buildSeed()
const kevin = data.students.find((s) => s.id === 's-kevin') ?? data.students[0]
const dad = kevin.parents[0]
const task = data.tasks.find((t) => t.studentId === kevin.id && t.status !== 'done') ?? data.tasks[0]
const facts = buildFacts(data, kevin)

const inputs: Record<string, unknown> = {
  draftFromMeeting: { facts, meeting: { title: 'Weekly check-in', date: facts.today }, source: kevinMeetingTranscript() },
  readNotes: { facts, notes: 'Agreed: Kevin drafts the Why NYU essay by Friday. Dad sends the tax return for the CSS Profile.' },
  preMeetingBrief: {
    facts,
    meeting: { title: 'Weekly check-in', date: facts.today },
    computed: { changesSinceLastMeeting: ['October SAT 1530'], overdue: ['UC PIQ 3 and 4'], deadlinesNext14Days: ['UC application, Dec 9'], waitingOnCounselor: [] },
    counselorNotes: 'Prefers short meetings.',
    lastRecap: 'Chose NYU Tandon for ED2.',
  },
  parentReport: parentReportInput(data, kevin, dad.id),
  essayFeedback: { studentFirstName: kevin.firstName, prompt: KEVIN_ESSAY_PROMPT, essay: KEVIN_ESSAY_TEXT },
  reminderDraft: reminderRequest(data, kevin, task, { kind: 'parent', parent: dad }).input,
  weeklyText: {
    today: facts.today,
    studentFirstName: kevin.firstName,
    counselorFirstName: 'Sarah',
    language: 'en',
    meeting: 'Tue, Dec 8 at 4:00 PM',
    late: [{ id: 't1', title: 'UC PIQ 3 and 4', due: 'Dec 1', late: '2 days late', category: 'essay', status: 'todo' }],
    due: [{ id: 't2', title: 'Why NYU draft', due: 'Dec 5', category: 'essay', status: 'todo' }],
    more: 1,
    maxChars: 320,
  },
  collegeList: {
    student: { gradYear: 2027, majors: ['Computer Science'], interests: ['robotics'], activities: [{ name: 'Robotics club', role: 'Captain' }] },
    recentNotes: [{ date: '2026-11-20', title: 'Check-in', text: 'Wants a city school with strong engineering.' }],
    preferences: { majors: ['Computer Science'], programs: [], states: ['NY'], regions: [], control: ['private_nonprofit'], sizes: ['large'], netPriceCeiling: false },
    mix: { Reach: 1, Target: 1, Likely: 1 },
    candidates: [
      { unitid: 1, name: 'Northgate Institute', state: 'NY', band: 'Reach', size: 'large', control: 'private_nonprofit', programs: [] },
      { unitid: 2, name: 'Harbor University', state: 'NY', band: 'Target', size: 'large', control: 'private_nonprofit', programs: [] },
      { unitid: 3, name: 'Lakeview College', state: 'NY', band: 'Likely', size: 'medium', control: 'private_nonprofit', programs: [] },
    ],
  },
}

for (const [feature, input] of Object.entries(inputs)) {
  const parsed = INPUTS[feature as Feature].safeParse(input)
  if (!parsed.success) throw new Error(`${feature}: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`)
  inputs[feature] = parsed.data
}

const agent = {
  student: {
    counselorName: 'Sarah Lindqvist',
    counselorFirstName: 'Sarah',
    student: { name: 'Kevin Zhang', gradYear: 2027, onboardedOn: '2026-08-15', header: 'Kevin Zhang, class of 2027. Dad: Zhang Wei (zh-Hans, WeChat).' },
    page: 'The counselor is on Kevin Zhang’s page.',
    today: '2026-12-04',
  },
  general: { counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', student: null, today: '2026-12-04' },
}

writeFileSync(new URL('./inputs.json', import.meta.url), JSON.stringify({ features: inputs, agent }, null, 1) + '\n')
console.log('wrote inputs.json for', Object.keys(inputs).join(', '))
