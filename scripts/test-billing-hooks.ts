// Offline checks for where billing reaches into the rest of the app: the
// briefing's line for meetings to confirm as hours, the length in "Log a
// meeting" that confirms that meeting's hours once it is logged, and the
// meetings' entries made when a firm member's workspace loads. Nothing in the
// calendar sync or the Google server code knows about billing.
// No network, no database, no model.
//
//   node --import tsx scripts/test-billing-hooks.ts

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { BRIEFING_LINES, briefing, type BriefingInput } from '../src/lib/briefing.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const src = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

// ── The briefing's line ─────────────────────────────────────────────────────
{
  const base: BriefingInput = { data: { students: [], documents: [], colleges: [] }, today: '2026-12-05', meetingsToday: [], draftsWaiting: 0, essayChanges: [], attention: 0, followUps: [] }
  const hours = (input: BriefingInput) => briefing(input).find((l) => l.to === '/app/billing')
  const one = hours({ ...base, meetingsToConfirm: 1 })
  check('one meeting: "1 meeting to confirm as hours", to Billing', one?.text === '1 meeting to confirm as hours' && one.to === '/app/billing', one?.text)
  const three = hours({ ...base, meetingsToConfirm: 3 })
  check('three: "3 meetings to confirm as hours", to Billing', three?.text === '3 meetings to confirm as hours' && three.to === '/app/billing', three?.text)
  check('none to confirm: no line', hours({ ...base, meetingsToConfirm: 0 }) === undefined && briefing({ ...base, meetingsToConfirm: 0 }).length === 0)
  check('the count not given (billing not read, or off): no line', hours(base) === undefined && briefing(base).length === 0)

  const full = briefing({
    ...base,
    meetingsToday: [{ meeting: { id: 'm1' }, student: { id: 'ana' } }],
    draftsWaiting: 2,
    meetingsToConfirm: 3,
    attention: 1,
    followUps: [{ daysLate: 1, lateness: 'late' }],
  })
  const keys = full.map((l) => l.to)
  check('after the meetings line, before drafts waiting', keys.indexOf('/app/billing') === keys.indexOf('/app/meetings') + 1 && keys.indexOf('/app') === keys.indexOf('/app/billing') + 1, keys.join())
  const crowded = briefing({ ...base, meetingsToday: [{ meeting: { id: 'm1' }, student: { id: 'ana' } }], draftsWaiting: 2, unreadStudentMessages: 4, essaysWithActivity: 2, meetingsToConfirm: 3, attention: 1, followUps: [{ daysLate: 1, lateness: 'late' }] })
  check('still at most the briefing’s cap of lines', crowded.length === BRIEFING_LINES, String(crowded.length))
  check('the briefing stays pure: it reads no store or service', !/from '\.\.\/(services|store)\//.test(src('src/lib/briefing.ts')))
  const panel = src('src/components/today/Briefing.tsx')
  check('Briefing gathers the count from the billing overview and passes it in', panel.includes('useBilling((s) => s.overview)') && panel.includes('meetingsToConfirm'))
  check('…only the signed-in person’s entries from meetings still to confirm', /e\.state === 'to_confirm'/.test(panel) && /e\.source === 'meeting'/.test(panel) && /e\.counselorId === userId/.test(panel))
}

// ── Making the meetings' entries on load ────────────────────────────────────
{
  const layout = src('src/components/Layout.tsx')
  const counselor = layout.slice(layout.indexOf('export function CounselorLayout'), layout.indexOf('function Sheet('))
  const student = layout.slice(layout.indexOf('export function StudentLayout'))
  check('the counselor layout makes the meetings’ entries when it mounts', /useEffect\(\(\) => [^\n]*useBilling\.getState\(\)\.sync\(\)[^\n]*, \[\]\)/.test(counselor))
  check('…and loads the overview there too', /useEffect\(\(\) => [^\n]*useBilling\.getState\(\)\.load\(\)[^\n]*, \[\]\)/.test(counselor))
  check('…never on a student’s pages', !student.includes('useBilling'))
  check('…and only behind RequireFirm, which waits for a ready account and a loaded firm', /if \(load !== 'ready' \|\| mode !== 'firm'\) return/.test(src('src/components/RequireFirm.tsx')) && /<Route element=\{<RequireFirm \/>\}>\s*<Route path="\/app" element=\{<CounselorLayout \/>\}>/.test(src('src/App.tsx')))
}

// ── "Log a meeting" confirms that meeting's hours ───────────────────────────
{
  const forms = src('src/components/forms.tsx')
  const log = forms.slice(forms.indexOf('export function LogMeetingModal'), forms.indexOf('export function AddLinkModal'))
  const call = log.indexOf('billing.confirmMeeting(')
  check('Log a meeting confirms the meeting’s entry', call > 0)
  check('…only after its save has landed', call > log.indexOf('const saved = await attempt(') && call > log.indexOf('if (!saved.ok)') && call > log.indexOf('id = saved.value'))
  check('…without waiting on it or failing the save', log.includes('void billing.confirmMeeting(') && (forms.match(/billing\.confirmMeeting\(/g) ?? []).length === 1)
  check('…with a "Length" line in the form', /<Field label="Length"[^>]*>\s*<input /.test(log))
  check('scheduling a meeting does not touch billing', !forms.slice(forms.indexOf('export function MeetingFormModal'), forms.indexOf('export function LogMeetingModal')).includes('billing'))
}

// ── The calendar and Google stay out of it ──────────────────────────────────
{
  const files = (dir: string): string[] =>
    readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((name) => {
      const path = `${dir}/${name}`
      return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? files(path) : [path]
    })
  check('src/lib/calendarSync.ts does not mention billing', !/billing/i.test(src('src/lib/calendarSync.ts')))
  const google = files('server/google').filter((f) => /\.(ts|tsx)$/.test(f))
  const named = google.filter((f) => /billing/i.test(src(f)))
  check('nothing under server/google mentions billing', google.length > 0 && named.length === 0, named.join(', '))
}

console.log(failed === 0 ? `\nAll ${count} billing hook checks passed.` : `\n${failed} of ${count} billing hook checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
