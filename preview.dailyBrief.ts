// The preview's stand-in for the morning summary (POST /api/ai todayBrief).
// No model and no server: fixed lines built in code from the invented sample
// firm, so the layout can be seen and clicked. Off unless `&brief=` is given
// (docs/daily-brief/PLAN.md Q5):
//
//   &brief=ready      five lines, Write again (2 left); Write again works twice
//   &brief=slow       the same after 2.5 seconds, to see the held rows
//   &brief=again      Write again fails, the earlier lines stay with a note
//   &brief=none       "Nothing to summarise this morning."
//   &brief=allowance  "No summary today: the firm's AI allowance is used up."
//   &brief=failed     "The summary couldn't be written this morning."
//   &brief=off        nothing (the default)

import type { DailyBriefAnswer } from './shared/dailyBrief'
import { todayISO } from './src/lib/dates'
import type { AppData } from './src/types'

let writes = 0

function linesFor(data: Pick<AppData, 'students' | 'documents'>, round: number): DailyBriefAnswer['lines'] {
  const [a, b, c, d] = data.students.filter((s) => !s.archived)
  const essay = data.documents.find((x) => x.kind === 'essay' && x.studentId)
  const lines = [
    a && { text: `You promised ${a.firstName}’s parents the testing plan, 2 days late`, href: '/app/today#promises-due' },
    b && { text: `${b.firstName} at 3:30, not prepped yet`, href: `/app/meetings?student=${b.id}` },
    essay && { text: `${data.students.find((s) => s.id === essay.studentId)?.firstName ?? 'A student'}’s ${essay.name} hasn’t changed in 9 days, deadline Jan 1`, href: `/app/students/${essay.studentId}/essays/${essay.id}` },
    c && { text: `${c.firstName} sent 2 messages you haven’t read`, href: '/app?tab=students' },
    d && { text: round > 1 ? `${d.firstName} is behind: no college list yet` : `Follow up with ${d.firstName}’s mother, 3 days late`, href: round > 1 ? `/app/students/${d.id}` : '/app/students?sort=waiting' },
  ]
  return lines.filter((l): l is { text: string; href: string } => Boolean(l))
}

/** The answer for `mode`, or undefined when the preview leaves the feature off. */
export async function previewDailyBrief(mode: string | null, again: boolean, data: Pick<AppData, 'students' | 'documents'>): Promise<DailyBriefAnswer> {
  const day = todayISO()
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
  if (!mode || mode === 'off') return { state: 'off', day: '', lines: [], writesLeft: 0 }
  if (mode === 'slow' && !again) await new Promise((r) => setTimeout(r, 2500))
  if (again) await new Promise((r) => setTimeout(r, 1200))
  if (mode === 'none') return { state: 'no_facts', day, lines: [], writesLeft: 3 }
  if (mode === 'allowance') return { state: 'allowance', day, lines: [], writesLeft: 3 }
  if (mode === 'failed') return { state: 'failed', day, lines: [], writesLeft: 2 }
  if (!again) {
    writes = Math.max(writes, 1)
    return { state: 'ready', day, lines: linesFor(data, 1), writtenAt: at(95), writesLeft: 3 - writes }
  }
  if (mode === 'again') return { state: 'ready', day, lines: linesFor(data, 1), writtenAt: at(95), writesLeft: 3 - writes, again: 'failed' }
  writes = Math.min(3, writes + 1)
  return { state: 'ready', day, lines: linesFor(data, writes), writtenAt: at(0), writesLeft: 3 - writes }
}
