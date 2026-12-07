// The student activity model's stand-ins (shared/studentActivity.ts), so the
// students part of Today's briefing can be seen in every state. PREVIEW ONLY:
// preview.tsx imports this, and nothing under src/, api/, server/ or shared/
// may. Every person and record here is invented.
//
//   (default)        Emily Chen's personal statement grew by 180 words since
//                    the last working day, she went through a review and added
//                    a story; the rest of the sample is as it is, so some
//                    students have gone quiet.
//   activity=none    a day with nothing: every record dated since the last
//                    working day is moved to the day before it, and each
//                    student did something on that day, so nobody has gone
//                    quiet either. The students part is not shown.

import { lastWorkingDay } from './shared/studentActivity'
import { addDays, todayISO } from './src/lib/dates'
import type { ActivityReadsBackend } from './src/services/activityReads'
import type { memoryEssays } from './src/services/essayMemory'
import type { AppData } from './src/types'

export type ActivityMode = 'sample' | 'none'

const since = () => lastWorkingDay(todayISO())
/** The day before the window: where `activity=none` moves everything. */
const before = () => addDays(since(), -1)
const stamp = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`).toISOString()

/** `activity=none`: nothing since the last working day. Records in the window are moved to the day before it. */
export function previewQuietDay(seed: AppData): void {
  const from = since()
  const to = before()
  const day = (d: string | undefined) => (d && d.slice(0, 10) >= from ? to : d)
  const time = (t: string | undefined) => (t && new Date(t).toLocaleDateString('en-CA') >= from ? stamp(to, '15:00') : t)
  for (const t of seed.tasks) {
    t.completedOn = day(t.completedOn)
    t.createdOn = day(t.createdOn)!
    // A task that would go late in the window went late before it.
    if (t.status !== 'done' && t.dueDate >= addDays(from, -1) && t.dueDate < todayISO()) t.dueDate = addDays(from, -2)
  }
  for (const d of seed.documents) d.addedOn = day(d.addedOn)!
  for (const m of seed.outbox) if (m.sentAt) m.sentAt = time(m.sentAt)!
  for (const c of seed.colleges) c.addedAt = time(c.addedAt)
  for (const d of seed.collegeListDrafts) d.approvedAt = time(d.approvedAt)
  for (const m of seed.meetings) if (m.status === 'completed') m.date = day(m.date)!
  for (const a of seed.activity) a.at = time(a.at)!
}

const BODY = 'The bus stopped at the river every morning, and I counted the same nine herons from the window while my brother read his maps aloud.'
const words = (n: number) => {
  const all = BODY.split(' ')
  return Array.from({ length: n }, (_, i) => all[i % all.length]).join(' ')
}

/** The default: three saved versions of Emily's personal statement, the last two since the last working day, 180 words added. */
export function previewEssayGrowth(essays: ReturnType<typeof memoryEssays>, seed: AppData): void {
  const emily = seed.students.find((s) => s.firstName === 'Emily')
  const essay = seed.documents.find((d) => d.kind === 'essay' && d.studentId === emily?.id && /personal statement/i.test(d.name))
  if (!emily || !essay) return
  const add = (n: number, day: string, hhmm: string, count: number) => {
    const id = `${essay.id}-growth-${n}`
    essays.versions.push({ id, studentId: emily.id, documentId: essay.id, body: words(count), wordCount: count, source: 'student', authorStudentId: emily.id, createdAt: stamp(day, hhmm) })
    essays.current.set(essay.id, id)
  }
  add(1, addDays(since(), -6), '17:10', 400)
  add(2, since(), '16:40', 520)
  add(3, todayISO(), '07:55', 580)
}

/** Reviews, plan saves and stories: who and when, as src/services/activityReads.ts reads them. */
export function previewActivityReads(mode: ActivityMode, seed: AppData): ActivityReadsBackend {
  return {
    async read() {
      const live = seed.students.filter((s) => !s.archived)
      if (mode === 'none') return { reviews: [], plans: [], stories: live.map((s) => ({ id: `story-${s.id}`, studentId: s.id, createdAt: stamp(before(), '18:00'), byStudent: true })) }
      const emily = live.find((s) => s.firstName === 'Emily')
      const essay = seed.documents.find((d) => d.kind === 'essay' && d.studentId === emily?.id && /personal statement/i.test(d.name))
      if (!emily || !essay) return { reviews: [], plans: [], stories: [] }
      return {
        reviews: [{ documentId: essay.id, studentId: emily.id, sentAt: stamp(addDays(since(), -3), '11:00'), finishedAt: stamp(todayISO(), '08:20') }],
        plans: [],
        stories: [{ id: 'story-emily-bus', studentId: emily.id, createdAt: stamp(since(), '19:05'), byStudent: true }],
      }
    },
  }
}
