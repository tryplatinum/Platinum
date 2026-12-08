// For looking at screens: renders the app from the sample caseload with no
// sign-in and no database. Run `npx vite` and open
// preview.html?theme=light|dark&path=<route>. Kept in the repository; the
// production build starts from index.html and does not include it.
//
// More switches, all optional, for the account screens:
//   account=out|needs|student|off|counselor|owner   who is "signed in" (owner by default)
//   invite=counselor|student|dead|offline           what /join finds behind its link
//   accept=ok|wrong_email|confirm_email|already_member|dead_invitation
//   signup=confirm                                  sign-up answers "confirm your address first"
//   signin=none|invited|expired|on|off|young        one student's sign-in, on the student page
//   lastowner=1                                     the firm page with a single owner
//   savefail=2                                      the second save of an import is refused (Import students, a failure partway)
//   offline=1                                       no connection: every save fails (also __preview.offline = true|false from a script; __preview.expire() ends the session)
//   empty=1                                         a firm with no students yet, as a new account finds it (folders only)
//   idle=1|session                                  automatic sign-out after 90 s idle, or a 2 minute longest session
//   reminders=auto                                  "Send reminders automatically" is on: every rule that is on is stored as automatic, as after a reload with the switch on
//   student=new                                     the student's own page (/s#x, or account=student on /me) for a student with nothing yet
//   size=large                                      a large invented firm for measuring speed (preview.large.ts): 300 students, 3,000 tasks, 1,500 meetings, 5,000 messages
// Files and Google Drive (preview.files.ts):
//   replies=on|off                                  "Show replies" in Settings: on, or offered and off (default: the server has no such feature)
//   profile=sample|empty|off                        The counselor's own profile. Default: a few learned values and enough invented history that Today has something to say (a meeting that is due, a quiet record, a meeting with no parent update, students who share a deadline).
//                                                   sample adds five meetings tomorrow and one stopped kind; empty is a new firm's (nothing learned, nothing noticed, no line on Today); off keeps no profile, as before the migration is pushed (How I work is not listed)
//   stop=kind,kind                                  with a profile: these kinds of observation start out stopped, so the next one in line can be seen on Today (also __dismissed(kind, n) from a script: n earlier dismissals of a kind)
//   google=none|off|connected|reconnect             no Google on the server, not connected, connected (default), needs reconnecting
//   zoom=on|reconnect|off|fail                      Zoom under Settings → Connectors (hidden unless on, reconnect or fail; fail saves the meeting with no link)
//   picker=fail                                     Google's Picker fails to load
//   sorting=1                                       one student upload the AI is still sorting
//   essays=off                                      the essay editor finds no versions table (the migration not pushed)
//   activity=none                                   Today's briefing on a day with nothing since the last working day: no students part (preview.activity.ts)
//   Start with `VITE_GOOGLE_PICKER_KEY=preview npx vite` to drive a Drive import through the stand-in Picker.
// Saving and sending work here with no database: preview.backend.ts answers the store's calls in memory,
// and a message approved in the Inbox is "sent" when its hold is over (nothing leaves the page).
// Every person, firm and address here is invented.
import './src/lib/zodConfig'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/newsreader/wght.css'
import '@fontsource-variable/newsreader/wght-italic.css'
import './src/index.css'
import App from './src/App'
import { buildLarge } from './preview.large'
import { ToastProvider } from './src/components/ui'
import { stableId, withFreshIds } from './src/data/ids'
import { buildSeed } from './src/data/seed'
import { previewBackend } from './preview.backend'
import { installPreviewFiles, previewFiles, previewFirmMeets } from './preview.files'
import { addPreviewSample } from './preview.sample'
import { addPreviewHistory } from './preview.history'
import { supabase } from './src/lib/supabase'
import { allowPreparedDrafts } from './src/services/ai'
import { setDraftTimeLimit } from './src/services/meetingDrafting'
import { emptyAppData, useStore } from './src/store/store'
import { notify } from './src/lib/notify'
import { useProfileStore } from './src/services/profile'
import { setProfileBackend, type ProfileBackend } from './src/services/profileBackend'
import { PREVIEW_MEMBERS, previewBillingBackend, previewInvoicePage, previewStudentHoursLeft } from './preview.billing'
import { setInvoiceLinkBackend } from './src/services/invoiceLink'
import { setBillingBackend } from './src/services/billingBackend'
import { useBilling } from './src/services/billing'
import { IDLE_KEYS, overrideIdleDeps } from './src/services/idle'
import { refreshStudentAccount, useSessionLapse } from './src/store/session'
import { setConsentBackend, type ConsentState } from './src/services/consent'
import { setEssayBackend } from './src/services/essays'
import { setEssayDocBackend } from './src/services/essayDoc'
import { setLinksBackend } from './src/services/essayLinks'
import { STARTING_COMMENTS, setSavedCommentsBackend } from './src/services/savedComments'
import { previewEssayDocs } from './preview.essayDocs'
import { previewActivityReads, previewEssayGrowth, previewQuietDay, type ActivityMode } from './preview.activity'
import { setActivityReadsBackend } from './src/services/activityReads'
import { previewEssayAi, previewWorkspace, type PreviewEssayFacts } from './preview.workspace'
import { setEssayFactsBackend } from './src/services/essayFacts'
import { essayReply } from './src/services/agentClient.mock'
import { setReviewsBackend } from './src/services/essayReviews'
import { setPlanBackend } from './src/services/essayPlan'
import { setStoriesBackend } from './src/services/stories'
import type { EssayServerFacts, PromptKind, Review } from './shared/essayWorkspace'
import { memoryEssays } from './src/services/essayMemory'
import { previewStudentApi } from './preview.student'
import { previewDailyBrief } from './preview.dailyBrief'
import { diffCounts, wordCount, wordDiff } from './shared/essays'
import { setTimeZoneBackend } from './src/services/firmTimeZone'
import { setFirmVideoBackend } from './src/services/firmVideo'
import type { FirmVideoDefault } from './shared/meetingLinks'
import { shownKey } from './src/lib/profile/shown'
import { OBSERVATION_KINDS, emptyStated, type CounselorProfile, type Observation, type ObservationKind } from './src/lib/profile/types'
import type { FirmMember, PendingInvitation, StudentSignIn } from './shared/account'
import { maySignIn } from './shared/account'

/** `&reminders=auto`: the firm as it loads once the owner has turned on "Send reminders automatically". */
/** A sample essay's kind of prompt, from its name: the sample has no such field. */
function previewKind(name: string): PromptKind | undefined {
  const n = name.toLowerCase()
  if (n.includes('personal statement')) return 'personal_statement'
  if (n.startsWith('why') && n.includes('major')) return 'why_major'
  if (n.startsWith('why')) return 'why_college'
  if (n.includes('community')) return 'community'
  if (n.includes('activity')) return 'activity'
  return undefined
}

function automaticOn<T extends { reminderRules: { mode: string }[] }>(data: T): T {
  if (new URLSearchParams(location.search).get('reminders') !== 'auto') return data
  return { ...data, reminderRules: data.reminderRules.map((r) => (r.mode === 'off' ? r : { ...r, mode: 'automatic' })) }
}

const params = new URLSearchParams(location.search)
// A fresh sign-out clock on every load, so a preview opened long ago is not signed out at once.
for (const key of Object.values(IDLE_KEYS)) localStorage.removeItem(key)
// `idle=1`: signed out after 90 seconds idle (the warning from 30 s). `idle=session`: after 2 minutes whatever the activity.
if (params.get('idle')) overrideIdleDeps({ limits: () => (params.get('idle') === 'session' ? { idleMinutes: 30, sessionHours: 2 / 60, warn: true } : { idleMinutes: 1.5, sessionHours: 12, warn: true }) })
document.documentElement.dataset.theme = params.get('theme') ?? 'light'
// The sample's readable ids ("s-kevin") become uuids, as the database needs, and the same ones every
// time, so an address from one run opens in the next. A readable id in ?path= is swapped the same way.
const readable = buildSeed()
const seed = withFreshIds(buildSeed(), stableId)
// Folders, stored files, a message history and this week's texts, so the files screens and Messages have something to show.
addPreviewSample(seed, { oldFolders: params.get('docs') === 'old', sorting: Boolean(params.get('sorting')), busyDay: params.get('day') === 'busy' })
installPreviewFiles()

// ?proposals=1 puts one pending assistant proposal of each kind in the Inbox,
// so the cards can be looked at and decided without a model.
if (params.get('proposals')) {
  const student = seed.students[0]
  const task = seed.tasks.find((t) => t.studentId === student.id && t.status !== 'done')
  const plan = seed.templates.find((t) => t.kind === 'task_plan' && !t.archived)
  const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
  const proposal = (kind: (typeof seed.agentProposals)[number]['kind'], payload: Record<string, unknown>, rationale: string) => ({ id: stableId(`proposal-${kind}`), studentId: student.id, threadId: stableId('thread'), kind, payload, rationale, sources: [], status: 'pending' as const, createdAt: new Date().toISOString() })
  seed.agentProposals.push(
    proposal('schedule_meeting', { title: 'Essay check-in', durationMin: 45, slots: [{ date: soon(4), time: '16:00', reason: 'After school' }, { date: soon(5), time: '09:30', reason: 'Before your first meeting' }, { date: soon(6), time: '17:15' }], chosen: 0 }, 'You asked for a time next week.'),
    ...(plan ? [proposal('apply_template', { templateKind: 'task_plan', templateId: plan.id, templateName: plan.name, tasks: [{ title: 'Ask a teacher for a recommendation', owner: 'student', dueDate: soon(7) }, { title: 'Send the brag sheet', owner: 'parent', dueDate: soon(14) }] }, 'You asked to start this plan.')] : []),
    ...(task ? [proposal('task_change', { taskId: task.id, before: { title: task.title, owner: task.owner, dueDate: task.dueDate, status: task.status }, patch: { dueDate: soon(9) }, markDone: false }, 'They asked for one more week.')] : []),
    proposal('add_college', { unitid: 100300, name: 'Alder University', plan: 'EA', deadline: soon(40) }, 'It came up in the last meeting.'),
    proposal('meeting_times', { slots: [{ when: 'Tue 4:00 PM', reason: 'After school' }, { when: 'Wed 9:30 AM', reason: 'Before class' }] }, 'An older proposal, made before meetings could be scheduled from here.'),
  )
}
const readableIds = [...readable.students.map((s) => s.id), ...readable.tasks.map((t) => t.id), ...readable.meetings.map((m) => m.id), ...readable.documents.map((d) => d.id)].sort((a, b) => b.length - a.length)
const path = readableIds.reduce((address, id) => address.replaceAll(id, stableId(id)), params.get('path') ?? '/app')
const who = params.get('account') ?? 'owner'
const student = seed.students[0]
const fullStudentPage = { ...seed, students: [{ ...student, lastName: '', parents: [], counselorNotes: '' }], tasks: seed.tasks.filter((t) => t.studentId === student.id), meetings: seed.meetings.filter((m) => m.studentId === student.id), colleges: seed.colleges.filter((c) => c.studentId === student.id), documents: seed.documents.filter((d) => d.studentId === student.id) }
// `&student=new`: a student who was only just added, so every section of their page is empty.
const studentPage = new URLSearchParams(location.search).get('student') === 'new' ? { ...emptyAppData(), firm: seed.firm, students: fullStudentPage.students } : fullStudentPage
/**
 * The page /api/student answers. A meeting scheduled in this session is on it, field by field as
 * server/studentLink.ts writes it: no video link, no notes. Open it with `__go('/s#x')` to keep the session.
 */
function studentPageNow() {
  const { mode, data } = useStore.getState()
  if (studentPage !== fullStudentPage || mode !== 'firm') return studentPage
  const upcoming = data.meetings
    .filter((m) => m.studentId === student.id && m.status === 'scheduled')
    .map((m) => ({ id: m.id, studentId: m.studentId, title: m.title, date: m.date, time: m.time, durationMin: m.durationMin, location: m.location, status: m.status }))
  return { ...studentPage, meetings: [...upcoming, ...studentPage.meetings.filter((m) => m.status !== 'scheduled')] }
}

const day = 86_400_000
const at = (days: number) => new Date(Date.now() + days * day).toISOString()
const SECRET = 'Lka1hSX5xoW6d5u4VfaKiSq-hkmUPMrnHfK0bG63aRY'
const today = new Date().toISOString().slice(0, 10)

// ── The firm, in memory, so the owner's screen can be worked through ─────────
const members: FirmMember[] = [
  { userId: 'u', name: 'Sarah Lindqvist', email: 'sarah@alderandvine.example', role: 'owner', joinedAt: at(-200), you: true },
  ...(params.get('lastowner') ? [] : [{ userId: 'u2', name: 'Marcus Oyelaran', email: 'marcus@alderandvine.example', role: 'owner' as const, joinedAt: at(-150), you: false }]),
  { userId: 'u3', name: 'Dana Whitlock', email: 'dana@alderandvine.example', role: 'counselor', joinedAt: at(-40), you: false },
  { userId: 'u4', name: 'Priya Raman', email: 'priya@alderandvine.example', role: 'counselor', joinedAt: at(-12), you: false },
]
let invitations: PendingInvitation[] = [
  { id: 'i1', kind: 'counselor', email: 'lee.moreno@alderandvine.example', createdAt: at(-2), expiresAt: at(5), expired: false },
  { id: 'i2', kind: 'counselor', email: 'jo.reyes@alderandvine.example', createdAt: at(-9), expiresAt: at(-2), expired: true },
]
const STATES = ['on', 'invited', 'none', 'off', 'none', 'invited'] as const
const signIns: StudentSignIn[] = seed.students
  .filter((s) => !s.archived)
  .map((s, i) => {
    const state = STATES[i % STATES.length]
    const email = `${s.firstName.toLowerCase()}.${s.lastName.toLowerCase()}@students.example`
    const base = { studentId: s.id, name: `${s.firstName} ${s.lastName}`, tooYoung: !maySignIn(s.gradYear, today) }
    if (state === 'invited') return { ...base, state, email, invitationId: `s${i}`, expiresAt: at(i === 1 ? 4 : -1), expired: i !== 1 }
    return state === 'none' ? { ...base, state } : { ...base, state, email }
  })
const wanted = params.get('signin')
if (wanted) {
  const first = signIns[0]
  const email = `${student.firstName.toLowerCase()}.${student.lastName.toLowerCase()}@students.example`
  Object.assign(first, { state: wanted === 'expired' ? 'invited' : wanted === 'young' ? 'none' : wanted, email: wanted === 'none' || wanted === 'young' ? undefined : email, invitationId: wanted === 'invited' || wanted === 'expired' ? 's0' : undefined, expiresAt: wanted === 'invited' ? at(6) : wanted === 'expired' ? at(-1) : undefined, expired: wanted === 'expired', tooYoung: wanted === 'young' })
}

const reply = (data: unknown) => new Response(JSON.stringify({ ok: true, data }), { headers: { 'content-type': 'application/json' } })
const refuse = (code: string, message: string, status = 400) => new Response(JSON.stringify({ ok: false, code, message }), { status, headers: { 'content-type': 'application/json' } })
const fresh = (email: string) => ({ id: crypto.randomUUID(), email, expiresAt: at(7), secret: SECRET })

function accountApi(body: Record<string, unknown>): Response {
  switch (body.action) {
    case 'preview': {
      const kind = params.get('invite') ?? 'counselor'
      if (kind === 'dead' || body.secret !== SECRET) return refuse('dead_invitation', 'This invitation link does not work.', 404)
      if (kind === 'offline') throw new TypeError('offline')
      return reply(kind === 'student' ? { kind: 'student', firmName: seed.firm.name, email: 'e•••@students.example', studentFirstName: student.firstName } : { kind: 'counselor', firmName: seed.firm.name, email: 'l•••@alderandvine.example' })
    }
    case 'accept': {
      const how = params.get('accept') ?? 'ok'
      if (how === 'ok') return reply({ kind: params.get('invite') === 'student' ? 'student' : 'counselor' })
      return refuse(how, how === 'wrong_email' ? 'This invitation is for another email address.' : how === 'confirm_email' ? 'Confirm your email address first.' : how === 'already_member' ? 'This account already belongs to a firm.' : 'This invitation link does not work.', 403)
    }
    case 'firm':
      // The sign-ins of the students this firm holds now: none on an empty firm, and one row for each student added or imported since.
      return reply({ members, invitations, students: useStore.getState().data.students.filter((s) => !s.archived).map((s) => signIns.find((row) => row.studentId === s.id) ?? { studentId: s.id, name: `${s.firstName} ${s.lastName}`, state: 'none' as const, tooYoung: !maySignIn(s.gradYear, today) }) })
    case 'invite_counselor': {
      if (invitations.some((i) => i.email === body.email)) return refuse('pending_exists', 'That address already has an invitation waiting. Make a new link for it instead.', 409)
      const made = fresh(String(body.email))
      invitations = [{ id: made.id, kind: 'counselor', email: made.email, createdAt: at(0), expiresAt: made.expiresAt, expired: false }, ...invitations]
      return reply(made)
    }
    case 'new_link': {
      const old = invitations.find((i) => i.id === body.invitationId)
      const signIn = signIns.find((s) => s.invitationId === body.invitationId)
      const made = fresh(old?.email ?? signIn?.email ?? '')
      if (old) Object.assign(old, { id: made.id, createdAt: at(0), expiresAt: made.expiresAt, expired: false })
      if (signIn) Object.assign(signIn, { invitationId: made.id, expiresAt: made.expiresAt, expired: false })
      return reply(made)
    }
    case 'revoke_invitation': {
      invitations = invitations.filter((i) => i.id !== body.invitationId)
      const signIn = signIns.find((s) => s.invitationId === body.invitationId)
      if (signIn) Object.assign(signIn, { state: 'none', email: undefined, invitationId: undefined, expiresAt: undefined, expired: undefined })
      return reply(null)
    }
    case 'set_role': {
      const member = members.find((m) => m.userId === body.userId)!
      if (body.role === 'counselor' && members.filter((m) => m.role === 'owner').length < 2) return refuse('last_owner', 'You are the only owner. Make someone else an owner first.', 409)
      member.role = body.role as FirmMember['role']
      return reply(null)
    }
    case 'removal_summary':
      return reply(body.userId === 'u3' ? { google: true, phone: true, queued: 2 } : { google: false, phone: false, queued: 0 })
    case 'remove_member':
      members.splice(members.findIndex((m) => m.userId === body.userId), 1)
      return reply({ google: true, phone: true, cancelled: 2 })
    case 'leave':
      if (members.filter((m) => m.role === 'owner').length < 2) return refuse('last_owner', 'You are the only owner. Make someone else an owner first.', 409)
      return reply(null)
    case 'invite_student': {
      const signIn = signIns.find((s) => s.studentId === body.studentId)!
      const made = fresh(String(body.email))
      Object.assign(signIn, { state: 'invited', email: made.email, invitationId: made.id, expiresAt: made.expiresAt, expired: false })
      return reply(made)
    }
    case 'student_signin':
      return reply(signIns.find((s) => s.studentId === body.studentId) ?? signIns[0])
    case 'set_student_signin': {
      const signIn = signIns.find((s) => s.studentId === body.studentId)!
      signIn.state = body.on ? 'on' : 'off'
      return reply(signIn)
    }
    case 'delete_my_signin':
      return reply(null)
    // As server/account.ts answers them, so the two rows in Settings, Data can be pressed here.
    // Nothing is deleted from this page's memory: the preview has no database to delete from.
    case 'delete_firm':
      if (members.length > 1) return refuse('members_remain', 'Remove the other members first. Then the firm can be deleted.', 409)
      return reply(null)
    case 'delete_account':
      if (members.length === 1) return refuse('members_remain', 'You are the firm’s last member. Delete the firm first, in Settings, Data. Then delete your account.', 409)
      return reply(null)
    default:
      return refuse('invalid', 'The request was not valid.')
  }
}

// Prepared text may stand in for any student's drafts here, so a meeting can be logged and reviewed with no model.
allowPreparedDrafts()
if (params.get('drafthang')) setDraftTimeLimit(4000)
let draftRequests = 0
// `&offline=1`, or `__preview.offline = true` from a script: every request to the server fails as it does with no
// connection, so each write can be seen failing. `__preview.expire()`: the session ends, as it does when it has run out;
// the next save is refused, and signing in again comes back as the same counselor.
const net = { offline: Boolean(params.get('offline')), expired: false, expire: () => undefined as void }

// How the firm meets, kept in the page. `&video=off` is a server without the column (Settings lists no Meetings).
// `&video=manual` is a firm that stored "Paste a link" before, which now reads as None.
{
  let video: FirmVideoDefault = params.get('video') === 'manual' ? 'manual' : 'none'
  setFirmVideoBackend(params.get('video') === 'off' ? { load: async () => 'missing', save: async () => false } : { load: async () => video, save: async (_f, v) => ((video = v), true) })
  previewFirmMeets(() => video)
}

// ── Billing, kept in the page ───────────────────────────────────────────────
// The sample firm's plans, hours and invoices (preview.billing.ts), dated from today. `&empty=1` is a new firm's
// setup. `&prices=1` turns on "Counselors see prices", for `account=counselor`.
const billingPreview = previewBillingBackend({
  role: who === 'counselor' ? 'counselor' : 'owner',
  empty: Boolean(params.get('empty')),
  students: params.get('empty') ? [] : seed.students,
  today: new Date().toLocaleDateString('en-CA'),
  counselorsSeeAmounts: Boolean(params.get('prices')),
  studentsSeeHours: Boolean(params.get('studenthours')),
  meetings: () => useStore.getState().data.meetings,
  archived: (id) => useStore.getState().data.students.find((s) => s.id === id)?.archived === true,
  outboxStatus: (id) => useStore.getState().data.outbox.find((m) => m.id === id)?.status,
  onChange: () => void useBilling.getState().load(true),
  queue: (payload) => void previewBackend('/rest/v1/rpc/queue_message', { method: 'POST', body: JSON.stringify({ payload }) }),
})
setBillingBackend(billingPreview)
// For a script: what the billing stand-in holds, and `__billing.messageUndone(outboxId)`.
;(window as unknown as { __billing: typeof billingPreview }).__billing = billingPreview
// The parent's invoice page, answered by the same stand-in: `?path=%2Finvoice` opens the sample's sent invoice
// with a fixed sample secret, `%2Finvoice%23x` is a link that opens nothing, `&invoice=fail` a read that failed,
// `&parentinvoice=INV-0040` another sample invoice (Jason's retainer).
const INVOICE_LINK = 'pRv1Wq8sTn3yXc6Lb0Hd2Kf5Gj9Mz4Ae7Uo_Ni-YtSw'
setInvoiceLinkBackend({
  read: async (secret) => {
    if (params.get('invoice') === 'fail') return { ok: false, reason: 'failed' }
    const page = previewInvoicePage(secret, params.get('parentinvoice') ?? undefined)
    return page ? { ok: true, page } : { ok: false, reason: 'not_found' }
  },
})

// ── The counselor's own profile (How I work) ────────────────────────────────
// An in-memory stand-in for the three profile tables, so How I work, its saves, "Forget this" and what
// Today has to say can be seen. Nothing is kept past a reload. With no `profile` the sample firm gets the
// history; a firm with no students gets a new firm's empty profile.
const profileMode = params.get('profile') ?? (params.get('empty') ? 'empty' : 'history')
if (profileMode !== 'off') {
  const sample = profileMode === 'sample'
  const filled = sample || profileMode === 'history'
  // The invented records the observations rest on, and the learned values that go with them.
  const history = filled ? addPreviewHistory(seed, { heavyDay: sample }) : { students: {} }
  const named = (first: string) => seed.students.find((s) => s.firstName === first)?.id
  const rhythm = (first: string, gap: number, meetings: number) => {
    const id = named(first)
    return id && !history.students[id] ? { [id]: { meetings, usualGapDays: { value: gap, n: meetings - 1 } } } : {}
  }
  let kept: CounselorProfile = filled
    ? {
        stated: {
          ...emptyStated(),
          words: 'I meet juniors every two weeks and seniors weekly in the fall. Parents hear from me after every meeting.',
          stopped: [...(sample ? [{ kind: 'waiting' as const }] : []), ...(params.get('stop') ?? '').split(',').filter((k): k is ObservationKind => (OBSERVATION_KINDS as readonly string[]).includes(k)).map((kind) => ({ kind }))],
        },
        learned: {
          // Counted today, so the daily count does not replace these on load.
          asOf: new Date().toLocaleDateString('en-CA'),
          meetingMinutes: { value: 45, n: 13 },
          workDays: { value: [1, 2, 3, 4, 5], n: 120 },
          workHours: { value: { from: 9, to: 18 }, n: 120 },
          draftWaitHours: { value: 5, n: 12 },
          parentUpdateShare: { value: 0.7, n: 10 },
          usualTasks: [{ title: 'Send the updated activities list', key: 'send the updated activities list', n: 4, meetings: 9 }],
          taskLeadDays: { value: 10, n: 8 },
          longestQuietDays: { value: 12, n: 8 },
          drafts: { parent_update: { unchanged: 9, edited: 2, discarded: 1, n: 12 }, reminder_upcoming: { unchanged: 20, edited: 0, discarded: 0, n: 20 } },
          students: { ...rhythm('Kevin', 14, 5), ...rhythm('Emily', 21, 4), ...history.students },
        },
      }
    : // A new firm: counted today and found empty, so the daily count does not fill it from the sample's records.
      { stated: emptyStated(), learned: { asOf: new Date().toLocaleDateString('en-CA') } }
  let observations: Observation[] = []
  const memory: ProfileBackend = {
    available: async () => true,
    loadProfile: async () => kept,
    saveProfile: async (_who, patch) => {
      if (net.offline) return false
      kept = { ...kept, ...(patch.stated ? { stated: patch.stated } : {}), ...(patch.learned ? { learned: patch.learned } : {}), ...(patch.learnedAt ? { learnedAt: patch.learnedAt } : {}) }
      return true
    },
    loadTouches: async () => [],
    recordTouches: async () => true,
    loadObservations: async () => observations,
    addObservations: async (_who, list) => {
      // A new firm's profile holds nothing noticed, whatever the sample's records would support.
      if (!filled) return []
      const made = list.filter((o) => !observations.some((x) => x.key === o.key)).map((o, i): Observation => ({ ...o, id: `obs-${observations.length + i}`, status: 'new', createdAt: new Date().toISOString() }))
      observations = [...made, ...observations]
      return made
    },
    updateObservation: async (id, patch) => {
      observations = observations.map((o) => (o.id === id ? { ...o, status: patch.status, snoozeUntil: patch.snoozeUntil ?? undefined, decidedAt: patch.decidedAt === undefined ? o.decidedAt : (patch.decidedAt ?? undefined) } : o))
      return true
    },
    removeObservations: async (ids) => {
      observations = observations.filter((o) => !ids.includes(o.id))
      return true
    },
    forgetEverything: async () => {
      if (net.offline) return false
      kept = { ...kept, learned: {}, learnedAt: undefined }
      observations = []
      return true
    },
  }
  setProfileBackend(memory)
  {
    let zone = 'America/Los_Angeles'
    if (params.get('consent') !== 'off') setTimeZoneBackend({ load: async () => zone, save: async (_f, z) => ((zone = z), true) })
  }
  // Consent to texts and the stop list, kept in the page. `&consent=off` is a server without the tables.
  if (params.get('consent') !== 'off') {
    const kept: ConsentState = { consents: [], stops: [] }
    setConsentBackend({
      load: async (_firm, studentId) => ({ consents: kept.consents.filter((c) => !studentId || c.student_id === studentId), stops: kept.stops }),
      record: async (_firm, c) => {
        kept.consents.unshift({ id: crypto.randomUUID(), student_id: c.studentId, contact_kind: c.contactKind, parent_id: c.contactKind === 'parent' ? (c.parentId ?? null) : null, agreed_by: c.agreedBy, agreed_on: c.agreedOn, wording_version: c.wordingVersion, recorded_at: new Date().toISOString(), withdrawn_at: null, note: null })
        return true
      },
      withdraw: async (_firm, id) => {
        const c = kept.consents.find((x) => x.id === id)
        if (c) c.withdrawn_at = new Date().toISOString()
        return true
      },
      addStop: async (_firm, channel, value) => {
        if (!kept.stops.some((x) => x.channel === channel && x.value === value)) kept.stops.push({ id: crypto.randomUUID(), channel, value, added_at: new Date().toISOString() })
        return true
      },
      removeStop: async (_firm, id) => {
        kept.stops = kept.stops.filter((x) => x.id !== id)
        return true
      },
    })
  }
  // Essay versions and comments, kept in the page. An essay's drafts from the sample become its first versions,
  // and the latest gets a comment from a colleague and one from the student. `&essays=off` is a server without the tables.
  if (params.get('essays') !== 'off') {
    const essays = memoryEssays({ ownerIds: ['u', 'u2'] })
    // Emily's personal statement grew since the last working day (not on a day with nothing).
    if (params.get('activity') !== 'none') previewEssayGrowth(essays, seed)
    const seeded = new Set<string>()
    setEssayBackend({
      ...essays,
      load: async (firm, documentId) => {
        const doc = useStore.getState().data.documents.find((d) => d.id === documentId)
        if (doc && !seeded.has(documentId)) {
          seeded.add(documentId)
          for (const [i, d] of (doc.drafts ?? []).entries()) {
            const id = `${documentId}-v${d.n}`
            essays.versions.push({ id, studentId: doc.studentId, documentId, body: d.text, wordCount: wordCount(d.text), source: i === 0 ? 'import' : 'counselor', authorUser: i === 0 ? undefined : 'u3', createdAt: `${d.savedOn}T16:00:00.000Z` })
            essays.current.set(documentId, id)
          }
          const last = essays.versions.filter((v) => v.documentId === documentId).at(-1)
          const words = last?.body.match(/\S+(\s+\S+){2}/)
          if (last && words?.index !== undefined) {
            const at = { versionId: last.id, startOffset: words.index, endOffset: words.index + words[0].length, quote: words[0].slice(0, 200), documentId, studentId: doc!.studentId }
            essays.comments.push({ ...at, id: `${last.id}-c1`, body: 'Is this the moment the essay is about?', kind: 'counselor', authorUser: 'u3', createdAt: last.createdAt })
            essays.comments.push({ ...at, id: `${last.id}-c2`, body: 'I wasn’t sure whether to start here or with the bus ride.', kind: 'student', authorStudentId: doc!.studentId, createdAt: last.createdAt })
          }
        }
        return essays.load(firm, documentId)
      },
    })
  }
  // An essay's Google Doc, answered by the invented Google in this page (preview.essayDocs.ts). The doc starts
  // with the essay's latest draft from the sample. `&docs=move` and `&docs=off` keep essays in Platinum.
  {
    const docs = params.get('docs')
    setEssayDocBackend(
      previewEssayDocs(
        docs === 'off' || docs === 'move' ? docs : 'google',
        async (documentId) => {
          const data = useStore.getState().data
          const doc = data.documents.find((d) => d.id === documentId)
          const student = data.students.find((s) => s.id === doc?.studentId)
          return doc ? { title: `${student ? `${student.firstName} ${student.lastName}` : 'Student'}: ${doc.name}`, text: doc.drafts?.at(-1)?.text ?? '' } : undefined
        },
        (documentId) => {
          const data = useStore.getState().data
          const student = data.students.find((s) => s.id === data.documents.find((d) => d.id === documentId)?.studentId)
          return { name: student ? `${student.firstName} ${student.lastName}` : 'Sample Student', email: 'sample.student@example.com' }
        },
      ),
    )
    // Stories, plan pages and links are kept in the page (preview.workspace.ts), one set per student, made when
    // first asked for. `&stories=none` starts every student with no stories.
    const spaces = new Map<string, ReturnType<typeof previewWorkspace>>()
    const essaysOf = (studentId: string): PreviewEssayFacts[] =>
      useStore
        .getState()
        .data.documents.filter((d) => d.kind === 'essay' && d.studentId === studentId)
        .map((d) => ({ id: d.id, studentId, name: d.name, status: d.status, promptKind: previewKind(d.name), hasText: Boolean(d.drafts?.at(-1)?.text.trim()) }))
    const spaceOf = (studentId: string) => {
      let space = spaces.get(studentId)
      if (!space) {
        const student = useStore.getState().data.students.find((x) => x.id === studentId)
        space = previewWorkspace({ studentId, studentFirstName: student?.firstName ?? 'Sample', counselorFirstName: 'Ms. Alvarez', essays: () => essaysOf(studentId), empty: params.get('stories') === 'none', samplePlan: params.get('plan') === 'sample' })
        spaces.set(studentId, space)
      }
      return space
    }
    const studentOf = (kind: 'essay' | 'story', id: string): string | undefined => {
      if (kind === 'essay') return useStore.getState().data.documents.find((d) => d.id === id)?.studentId
      for (const student of useStore.getState().data.students) if (spaceOf(student.id).state.stories.some((x) => x.id === id)) return student.id
      return undefined
    }
    const spaceFor = (kind: 'essay' | 'story', id: string) => {
      const studentId = studentOf(kind, id)
      if (!studentId) throw new Error(kind === 'essay' ? 'That essay was not found.' : 'That story was not found.')
      return spaceOf(studentId)
    }
    setStoriesBackend({
      list: (studentId) => spaceOf(studentId).stories.list(studentId),
      get: (storyId) => spaceFor('story', storyId).stories.get(storyId),
      add: (studentId, story) => spaceOf(studentId).stories.add(studentId, story),
      edit: (storyId, edit) => spaceFor('story', storyId).stories.edit(storyId, edit),
      keep: (storyId) => spaceFor('story', storyId).stories.keep(storyId),
      drop: (storyId) => spaceFor('story', storyId).stories.drop(storyId),
      show: (storyId, canSee) => spaceFor('story', storyId).stories.show(storyId, canSee),
    })
    {
      const plans = (essayId: string) => spaceFor('essay', essayId).plans
      const byPoint = async <T,>(run: (space: ReturnType<typeof spaceFor>['plans']) => Promise<T>): Promise<T> => {
        let last: unknown
        for (const space of spaces.values()) {
          try {
            return await run(space.plans)
          } catch (error) {
            last = error
          }
        }
        throw last ?? new Error('That point was not found.')
      }
      setPlanBackend({
        get: (essayId) => plans(essayId).get(essayId),
        savePage: (essayId, page, base) => plans(essayId).savePage(essayId, page, base),
        build: (essayId) => plans(essayId).build(essayId),
        refresh: (essayId) => plans(essayId).refresh(essayId),
        addPoint: (essayId, text) => plans(essayId).addPoint(essayId, text),
        editPoint: (pointId, change) => byPoint((space) => space.editPoint(pointId, change)),
        removePoint: (pointId) => byPoint((space) => space.removePoint(pointId)),
        setStep: (essayId, step) => plans(essayId).setStep(essayId, step),
        finishStep: (essayId) => plans(essayId).finishStep(essayId),
      })
    }
    // Reviews, kept in the page: nothing is written to a doc here, the items are stored as sent.
    const sentReviews = new Map<string, Review[]>()
    setReviewsBackend({
      list: async (essayId) => ({ reviews: sentReviews.get(essayId) ?? [], loose: [] }),
      send: async (essayId, items, line) => {
        const id = crypto.randomUUID()
        const sentAt = new Date().toISOString()
        const sent: Review = { id, essayId, sentBy: 'you', ...(line ? { line } : {}), sentAt, items: items.map((it, i) => ({ id: `${id}-${i}`, essayId, reviewId: id, where: 'held' as const, kind: it.kind, author: 'You', authorKind: 'counselor' as const, quote: it.quote, before: it.before, ...(it.comment ? { comment: it.comment } : {}), ...(it.replacement !== undefined ? { replacement: it.replacement } : {}), replies: [], state: 'open' as const, createdAt: sentAt })) }
        sentReviews.set(essayId, [...(sentReviews.get(essayId) ?? []), sent])
        return sent
      },
      settle: async (itemId, act, body) => {
        for (const list of sentReviews.values())
          for (const r of list) {
            const at = r.items.findIndex((i) => i.id === itemId)
            if (at < 0) continue
            if (act === 'drop') return void r.items.splice(at, 1)
            const was = r.items[at]
            const next = { ...was, state: act === 'accept' ? ('accepted' as const) : act === 'reject' ? ('rejected' as const) : act === 'resolve' ? ('resolved' as const) : act === 'reopen' ? ('open' as const) : ('replied' as const), replies: act === 'reply' && body ? [...was.replies, { author: 'You', authorKind: 'counselor' as const, body, at: new Date().toISOString() }] : was.replies }
            r.items[at] = next
            return next
          }
        throw new Error('That item was not found.')
      },
    })
    setLinksBackend({
      linksFor: (kind, id) => spaceFor(kind, id).links.linksFor(kind, id),
      add: (from, to, relation) => spaceFor(from.kind, from.id).links.add(from, to, relation),
      remove: async (linkId) => void (await Promise.all([...spaces.values()].map((space) => space.links.remove(linkId)))),
    })
    // What the lists say about a student's essays: the prompt kind from the essay's name, the count and the dated
    // changes from the sample's drafts, the plan from the page kept above.
    const details = new Map<string, { promptKind?: PromptKind | null; limitUnit?: 'words' | 'characters' | null; deadline?: string | null }>()
    const factsOf = async (studentId: string): Promise<EssayServerFacts[]> =>
        useStore
          .getState()
          .data.documents.filter((d) => d.kind === 'essay' && d.studentId === studentId)
          .map((d): EssayServerFacts => {
            const set = details.get(d.id)
            const kind = set?.promptKind === undefined ? previewKind(d.name) : (set.promptKind ?? undefined)
            const unit = set?.limitUnit ?? 'words'
            const drafts = d.drafts ?? []
            const plan = spaceOf(studentId).state.plans.get(d.id)
            const started = spaceOf(studentId).state.links.find((l) => l.relation === 'started_from' && l.from.id === d.id)
            const from = started && useStore.getState().data.documents.find((x) => x.id === started.to.id)
            return {
              id: d.id,
              ...(kind ? { promptKind: kind } : {}),
              limitUnit: unit,
              ...(set?.deadline ? { deadline: set.deadline } : {}),
              count: unit === 'characters' ? (drafts.at(-1)?.text.length ?? 0) : wordCount(drafts.at(-1)?.text ?? ''),
              hasPlan: Boolean(plan?.pageText.trim()),
              ...(plan?.savedAt ? { planSavedAt: plan.savedAt } : {}),
              versions: drafts.map((draft, i) => {
                const counts = i === 0 ? { added: wordCount(draft.text), removed: 0 } : diffCounts(wordDiff(drafts[i - 1].text, draft.text))
                return { id: `${d.id}-v${draft.n}`, createdAt: `${draft.savedOn}T16:00:00.000Z`, authorKind: i === 0 ? ('other' as const) : ('counselor' as const), count: wordCount(draft.text), added: counts.added, cut: counts.removed }
              }),
              ...(from ? { startedFrom: { id: from.id, name: from.name } } : {}),
            }
          })
    setEssayFactsBackend({
      forStudent: factsOf,
      // The queue's sample: the same facts, with three invented things waiting so each group of the page shows
      // (a draft the student saved last night, a question in the chat, a step that is overdue).
      forAll: async () => {
        const facts = (await Promise.all(useStore.getState().data.students.filter((st) => !st.archived).map((st) => factsOf(st.id)))).flat()
        const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
        const docs = new Map(useStore.getState().data.documents.map((d) => [d.id, d]))
        const [read, answer, nudge] = facts.filter((f) => f.id !== '872be905-2600-4dbb-8fb3-9cb396de510f' && f.versions.length === 0 && !/final|submitted|done/i.test(docs.get(f.id)?.status ?? ''))
        const version = (f: EssayServerFacts, by: 'student' | 'counselor', days: number, count: number) => ({ id: `${f.id}-q1`, createdAt: ago(days), authorKind: by, count, added: 84, cut: 0 })
        if (read) Object.assign(read, { count: 412, versions: [version(read, 'student', 0.5, 412)] })
        if (answer) Object.assign(answer, { count: 298, versions: [version(answer, 'counselor', 3, 298)], seenAt: ago(3), question: { body: 'Is it okay if the ending is about my grandmother and not the team?', at: ago(2) } })
        if (nudge) Object.assign(nudge, { count: 505, versions: [version(nudge, 'counselor', 3, 505)], seenAt: ago(3), step: { id: 'preview-step', what: 'Cut the second paragraph to four sentences', whose: 'student', due: ago(4).slice(0, 10), done: false } })
        return { facts, more: false }
      },
      setDetails: async (essayId, next) => void details.set(essayId, { ...details.get(essayId), ...next }),
    })
    const saved: string[] = [...STARTING_COMMENTS]
    setSavedCommentsBackend({ list: async () => [...saved], add: async (_firm, _user, text) => void saved.push(text) })
  }
  // With no `profile` named, the two small notifications count as already said today, so they do not
  // show on every page of every preview. `&profile=sample` shows them.
  if (!params.get('profile')) {
    try {
      const key = shownKey('f', 'u')
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ day: new Date().toLocaleDateString('en-CA'), ids: [], told: ['reply_waiting', 'heavy_day'], waiting: [] }))
    } catch {
      // Private mode: they show.
    }
  }
  // For a script: what the counselor's profile store holds now.
  ;(window as never as { __profileStore: () => unknown }).__profileStore = () => useProfileStore.getState()
  // For a script: what the stand-in holds, and a way to mark what was decided as decided a while ago.
  ;(window as never as { __observations: () => Observation[] }).__observations = () => observations
  ;(window as never as { __dismissed: (kind: ObservationKind, n: number) => void }).__dismissed = (kind, n) => {
    const earlier = Array.from({ length: n }, (_, i): Observation => ({ id: `earlier-${kind}-${i}`, kind, key: `earlier:${kind}:${i}`, fact: {}, status: 'dismissed', createdAt: new Date(Date.now() - (i + 2) * 86_400_000).toISOString(), decidedAt: new Date(Date.now() - (i + 1) * 86_400_000).toISOString() }))
    observations = [...observations, ...earlier]
    useProfileStore.setState({ observations: [...useProfileStore.getState().observations, ...earlier] })
  }
}

;(window as unknown as { __preview: typeof net }).__preview = net
// For a script driving the preview: `__notify('Saved.')` shows a notification.
;(window as unknown as { __notify: typeof notify }).__notify = notify

// `&studentdoc=1`: the student's first essay is a Google Doc. There is no Google here, so the frame holds a page that says so.
const framedDoc = `data:text/html;charset=utf-8,${encodeURIComponent('<body style="margin:0;display:grid;place-items:center;height:100vh;font:14px/20px system-ui;color:#53647a;background:#f1f3f4">The Google Doc opens here. The preview has no Google.</body>')}`
const studentDocEssay = new URLSearchParams(location.search).get('studentdoc') ? fullStudentPage.documents.find((d) => d.kind === 'essay')?.id : undefined
const studentApi = previewStudentApi(studentPageNow, { empty: studentPage !== fullStudentPage, hoursLeft: () => previewStudentHoursLeft(student.id), docOf: (id) => (id === studentDocEssay ? framedDoc : undefined) })
const real = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (net.offline && (url.includes('/api/') || url.includes('/rest/v1/') || url.includes('/storage/v1/') || url.includes('/functions/v1/'))) throw new TypeError('Failed to fetch')
  if (net.expired && url.includes('/rest/v1/')) return new Response(JSON.stringify({ code: 'PGRST301', message: 'JWT expired', details: null, hint: null }), { status: 401, headers: { 'content-type': 'application/json' } })
  // The page, and the student platform's essays, files and messages, kept in this page (preview.student.ts).
  const studentAnswer = studentApi(url, init)
  if (studentAnswer) return studentAnswer
  // Opening the assistant: an empty thread, so its starting screen can be seen. Asking it anything is still refused (no backend here).
  // The assistant opened on an essay: a fixed stand-in answer, with nothing from a model.
  if (url.includes('/api/agent') && (init?.method ?? 'GET').toUpperCase() === 'POST') {
    const asked = JSON.parse(String(init?.body ?? '{}')) as { mode?: string; essayId?: string; studentId?: string; message?: string }
    if (asked.mode === 'essay' && asked.essayId && asked.studentId) return new Response(JSON.stringify(essayReply(String(asked.message ?? ''), crypto.randomUUID(), asked.studentId, asked.essayId)), { headers: { 'content-type': 'application/json' } })
  }
  if (url.includes('/api/agent') && (init?.method ?? 'GET').toUpperCase() === 'GET') return new Response(JSON.stringify({ ok: true, threadId: null, messages: [] }), { headers: { 'content-type': 'application/json' } })
  if (url.includes('/api/account')) return accountApi(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
  // `&draftfail=1`: the first request for drafts is refused, the next goes through. `&draftfail=all`: every one.
  // `&drafthang=1`: none is ever answered, and the time limit is four seconds so the end of the wait can be seen.
  if (url.includes('/api/ai') && (init?.method ?? 'GET').toUpperCase() === 'POST') {
    // The morning summary on Today: a stand-in built in code (preview.dailyBrief.ts), off unless `&brief=` is given.
    const asked = JSON.parse(String(init?.body ?? '{}')) as { feature?: string; input?: { again?: boolean } }
    if (asked.feature === 'todayBrief') {
      const draft = await previewDailyBrief(params.get('brief'), Boolean(asked.input?.again), useStore.getState().data)
      return new Response(JSON.stringify({ ok: true, feature: 'todayBrief', draft, model: '' }), { headers: { 'content-type': 'application/json' } })
    }
    if (params.get('drafthang')) return new Promise<Response>(() => {})
    const fail = params.get('draftfail')
    if (fail === 'all' || (fail && ++draftRequests === 1)) return new Response(JSON.stringify({ ok: false, code: 'upstream', message: 'The AI service is busy.' }), { headers: { 'content-type': 'application/json' } })
    // The plan page's assistant features: fixed answers with no model (preview.workspace.ts).
    const asked = JSON.parse(String(init?.body ?? '{}')) as { feature?: string; input?: Record<string, unknown> }
    const draft = asked.feature ? await previewEssayAi(asked.feature, asked.input ?? {}) : undefined
    if (draft) return new Response(JSON.stringify({ ok: true, feature: asked.feature, draft, model: 'preview' }), { headers: { 'content-type': 'application/json' } })
  }
  // Saving, sending and the hold: answered in memory (preview.backend.ts). Nothing reaches a database or a transport.
  // Stored files and Google Drive: answered in memory (preview.files.ts).
  const files = previewFiles(url, init)
  if (files) return files
  const saved = previewBackend(url, init)
  if (saved) return saved
  return real(input, init)
}

// ── Supabase Auth, stood in for: nothing here reaches a real project ────────
const emailOf = () => (who === 'student' || who === 'off' ? `${student.firstName.toLowerCase()}.${student.lastName.toLowerCase()}@students.example` : who === 'needs' ? 'lee.moreno@alderandvine.example' : 'sarah@alderandvine.example')
let session: { access_token: string; user: { id: string; email: string } } | null = who === 'out' ? null : { access_token: 'preview', user: { id: 'u', email: emailOf() } }
const auth = supabase.auth as unknown as Record<string, unknown>
auth.getSession = async () => ({ data: { session }, error: null })
auth.refreshSession = async () => (net.expired || !session ? { data: { session: null, user: null }, error: { name: 'AuthApiError', status: 400, message: 'Invalid Refresh Token' } } : { data: { session, user: session.user }, error: null })
/** The firm as it was when the session ended, to come back to after signing in again. */
let ended: ReturnType<typeof useStore.getState>['data'] | undefined
net.expire = () => {
  net.expired = true
  ended = useStore.getState().data
}
auth.signOut = async (options?: { scope?: string }) => {
  // Automatic sign-out ends this device's session only: the page stays under the sign-in cover, as with __preview.expire().
  if (options?.scope === 'local' && useStore.getState().account.status === 'ready') {
    ended = useStore.getState().data
    session = null
    return { error: null }
  }
  session = null
  useStore.setState({ account: { status: 'signed_out' }, mode: 'firm' })
  return { error: null }
}
const enterAs = (email: string) => {
  session = { access_token: 'preview', user: { id: 'u', email } }
  useStore.setState({ account: { status: 'needs_firm', userId: 'u', email } })
}
auth.signUp = async ({ email }: { email: string }) => {
  if (params.get('signup') === 'confirm') return { data: { session: null, user: { id: 'u' } }, error: null }
  enterAs(email)
  return { data: { session, user: session!.user }, error: null }
}
auth.signInWithPassword = async ({ email, password }: { email: string; password: string }) => {
  if (password === 'wrong') return { data: { session: null }, error: { message: 'Invalid login credentials' } }
  if (ended) {
    // Signing in again after the session ended: the same counselor and the same firm.
    net.expired = false
    session = { access_token: 'preview', user: { id: 'u', email } }
    useStore.setState({ account: { status: 'ready', userId: 'u', email, firmId: 'f', role: who === 'counselor' ? 'counselor' : 'owner' }, load: 'ready', mode: 'firm', data: ended })
    ended = undefined
    // The preview's auth sends no event, so the cover is taken away here.
    useSessionLapse.setState({ lapsed: false, email: '' })
    return { data: { session }, error: null }
  }
  enterAs(email)
  return { data: { session }, error: null }
}
auth.updateUser = async () => ({ data: {}, error: null })
auth.resetPasswordForEmail = async () => ({ data: {}, error: null })

// Today's students part (preview.activity.ts): `&activity=none` is a day with nothing since the last working day.
const activityMode: ActivityMode = params.get('activity') === 'none' ? 'none' : 'sample'
if (activityMode === 'none') previewQuietDay(seed)
setActivityReadsBackend(previewActivityReads(activityMode, seed))

if (path.startsWith('/s/') || path.startsWith('/s#')) {
  // The student link: the page comes from /api/student, answered above.
} else if (path.startsWith('/invoice')) {
  // A parent's invoice link: no account, no session.
  useStore.setState({ account: { status: 'signed_out' }, load: 'idle', mode: 'firm' })
} else if (who === 'out') {
  useStore.setState({ account: { status: 'signed_out' }, load: 'idle', mode: 'firm' })
} else if (who === 'needs') {
  useStore.setState({ account: { status: 'needs_firm', userId: 'u', email: emailOf() }, load: 'idle', mode: 'firm' })
} else if (who === 'student' || who === 'off') {
  useStore.setState({ account: { status: 'student', userId: 'u', email: emailOf(), off: who === 'off' }, load: 'ready', mode: 'student_link', linkToken: undefined, data: who === 'off' ? { ...seed, students: [] } : studentPage })
  // As the product does on sign-in: the page is read from GET /api/student, which brings the Home counts (and the hours left, when the firm shows them).
  if (who === 'student') void refreshStudentAccount()
} else {
  useStore.setState({ account: { status: 'ready', userId: 'u', email: emailOf(), firmId: 'f', role: who === 'counselor' ? 'counselor' : 'owner' }, load: 'ready', mode: 'firm', data: automaticOn(params.get('empty') ? { ...emptyAppData(), firm: seed.firm, documentTypes: seed.documentTypes } : params.get('size') === 'large' ? { ...buildLarge(), documentTypes: seed.documentTypes, templates: seed.templates } : seed) })
  // The members' names, so a line another member wrote (an hour on Billing) is shown under that name.
  useStore.setState((s) => ({ data: { ...s.data, firm: { ...s.data.firm, members: PREVIEW_MEMBERS } } }))
}
;(window as never as { seed: unknown }).seed = seed
// `&crash=1`: the firm's activity (or, on a student's page, their tasks) is not a list, so the Activity page
// and the student's page throw while rendering. For seeing what the error boundary puts in their place.
if (params.get('crash')) useStore.setState((s) => ({ data: { ...s.data, activity: null as never, ...(s.mode === 'student_link' ? { tasks: null as never } : {}) } }))

// For a script driving the preview: `__go('/app/students')` moves to another page without a reload, so what was
// added in this session (an import, a student typed in) is still there.
function Go() {
  const navigate = useNavigate()
  useEffect(() => {
    ;(window as unknown as { __go: (to: string) => void }).__go = (to) => void navigate(to)
  }, [navigate])
  return null
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MemoryRouter initialEntries={[path === '/invoice' ? `/invoice#${INVOICE_LINK}` : path]}>
      <Go />
      <ToastProvider>
        <App />
      </ToastProvider>
    </MemoryRouter>
  </StrictMode>,
)

// For a script driving the preview: the store, to read what a click changed.
;(window as unknown as { __store: typeof useStore }).__store = useStore
