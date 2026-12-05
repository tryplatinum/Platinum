// Offline checks for "Also notify" in the meeting dialogs: who can be told,
// what each is sent, that pressing Schedule queues exactly what was ticked as
// one press with one Undo, that nothing is sent twice, and the wait for a link
// a provider is still making. Through the real store (lib/meetings, the store's
// sendMessage and cancelQueued), with Supabase's requests answered here. No
// keys and no network. Every person here is invented.
//
//   node --import tsx scripts/test-meeting-notify.ts      (also run by npm run test:notes)

import { readFileSync } from 'node:fs'

type Row = Record<string, unknown>
const outbox = new Map<string, Row>()
/** Every queue_message call, with the meeting it named. */
const queuedCalls: { payload: Row; meetingId: unknown }[] = []
const cancelCalls: string[] = []
/** The order things reached the "database": queue_message, cancel_message, apply_changes (with what it deleted). */
const order: string[] = []
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const line = (studentId: unknown, text: string): Row => ({ id: crypto.randomUUID(), firm_id: 'f', student_id: studentId, at: new Date().toISOString(), actor: 'counselor', actor_user: 'u', text })

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
  const args = (typeof raw === 'string' && raw ? JSON.parse(raw) : {}) as Row
  const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1]
  if (name === 'queue_message') {
    const p = args.payload as Row
    queuedCalls.push({ payload: p, meetingId: args.p_meeting_id })
    order.push('queue_message')
    if (p.kind === 'meeting_notice' && typeof args.p_meeting_id !== 'string') return json({ code: '22023', message: 'The meeting notice needs a meeting of this student.', details: null, hint: null }, 400)
    const at = new Date().toISOString()
    const row: Row = {
      id: p.id, firm_id: 'f', student_id: p.studentId, sent_at: at, to_kind: p.toKind, to_name: p.toName, parent_id: p.parentId ?? null,
      channel: p.channel, language: p.language, kind: p.kind, body: p.body, body_en: p.bodyEn ?? null, trigger: p.trigger ?? 'approved',
      task_id: p.taskId ?? null, note: p.note ?? null, dedupe_key: p.dedupeKey ?? null, approval: { by: p.approvedBy ?? 'Counselor', byId: 'u', at },
      status: 'queued', send_after: new Date(Date.now() + 10_000).toISOString(), approved_by: 'u', approved_at: at,
      provider_message_id: null, error: null, delivery_detail: null, meeting_id: args.p_meeting_id ?? null,
    }
    outbox.set(String(p.id), row)
    return json({ message: row, activity: line(p.studentId, `Approved a ${String(p.kind).replaceAll('_', ' ')} to ${String(p.toName)}.`) })
  }
  if (name === 'cancel_message') {
    const row = outbox.get(String(args.id))
    cancelCalls.push(String(args.id))
    order.push('cancel_message')
    if (!row || row.status !== 'queued') return json({ code: '42501', message: 'That message can no longer be undone.', details: null, hint: null }, 403)
    row.status = 'cancelled'
    return json({ message: row, activity: line(row.student_id, `Cancelled a ${String(row.kind).replaceAll('_', ' ')} to ${String(row.to_name)}.`) })
  }
  if (name === 'apply_changes') {
    const deleted = ((args.changes as { delete?: { meetings?: string[] } } | undefined)?.delete?.meetings ?? []).length
    order.push(deleted ? 'apply_changes:delete_meeting' : 'apply_changes')
    return json(null)
  }
  // save_changes is not answered: the store then saves with apply_changes and queue_message, as on an older database.
  if (name) return json({ code: 'PGRST202', message: `no ${name}`, details: null, hint: null }, 404)
  return json(null)
}) as typeof fetch

const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const load = <T>(path: string) => vite.ssrLoadModule(path) as Promise<T>
const { supabase } = await load<typeof import('../src/lib/supabase')>('/src/lib/supabase.ts')
const { useStore } = await load<typeof import('../src/store/store')>('/src/store/store.ts')
const { buildSeed } = await load<typeof import('../src/data/seed')>('/src/data/seed.ts')
const { withFreshIds } = await load<typeof import('../src/data/ids')>('/src/data/ids.ts')
const { scheduleMeeting, changeMeeting, cancelMeeting } = await load<typeof import('../src/lib/meetings')>('/src/lib/meetings.ts')
const notifyLib = await load<typeof import('../src/lib/meetingNotify')>('/src/lib/meetingNotify.ts')
const { noticeRows, chosenRows, timeChanged, notifyMeeting, noticeBody, heldNotices, LINK_WAIT_MS } = notifyLib
const { onNotify } = await load<typeof import('../src/lib/notify')>('/src/lib/notify.ts')
const { heldSentence } = await load<typeof import('../src/lib/held')>('/src/lib/held.ts')
const { countdownLine } = await load<typeof import('../src/lib/notices')>('/src/lib/notices.ts')
const { kindLabelOf } = await load<typeof import('../src/lib/conversations')>('/src/lib/conversations.ts')
const { activityLine } = await load<typeof import('../src/lib/activityLine')>('/src/lib/activityLine.ts')
const { LINK_PENDING_LINE, JOIN_LABEL, noticeText, timeZoneName } = await load<typeof import('../shared/meetingNotice')>('/shared/meetingNotice.ts')
const { draftWords, wordLimitFor } = await load<typeof import('../shared/draftLength')>('/shared/draftLength.ts')
const { emailSubject } = await load<typeof import('../shared/emailSubject')>('/shared/emailSubject.ts')
const { validateQueuePayload } = await load<typeof import('../shared/outbox')>('/shared/outbox.ts')
type Notice = import('../src/lib/notify').Notice
type Student = import('../src/types').Student
type NoticeRow = import('../src/lib/meetingNotify').NoticeRow

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
  if (!ok) failed++
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session: { user: { id: 'u' } } }, error: null })

// An invented family: the student texts, and three parents read English, Simplified and Traditional Chinese. One more is on WeChat.
const seed = withFreshIds(buildSeed())
const base = seed.students[0]
const P = { en: crypto.randomUUID(), hans: crypto.randomUUID(), hant: crypto.randomUUID(), wechat: crypto.randomUUID() }
const family: Student = {
  ...base,
  firstName: 'Nora',
  lastName: 'Vale',
  localName: '韦诺拉',
  phone: '+15550100',
  email: 'nora.vale@students.example',
  preferredChannel: 'text',
  parents: [
    { id: P.en, name: 'Helen Vale', relationship: 'Mother', language: 'en', channel: 'email', email: 'helen.vale@example.com', isPrimary: true },
    { id: P.hans, name: 'Wei Ming', localName: '韦明', relationship: 'Father', language: 'zh-Hans', channel: 'text', phone: '+15550101', isPrimary: false },
    { id: P.hant, name: 'Lin Shu-hua', localName: '林淑華', relationship: 'Guardian', language: 'zh-Hant', channel: 'email', email: 'shuhua.lin@example.com', isPrimary: false },
    { id: P.wechat, name: 'Wei Lan', localName: '韦兰', relationship: 'Guardian', language: 'zh-Hans', channel: 'wechat', wechatId: 'weilan_example', isPrimary: false },
  ],
}
useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...seed, students: [family, ...seed.students.slice(1)], outbox: [] } })
const store = () => useStore.getState()
const saved = () => store().whenSaved()
const notices: Notice[] = []
onNotify((n) => void notices.push(n))
const countdowns = () => notices.filter((n): n is Extract<Notice, { kind: 'queue' }> => n.kind === 'queue')
const ZONE = 'America/Los_Angeles'
const LINK = 'https://video.example/j/4455667788'
const everyone = (rows: readonly NoticeRow[]) => new Set(rows.filter((r) => !r.reason).map((r) => r.key))
const ofMeeting = (id: string) => [...outbox.values()].filter((r) => r.meeting_id === id)

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const meetingId = scheduleMeeting({ studentId: family.id, title: 'Princeton essay review', date: day(5), time: '16:00', durationMin: 45, videoLink: LINK, videoProvider: 'manual' })
await saved()
const meeting = () => store().data.meetings.find((m) => m.id === meetingId)!

// ── Who can be told ─────────────────────────────────────────────────────────
{
  const rows = noticeRows(family, 'scheduled')
  check('one row for the student and one for each parent', rows.length === 5 && rows[0].key === 'student' && rows.slice(1).every((r) => r.toKind === 'parent'))
  check('the student is ticked at first, and no parent is', rows[0].ticked && rows.slice(1).every((r) => !r.ticked))
  const wechat = rows.find((r) => r.parentId === P.wechat)!
  check('a parent on WeChat cannot be ticked, and the row says why', wechat.reason === 'WeChat isn’t connected' && !wechat.ticked, wechat.reason)
  check('…and is left out even if the press names them', chosenRows(rows, new Set(['student', `parent:${P.wechat}`])).map((r) => r.key).join() === 'student')
  const nobody = noticeRows({ ...family, phone: undefined, email: undefined, preferredChannel: 'email' }, 'scheduled')[0]
  check('a student with no phone or email is shown, unticked, with "No phone or email on file"', nobody.reason === 'No phone or email on file' && !nobody.ticked, nobody.reason)
  const noEmail = noticeRows({ ...family, email: undefined, preferredChannel: 'email' }, 'scheduled')[0]
  check('…one who prefers email and has none says so', noEmail.reason === 'No email address on file', noEmail.reason)
  const lineParent = noticeRows({ ...family, parents: [{ ...family.parents[0], channel: 'line' }] }, 'scheduled')[1]
  check('…and a parent on LINE: "LINE isn’t connected"', lineParent.reason === 'LINE isn’t connected', lineParent.reason)
  const also = src('src/components/meeting/AlsoNotify.tsx')
  check('the dialog shows such a row disabled, with the reason under the name', also.includes('disabled={Boolean(row.reason)}') && also.includes('hint={row.reason ?? how}'))
  check('…and shows the message under each ticked row, exactly as it will be queued', also.includes('{on && (') && also.includes('{preview(row)}'))
  check('a cancellation starts with nobody ticked', noticeRows(family, 'cancelled').every((r) => !r.ticked))
  check('one press names each person once, however often they are ticked', chosenRows([...rows, rows[0]], new Set(['student'])).length === 1)
}

// ── Nothing ticked, nothing sent ────────────────────────────────────────────
{
  const before = queuedCalls.length
  const result = await notifyMeeting({ meetingId, kind: 'scheduled', rows: noticeRows(family, 'scheduled'), ticked: new Set(), zone: ZONE, providerActive: false })
  await saved()
  check('nothing is queued when nobody is ticked', result.ok && result.queued.length === 0 && queuedCalls.length === before && store().data.outbox.length === 0)
}

// ── One message per person ticked, in their language, as one press ──────────
{
  notices.length = 0
  const rows = noticeRows(family, 'scheduled')
  const result = await notifyMeeting({ meetingId, kind: 'scheduled', rows, ticked: everyone(rows), zone: ZONE, providerActive: false })
  await saved()
  const calls = queuedCalls.slice(-4)
  check('four people ticked, four messages queued', result.ok && result.queued.length === 4 && calls.length === 4)
  check('…each a meeting_notice naming the meeting', calls.every((c) => c.payload.kind === 'meeting_notice' && c.meetingId === meetingId))
  const to = (key: string) => calls.find((c) => (key === 'student' ? c.payload.toKind === 'student' : c.payload.parentId === key))!.payload
  check('…the student’s in English', to('student').language === 'en' && String(to('student').body).startsWith('Hi Nora, you have a meeting with Sarah Lindqvist on '))
  check('…the English-reading parent’s in English', to(P.en).language === 'en' && String(to(P.en).body).startsWith('Hello, Nora has a meeting with Sarah Lindqvist'))
  check('…the Simplified Chinese parent’s in Simplified Chinese', to(P.hans).language === 'zh-Hans' && String(to(P.hans).body).includes('的会面定在') && String(to(P.hans).body).includes('美国太平洋时间') && String(to(P.hans).body).includes('诺拉'), String(to(P.hans).body))
  check('…the Traditional Chinese parent’s in Traditional Chinese', to(P.hant).language === 'zh-Hant' && String(to(P.hant).body).includes('的會面訂在') && String(to(P.hant).body).includes('美國太平洋時間') && String(to(P.hant).body).includes('時長45分鐘'), String(to(P.hant).body))
  const body = String(to('student').body)
  check('the text says the day, the time with the time zone, the length, the link, and is signed', /on \w+day, \w+ \d+ at 4:00 PM Pacific Time\. It runs 45 minutes\.\nJoin: https:\/\/video\.example\/j\/4455667788\n\nSarah Lindqvist$/.test(body), body)
  check('…in Chinese the link line is the reader’s own', String(to(P.hans).body).includes(`${JOIN_LABEL['zh-Hans']}${LINK}`) && String(to(P.hant).body).includes(`${JOIN_LABEL['zh-Hant']}${LINK}`))
  const queuedHere = store().data.outbox.filter((m) => m.meetingId === meetingId && m.status === 'queued')
  check('the store holds them, each as approved by the counselor', queuedHere.length === 4 && queuedHere.every((m) => m.trigger === 'approved' && m.approval?.byId === 'u'))
  const countdown = countdowns()
  check('one countdown for the press, covering all four, with one Undo', countdown.length === 1 && (countdown[0].also?.length ?? 0) === 3, countdown.map((c) => c.also?.length))
  check('…it reads "4 messages, sending in 9s", and says nothing of a link nobody waited for', countdownLine(4, 9, undefined, countdown[0].link) === '4 messages, sending in 9s')
  check('"2 messages, sending in 9s" for two', countdownLine(2, 9) === '2 messages, sending in 9s')
  const ctx = { counselorName: 'Sarah Lindqvist', counselorFirstName: 'Sarah', outbox: store().data.outbox }
  const lines = store().data.activity.filter((a) => /meeting notice/.test(a.text)).slice(0, 4).map((a) => activityLine(a, ctx))
  check('Activity has one approved line for each', lines.length === 4 && lines.every((l) => /^Sarah approved a meeting notice to .+\.$/.test(l)), lines)
  check('Messages and the Inbox call it a "Meeting notice"', kindLabelOf({ kind: 'meeting_notice' }) === 'Meeting notice')
  check('an email notice has a subject in each language', emailSubject('meeting_notice', 'en') === 'About your meeting' && emailSubject('meeting_notice', 'zh-Hans') === '会面通知' && emailSubject('meeting_notice', 'zh-Hant') === '會面通知')

  // Undo, as the countdown's button does it: every message of the press, one after another.
  for (const id of [countdown[0].messageId, ...(countdown[0].also ?? [])]) await store().cancelQueued(id)
  await saved()
  check('Undo cancels every message from the press', ofMeeting(meetingId).length === 4 && ofMeeting(meetingId).every((r) => r.status === 'cancelled') && store().data.outbox.filter((m) => m.meetingId === meetingId).every((m) => m.status === 'cancelled'))
}

// ── Never twice ─────────────────────────────────────────────────────────────
{
  const rows = noticeRows(family, 'scheduled')
  const first = await notifyMeeting({ meetingId, kind: 'scheduled', rows, ticked: new Set(['student']), zone: ZONE, providerActive: false })
  await saved()
  const firstId = first.ok ? first.queued[0] : ''
  check('a notice is queued to the student', first.ok && store().data.outbox.find((m) => m.id === firstId)?.status === 'queued')
  check('…and found as still inside its hold for that meeting and person', heldNotices(store().data.outbox, meetingId, rows[0]).map((m) => m.id).join() === firstId)
  changeMeeting(meetingId, { time: '17:30' })
  await saved()
  const cancelsBefore = cancelCalls.length
  const moved = await notifyMeeting({ meetingId, kind: 'moved', rows: noticeRows(family, 'moved'), ticked: new Set(['student']), zone: ZONE, providerActive: false })
  await saved()
  const live = store().data.outbox.filter((m) => m.meetingId === meetingId && m.toKind === 'student' && m.status === 'queued')
  check('a reschedule inside the first one’s hold undoes it through cancel_message, then queues the new one', cancelCalls.length === cancelsBefore + 1 && cancelCalls.at(-1) === firstId && store().data.outbox.find((m) => m.id === firstId)?.status === 'cancelled')
  check('…so the student has one notice on its way, worded "moved"', moved.ok && live.length === 1 && live[0].body.startsWith('Hi Nora, your meeting with Sarah Lindqvist has moved to ') && live[0].body.includes('5:30 PM'), live.map((m) => m.body))
  check('saving a reschedule with the same day, time and length tells nobody', !timeChanged({ date: day(5), time: '17:30', durationMin: 45 }, { date: day(5), time: '17:30', durationMin: 45 }) && timeChanged({ date: day(5), time: '17:30', durationMin: 45 }, { date: day(5), time: '17:30', durationMin: 60 }))
  const form = src('src/components/forms.tsx')
  check('…the dialog shows no rows then, and its press passes nobody', form.includes('(!meeting || timeChanged(meeting, when))') && form.includes('const telling = meeting && !timeChanged(meeting, fields) ? [] : rows'))
  for (const m of live) await store().cancelQueued(m.id)
  await saved()
}

// ── Waiting for a link a provider is still making ───────────────────────────
{
  /** A clock that moves only when slept on. `at` runs once the time passes it. */
  const fakeClock = (at?: { ms: number; run: () => void }) => {
    let t = 0
    let slept = 0
    return {
      clock: {
        now: () => t,
        sleep: async (ms: number) => {
          slept++
          t += ms
          if (at && t >= at.ms) {
            at.run()
            at = undefined
          }
        },
      },
      waited: () => t,
      sleeps: () => slept,
    }
  }
  changeMeeting(meetingId, { videoLink: undefined, videoProvider: undefined })
  await saved()
  const arrives = fakeClock({ ms: 3000, run: () => useStore.setState((s) => ({ data: { ...s.data, meetings: s.data.meetings.map((m) => (m.id === meetingId ? { ...m, videoLink: 'https://meet.example/abc-defg-hij', videoProvider: 'google_meet' as const } : m)) } })) })
  notices.length = 0
  const got = await notifyMeeting({ meetingId, kind: 'scheduled', rows: noticeRows(family, 'scheduled'), ticked: new Set(['student']), zone: ZONE, providerActive: true, clock: arrives.clock })
  await saved()
  const withLink = queuedCalls.at(-1)!.payload
  check('the link arrives at 3 seconds: the notice waits for it and carries it', got.ok && got.link === 'with' && String(withLink.body).includes('Join: https://meet.example/abc-defg-hij') && arrives.waited() >= 3000 && arrives.waited() < LINK_WAIT_MS, `${arrives.waited()}ms`)
  check('…and the countdown says "with the Meet link"', countdowns().at(-1)?.link === 'with' && countdownLine(1, 9, undefined, 'with') === 'Sending in 9s, with the Meet link')
  for (const m of store().data.outbox.filter((x) => x.status === 'queued')) await store().cancelQueued(m.id)
  changeMeeting(meetingId, { videoLink: undefined, videoProvider: undefined })
  await saved()

  const never = fakeClock()
  notices.length = 0
  const none = await notifyMeeting({ meetingId, kind: 'scheduled', rows: noticeRows(family, 'scheduled'), ticked: new Set(['student']), zone: ZONE, providerActive: true, clock: never.clock })
  await saved()
  const without = String(queuedCalls.at(-1)!.payload.body)
  check('the link never arrives: after 8 seconds the notice goes with no link line', none.ok && none.link === 'without' && never.waited() === LINK_WAIT_MS && !without.includes('Join:') && !without.includes('http'), `${never.waited()}ms`)
  check('…and the countdown says "without a link"', countdowns().at(-1)?.link === 'without' && countdownLine(1, 9, undefined, 'without') === 'Sending in 9s, without a link')
  check('…the queued text never holds the "added when the meeting is created" line', !without.includes(LINK_PENDING_LINE.en))
  for (const m of store().data.outbox.filter((x) => x.status === 'queued')) await store().cancelQueued(m.id)

  const off = fakeClock()
  notices.length = 0
  const noWait = await notifyMeeting({ meetingId, kind: 'scheduled', rows: noticeRows(family, 'scheduled'), ticked: new Set(['student']), zone: ZONE, providerActive: false, clock: off.clock })
  await saved()
  check('with no provider making a link, nothing waits and the countdown says nothing of a link', noWait.ok && noWait.link === undefined && off.sleeps() === 0 && countdowns().at(-1)?.link === undefined)
  for (const m of store().data.outbox.filter((x) => x.status === 'queued')) await store().cancelQueued(m.id)
  await saved()
  const preview = noticeBody({ toKind: 'student', language: 'en' }, family, { ...meeting(), videoLink: undefined }, { kind: 'scheduled', counselorName: 'Sarah Lindqvist', zone: ZONE }, true)
  check('the dialog’s preview, while a provider is still to make the link, says it will be added', preview.includes('Google Meet link: added when the meeting is created'), preview)
}

// ── Cancelling ──────────────────────────────────────────────────────────────
{
  order.length = 0
  const rows = noticeRows(family, 'cancelled')
  const done = await cancelMeeting(meeting(), { rows, ticked: new Set(['student', `parent:${P.hant}`]), zone: ZONE, providerActive: false })
  await saved()
  const calls = queuedCalls.slice(-2)
  check('cancelling with two ticked: the meeting is gone', done.ok && !store().data.meetings.some((m) => m.id === meetingId), done)
  check('…their notices were queued while it still existed, then it was deleted', order.indexOf('queue_message') >= 0 && order.lastIndexOf('queue_message') < order.indexOf('apply_changes:delete_meeting'), order)
  const told = store().data.outbox.filter((m) => calls.some((c) => c.payload.id === m.id))
  check('…and the delete was not refused for those notices, though they are still in their hold', told.length === 2 && told.every((m) => m.status === 'queued' && Date.parse(m.sendAfter) > Date.now()), told.map((m) => m.status))
  const english = calls.find((c) => c.payload.language === 'en')
  const chinese = calls.find((c) => c.payload.language === 'zh-Hant')
  check('…worded "cancelled", with no link line', calls.every((c) => c.meetingId === meetingId) && String(english?.payload.body).includes('is cancelled') && String(chinese?.payload.body).includes('取消了') && calls.every((c) => !String(c.payload.body).includes('Join') && !String(c.payload.body).includes('會議連結')), calls.map((c) => c.payload.body))
}

// ── A meeting's own recap or update on its way still holds it ───────────────
// src/lib/held.ts: only a meeting notice is left out of the hold. A recap or a
// parent update from the meeting, inside its 10 seconds, refuses the delete.
{
  const held = heldSentence('this meeting')
  const newMeeting = (patch: Record<string, unknown>) => {
    const id = scheduleMeeting({ studentId: family.id, title: 'Activities list', date: day(7), time: '15:00', durationMin: 30 })
    useStore.setState((s) => ({ data: { ...s.data, meetings: s.data.meetings.map((m) => (m.id === id ? ({ ...m, ...patch } as typeof m) : m)) } }))
    return id
  }
  const meetingOf = (id: string) => store().data.meetings.find((m) => m.id === id)
  const statusOf = (id: string) => store().data.outbox.find((m) => m.id === id)?.status
  const waiting = [
    {
      label: 'its recap',
      patch: { recap: { summary: 'We talked about the list.', nextSteps: [], review: 'approved' } },
      message: { studentId: family.id, toKind: 'student' as const, toName: 'Nora', channel: 'text' as const, language: 'en' as const, kind: 'meeting_recap' as const, body: 'Thanks for today, Nora.', trigger: 'approved' as const },
    },
    {
      label: 'a parent update from it',
      patch: { ai: { decided: [], progress: [], watch: [], notes: [], notesReview: 'approved', draftTasks: [], profileChanges: [], parentUpdates: [{ id: crypto.randomUUID(), parentId: P.en, bodyEn: 'An update about Nora.', review: 'approved' }], source: 'ai' } },
      message: { studentId: family.id, toKind: 'parent' as const, parentId: P.en, toName: 'Helen Vale', channel: 'email' as const, language: 'en' as const, kind: 'parent_report' as const, body: 'An update about Nora.', trigger: 'approved' as const },
    },
  ]
  for (const { label, patch, message } of waiting) {
    const id = newMeeting(patch)
    await saved()
    const other = store().sendMessage(message)
    await saved()
    notices.length = 0
    order.length = 0
    const before = queuedCalls.length
    const done = await cancelMeeting(meetingOf(id)!, { rows: noticeRows(family, 'cancelled'), ticked: new Set(['student']), zone: ZONE, providerActive: false })
    await saved()
    const own = queuedCalls.slice(before).map((c) => String(c.payload.id))
    check(`cancelling a meeting while ${label} is in its hold is refused, and the meeting stays`, !done.ok && meetingOf(id) !== undefined && !order.includes('apply_changes:delete_meeting'), done)
    check('…with the existing sentence', notices.some((n) => n.kind === 'text' && n.message === held), notices.map((n) => ('message' in n ? n.message : n.kind)))
    check('…the cancellation notice from this press is undone, and the other message is left to go', own.length === 1 && statusOf(own[0]) === 'cancelled' && statusOf(other) === 'queued', { own: own.map(statusOf), other: statusOf(other) })
    notices.length = 0
    store().deleteMeeting(id)
    await saved()
    check('…and the store’s own delete is refused with the same sentence', meetingOf(id) !== undefined && notices.some((n) => n.kind === 'text' && n.message === held))
    await store().cancelQueued(other)
    await saved()
  }

  // A notice from an earlier press is not this press's, and does not hold the meeting: the cancel undoes it, so it never announces a meeting that is gone.
  const id = newMeeting({})
  await saved()
  const earlier = await notifyMeeting({ meetingId: id, kind: 'scheduled', rows: noticeRows(family, 'scheduled'), ticked: new Set(['student']), zone: ZONE, providerActive: false })
  await saved()
  const earlierId = earlier.ok ? earlier.queued[0] : ''
  const done = await cancelMeeting(meetingOf(id)!, { rows: noticeRows(family, 'cancelled'), ticked: new Set(['student']), zone: ZONE, providerActive: false })
  await saved()
  check('a notice about the meeting from an earlier press, still in its hold, is undone by the cancel rather than holding the meeting', done.ok && meetingOf(id) === undefined && statusOf(earlierId) === 'cancelled', { done, earlier: statusOf(earlierId) })
}

// ── A save that fails queues nothing ────────────────────────────────────────
{
  const form = src('src/components/forms.tsx')
  check('the dialog queues its notices only after the meeting is saved', /\.then\(\(saved\) => \{\s*if \(!saved\.ok\) return\s*onClose\(\)\s*notifyAboutMeeting\(/.test(form))
  check('the payload check refuses a meeting notice without its meeting, and a meeting on any other kind', !validateQueuePayload({ id: crypto.randomUUID(), studentId: crypto.randomUUID(), toKind: 'student', toName: 'Nora', channel: 'text', language: 'en', kind: 'meeting_notice', body: 'x' }).ok && !validateQueuePayload({ id: crypto.randomUUID(), studentId: crypto.randomUUID(), toKind: 'student', toName: 'Nora', channel: 'text', language: 'en', kind: 'meeting_recap', body: 'x', meetingId: crypto.randomUUID() }).ok)
  check('a press of notices calls queue_message with the meeting itself, never save_changes', src('src/store/store.ts').includes('atomicSave && !notices ? await saveTogether') && src('src/data/repo.ts').includes('p_meeting_id: meetingId'))
}

// ── Every text within its word limit ────────────────────────────────────────
{
  const longest = `https://video.example/${'j'.repeat(2000)}`
  let worst = 0
  let all = 0
  for (const kind of ['scheduled', 'moved', 'cancelled'] as const)
    for (const recipient of ['student', 'parent'] as const)
      for (const language of ['en', 'zh-Hans', 'zh-Hant'] as const)
        for (const channel of ['text', 'email'] as const)
          for (const link of [undefined, longest]) {
            const text = noticeText({ kind, recipient, language, counselorName: 'Alexandra Montgomery-Whitfield', studentFirstName: language === 'en' ? 'Bartholomew' : '诺拉', date: '2026-12-30', time: '12:45', timeZoneName: timeZoneName('America/Puerto_Rico', recipient === 'student' ? 'en' : language), durationMinutes: 90, link })
            all++
            worst = Math.max(worst, draftWords(text) - wordLimitFor(channel))
          }
  check(`every text is within its channel’s word limit (${all} checked, 120 for a text and 200 for an email)`, worst <= 0, `${worst} over`)
}

await vite.close()
console.log(failed ? `\n${failed} of ${count} meeting notify checks FAILED.` : `\nAll ${count} meeting notify checks passed.`)
process.exit(failed ? 1 : 0)
