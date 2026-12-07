// A small invented Google, for local work only (GOOGLE_FAKE=1 under
// `npm run dev`; config.ts refuses it anywhere else). It answers the same
// REST calls the real code makes: the token exchange, revoke, Drive's about,
// files.list, files.get, files.export, alt=media, and the list of shared
// drives. So the whole Google feature can be driven in a browser with no
// Google account.
//
// Everything in it is made up: three sample students' folders with subfolders,
// PDFs, images, a Google Doc, a Sheet, a shortcut, a file over the size cap, a
// Google Form and a text file. No real person, school or document.
//
// To try what happens when Drive changes, point GOOGLE_FAKE_STATE at a JSON
// file and edit it between syncs:
//   { "removed": ["kevin-sat"], "touched": { "kevin-transcript": "2026-12-01T10:00:00Z" },
//     "added": [{ "id": "kevin-new", "name": "New essay draft.pdf", "parent": "kevin-essays" }],
//     "expired": true, "trashed": ["kevin-act"], "forbidden": ["sophia-scores"] }
// "expired" makes Google answer that the grant is revoked, as it does every
// seven days in testing mode. { "meet": "off" } makes the invented calendar
// answer every Meet request with "failure", as it does when Meet is turned off
// for the account: the event is made, with no link.

import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { tinyPdf } from '../../shared/files.js'
import { env } from '../env.js'
import { answerFakeDocs } from './fakeDocs.js'

const FOLDER = 'application/vnd.google-apps.folder'
const DOC = 'application/vnd.google-apps.document'
const SHEET = 'application/vnd.google-apps.spreadsheet'
const FORM = 'application/vnd.google-apps.form'
const SHORTCUT = 'application/vnd.google-apps.shortcut'
const PDF = 'application/pdf'

export const FAKE_ADDRESS = 'sample.counselor@example.com'
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned'
const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'

interface FakeFile {
  id: string
  name: string
  mimeType: string
  /** 'root', a folder id, or a shared drive id. */
  parent: string
  modifiedTime: string
  /** Declared size in bytes, for a file that is "too large" without holding 30 MB in memory. */
  size?: number
  sharedWithMe?: boolean
  target?: string
  /** What the stored PDF says: a heading and a few lines. */
  pdf?: [string, string[]]
  image?: 'png' | 'jpeg'
  text?: string
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWN49vojVsQwtCQA9ASwgZ1TSHoAAAAASUVORK5CYII=', 'base64')
const JPEG = Buffer.from(
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCjQFQf/9k=',
  'base64',
)

const at = (day: string) => `2026-11-${day}T09:00:00.000Z`
const NOTE = 'Invented sample file. Not a real document.'

const FILES: FakeFile[] = [
  // ── My Drive ──
  { id: 'students', name: 'Students', mimeType: FOLDER, parent: 'root', modifiedTime: at('01') },
  { id: 'office', name: 'Office templates', mimeType: FOLDER, parent: 'root', modifiedTime: at('01') },
  { id: 'office-checklist', name: 'Application checklist template', mimeType: DOC, parent: 'office', modifiedTime: at('02'), pdf: ['Application checklist', ['Transcript requested', 'Test scores sent', 'Essays reviewed', NOTE]] },
  { id: 'office-intake', name: 'New family intake form', mimeType: FORM, parent: 'office', modifiedTime: at('02') },

  // ── Kevin Zhang ──
  { id: 'kevin', name: 'Kevin Zhang', mimeType: FOLDER, parent: 'students', modifiedTime: at('03') },
  { id: 'kevin-transcripts', name: 'Transcripts', mimeType: FOLDER, parent: 'kevin', modifiedTime: at('03') },
  { id: 'kevin-testing', name: 'Testing', mimeType: FOLDER, parent: 'kevin', modifiedTime: at('03') },
  { id: 'kevin-sat-folder', name: 'SAT', mimeType: FOLDER, parent: 'kevin-testing', modifiedTime: at('03') },
  { id: 'kevin-essays', name: 'Essays', mimeType: FOLDER, parent: 'kevin', modifiedTime: at('03') },
  { id: 'kevin-family', name: 'Family finances', mimeType: FOLDER, parent: 'kevin', modifiedTime: at('03') },
  { id: 'kevin-transcript', name: 'Kevin Zhang transcript grades 9-11.pdf', mimeType: PDF, parent: 'kevin-transcripts', modifiedTime: at('04'), pdf: ['Unofficial High School Transcript', ['Student: Kevin Zhang', 'Grades 9 to 11', 'AP Calculus BC: A', 'English 11 Honors: B+', NOTE]] },
  { id: 'kevin-midyear', name: 'Mid-year report photo.jpg', mimeType: 'image/jpeg', parent: 'kevin-transcripts', modifiedTime: at('05'), image: 'jpeg' },
  { id: 'kevin-sat', name: 'SAT score report Aug 2026.pdf', mimeType: PDF, parent: 'kevin-sat-folder', modifiedTime: at('06'), pdf: ['SAT Score Report', ['Student: Kevin Zhang', 'Test date: August 2026', 'Total: 1480', 'Math: 770', 'Reading and Writing: 710', NOTE]] },
  { id: 'kevin-ap', name: 'AP scores screenshot.png', mimeType: 'image/png', parent: 'kevin-testing', modifiedTime: at('06'), image: 'png' },
  { id: 'kevin-essay-doc', name: 'Personal statement draft 3', mimeType: DOC, parent: 'kevin-essays', modifiedTime: at('07'), pdf: ['Personal statement, draft 3', ['Kevin Zhang', 'The robotics lab smelled of solder the first night I stayed late.', NOTE]] },
  { id: 'kevin-activities', name: 'Activities list', mimeType: SHEET, parent: 'kevin', modifiedTime: at('07'), pdf: ['Activities list', ['Robotics club: captain, grades 10 to 12', 'Math tutoring: 2 hours a week', NOTE]] },
  { id: 'kevin-aid', name: 'Financial aid worksheet 2026.pdf', mimeType: PDF, parent: 'kevin-family', modifiedTime: at('08'), pdf: ['Financial Aid Worksheet', ['Family: Zhang', 'Household income and assets, tax year 2025', 'Expected family contribution estimate', NOTE]] },
  { id: 'kevin-video', name: 'Robotics demo recording.mp4', mimeType: 'video/mp4', parent: 'kevin', modifiedTime: at('08'), size: 31_457_280 },
  { id: 'kevin-scan', name: 'Full application binder scan.pdf', mimeType: PDF, parent: 'kevin', modifiedTime: at('08'), size: 41_943_040 },
  { id: 'kevin-notes', name: 'call notes.txt', mimeType: 'text/plain', parent: 'kevin', modifiedTime: at('08'), text: 'Invented notes.' },
  { id: 'kevin-survey', name: 'Senior year survey', mimeType: FORM, parent: 'kevin', modifiedTime: at('08') },
  // The same transcript again under another name: the same contents are stored once.
  { id: 'kevin-transcript-copy', name: 'Copy of transcript.pdf', mimeType: PDF, parent: 'kevin', modifiedTime: at('09'), pdf: ['Unofficial High School Transcript', ['Student: Kevin Zhang', 'Grades 9 to 11', 'AP Calculus BC: A', 'English 11 Honors: B+', NOTE]] },
  { id: 'kevin-shortcut', name: 'Recommendation letter (shortcut)', mimeType: SHORTCUT, parent: 'kevin', modifiedTime: at('09'), target: 'shared-rec' },

  // ── Emily Chen ──
  { id: 'emily', name: 'Emily Chen', mimeType: FOLDER, parent: 'students', modifiedTime: at('03') },
  { id: 'emily-school', name: 'School records', mimeType: FOLDER, parent: 'emily', modifiedTime: at('03') },
  { id: 'emily-transcript', name: 'Emily Chen transcript.pdf', mimeType: PDF, parent: 'emily-school', modifiedTime: at('04'), pdf: ['High School Transcript', ['Student: Emily Chen', 'Grades 9 to 11', 'Cumulative GPA: 3.9', NOTE]] },
  { id: 'emily-resume', name: 'Resume', mimeType: DOC, parent: 'emily', modifiedTime: at('05'), pdf: ['Resume', ['Emily Chen', 'Debate team, orchestra, hospital volunteer', NOTE]] },
  { id: 'emily-passport', name: 'Passport photo page.png', mimeType: 'image/png', parent: 'emily', modifiedTime: at('05'), image: 'png' },

  // ── Sophia Martinez ──
  { id: 'sophia', name: 'Sophia Martinez', mimeType: FOLDER, parent: 'students', modifiedTime: at('03') },
  { id: 'sophia-act', name: 'ACT score report.pdf', mimeType: PDF, parent: 'sophia', modifiedTime: at('04'), pdf: ['ACT Score Report', ['Student: Sophia Martinez', 'Composite: 32', NOTE]] },
  { id: 'sophia-essay', name: 'Why this college essay', mimeType: DOC, parent: 'sophia', modifiedTime: at('05'), pdf: ['Why this college', ['Sophia Martinez', 'I first heard about the marine lab from my aunt.', NOTE]] },

  // ── Shared with me ──
  { id: 'shared-rec', name: 'Recommendation letter Ms. Alvarez.pdf', mimeType: PDF, parent: 'elsewhere', sharedWithMe: true, modifiedTime: at('10'), pdf: ['Letter of Recommendation', ['For: Kevin Zhang', 'From: Ms. Alvarez, Physics', 'Kevin is the student who stays to help others finish the lab.', NOTE]] },
  { id: 'shared-folder', name: 'Cedar Mesa counseling office', mimeType: FOLDER, parent: 'elsewhere', sharedWithMe: true, modifiedTime: at('10') },
  { id: 'shared-profile', name: 'School profile 2026-27.pdf', mimeType: PDF, parent: 'shared-folder', modifiedTime: at('10'), pdf: ['School Profile 2026-27', ['Cedar Mesa High School (invented)', 'Grading scale and course offerings', NOTE]] },

  // ── A shared drive ──
  { id: 'team-deadlines', name: 'Deadlines by college', mimeType: SHEET, parent: 'team-drive', modifiedTime: at('11'), pdf: ['Deadlines by college', ['Early action: November 1', 'Regular decision: January 5', NOTE]] },
]

interface FakeState {
  removed?: string[]
  touched?: Record<string, string>
  added?: { id: string; name: string; parent: string; mimeType?: string }[]
  expired?: boolean
  meet?: 'off'
  /** In Drive's trash: files.get still answers, with trashed: true (drive_check reads "No longer in Drive"). */
  trashed?: string[]
  /** This connection can no longer open them: files.get answers 403 (drive_check reads "No access"). */
  forbidden?: string[]
}

function state(): FakeState {
  const path = env.googleFakeState()
  if (!path) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as FakeState
  } catch {
    return {}
  }
}

function files(): FakeFile[] {
  const s = state()
  const removed = new Set(s.removed ?? [])
  const added: FakeFile[] = (s.added ?? []).map((a) => ({ id: a.id, name: a.name, parent: a.parent, mimeType: a.mimeType ?? PDF, modifiedTime: at('20'), pdf: [a.name, ['Added to the invented Drive for a test.', NOTE]] }))
  return [...FILES, ...added].filter((f) => !removed.has(f.id)).map((f) => (s.touched?.[f.id] ? { ...f, modifiedTime: s.touched[f.id] } : f))
}

function bytesOf(file: FakeFile): Uint8Array {
  if (file.image) return file.image === 'png' ? PNG : JPEG
  if (file.text) return Buffer.from(file.text, 'utf8')
  // A changed file has changed contents too.
  const [heading, lines] = file.pdf ?? [file.name, [NOTE]]
  const touched = state().touched?.[file.id]
  return tinyPdf(heading, touched ? [...lines, `Revised ${touched.slice(0, 10)}`] : lines)
}

const meta = (file: FakeFile) => ({
  id: file.id,
  name: file.name,
  mimeType: file.mimeType,
  modifiedTime: file.modifiedTime,
  trashed: false,
  webViewLink: `https://drive.google.com/${file.mimeType === FOLDER ? 'drive/folders' : 'file/d'}/${file.id}`,
  ...(file.mimeType.startsWith('application/vnd.google-apps.') ? {} : { size: String(file.size ?? bytesOf(file).length) }),
  ...(file.target ? { shortcutDetails: { targetId: file.target, targetMimeType: FILES.find((f) => f.id === file.target)?.mimeType } } : {}),
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const notFound = () => json({ error: { code: 404, message: 'File not found.' } }, 404)

function list(q: string): FakeFile[] {
  const all = files()
  const parent = q.match(/'((?:[^'\\]|\\.)*)' in parents/)?.[1]
  if (parent !== undefined) return all.filter((f) => f.parent === parent)
  if (/sharedWithMe\s*=\s*true/.test(q)) return all.filter((f) => f.sharedWithMe)
  const term = q.match(/name contains '((?:[^'\\]|\\.)*)'/)?.[1]?.replace(/\\(.)/g, '$1').toLowerCase()
  if (term !== undefined) return all.filter((f) => f.name.toLowerCase().includes(term) || (f.pdf && [f.pdf[0], ...f.pdf[1]].join(' ').toLowerCase().includes(term)))
  return []
}

/** Answers one request the way Google would. Anything it does not know is a 404. */
/** Emails "sent" through the invented Gmail in this run, and when. */
const fakeSent = new Map<string, number>()

const b64url = (text: string) => Buffer.from(text, 'utf8').toString('base64url')

/**
 * A conversation in the invented mailbox: the email Platinum sent, and one
 * invented reply to it with the earlier message quoted underneath, as a mail
 * program would send it. The reply's id comes from the conversation's, so
 * reading the conversation twice gives the same reply.
 */
function fakeThread(id: string) {
  const sentAt = fakeSent.get(id) ?? Date.now() - 60_000
  const replyId = `${id.slice(0, -1)}${id.endsWith('0') ? '1' : '0'}`
  return {
    id,
    messages: [
      { id, threadId: id, labelIds: ['SENT'], snippet: 'An email sent from Platinum.', internalDate: String(sentAt), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Sample Counselor <${FAKE_ADDRESS}>` }], body: { data: b64url('An email sent from Platinum.') } } },
      {
        id: replyId,
        threadId: id,
        labelIds: ['INBOX', 'UNREAD'],
        snippet: 'Thank you. An invented reply, for trying the screen.',
        internalDate: String(sentAt + 30_000),
        payload: {
          mimeType: 'multipart/alternative',
          headers: [{ name: 'From', value: '"Sample Parent" <sample.parent@example.com>' }],
          parts: [
            {
              mimeType: 'text/plain',
              headers: [{ name: 'Content-Type', value: 'text/plain; charset="UTF-8"' }],
              body: { data: b64url(`Thank you. An invented reply, for trying the screen.\n\nSample Parent\n\nOn Tue, Dec 1, 2026 at 9:00 AM Sample Counselor <${FAKE_ADDRESS}> wrote:\n> An email sent from Platinum.\n`) },
            },
          ],
        },
      },
    ],
  }
}

export async function fakeGoogle(url: string, init?: RequestInit): Promise<Response> {
  // Google Docs, and Drive's calls on a doc the invented Docs holds, are the
  // engine's (fakeDocs.ts). Everything else is answered below as before.
  const docs = answerFakeDocs(url, init, () => state().expired === true)
  if (docs) return docs
  const at = new URL(url)
  const method = (init?.method ?? 'GET').toUpperCase()
  const form = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams(typeof init?.body === 'string' ? init.body : '')

  if (at.hostname === 'oauth2.googleapis.com' && at.pathname === '/token' && method === 'POST') {
    if (form.get('grant_type') === 'authorization_code') {
      const code = form.get('code')
      if (!code || !/^fake-code(-gmail)?(-calendar)?(-replies)?$/.test(code)) return json({ error: 'invalid_grant', error_description: 'Bad code.' }, 400)
      const gmail = code.includes('-gmail')
      const calendar = code.includes('-calendar')
      const replies = code.includes('-replies')
      return json({ access_token: 'fake-access-token', expires_in: 3600, refresh_token: gmail ? 'fake-refresh-token-gmail' : 'fake-refresh-token', scope: [DRIVE_SCOPE, gmail && GMAIL_SCOPE, calendar && CALENDAR_SCOPE, replies && GMAIL_READ_SCOPE].filter(Boolean).join(' '), token_type: 'Bearer' })
    }
    if (state().expired || !form.get('refresh_token')?.startsWith('fake-refresh-token')) return json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400)
    // A refresh that asks for fewer scopes gets a token for just those, and says so, as Google does.
    const asked = form.get('scope')
    if (asked) return json({ access_token: 'fake-access-token-narrow', expires_in: 3600, token_type: 'Bearer', scope: asked })
    return json({ access_token: 'fake-access-token', expires_in: 3600, token_type: 'Bearer' })
  }
  if (at.hostname === 'oauth2.googleapis.com' && at.pathname === '/revoke') return json({})

  // The invented Gmail: accepts a message, sends nothing, and answers with an id.
  if (at.hostname === 'gmail.googleapis.com' && at.pathname === '/gmail/v1/users/me/messages/send' && method === 'POST') {
    if (new Headers(init?.headers).get('authorization') !== 'Bearer fake-access-token' || state().expired) return json({ error: { code: 401, message: 'Invalid Credentials' } }, 401)
    // Ids shaped like Gmail's own (hex). A new email starts a conversation with the same id as its first message.
    const id = randomBytes(8).toString('hex')
    fakeSent.set(id, Date.now())
    return json({ id, threadId: id, labelIds: ['SENT'] })
  }

  // The invented mailbox, for "Show replies": only the two reads the real code makes, each by an id.
  const mail = at.hostname === 'gmail.googleapis.com' && method === 'GET' ? at.pathname.match(/^\/gmail\/v1\/users\/me\/(threads|messages)\/([0-9a-f]{1,32})$/) : null
  if (mail) {
    if (new Headers(init?.headers).get('authorization') !== 'Bearer fake-access-token' || state().expired) return json({ error: { code: 401, message: 'Invalid Credentials' } }, 401)
    const [, what, id] = mail
    if (what === 'messages') return json({ id, threadId: id, labelIds: ['SENT'] })
    return json(fakeThread(id))
  }

  if (at.hostname === 'www.googleapis.com' && at.pathname.startsWith('/calendar/v3/')) {
    if (new Headers(init?.headers).get('authorization') !== 'Bearer fake-access-token' || state().expired) return json({ error: { code: 401, message: 'Invalid Credentials' } }, 401)
    return fakeCalendar(at, method, typeof init?.body === 'string' ? init.body : undefined)
  }

  if (at.hostname !== 'www.googleapis.com' || !at.pathname.startsWith('/drive/v3/')) return notFound()
  const headers = new Headers(init?.headers)
  // A revoked grant: Google stops taking the access token too.
  if (headers.get('authorization') !== 'Bearer fake-access-token' || state().expired) return json({ error: { code: 401, message: 'Invalid Credentials' } }, 401)
  const path = at.pathname.slice('/drive/v3'.length)

  if (path === '/about') return json({ user: { emailAddress: FAKE_ADDRESS } })
  if (path === '/drives') return json({ drives: [{ id: 'team-drive', name: 'Counseling team (shared drive)' }] })
  if (path === '/files') {
    const found = list(at.searchParams.get('q') ?? '').sort((a, b) => Number(b.mimeType === FOLDER) - Number(a.mimeType === FOLDER) || a.name.localeCompare(b.name))
    // Two pages when there is enough, so paging is exercised.
    const size = Math.min(Number(at.searchParams.get('pageSize')) || 100, 8)
    const from = Number(at.searchParams.get('pageToken') ?? 0) || 0
    const page = found.slice(from, from + size)
    return json({ files: page.map(meta), ...(from + size < found.length ? { nextPageToken: String(from + size) } : {}) })
  }
  const one = path.match(/^\/files\/([^/]+)(\/export)?$/)
  if (one && (state().forbidden ?? []).includes(decodeURIComponent(one[1]))) return json({ error: { code: 403, message: 'The user does not have sufficient permissions for this file.' } }, 403)
  const file = one && files().find((f) => f.id === decodeURIComponent(one[1]))
  if (!one || !file) return notFound()
  if (one[2]) {
    if (!file.pdf || !file.mimeType.startsWith('application/vnd.google-apps.')) return json({ error: { code: 403, message: 'Export only supports Docs Editors files.', errors: [{ reason: 'fileNotExportable' }] } }, 403)
    return new Response(bytesOf(file) as BodyInit, { headers: { 'content-type': PDF } })
  }
  if (at.searchParams.get('alt') === 'media') {
    if (file.mimeType.startsWith('application/vnd.google-apps.')) return json({ error: { code: 403, message: 'Only files with binary content can be downloaded.' } }, 403)
    return new Response(bytesOf(file) as BodyInit, { headers: { 'content-type': file.mimeType } })
  }
  return json({ ...meta(file), ...((state().trashed ?? []).includes(file.id) ? { trashed: true } : {}) })
}

// ── The invented calendar ───────────────────────────────────────────────────
//
// One week of made-up events on a made-up counselor's own calendar, in Pacific
// time. It lives in this process's memory, so what a dev server writes is still
// there on the next request and gone when the server stops. Like Google, it
// answers a write; unlike Google, it refuses one that has a guest in it or that
// would notify anyone, so a slip in our code fails loudly here first.
//
// A Meet request (conferenceDataVersion=1 with exactly a hangoutsMeet
// createRequest) is answered "pending" in the write's own answer and
// "success" the next time the event is read, with one invented link.

export const FAKE_CALENDAR_ZONE = 'America/Los_Angeles'
export const FAKE_MEET_LINK = 'https://meet.google.com/aaa-bbbb-ccc'

interface FakeEvent {
  id: string
  summary: string
  location?: string
  /** Wall-clock start and end in the calendar's zone, or a whole day. */
  start: string
  end: string
  allDay?: boolean
  status: 'confirmed' | 'cancelled'
  private?: Record<string, string>
  updated: string
  conference?: { requestId: string; state: 'pending' | 'success' | 'failure' }
}

const dayFromNow = (n: number) => {
  const d = new Date()
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n)).toISOString().slice(0, 10)
}
const stampNow = () => new Date().toISOString()

function seedCalendar(): Map<string, FakeEvent> {
  const e = (id: string, day: number, from: string, to: string, summary: string, location?: string): FakeEvent => ({ id, summary, location, start: `${dayFromNow(day)}T${from}:00`, end: `${dayFromNow(day)}T${to}:00`, status: 'confirmed', updated: '2026-11-20T18:00:00.000Z' })
  return new Map(
    [
      e('fake-evt-standup', 0, '09:00', '09:30', 'Team stand-up', 'Office'),
      // Names one sample student: the screen suggests them, and links nothing by itself.
      e('fake-evt-daniel', 1, '15:00', '15:45', 'Daniel Kim essay check-in', 'Zoom'),
      // Tie this one to a student, then Refresh: it has moved an hour.
      e('fake-evt-mia', 2, '16:00', '16:30', 'Portfolio review with Mia', 'Studio B'),
      e('fake-evt-dentist', 3, '11:00', '12:00', 'Dentist'),
      e('fake-evt-webinar', 4, '17:00', '18:00', 'Financial aid night (webinar)'),
      { id: 'fake-evt-holiday', summary: 'School holiday', start: dayFromNow(5), end: dayFromNow(6), allDay: true, status: 'confirmed' as const, updated: '2026-11-20T18:00:00.000Z' },
      e('fake-evt-lunch', 6, '12:30', '13:30', 'Lunch with a colleague'),
    ].map((x) => [x.id, x]),
  )
}

let calendar: Map<string, FakeEvent> | undefined
let calendarReads = 0
let made = 0
/** For tests: start the invented calendar again. */
export function resetFakeCalendar(): void {
  calendar = undefined
  calendarReads = 0
  made = 0
}
/** For tests: the invented calendar as it stands. */
export const fakeCalendarEvents = () => [...(calendar ??= seedCalendar()).values()]

/** An event's conference as Google shows it: the request with its status, and the link once it is made. */
function conferenceOf(c: NonNullable<FakeEvent['conference']>) {
  const request = { requestId: c.requestId, conferenceSolutionKey: { type: 'hangoutsMeet' }, status: { statusCode: c.state } }
  if (c.state !== 'success') return { conferenceData: { createRequest: request } }
  const code = FAKE_MEET_LINK.slice('https://meet.google.com/'.length)
  return {
    hangoutLink: FAKE_MEET_LINK,
    conferenceData: { createRequest: request, conferenceId: code, conferenceSolution: { key: { type: 'hangoutsMeet' }, name: 'Google Meet' }, entryPoints: [{ entryPointType: 'video', uri: FAKE_MEET_LINK, label: `meet.google.com/${code}` }] },
  }
}

const shown = (e: FakeEvent) => ({
  id: e.id,
  status: e.status,
  summary: e.summary,
  location: e.location,
  updated: e.updated,
  start: e.allDay ? { date: e.start } : { dateTime: `${e.start}-08:00`, timeZone: FAKE_CALENDAR_ZONE },
  end: e.allDay ? { date: e.end } : { dateTime: `${e.end}-08:00`, timeZone: FAKE_CALENDAR_ZONE },
  extendedProperties: e.private ? { private: e.private } : undefined,
  ...(e.conference ? conferenceOf(e.conference) : {}),
})

/** Read again: a Meet still being made is made now. */
function readAgain(e: FakeEvent): FakeEvent {
  if (e.conference?.state !== 'pending') return e
  const next = { ...e, conference: { ...e.conference, state: 'success' as const } }
  calendar!.set(e.id, next)
  return next
}

/** The one conference a write may ask for, as assertQuiet allows it. Anything else about a conference is refused. */
function meetAsked(at: URL, body: Record<string, unknown>): string | undefined | false {
  if (!('conferenceData' in body)) return undefined
  const data = body.conferenceData as { createRequest?: { requestId?: unknown; conferenceSolutionKey?: { type?: unknown } } } | null
  const request = data?.createRequest
  const exact = data && Object.keys(data).join() === 'createRequest' && request && Object.keys(request).sort().join() === 'conferenceSolutionKey,requestId' && Object.keys(request.conferenceSolutionKey ?? {}).join() === 'type'
  if (at.searchParams.get('conferenceDataVersion') !== '1' || !exact || request.conferenceSolutionKey?.type !== 'hangoutsMeet' || typeof request.requestId !== 'string') return false
  return request.requestId
}

function fakeCalendar(at: URL, method: string, raw: string | undefined): Response {
  const events = (calendar ??= seedCalendar())
  const path = at.pathname.slice('/calendar/v3'.length)
  const list = '/calendars/primary/events'
  if (!path.startsWith(list)) return notFound()
  const id = path.length > list.length ? decodeURIComponent(path.slice(list.length + 1)) : undefined

  if (method === 'GET' && !id) {
    // The third look finds one event moved an hour later, as if it had been dragged in Google.
    if (at.searchParams.has('timeMin') && ++calendarReads === 3) {
      const moved = events.get('fake-evt-mia')
      if (moved && moved.status === 'confirmed') events.set(moved.id, { ...moved, start: moved.start.replace('T16:00', 'T17:00'), end: moved.end.replace('T16:30', 'T17:30'), updated: stampNow() })
    }
    const from = (at.searchParams.get('timeMin') ?? '').slice(0, 10)
    const to = (at.searchParams.get('timeMax') ?? '9999').slice(0, 10)
    // "privateExtendedProperty=name=value": only events carrying that private mark.
    const mark = at.searchParams.get('privateExtendedProperty')?.split('=')
    const marked = (e: FakeEvent) => !mark || (mark.length === 2 && e.private?.[mark[0]!] === mark[1])
    const items = [...events.values()].filter((e) => marked(e) && (e.status === 'confirmed' || at.searchParams.get('showDeleted') === 'true') && e.start.slice(0, 10) >= from && e.start.slice(0, 10) <= to).sort((a, b) => a.start.localeCompare(b.start))
    return json({ timeZone: FAKE_CALENDAR_ZONE, items: items.slice(0, Number(at.searchParams.get('maxResults') ?? 250)).map((e) => shown(readAgain(e))) })
  }
  if (method === 'GET' && id) {
    const found = events.get(id)
    return found ? json(shown(readAgain(found))) : json({ error: { code: 404, message: 'Not Found' } }, 404)
  }

  // Writes. A guest, or anything but sendUpdates=none, is refused outright.
  let body: Record<string, unknown> = {}
  try {
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  } catch {
    return json({ error: { code: 400, message: 'Parse Error' } }, 400)
  }
  const meet = meetAsked(at, body)
  if (at.searchParams.get('sendUpdates') !== 'none' || 'attendees' in body || meet === false) return json({ error: { code: 400, message: 'The invented calendar takes no guests and sends nothing.' } }, 400)
  const conference = meet ? { conference: { requestId: meet, state: state().meet === 'off' ? ('failure' as const) : ('pending' as const) } } : {}
  const wall = (value: unknown) => (typeof value === 'object' && value && typeof (value as { dateTime?: unknown }).dateTime === 'string' ? (value as { dateTime: string }).dateTime.slice(0, 19) : undefined)
  const fields = (): Partial<FakeEvent> => ({
    ...(typeof body.summary === 'string' ? { summary: body.summary } : {}),
    ...(typeof body.location === 'string' ? { location: body.location } : {}),
    ...(wall(body.start) ? { start: wall(body.start)! } : {}),
    ...(wall(body.end) ? { end: wall(body.end)! } : {}),
    ...(typeof body.extendedProperties === 'object' && body.extendedProperties ? { private: (body.extendedProperties as { private?: Record<string, string> }).private } : {}),
  })
  if (method === 'POST' && !id) {
    const f = fields()
    if (!f.start || !f.end) return json({ error: { code: 400, message: 'Missing start or end.' } }, 400)
    const event: FakeEvent = { id: `fakemade${++made}`, summary: f.summary ?? '', location: f.location, start: f.start, end: f.end, status: 'confirmed', private: f.private, updated: stampNow(), ...conference }
    events.set(event.id, event)
    return json(shown(event))
  }
  const existing = id ? events.get(id) : undefined
  if (!existing || existing.status === 'cancelled') return json({ error: { code: id && existing ? 410 : 404, message: 'Not Found' } }, id && existing ? 410 : 404)
  if (method === 'PATCH') {
    // A change that asks for no new Meet keeps the one the event has, as Google does.
    const next = { ...(meet ? existing : readAgain(existing)), ...fields(), ...conference, updated: stampNow() }
    events.set(next.id, next)
    return json(shown(next))
  }
  if (method === 'DELETE') {
    events.set(existing.id, { ...existing, status: 'cancelled', updated: stampNow() })
    return new Response(null, { status: 204 })
  }
  return notFound()
}
