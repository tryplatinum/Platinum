// Offline checks for Zoom cloud recordings (phase 6 of transcripts): the
// switches, the extra scope, looking for a recording after a Zoom meeting
// ended, consent, too large, none yet, an expired token or a grant without the
// scope, only GET sent to Zoom, the audio fetched into the bucket, transcribed
// by the invented Groq and deleted, and the dispatcher's run. No keys and no
// network: Zoom is the invented account in server/zoom/fake.ts, Groq the one
// in server/transcribe/fake.ts, Supabase the in-memory stand-in. Every person
// here is invented.
//
//   node --import tsx scripts/test-zoom-recordings.ts     (also part of npm run test:notes)

import { createClient } from '@supabase/supabase-js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail: unknown = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== '' ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.ZOOM_LINKS = 'on'
process.env.ZOOM_FAKE = '1'
process.env.ZOOM_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
process.env.PLATINUM_DEV_SERVER = '1'
process.env.GROQ_FAKE = '1'
for (const name of ['ZOOM_FAKE_STATE', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET', 'ZOOM_REDIRECT_URI', 'NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'GROQ_API_KEY', 'ZOOM_RECORDINGS', 'RECORDING']) delete process.env[name]

const print = console.log.bind(console)
const lines: string[] = []
for (const method of ['info', 'warn', 'error', 'debug'] as const) console[method] = (...args: unknown[]) => void lines.push(args.map(String).join(' '))
console.log = (...args: unknown[]) => {
  const text = args.map(String).join(' ')
  if (text.startsWith('{')) lines.push(text)
  else print(text)
}

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch

const { POST, GET } = await import('../api/zoom.js')
const { ZOOM_RECORDING_SCOPE, ZOOM_SCOPES, pickZoomAudio, zonedInstant, zoomRecordingWindow } = await import('../shared/zoom.js')
const { zoom } = await import('../server/zoom/config.js')
const { STATE_COOKIE, ZoomError, forgetAccessTokens, startConnect } = await import('../server/zoom/connection.js')
const { fakeZoomRecordingCalls, resetFakeZoom } = await import('../server/zoom/fake.js')
const { checkFirmRecordings, checkRecordings, micOnlyReady } = await import('../server/zoom/recordings.js')
const { newNonce, signState } = await import('../server/zoom/secrets.js')
const { transcribeNextPart } = await import('../server/transcribe/job.js')
const { serviceClient } = await import('../server/supabase.js')
const { limiter } = await import('../server/rateLimit.js')
const { dispatchFirm } = await import('../server/dispatch.js')

// Every Zoom call: method and path, and whether a token went into an address.
const zoomCalls: { method: string; path: string; tokenInUrl: boolean }[] = []
const original = zoom.fetch
zoom.fetch = (url, init) => {
  const u = new URL(url)
  zoomCalls.push({ method: (init?.method ?? 'GET').toUpperCase(), path: u.pathname, tokenInUrl: /access|token=/i.test(u.search) })
  return original(url, init)
}

// ── Pure pieces ─────────────────────────────────────────────────────────────

check('a wall time in a zone is the right instant (Los Angeles, December)', zonedInstant('2026-12-04', '16:00', 'America/Los_Angeles') === Date.parse('2026-12-05T00:00:00Z'))
check('…and across daylight saving (Taipei has none, New York in July)', zonedInstant('2026-07-01', '09:30', 'America/New_York') === Date.parse('2026-07-01T13:30:00Z') && zonedInstant('2026-12-04', '09:00', 'Asia/Taipei') === Date.parse('2026-12-04T01:00:00Z'))
const end = Date.parse('2026-12-04T17:00:00Z')
check('the look: not before the end, then 48 hours, then "gave up" until 72', zoomRecordingWindow(end, end - 1) === 'not_ended' && zoomRecordingWindow(end, end + 3_600_000) === 'looking' && zoomRecordingWindow(end, end + 48 * 3_600_000) === 'looking' && zoomRecordingWindow(end, end + 49 * 3_600_000) === 'gave_up' && zoomRecordingWindow(end, end + 73 * 3_600_000) === 'past')
const file = (extra: Record<string, unknown>) => ({ recording_files: [{ recording_type: 'audio_only', file_type: 'M4A', file_size: 1000, status: 'completed', download_url: 'https://us02web.zoom.us/rec/download/x', ...extra }] })
check('the audio-only M4A is picked, with its length', JSON.stringify(pickZoomAudio(file({ recording_start: '2026-12-04T16:00:00Z', recording_end: '2026-12-04T16:45:00Z' }))) === JSON.stringify({ kind: 'audio', url: 'https://us02web.zoom.us/rec/download/x', bytes: 1000, seconds: 2700 }))
check('over 24 MB is too large', pickZoomAudio(file({ file_size: 24 * 1024 * 1024 + 1 })).kind === 'too_large')
check('a video file, one still processing, or a download address off zoom.us is none', pickZoomAudio(file({ recording_type: 'shared_screen_with_speaker_view', file_type: 'MP4' })).kind === 'none' && pickZoomAudio(file({ status: 'processing' })).kind === 'none' && pickZoomAudio(file({ download_url: 'https://evil.example/rec' })).kind === 'none' && pickZoomAudio(file({ download_url: 'http://zoom.us/rec' })).kind === 'none' && pickZoomAudio('nonsense').kind === 'none')

// ── The firm, invented ──────────────────────────────────────────────────────

const F = {
  firm: 'dddddddd-0000-4000-8000-000000000001',
  other: 'dddddddd-0000-4000-8000-000000000002',
  owner: 'dddddddd-0000-4000-8000-0000000000a1',
  colleague: 'dddddddd-0000-4000-8000-0000000000a2',
  consented: 'dddddddd-0000-4000-8000-0000000000b1',
  noConsent: 'dddddddd-0000-4000-8000-0000000000b2',
  optedOut: 'dddddddd-0000-4000-8000-0000000000b3',
  theirStudent: 'dddddddd-0000-4000-8000-0000000000b4',
}
const M = (n: number) => `dddddddd-0000-4000-8000-0000000000c${n}`
db.table('firms').push({ id: F.firm, name: 'Harrowgate Counseling', time_zone: 'UTC' }, { id: F.other, name: 'Elsewhere Advising', time_zone: 'UTC' })
db.table('firm_members').push(
  { firm_id: F.firm, user_id: F.owner, role: 'owner', display_name: 'Mara Quill' },
  { firm_id: F.firm, user_id: F.colleague, role: 'counselor', display_name: 'Theo Brandt' },
)
db.users.set('owner-token', F.owner)
db.users.set('colleague-token', F.colleague)
db.table('students').push(
  { id: F.consented, firm_id: F.firm, first_name: 'Lena', last_name: 'Okafor-Hale', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'written', recording_opt_out: false },
  { id: F.noConsent, firm_id: F.firm, first_name: 'Rafe', last_name: 'Dunmore', recording_consent_at: null, recording_consent_method: null, recording_opt_out: false },
  { id: F.optedOut, firm_id: F.firm, first_name: 'Ivy', last_name: 'Selwyn', recording_consent_at: null, recording_consent_method: null, recording_opt_out: true },
  { id: F.theirStudent, firm_id: F.other, first_name: 'Cole', last_name: 'Varga', recording_consent_at: '2026-11-01T12:00:00.000Z', recording_consent_method: 'written', recording_opt_out: false },
)
const NOW = Date.now()
/** A meeting that ended `hoursAgo` hours ago (negative: in the future), 45 minutes long, in UTC. */
function meeting(id: string, student: string, hoursAgo: number, extra: Record<string, unknown> = {}) {
  const start = new Date(NOW - hoursAgo * 3_600_000 - 45 * 60_000)
  const iso = start.toISOString()
  db.table('meetings').push({ id, firm_id: F.firm, student_id: student, title: 'Essay review', date: iso.slice(0, 10), time: iso.slice(11, 16), duration_min: 45, status: 'scheduled', video_link: 'https://us02web.zoom.us/j/9000000001', video_provider: 'zoom', video_external_id: `90000000${id.slice(-2).replace(/\D/g, '1')}1`, counselor_id: F.owner, ...extra })
}
meeting(M(1), F.consented, 1)
meeting(M(2), F.noConsent, 2)
meeting(M(3), F.optedOut, 3)
meeting(M(4), F.consented, -2)
meeting(M(5), F.consented, 50)
meeting(M(6), F.consented, 1, { video_provider: 'manual', video_external_id: null })
meeting(M(7), F.theirStudent, 1, { firm_id: F.other })
meeting(M(8), F.consented, 4)
// A colleague's Zoom meeting, and one with no counselor: never the owner's to fetch.
const COLLEAGUES = 'dddddddd-0000-4000-8000-0000000000f1'
const NOBODYS = 'dddddddd-0000-4000-8000-0000000000f2'
meeting(COLLEAGUES, F.consented, 1, { counselor_id: F.colleague, video_external_id: '90000007771' })
meeting(NOBODYS, F.consented, 1, { counselor_id: null, video_external_id: '90000007781' })
db.table('meeting_transcripts').push({ id: 'dddddddd-0000-4000-8000-0000000000e8', firm_id: F.firm, student_id: F.consented, meeting_id: M(8), source: 'recorder', status: 'ready', created_by: F.colleague, created_at: new Date(NOW - 3 * 3_600_000).toISOString(), parts: null, error_code: null })
db.rpc('ready_transcript', (args) => {
  const row = db.table('meeting_transcripts').find((r) => r.id === args.p_transcript)
  if (!row) throw { code: 'P0002', message: 'That transcript is not there.' }
  for (const other of db.table('meeting_transcripts')) if (other.firm_id === row.firm_id && other.meeting_id === row.meeting_id && other.status === 'ready' && other.id !== row.id) other.status = 'replaced'
  Object.assign(row, { status: 'ready', body: args.p_body, segments: args.p_segments, language: args.p_language, audio_seconds: args.p_seconds, ready_at: new Date().toISOString() })
  return row.ready_at
})

let posts = 1
async function post(action: string, extra: Record<string, unknown> = {}, token = 'owner-token') {
  const response = await POST(new Request('http://localhost/api/zoom', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-forwarded-for': `10.9.0.${posts++}` }, body: JSON.stringify({ action, ...extra }) }))
  return { status: response.status, json: (await response.json()) as { ok?: boolean; code?: string; message?: string; data?: Record<string, unknown> } }
}
let gets = 1
async function connect(user: string, recordings: boolean, code?: string): Promise<string | null> {
  const caller = { ok: true as const, userId: user, firmId: F.firm, role: 'owner' as const, client: createClient(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false } }) }
  let url: string
  let cookie: string
  if (code) {
    const nonce = newNonce()
    url = `http://localhost/api/zoom?code=${code}&state=${encodeURIComponent(signState({ userId: user, firmId: F.firm, gmail: false, recordings }, nonce, process.env.ZOOM_TOKEN_KEY!))}`
    cookie = `${STATE_COOKIE}=${nonce}`
  } else {
    const started = startConnect(caller as never, new Request('http://localhost/api/zoom'), { recordings })
    url = started.url
    cookie = started.setCookie.split(';')[0]
  }
  const back = await GET(new Request(url, { headers: { cookie, 'x-forwarded-for': `10.9.1.${gets++}` } }))
  return new URL(back.headers.get('location') ?? 'http://x/', 'http://localhost').searchParams.get('zoom')
}
const transcripts = () => db.table('meeting_transcripts')
const zoomRows = (meetingId: string) => transcripts().filter((r) => r.meeting_id === meetingId && r.source === 'zoom_cloud')
const v2Calls = () => zoomCalls.filter((c) => c.path.startsWith('/v2/') || c.path.startsWith('/rec/'))

// ── The switches off ────────────────────────────────────────────────────────

process.env.RECORDING = 'on'
process.env.DRAFTS_SINCE = '2026-12-01'
{
  const before = zoomCalls.length
  const answers = await Promise.all([post('recordings_check'), post('recordings_off'), post('connect', { recordings: true })])
  check('ZOOM_RECORDINGS off: the recordings actions and connect-with-recordings are refused with one error', answers.every((a) => a.status === 404 && a.json.code === 'recordings_off'), answers.map((a) => a.json.code))
  check('…and Zoom is not asked anything', zoomCalls.length === before)
  const status = await post('status')
  check('…and the status says nothing of recordings', status.status === 200 && status.json.data?.recordingsAvailable === undefined && status.json.data?.recordings === undefined)
}
process.env.ZOOM_RECORDINGS = 'on'
delete process.env.RECORDING
{
  const answer = await post('recordings_check')
  check('RECORDING off: refused the same way, even with ZOOM_RECORDINGS on', answer.status === 404 && answer.json.code === 'recordings_off')
  let refused = false
  try {
    await checkRecordings(serviceClient(), { userId: F.owner, firmId: F.firm })
  } catch (error) {
    refused = error instanceof ZoomError && error.code === 'recordings_off'
  }
  check('…and the server function refuses too (the dispatcher path)', refused && (await checkFirmRecordings(serviceClient(), F.firm)) === 0)
}
process.env.RECORDING = 'on'
delete process.env.ZOOM_LINKS
check('ZOOM_LINKS off: refused as Zoom off', (await post('recordings_check')).json.code === 'zoom_off')
process.env.ZOOM_LINKS = 'on'

// ── The scope: asked for only when turned on ────────────────────────────────

{
  process.env.ZOOM_FAKE = ''
  process.env.ZOOM_CLIENT_ID = 'zoom-client-id'
  process.env.ZOOM_CLIENT_SECRET = 'zoom-client-secret-value'
  const caller = { ok: true as const, userId: F.owner, firmId: F.firm, role: 'owner' as const, client: serviceClient() }
  const plain = new URL(startConnect(caller as never, new Request('https://app.example/api/zoom')).url).searchParams.get('scope')
  const withRec = new URL(startConnect(caller as never, new Request('https://app.example/api/zoom'), { recordings: true }).url).searchParams.get('scope')
  check('a plain connect asks only for the three meeting scopes', plain === ZOOM_SCOPES.join(' '))
  check('"Fetch my Zoom cloud recordings" asks for the one user-level recordings scope as well', withRec === [...ZOOM_SCOPES, 'cloud_recording:read:list_recording_files'].join(' ') && !withRec.includes('admin') && !withRec.includes('master'))
  process.env.ZOOM_FAKE = '1'
  delete process.env.ZOOM_CLIENT_ID
  delete process.env.ZOOM_CLIENT_SECRET
}

resetFakeZoom()
forgetAccessTokens()
check('connecting without recordings', (await connect(F.owner, false)) === 'connected')
{
  const status = await post('status')
  check('…the status says recordings are available and off', status.json.data?.recordingsAvailable === true && status.json.data?.recordings === 'off')
  const before = v2Calls().length
  const answer = await post('recordings_check')
  check('…and a check does nothing: off, no meetings, Zoom not asked', answer.status === 200 && answer.json.data?.recordings === 'off' && (answer.json.data?.meetings as unknown[]).length === 0 && v2Calls().length === before)
}
check('asking for recordings when Zoom does not grant them: connected, and told so', (await connect(F.owner, true, 'fake-code')) === 'no_recordings')
check('…and the stored scopes stay the three', JSON.stringify(db.table('zoom_connections').find((r) => r.user_id === F.owner)?.scopes) === JSON.stringify([...ZOOM_SCOPES]))
check('turning it on: Zoom grants the scope, and it is stored', (await connect(F.owner, true)) === 'connected' && (db.table('zoom_connections').find((r) => r.user_id === F.owner)?.scopes as string[]).includes(ZOOM_RECORDING_SCOPE))
check('…the status says on', (await post('status')).json.data?.recordings === 'on')

// ── The first check ─────────────────────────────────────────────────────────

limiter.forget()
forgetAccessTokens()
const first = await post('recordings_check')
const firstData = first.json.data as { recordings: string; meetings: { meetingId: string; state: string; transcriptId?: string }[]; fetched: string[] }
const stateOf = (data: typeof firstData, id: string) => data.meetings.find((m) => m.meetingId === id)?.state
check('a check answers on', first.status === 200 && firstData.recordings === 'on', first.json)
check('the latest meeting with consent: fetched, one transcript handed on', stateOf(firstData, M(1)) === 'fetched' && firstData.fetched.length === 1)
check('no consent: "available, not fetched" and a consent row, nothing downloaded', stateOf(firstData, M(2)) === 'consent' && zoomRows(M(2)).length === 1 && zoomRows(M(2))[0].status === 'failed' && zoomRows(M(2))[0].error_code === 'consent' && zoomRows(M(2))[0].parts == null)
check('opted out: said so, nothing downloaded', stateOf(firstData, M(3)) === 'opt_out' && zoomRows(M(3))[0]?.error_code === 'consent')
check('a meeting not ended yet is not looked at', stateOf(firstData, M(4)) === undefined && !v2Calls().some((c) => c.path.includes('9000000041')))
check('past 48 hours: "gave up", Zoom not asked', stateOf(firstData, M(5)) === 'gave_up')
check('a meeting with no Zoom link of ours, another firm’s, or one with a transcript already: not listed', stateOf(firstData, M(6)) === undefined && stateOf(firstData, M(7)) === undefined && stateOf(firstData, M(8)) === undefined)
check('a colleague’s Zoom meeting is not looked at with the owner’s connection', stateOf(firstData, COLLEAGUES) === undefined && !v2Calls().some((c) => c.path.includes('90000007771')) && zoomRows(COLLEAGUES).length === 0)
check('…nor a meeting with no counselor', stateOf(firstData, NOBODYS) === undefined && !v2Calls().some((c) => c.path.includes('90000007781')) && zoomRows(NOBODYS).length === 0)
const downloads = fakeZoomRecordingCalls().filter((c) => c.path.startsWith('/rec/download/'))
check('one download, the audio-only file, never the video', downloads.length === 1 && downloads[0].path.includes('/audio-') && !fakeZoomRecordingCalls().some((c) => c.path.includes('/video-')))
check('only GET was sent to Zoom’s API and files: nothing in Zoom changed or deleted', v2Calls().length > 0 && v2Calls().every((c) => c.method === 'GET'))
check('no token in any Zoom address', zoomCalls.every((c) => !c.tokenInUrl))
const fetched = zoomRows(M(1))[0]
const audioKeys = () => [...db.objects.keys()].filter((k) => k.startsWith(`recordings/${F.firm}/${M(1)}/`))
check('the fetched row: zoom_cloud, transcribing, one part with Zoom’s length, by the counselor', fetched?.status === 'transcribing' && JSON.stringify(fetched.parts) === JSON.stringify([{ seconds: 2695, chunks: 1, done: false }]) && fetched.audio_seconds === 2695 && fetched.created_by === F.owner)
check('the audio waits in the private bucket under firm/meeting/transcript/chunk-000-000', audioKeys().length === 1 && audioKeys()[0].endsWith(`${fetched.id}/chunk-000-000`))

// ── Ten minutes ─────────────────────────────────────────────────────────────

{
  const before = fakeZoomRecordingCalls().length
  const again = await post('recordings_check')
  const data = again.json.data as typeof firstData
  check('a second check at once asks Zoom nothing more: each meeting at most every 10 minutes', fakeZoomRecordingCalls().length === before && stateOf(data, M(1)) === 'fetched' && stateOf(data, M(2)) === 'consent')
}

// ── Transcribed, and the audio gone ─────────────────────────────────────────

{
  const result = await transcribeNextPart(serviceClient(), F.firm, String(fetched.id))
  check('the invented Groq transcribes it: ready', result.status === 'ready' && fetched.status === 'ready' && typeof fetched.body === 'string' && fetched.body.length > 0, result)
  check('…and its automatic drafting is queued (part 2)', fetched.draft_status === 'queued')
  check('…and the audio is deleted from the bucket', audioKeys().length === 0)
  check('…the length kept is Zoom’s, not capped at 10 minutes', fetched.audio_seconds === 2695)
}

// ── Consent recorded later ──────────────────────────────────────────────────

{
  const student = db.table('students').find((s) => s.id === F.noConsent)!
  Object.assign(student, { recording_consent_at: '2026-12-01T12:00:00.000Z', recording_consent_method: 'verbal' })
  limiter.forget()
  const answer = await post('recordings_check')
  const data = answer.json.data as typeof firstData
  const rows = zoomRows(M(2))
  check('once consent is on record, the recording is fetched and the note gives way', stateOf(data, M(2)) === 'fetched' && rows.some((r) => r.status === 'transcribing') && rows.some((r) => r.status === 'cancelled' && r.error_code === 'consent'))
}

// ── A microphone-only transcript gives way to Zoom's ───────────────────────

{
  const T = (n: number) => `dddddddd-0000-4000-8000-0000000000a${n}`
  const MIC = 'dddddddd-0000-4000-8000-0000000000d1'
  const TAB = 'dddddddd-0000-4000-8000-0000000000d2'
  const UPLOADED = 'dddddddd-0000-4000-8000-0000000000d3'
  const STILL = 'dddddddd-0000-4000-8000-0000000000d4'
  meeting(MIC, F.consented, 1.5, { video_external_id: '90000006661' })
  meeting(TAB, F.consented, 1.5, { video_external_id: '90000006671' })
  meeting(UPLOADED, F.consented, 1.5, { video_external_id: '90000006681' })
  meeting(STILL, F.consented, 1.5, { video_external_id: '90000006691' })
  const at = new Date(NOW - 3_600_000).toISOString()
  const done = { firm_id: F.firm, student_id: F.consented, created_by: F.owner, created_at: at, parts: null, error_code: null, body: 'Counselor side.', ready_at: at }
  db.table('meeting_transcripts').push(
    { ...done, id: T(1), meeting_id: MIC, source: 'recorder', capture: 'mic', status: 'ready' },
    { ...done, id: T(2), meeting_id: TAB, source: 'recorder', capture: 'mic_and_tab', status: 'ready' },
    { ...done, id: T(3), meeting_id: UPLOADED, source: 'upload_audio', capture: null, status: 'ready' },
    { ...done, id: T(4), meeting_id: STILL, source: 'recorder', capture: 'mic', status: 'transcribing', ready_at: null, body: null },
  )
  check('micOnlyReady: only a ready recording of the microphone alone', micOnlyReady({ source: 'recorder', capture: 'mic', status: 'ready' }) && !micOnlyReady({ source: 'recorder', capture: 'mic_and_tab', status: 'ready' }) && !micOnlyReady({ source: 'upload_audio', capture: null, status: 'ready' }) && !micOnlyReady({ source: 'recorder', capture: 'mic', status: 'transcribing' }))
  limiter.forget()
  const data = (await post('recordings_check')).json.data as typeof firstData
  const zoomOf = (id: string) => zoomRows(id)[0]
  check('a ready microphone-only transcript: Zoom’s recording is fetched all the same', stateOf(data, MIC) === 'fetched' && zoomOf(MIC)?.status === 'transcribing', data)
  check('…but not over one with the call’s audio', stateOf(data, TAB) === undefined && zoomRows(TAB).length === 0 && !v2Calls().some((c) => c.path.includes('90000006671')))
  check('…nor over an upload', stateOf(data, UPLOADED) === undefined && zoomRows(UPLOADED).length === 0 && !v2Calls().some((c) => c.path.includes('90000006681')))
  check('…nor while a microphone recording is still being transcribed', stateOf(data, STILL) === undefined && zoomRows(STILL).length === 0)
  const result = await transcribeNextPart(serviceClient(), F.firm, String(zoomOf(MIC).id))
  const mic = db.table('meeting_transcripts').find((r) => r.id === T(1))
  check('once Zoom’s transcript is ready, it replaces the microphone-only one', result.status === 'ready' && zoomOf(MIC).status === 'ready' && mic?.status === 'replaced', { result, mic: mic?.status })
  limiter.forget()
  const again = (await post('recordings_check')).json.data as typeof firstData
  check('…and a Zoom transcript is not fetched twice', stateOf(again, MIC) === 'fetched' && zoomRows(MIC).length === 1)
}

// ── None yet, too large, no scope, expired ──────────────────────────────────

meeting(M(9), F.consented, 0.5)
{
  process.env.ZOOM_FAKE_STATE = 'recording_none'
  limiter.forget()
  const data = (await post('recordings_check')).json.data as typeof firstData
  check('none yet: looking, and no row', stateOf(data, M(9)) === 'looking' && zoomRows(M(9)).length === 0)

  process.env.ZOOM_FAKE_STATE = 'recording_large'
  limiter.forget()
  const before = fakeZoomRecordingCalls().filter((c) => c.path.startsWith('/rec/')).length
  const large = (await post('recordings_check')).json.data as typeof firstData
  check('too large: a too_large row, nothing downloaded', stateOf(large, M(9)) === 'too_large' && zoomRows(M(9))[0]?.error_code === 'too_large' && zoomRows(M(9))[0]?.parts == null && fakeZoomRecordingCalls().filter((c) => c.path.startsWith('/rec/')).length === before)
  limiter.forget()
  const kept = (await post('recordings_check')).json.data as typeof firstData
  check('…and it stays too large without asking again', stateOf(kept, M(9)) === 'too_large' && zoomRows(M(9)).length === 1)
}
meeting(M(0), F.consented, 0.2)
{
  process.env.ZOOM_FAKE_STATE = 'recording_scope'
  limiter.forget()
  const data = (await post('recordings_check')).json.data as typeof firstData
  check('a grant without the scope: "reconnect", no row, and the meeting link connection is not marked', data.recordings === 'reconnect' && stateOf(data, M(0)) === 'looking' && zoomRows(M(0)).length === 0 && db.table('zoom_connections').find((r) => r.user_id === F.owner)?.last_error == null)

  process.env.ZOOM_FAKE_STATE = 'expired'
  forgetAccessTokens()
  limiter.forget()
  const expired = (await post('recordings_check')).json.data as typeof firstData
  check('an expired token: "reconnect", nothing fetched', expired.recordings === 'reconnect' && expired.fetched.length === 0 && zoomRows(M(0)).length === 0)
  const status = await post('status')
  check('…and Settings says reconnect', status.json.data?.reconnect === true && status.json.data?.recordings === 'reconnect')
  delete process.env.ZOOM_FAKE_STATE
}

// ── Off again, and the dispatcher's run ─────────────────────────────────────

{
  db.table('zoom_connections').splice(0)
  resetFakeZoom()
  forgetAccessTokens()
  check('reconnected with recordings', (await connect(F.owner, true)) === 'connected')
  limiter.forget()
  const fetchedByDispatch = await checkFirmRecordings(serviceClient(), F.firm)
  check('the dispatcher’s run fetches for a counselor who turned it on', fetchedByDispatch === 1 && zoomRows(M(0)).some((r) => r.status === 'transcribing'))
  limiter.forget()
  const summary = await dispatchFirm(F.firm)
  check('dispatchFirm runs it after the sends without failing', typeof summary.processed === 'number')

  const off = await post('recordings_off')
  check('turning it off drops the scope; the meeting scopes stay', off.status === 200 && off.json.data?.recordings === 'off' && JSON.stringify(db.table('zoom_connections')[0]?.scopes) === JSON.stringify([...ZOOM_SCOPES]))
  const before = v2Calls().length
  limiter.forget()
  const after = await post('recordings_check')
  check('…and nothing is looked for after that', after.json.data?.recordings === 'off' && v2Calls().length === before && (await checkFirmRecordings(serviceClient(), F.firm)) === 0)
  const colleague = await post('recordings_check', {}, 'colleague-token')
  check('a colleague without a Zoom connection gets off, and nothing', colleague.status === 200 && colleague.json.data?.recordings === 'off')
}

// ── Strict input ────────────────────────────────────────────────────────────

{
  const extra = await post('recordings_check', { meetingId: M(1) })
  const wrong = await post('connect', { recordings: 'yes' })
  check('unknown fields and wrong types are refused', extra.status === 400 && wrong.status === 400)
}

// ── Nothing private in any log line ─────────────────────────────────────────

const all = lines.join('\n')
check('no download address, token, Zoom id or name in any log line', !/fakedownloadsecret|rec\/download|fake-zoom-access|fake-zoom-refresh|9000000|Lena|Okafor|Rafe|Dunmore|Ivy|Selwyn/.test(all), all.slice(0, 400))
check('no Zoom recordings answer field in any answer to the browser (no URL, no file id)', !JSON.stringify(firstData).includes('zoom.us') && !JSON.stringify(firstData).includes('file-audio'))

console.log(`\n${count - failed}/${count} passed`)
if (failed) process.exit(1)
