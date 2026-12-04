// Offline checks for saying what was noticed (D6 and D7 of the approve-only
// run): the runner that stores and closes observations, Today's one line, what
// each button does, what the assistant is given, and the wording. No keys and
// no network.
//
//   node --import tsx scripts/test-saying.ts      (also run by npm run test:notes)

import { readFileSync } from 'node:fs'
import { factNumbers, observationLine, observationsFor } from '../server/observations.js'
import { emptyServerProfile } from '../server/profile.js'
import { agentSystemPrompt, noticedRule } from '../server/prompts.js'
import { buildSeed } from '../src/data/seed.js'
import { addDays, todayISO } from '../src/lib/dates.js'
import { NOTICE, nextToShow } from '../src/lib/profile/notice.js'
import { readShown, shownKey, withShown, withTold, withWaiting, withoutWaiting } from '../src/lib/profile/shown.js'
import { OBSERVATION_LABEL } from '../src/lib/profile/sentences.js'
import { emptyProfile, type Observation } from '../src/lib/profile/types.js'
import type { AppData, CollegeApp, Student, Task } from '../src/types.js'

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
}

const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const TODAY = todayISO()
const seed = buildSeed()
const base: AppData = { ...seed, students: [], tasks: [], meetings: [], colleges: [], documents: [], reports: [], outbox: [], replies: [], activity: [], weeklyTexts: [], personalNotes: [], agentProposals: [], messageDrafts: [] }
const NAMES = ['Maya', 'Leo', 'Nora', 'Iris']
const student = (n: number): Student => ({ ...seed.students[0], id: `s${n}`, firstName: NAMES[n - 1], lastName: 'Vale', archived: false })
const S = [1, 2, 3, 4].map(student)
const college = (id: string, studentId: string, deadline: string): CollegeApp => ({ id, studentId, name: `College ${id}`, deadline, status: 'in_progress', fit: 'Target' }) as CollegeApp
const task = (id: string, studentId: string, dueDate: string): Task => ({ id, studentId, title: 'Draft the essay', category: 'planning', owner: 'student', dueDate, status: 'todo', source: 'counselor', createdOn: TODAY, attachments: [] }) as Task
const row = (id: string, more: Partial<Observation> = {}): Observation => ({ id, kind: 'deadline_cluster', key: `deadline_cluster:${id}`, fact: { date: addDays(TODAY, 5), daysAway: 5, studentIds: ['s1', 's2', 's3'], without: ['s2'] }, studentId: 's2', status: 'new', createdAt: new Date().toISOString(), ...more })

// ── What the device remembers of today ──────────────────────────────────────
{
  const fresh = readShown(null, TODAY)
  check('nothing kept is an empty day', fresh.day === TODAY && fresh.ids.length === 0 && fresh.told.length === 0 && fresh.waiting.length === 0)
  const day = withTold(withShown(withShown(fresh, 'a'), 'a'), 'heavy_day')
  check('an observation shown twice counts once, and a kind told once is remembered', day.ids.length === 1 && day.told.includes('heavy_day'))
  const kept = readShown(JSON.stringify(withWaiting(day, { id: 'a', status: 'later', snoozeUntil: 'x' })), TODAY)
  check('the same day reads back as it was', kept.ids[0] === 'a' && kept.told[0] === 'heavy_day' && kept.waiting.length === 1)
  const next = readShown(JSON.stringify(kept), addDays(TODAY, 1))
  check('the next day starts at nothing shown, and keeps an answer that was not saved', next.ids.length === 0 && next.told.length === 0 && next.waiting.length === 1)
  check('a saved answer is let go', withoutWaiting(next, 'a').waiting.length === 0)
  check('something unreadable is an empty day, not an error', readShown('{not json', TODAY).ids.length === 0 && readShown('[1,2]', TODAY).waiting.length === 0)
  check('the day is kept for one counselor in one firm', shownKey('f1', 'u1') !== shownKey('f1', 'u2') && shownKey('f1', 'u1') !== shownKey('f2', 'u1'))
}

// ── Today's line: at most one a load, three a day ───────────────────────────
{
  const data: AppData = { ...base, students: S, colleges: ['s1', 's2', 's3'].map((id, i) => college(`c${i}`, id, addDays(TODAY, 5))), tasks: [task('t1', 's1', addDays(TODAY, 2)), task('t3', 's3', addDays(TODAY, 2))] }
  const ctx = { data, profile: emptyProfile(), me: 'u', today: TODAY, now: new Date(), owner: true }
  const three = [row('o1'), row('o2', { key: 'k2' }), row('o3', { key: 'k3' }), row('o4', { key: 'k4' })]
  check('one is offered when the day has shown none', nextToShow(three, ctx, { today: 0 })?.id !== undefined)
  check('after three in a day no new one is offered', NOTICE.perDay === 3 && nextToShow(three, ctx, { today: 3, ids: [] }) === undefined)
  check('…but one already shown today is shown again, so a reload does not use up the day', nextToShow(three, ctx, { today: 3, ids: ['o3'] })?.id === 'o3')
  check('nothing stored, nothing shown', nextToShow([], ctx, { today: 0 }) === undefined)
}

// ── Every button does something that exists, and none of it sends ───────────
{
  const noticeSource = src('src/lib/profile/notice.ts')
  const union = noticeSource.slice(noticeSource.indexOf('export type ActionSpec ='), noticeSource.indexOf('export interface Said'))
  const types = [...union.matchAll(/type: '([a-z_]+)'/g)].map((m) => m[1])
  const actions = src('src/services/noticeActions.ts')
  const handlers = actions.slice(actions.indexOf('export const ACTIONS'))
  check('the actions are the nine the detectors can ask for', types.length === 9 && new Set(types).size === 9, types)
  check('every kind of action has a handler', types.every((t) => new RegExp(`\\n  ${t}: `).test(handlers)), types.filter((t) => !new RegExp(`\\n  ${t}: `).test(handlers)))
  const wiring = ['src/services/noticeActions.ts', 'src/services/noticing.ts', 'src/components/today/NoticedLine.tsx'].map(src).join('\n')
  check('no handler, and nothing around it, sends, queues or dispatches a message', !/sendMessage|queueMessage|runDispatch|approveAgentProposal|reviewParentUpdate|reviewRecap/.test(wiring))
  check('adding a task goes through the store’s own action and waits to know it landed', /attempt\(\(\) => useStore\.getState\(\)\.addTask\(/.test(actions) && /notifyUndo\(`Task added for \$\{name\}`/.test(actions))
  check('a brief is the one the Meetings page prepares', /prepareBrief\(id\)/.test(actions) && actions.includes("from './workflows'"))
  check('asking the assistant puts words in its box and sends nothing', /env\.ask\(text\)/.test(actions) && !/agentClient/.test(wiring))
  const line = src('src/components/today/NoticedLine.tsx')
  check('the line is worded only by the fixed sentences', line.includes('sentenceFor(line, data)') && line.includes('{said.text}') && line.includes('{said.action.label}'))
  check('the line is a plain labelled region, not an announcement, and holds no place when empty', line.includes('aria-label="Noticed for you"') && !/aria-live/.test(line) && line.includes('if (!line || !said) return null'))
  check('its controls come in order: the action, Later, then the menu with Not useful and Stop these', line.indexOf('{said.action.label}') < line.indexOf('Later\n') && line.indexOf('Later\n') < line.indexOf('<IconButton') && line.includes("label: 'Not useful'") && line.includes("label: 'Stop these'"))
  const today = src('src/screens/counselor/Today.tsx')
  check('Today shows it under the greeting, never on an empty firm and never beside Getting started', today.includes('{!none && !starting && <NoticedLine'))
  check('Today’s “?” says what the line under the greeting is, in three lines', (() => { const h = src('src/lib/pageHelp.ts'); const t = h.slice(h.indexOf("case 'today'"), h.indexOf("case 'inbox'")); return t.includes('one line under the greeting') && (t.match(/^\s+[`'].*[`'],$/gm) ?? []).length === 3 })())
  check('the runner is started once, beside the profile', src('src/components/Layout.tsx').includes('useEffect(() => watchNoticing(), [])'))
  check('“Draft an update” opens the Parent reports tab drafting at once, and the tab drafts once and takes the word out of the address', actions.includes('withDraftParam(spec.to, spec.meetingId)') && /params\.get\('draft'\)/.test(src('src/screens/counselor/student/ReportsTab.tsx')) && /next\.delete\('draft'\)/.test(src('src/screens/counselor/student/ReportsTab.tsx')))
  check('the student page opens its task form from the address an action uses', src('src/screens/counselor/student/Overview.tsx').includes("taskParams.get('task') === 'new'") && actions.includes('?task=new'))
}

// ── What the assistant is given ─────────────────────────────────────────────
{
  const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
  const SID = '11111111-1111-4111-8111-111111111111'
  type Asked = { table: string; where: [string, unknown][] }
  const asked: Asked[] = []
  const client = (rows: unknown[] | null, error: unknown = null) =>
    ({
      from: (table: string) => {
        const call: Asked = { table, where: [] }
        asked.push(call)
        const q = {
          select: () => q,
          eq: (c: string, v: unknown) => (call.where.push([c, v]), q),
          in: (c: string, v: unknown) => (call.where.push([c, v]), q),
          then: (done: (r: unknown) => unknown) => done(table === 'observations' ? { data: rows, error } : { data: [{ id: SID, first_name: 'Maya' }], error: null }),
        }
        return q
      },
    }) as never
  const who = (rows: unknown[] | null, error: unknown = null) => ({ client: client(rows, error), firmId: 'firm-1', userId: 'user-1' })
  const dbRow = (n: number, more: Record<string, unknown> = {}) => ({ id: ID(n), student_id: SID, kind: 'rhythm', fact: { studentId: SID, lastMeetingOn: '2026-10-29', daysSince: 35, usualGapDays: 14, meetings: 4 }, key: `rhythm:${n}`, status: 'new', snooze_until: null, ...more })

  const lines = await observationsFor(who([dbRow(1)]), [ID(1)], emptyServerProfile())
  check('a row becomes one line: who it is about, the fixed sentence, the offer and the numbers', lines === '- [n1, about Maya] Maya’s last meeting was 5 weeks ago; you usually meet every 2 weeks. Offer: Propose times. (lastMeetingOn 2026-10-29, daysSince 35, usualGapDays 14, meetings 4)', lines)
  const first = asked.find((a) => a.table === 'observations')!
  check('the rows are asked for as the caller: their firm, their user id, and only the ids named', first.where.some(([c, v]) => c === 'user_id' && v === 'user-1') && first.where.some(([c, v]) => c === 'firm_id' && v === 'firm-1') && first.where.some(([c, v]) => c === 'id' && Array.isArray(v) && v.length === 1))
  asked.length = 0
  check('with no ids nothing is read at all', (await observationsFor(who([dbRow(1)]), [], emptyServerProfile())) === '' && (await observationsFor(who([dbRow(1)]), undefined, emptyServerProfile())) === '' && asked.length === 0)
  check('an id that is not a database id is dropped before anything is read', (await observationsFor(who([dbRow(1)]), ['obs-1', "x' or 1=1"], emptyServerProfile())) === '' && asked.length === 0)
  check('at most three are read, whatever was asked', (await observationsFor(who([dbRow(1)]), [ID(1), ID(2), ID(3), ID(4), ID(5)], emptyServerProfile())).length > 0 && (asked.find((a) => a.table === 'observations')!.where.find(([c]) => c === 'id')![1] as unknown[]).length === 3)
  check('no table, or a failed read, is nothing and not an error', (await observationsFor(who(null, { code: 'PGRST205' }), [ID(1)], emptyServerProfile())) === '')
  check('one that was acted on, dismissed or put off is left out', (await observationsFor(who([dbRow(1, { status: 'acted' }), dbRow(2, { status: 'dismissed' }), dbRow(3, { status: 'later', snooze_until: new Date(Date.now() + 86_400_000).toISOString() })]), [ID(1), ID(2), ID(3)], emptyServerProfile())) === '')
  const stopped = { ...emptyServerProfile(), stated: { ...emptyServerProfile().stated, stopped: [{ kind: 'rhythm' as const }] } }
  check('a kind the counselor stopped is left out', (await observationsFor(who([dbRow(1)]), [ID(1)], stopped)) === '')
  check('a row of an unknown kind, or with no fact, is left out', (await observationsFor(who([dbRow(1, { kind: 'made_up' }), dbRow(2, { fact: 'text' })]), [ID(1), ID(2)], emptyServerProfile())) === '')
  check('the numbers of a fact carry no id, no name and no quoted text', factNumbers({ studentId: SID, meetingId: 'm', quote: 'I will send it', title: 'x', fromName: 'Helen', daysSince: 9, date: '2026-12-08', ids: ['a'], without: ['b'] }) === 'daysSince 9, date 2026-12-08')
  check('a line about no one student says so', observationLine({ sentence: 'Tomorrow has 5 meetings, and 1 has a brief.', offer: 'Prepare briefs', fact: { meetings: 5, briefs: 1 } }).startsWith('- [about the caseload] Tomorrow has 5 meetings'))
  const server = src('server/observations.ts')
  check('the server writes the line itself: nothing but ids comes from the browser', !/args\.message|body\.data|request\./.test(server) && server.includes('forModel(o, people)'))
  const run = src('server/agent/run.ts')
  check('the assistant reads them with the caller’s own client and id', run.includes('const caller = { client: args.user, firmId: args.firmId, userId: args.counselorId }') && run.includes('noticedFor(caller, args.noticed, ctx.profile)'))
  check('the request carries ids only, at most three', /noticed: z\.array\(z\.string\(\)\.uuid\(\)\)\.max\(3\)\.optional\(\)/.test(src('shared/agent.ts')))

  const input = { counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', student: null, today: TODAY }
  const without = agentSystemPrompt(input)
  const withSome = agentSystemPrompt({ ...input, observations: lines })
  check('with nothing noticed the prompt says nothing about it, and is what it was', !/Noticed for this counselor|Also, Maya/.test(without) && agentSystemPrompt({ ...input, observations: '' }) === without)
  check('with something noticed the lines and the rule come last', withSome.startsWith(without) && withSome.endsWith(noticedRule(lines)) && withSome.includes(lines))
  const rule = noticedRule(lines)
  check('the rule: at most one, after the answer, about the student or subject at hand', /at most one, as the last sentence of your reply, after your answer/.test(rule) && /only when it is about the student or the subject the counselor just asked about/.test(rule))
  check('the rule: never first, never with a proposal, never changing a number', /Never open a reply with one/.test(rule) && /Never add one to a reply in which you proposed something/.test(rule) && /Keep every number, date and name exactly as the line gives it/.test(rule))
  check('the rule says that adding nothing is the usual result', /Adding nothing is the usual, correct result/.test(rule))
}

// ── Wording ─────────────────────────────────────────────────────────────────
{
  const BAD = /ignored|forgot|neglect|haven['’]t bothered/i
  const SHOUT = /[A-Za-z]!(\s|$)/
  // Every string and every line of text on screen in the files that say something to the counselor.
  const files = ['src/services/noticing.ts', 'src/services/noticeActions.ts', 'src/components/today/NoticedLine.tsx', 'src/components/HowIWork.tsx', 'src/lib/profile/sentences.ts', 'src/lib/profile/shown.ts']
  for (const file of files) {
    const text = src(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const literals = text.match(/(`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g) ?? []
    const shown = [...literals.map((l) => l.replace(/\$\{[^}]*\}/g, '')), ...[...text.matchAll(/>([^<>{}\n]{12,})</g)].map((m) => m[1])]
    const bad = shown.filter((s) => BAD.test(s) || SHOUT.test(s))
    check(`${file}: nothing it says holds "ignored", "forgot", "neglect" or an exclamation mark`, shown.length > 5 && bad.length === 0, bad.slice(0, 3))
  }
  const rule = noticedRule('- [about Maya] x')
  check('the assistant’s rule is held to the same words', !BAD.test(rule) && !SHOUT.test(rule))
  check('the names under "Stopped" are held to the same words', Object.values(OBSERVATION_LABEL).every((l) => !BAD.test(l) && !l.includes('!')))
  const how = src('src/components/HowIWork.tsx')
  check('a kind that stopped by itself says why, under "Stopped"', how.includes('item.auto') && how.includes('It stopped by itself after you dismissed it three times in a row.'))
  const privacy = src('src/screens/Legal.tsx')
  check('/privacy says what is counted, that only the counselor sees it, and how to delete it', /opened, met, messaged, task/.test(privacy) && /owner of your firm cannot see it/.test(privacy) && /Forget everything/.test(privacy) && /Forget this/.test(privacy))
}

// ── The runner: stores once, closes without a word ──────────────────────────
{
  const memory = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) }
  globalThis.fetch = (async () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const { emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
  const backendModule = (await vite.ssrLoadModule('/src/services/profileBackend.ts')) as typeof import('../src/services/profileBackend')
  const profile = (await vite.ssrLoadModule('/src/services/profile.ts')) as typeof import('../src/services/profile')
  const noticing = (await vite.ssrLoadModule('/src/services/noticing.ts')) as typeof import('../src/services/noticing')
  const { onNotify } = (await vite.ssrLoadModule('/src/lib/notify.ts')) as typeof import('../src/lib/notify')

  let stored: Observation[] = []
  let kept = { stated: emptyProfile().stated, learned: { asOf: TODAY } as ReturnType<typeof emptyProfile>['learned'] }
  let tables = true
  const backend: import('../src/services/profileBackend').ProfileBackend = {
    available: async () => tables,
    loadProfile: async () => ({ ...kept }),
    saveProfile: async (_who, patch) => {
      kept = { ...kept, ...(patch.stated ? { stated: patch.stated } : {}), ...(patch.learned ? { learned: patch.learned } : {}) }
      return true
    },
    loadTouches: async () => [],
    recordTouches: async () => true,
    loadObservations: async () => stored,
    addObservations: async (_who, list) => {
      const made = list.map((o, i): Observation => ({ ...o, id: `obs-${stored.length + i}`, status: 'new', createdAt: new Date().toISOString() }))
      stored = [...made, ...stored]
      return made
    },
    updateObservation: async (id, patch) => {
      stored = stored.map((o) => (o.id === id ? { ...o, status: patch.status, snoozeUntil: patch.snoozeUntil ?? undefined } : o))
      return true
    },
    removeObservations: async (ids) => {
      stored = stored.filter((o) => !ids.includes(o.id))
      return true
    },
    forgetEverything: async () => true,
  }
  backendModule.setProfileBackend(backend)
  const said: string[] = []
  onNotify((n) => said.push('message' in n ? n.message : n.kind), true)

  const cluster: AppData = { ...emptyAppData(), students: S, colleges: ['s1', 's2', 's3'].map((id, i) => college(`c${i}`, id, addDays(TODAY, 5))), tasks: [task('t1', 's1', addDays(TODAY, 2)), task('t3', 's3', addDays(TODAY, 2))] }
  const signIn = (data: AppData) => useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@example.com', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data } as never)

  signIn(cluster)
  await noticing.lookNow()
  check('before the profile has loaded the runner does nothing', stored.length === 0 && noticing.noticeContext() === undefined)
  await profile.loadProfile()
  await noticing.lookNow()
  check('once it has, what the records support is stored', stored.length === 1 && stored[0].kind === 'deadline_cluster', stored.map((o) => o.kind))
  await noticing.lookNow()
  await noticing.lookNow()
  check('…once: looking again adds nothing', stored.length === 1)

  const line = noticing.lineForToday(profile.useProfileStore.getState().observations)
  await new Promise((r) => setTimeout(r, 20))
  check('Today is given that one, and it is marked shown', line?.kind === 'deadline_cluster' && stored[0].status === 'shown' && noticing.shownTodayIds().length === 1)
  check('asked again on the same load, it is the same one and the day’s count does not move', noticing.lineForToday(profile.useProfileStore.getState().observations)?.id === line?.id && noticing.shownTodayIds().length === 1)
  check('the assistant is not handed what Today already showed', noticing.noticedForAssistant().length === 0)

  // The cause goes: the student gets a task due before the deadline.
  useStore.setState({ data: { ...cluster, tasks: [...cluster.tasks, task('t2', 's2', addDays(TODAY, 3))] } })
  said.length = 0
  await noticing.lookNow()
  check('when its cause is gone it is closed, without a word', stored.length === 0 && profile.useProfileStore.getState().observations.length === 0 && said.length === 0, said)
  check('…and Today’s line is gone with it, with no other put in its place on this load', noticing.lineForToday(profile.useProfileStore.getState().observations) === undefined)

  // Stop these: stored, obeyed, and said once with a way back.
  noticing.resetNoticing()
  memory.clear()
  useStore.setState({ data: cluster })
  await noticing.lookNow()
  const again = noticing.lineForToday(profile.useProfileStore.getState().observations)!
  said.length = 0
  noticing.respond(again, 'stop')
  await new Promise((r) => setTimeout(r, 20))
  check('"Stop these" dismisses it, stops the kind for the counselor, and says so once with a way back', stored[0]?.status === 'dismissed' && kept.stated.stopped.some((s) => s.kind === 'deadline_cluster' && !s.studentId) && said.length === 1 && said[0] === 'Stopped. Turn it back on in Settings, How I work.', { said, stopped: kept.stated.stopped })
  stored = []
  profile.useProfileStore.setState({ observations: [] })
  await noticing.lookNow()
  check('a stopped kind is not noticed again', stored.length === 0)

  // "Later" hides it for seven days.
  await profile.saveStated({ stopped: [] })
  noticing.resetNoticing()
  memory.clear()
  await noticing.lookNow()
  const third = noticing.lineForToday(profile.useProfileStore.getState().observations)!
  noticing.respond(third, 'later')
  await new Promise((r) => setTimeout(r, 20))
  const days = stored[0]?.snoozeUntil ? Math.round((Date.parse(stored[0].snoozeUntil) - Date.now()) / 86_400_000) : 0
  check('"Later" puts it off for 7 days, and the line leaves', stored[0]?.status === 'later' && days === 7 && noticing.lineForToday(profile.useProfileStore.getState().observations) === undefined, { status: stored[0]?.status, days })

  // With no tables there is no noticing at all.
  tables = false
  stored = []
  profile.resetProfile()
  noticing.resetNoticing()
  await profile.loadProfile()
  await noticing.lookNow()
  check('with the tables missing nothing is looked for, stored or shown', stored.length === 0 && noticing.noticeContext() === undefined && noticing.lineForToday([]) === undefined)
  await vite.close()
}

console.log(failed === 0 ? `\nAll ${count} saying checks passed.` : `\n${failed} of ${count} saying checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
