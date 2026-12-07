// Offline checks for the Google connection and Drive import. No keys, no
// network: Google is the invented Drive in server/google/fakeDrive.ts, and
// Supabase is the in-memory stand-in in scripts/fakeSupabase.ts. Any request
// to a real address fails the run. Run with:
//
//   npm run test:google        (also part of npm run test:notes)
//
// What is NOT checked here: row level security (who may read which row). That
// is the database's job and needs the real project.

import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { MAX_FILE_BYTES, MIME } from '../shared/files.js'
import { DRIVE_SCOPE, GMAIL_SEND_SCOPE, REASON, SYNC_BUDGET_MS, driveKind, planSync, takeBatch, type ListedFile } from '../shared/google.js'
import { deleteStoredFiles, sorter } from '../server/documentSorting.js'
import { fakeMode, google } from '../server/google/config.js'
import { GoogleError, REVOKE_TIMEOUT_MS, STATE_COOKIE, accessTokenFor, pickerTokenFor, connectionStatus, disconnect, disconnectMember, finishConnect, forgetAccessTokens, startConnect } from '../server/google/connection.js'
import { browseDrive } from '../server/google/drive.js'
import { driveCheck, driveStateOf, savePdfCopy, updateCopy } from '../server/google/driveCheck.js'
import { importDriveFile, importRemovedAgain, isDuplicate, linkFolder, listFolders, syncClock, syncFolder, unlinkFolder } from '../server/google/driveFiles.js'
import { fakeGoogle } from '../server/google/fakeDrive.js'
import { decryptToken, encryptToken, newNonce, signState, verifyState } from '../server/google/secrets.js'
import type { Caller } from '../server/supabase.js'
import type { Database } from '../src/lib/database.types.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
function check(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const throwsWith = async (work: () => Promise<unknown>, code: string) => {
  try {
    await work()
    return false
  } catch (error) {
    return error instanceof GoogleError ? error.code === code : (error as { status?: number }).status !== undefined && code === 'file'
  }
}

// ── Setup: invented settings, no real address reachable ─────────────────────

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.GOOGLE_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
delete process.env.GOOGLE_FAKE
delete process.env.ANTHROPIC_API_KEY
const stateFile = join(mkdtempSync(join(tmpdir(), 'platinum-google-')), 'drive.json')
const setDrive = (state: object) => writeFileSync(stateFile, JSON.stringify(state))
setDrive({})
process.env.GOOGLE_FAKE_STATE = stateFile

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch

/** Every request made to "Google" in this run. */
const googleCalls: { method: string; url: URL }[] = []
google.fetch = (url, init) => {
  googleCalls.push({ method: (init?.method ?? 'GET').toUpperCase(), url: new URL(url) })
  return fakeGoogle(url, init)
}
const downloads = () => googleCalls.filter((c) => c.url.searchParams.get('alt') === 'media' || c.url.pathname.endsWith('/export')).length
const listings = () => googleCalls.filter((c) => c.url.pathname === '/drive/v3/files').length

const FIRM = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const OTHER_USER = '33333333-3333-4333-8333-333333333333'
const KEVIN = '44444444-4444-4444-8444-444444444444'
const EMILY = '55555555-5555-4555-8555-555555555555'
const FOLDERS = { transcripts: '66666666-6666-4666-8666-666666666661', tests: '66666666-6666-4666-8666-666666666662', aid: '66666666-6666-4666-8666-666666666663', other: '66666666-6666-4666-8666-666666666664' }
db.table('firms').push({ id: FIRM, sort_files_automatically: true })
db.table('firm_members').push({ firm_id: FIRM, user_id: USER, role: 'owner' }, { firm_id: FIRM, user_id: OTHER_USER, role: 'counselor' })
db.table('students').push({ id: KEVIN, firm_id: FIRM, first_name: 'Kevin', last_name: 'Zhang', archived: false }, { id: EMILY, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', archived: false })
db.table('document_types').push(
  { id: FOLDERS.transcripts, firm_id: FIRM, name: 'Transcripts and grades', description: '', sensitivity: 'standard', position: 1, archived_at: null },
  { id: FOLDERS.tests, firm_id: FIRM, name: 'Test scores', description: '', sensitivity: 'standard', position: 2, archived_at: null },
  { id: FOLDERS.aid, firm_id: FIRM, name: 'Financial aid', description: '', sensitivity: 'restricted', position: 3, archived_at: null },
  { id: FOLDERS.other, firm_id: FIRM, name: 'Other', description: '', sensitivity: 'standard', position: 4, archived_at: null },
)

type SignedIn = Extract<Caller, { ok: true }>
const callerFor = (userId: string, role: 'owner' | 'counselor'): SignedIn => ({ ok: true, userId, firmId: FIRM, role, client: createClient<Database>(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false, autoRefreshToken: false } }) })
const owner = callerFor(USER, 'owner')
const ME = { userId: USER, firmId: FIRM }
const THEM = { userId: OTHER_USER, firmId: FIRM }
const colleague = callerFor(OTHER_USER, 'counselor')

/** The sorter, without a model: the folder comes from the Drive subfolder hint or the file name. */
const hints: (string | undefined)[] = []
sorter.classify = async (input) => {
  hints.push(input.driveFolder)
  const text = `${input.driveFolder ?? ''} ${input.filename}`.toLowerCase()
  const typeId = /financ/.test(text) ? FOLDERS.aid : /testing|sat |ap /.test(text) ? FOLDERS.tests : /transcript|report/.test(text) ? FOLDERS.transcripts : FOLDERS.other
  return { output: { typeId, title: input.filename.replace(/\.[a-z]+$/i, ''), schoolYear: null, studentName: null, reason: 'Stub.', alternatives: [], sure: typeId !== FOLDERS.other }, model: 'stub' }
}

// ── 1. Token encryption ─────────────────────────────────────────────────────

const KEY = process.env.GOOGLE_TOKEN_KEY
{
  const secret = '1//refresh-token-值'
  const stored = encryptToken(secret, USER, KEY)
  check('a refresh token survives the round trip', decryptToken(stored, USER, KEY) === secret)
  check('…and the stored value does not contain it', !stored.includes('refresh-token') && stored.startsWith('v1.'))
  check('…and two encryptions of the same token differ', encryptToken(secret, USER, KEY) !== stored)
  const refuses = (work: () => unknown) => {
    try {
      work()
      return false
    } catch {
      return true
    }
  }
  check('a value copied to another user does not decrypt', refuses(() => decryptToken(stored, OTHER_USER, KEY)))
  check('another key does not decrypt it', refuses(() => decryptToken(stored, USER, Buffer.alloc(32, 8).toString('base64'))))
  const parts = stored.split('.')
  const flipped = Buffer.from(parts[3], 'base64url')
  flipped[0] ^= 1
  check('a changed ciphertext is refused', refuses(() => decryptToken([parts[0], parts[1], parts[2], flipped.toString('base64url')].join('.'), USER, KEY)))
  check('a key given as hex or as plain words also works', decryptToken(encryptToken(secret, USER, 'ab'.repeat(32)), USER, 'ab'.repeat(32)) === secret && decryptToken(encryptToken(secret, USER, 'a long enough passphrase, 32 or more characters'), USER, 'a long enough passphrase, 32 or more characters') === secret)
  check('an empty key is refused', refuses(() => encryptToken(secret, USER, '')))
  check('a short word is refused as a key', refuses(() => encryptToken(secret, USER, 'hunter2')))
  const short = stored.split('.')
  short[2] = Buffer.from(short[2], 'base64url').subarray(0, 8).toString('base64url')
  check('a shortened authentication tag is refused', refuses(() => decryptToken(short.join('.'), USER, KEY)))
}

// ── 2. The state check ──────────────────────────────────────────────────────

{
  const nonce = newNonce()
  const now = Date.now()
  const state = signState({ userId: USER, firmId: FIRM, gmail: false }, nonce, KEY, now)
  const claims = verifyState(state, nonce, KEY, now + 1000)
  check('a state we signed is accepted, with who started it', claims?.userId === USER && claims.firmId === FIRM && claims.gmail === false)
  check('…not after ten minutes', verifyState(state, nonce, KEY, now + 601_000) === undefined)
  check('…not in another browser (the cookie must match)', verifyState(state, newNonce(), KEY, now) === undefined && verifyState(state, undefined, KEY, now) === undefined)
  check('…not signed with another key', verifyState(state, nonce, 'another key, also long enough to be accepted', now) === undefined)
  const [payload, signature] = state.split('.')
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), u: OTHER_USER })).toString('base64url')
  check('…not with the user changed', verifyState(`${forged}.${signature}`, nonce, KEY, now) === undefined)
  check('nonsense is refused', verifyState('abc', nonce, KEY) === undefined && verifyState('', nonce, KEY) === undefined && verifyState('a.b.c', nonce, KEY) === undefined)
  const otherFirm = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), f: 'another-firm' })).toString('base64url')
  check('…not with the firm changed', verifyState(`${otherFirm}.${signature}`, nonce, KEY, now) === undefined)
  const later = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), e: Math.floor(now / 1000) + 86_400 })).toString('base64url')
  check('…not with its expiry pushed back', verifyState(`${later}.${signature}`, nonce, KEY, now + 601_000) === undefined)
  // The callback clears the one-time cookie however it ends; with it gone the same state is refused.
  check('…not a second time, once the cookie is cleared', verifyState(state, '', KEY, now) === undefined)
  const callback = readFileSync(new URL('../api/google.ts', import.meta.url), 'utf8')
  check('the callback clears the cookie on every way out', (callback.match(/return back\(/g) ?? []).length >= 3 && (callback.match(/return back\([^)]*clear\)/g) ?? []).length === (callback.match(/return back\(/g) ?? []).length)
}

// ── 3. The invented Drive is for the dev server only ────────────────────────

{
  const refused = (set: () => void) => {
    const before = { ...process.env }
    process.env.GOOGLE_FAKE = '1'
    set()
    try {
      fakeMode()
      return false
    } catch {
      return true
    } finally {
      for (const key of ['GOOGLE_FAKE', 'VERCEL', 'NODE_ENV', 'PLATINUM_DEV_SERVER']) if (before[key] === undefined) delete process.env[key]
      else process.env[key] = before[key]
    }
  }
  check('GOOGLE_FAKE=1 is refused outside the dev server', refused(() => delete process.env.PLATINUM_DEV_SERVER))
  check('…on Vercel', refused(() => Object.assign(process.env, { PLATINUM_DEV_SERVER: '1', VERCEL: '1' })))
  check('…and in production', refused(() => Object.assign(process.env, { PLATINUM_DEV_SERVER: '1', NODE_ENV: 'production' })))
  check('without it, Google is real', fakeMode() === false)
}

// ── 4. Which files can be stored ────────────────────────────────────────────

check('a Google Doc, Sheet or Slides file is saved as a PDF', ['document', 'spreadsheet', 'presentation'].every((t) => driveKind({ name: 'x', mimeType: `application/vnd.google-apps.${t}` }).kind === 'export'))
check('a Google Form, Site or Map is left out quietly', ['form', 'site', 'map', 'jam'].every((t) => driveKind({ name: 'x', mimeType: `application/vnd.google-apps.${t}` }).kind === 'ignore'))
check('a PDF, photo, Word or Excel file is downloaded', ['a.pdf', 'a.JPG', 'a.png', 'a.heic', 'a.docx', 'a.xlsx'].every((name) => driveKind({ name, mimeType: 'application/octet-stream' }).kind === 'download'))
check('anything else is not stored', driveKind({ name: 'a.mp4', mimeType: 'video/mp4' }).kind === 'unsupported' && driveKind({ name: 'notes.txt', mimeType: 'text/plain' }).kind === 'unsupported')

// ── 5. The sync decision ────────────────────────────────────────────────────

{
  const file = (id: string, more: Partial<ListedFile> = {}): ListedFile => ({ id, name: `${id}.pdf`, mimeType: MIME.pdf, modifiedTime: '2026-11-10T09:00:00.000Z', size: 1000, hint: '', ...more })
  const plan = planSync({
    listed: [
      file('new'),
      file('same'),
      file('changed', { modifiedTime: '2026-11-12T09:00:00.000Z' }),
      file('deleted-here'),
      file('half-made'),
      file('video', { name: 'clip.mp4', mimeType: 'video/mp4' }),
      file('huge', { size: MAX_FILE_BYTES + 1 }),
      file('form', { mimeType: 'application/vnd.google-apps.form' }),
      file('settled'),
      file('new'),
    ],
    known: [
      { driveFileId: 'same', documentId: 'd-same', driveModifiedAt: '2026-11-10T09:00:00+00:00', fileStatus: 'filed' },
      { driveFileId: 'changed', documentId: 'd-changed', driveModifiedAt: '2026-11-10T09:00:00+00:00', fileStatus: 'filed' },
      { driveFileId: 'gone', documentId: 'd-gone', driveModifiedAt: '2026-11-10T09:00:00+00:00', fileStatus: 'filed' },
      { driveFileId: 'half-made', documentId: 'd-half', driveModifiedAt: null, fileStatus: 'uploading' },
      { driveFileId: 'elsewhere', documentId: 'd-elsewhere', driveModifiedAt: null, fileStatus: 'filed' },
    ],
    state: { known: ['same', 'changed', 'gone'], removedHere: ['deleted-here'], settled: { settled: { at: '2026-11-10T09:00:00.000Z', reason: REASON.duplicate } } },
    maxBytes: MAX_FILE_BYTES,
  })
  const queued = (id: string) => plan.queue.find((q) => q.id === id)
  check('a new file is imported, once even when it is listed twice', plan.queue.filter((q) => q.id === 'new').length === 1 && queued('new')?.change === 'new')
  check('a file that has not changed is left alone', !queued('same'))
  check('a file changed in Drive replaces its stored copy', queued('changed')?.change === 'changed' && queued('changed')?.documentId === 'd-changed')
  check('a file removed from Drive keeps its copy and is marked', plan.missing.length === 1 && plan.missing[0] === 'gone')
  check('…but a Drive file that never came from this folder is not marked', !plan.missing.includes('elsewhere'))
  check('a file deleted here is not imported again', !queued('deleted-here'))
  check('a half-made row is removed and the file imported again', plan.unfinished.includes('d-half') && queued('half-made')?.change === 'new')
  check('a file that cannot be stored is listed with the reason', plan.skipped.some((s) => s.name === 'clip.mp4' && s.reason === REASON.unsupported) && plan.skipped.some((s) => s.name === 'huge.pdf' && s.reason === REASON.tooLarge))
  check('a Google Form is left out without a word', !queued('form') && !plan.skipped.some((s) => s.name.startsWith('form')))
  check('a file left out last time is not read again until it changes, and stays on the list', !queued('settled') && plan.skipped.some((s) => s.name === 'settled.pdf' && s.reason === REASON.duplicate))
  const again = planSync({ listed: [file('settled', { modifiedTime: '2026-11-15T09:00:00.000Z' })], known: [], state: { settled: { settled: { at: '2026-11-10T09:00:00.000Z', reason: REASON.duplicate } } }, maxBytes: MAX_FILE_BYTES })
  check('…and is once it does', again.queue.length === 1)
  const limits = planSync({ listed: [], known: [], state: {}, truncated: true, tooDeep: ['Deep folder'], maxBytes: MAX_FILE_BYTES })
  check('the 500-file and 5-level limits are told to the counselor', limits.skipped.some((s) => s.reason === REASON.tooMany) && limits.skipped.some((s) => s.name === 'Deep folder' && s.reason === REASON.tooDeep))
}

// ── 6. The duplicate rule and batching ──────────────────────────────────────

{
  const held = [{ content_hash: 'aa', drive_file_id: 'one', file_status: 'filed' }, { content_hash: 'bb', drive_file_id: null, file_status: 'uploading' }]
  check('the same contents under another Drive id are a duplicate', isDuplicate('aa', held, 'two'))
  check('…the same Drive file is not a duplicate of itself', !isDuplicate('aa', held, 'one'))
  check('…and a file still uploading does not count', !isDuplicate('bb', held, 'two'))

  let clock = 0
  const goOn = takeBatch([1, 2, 3, 4, 5], 0, () => clock, SYNC_BUDGET_MS)
  const taken: number[] = []
  for (let n = 0; goOn(n); n++) {
    taken.push(n)
    clock += 15_000
  }
  check('a batch stops taking files after about 40 seconds', taken.length === 3, `${taken.length} files at 15 s each`)
  clock = 999_999
  check('…but always takes at least one', takeBatch([1], 0, () => clock, SYNC_BUDGET_MS)(0) === true)
  check('…and never more than there are, or than the cap', takeBatch([1, 2], 0, () => 0, SYNC_BUDGET_MS)(2) === false && takeBatch([1, 2, 3], 0, () => 0, SYNC_BUDGET_MS, 2)(2) === false)
}

// ── 7. Connect, status, disconnect ──────────────────────────────────────────

const request = (path: string, cookie?: string) => new Request(`http://localhost:5173${path}`, { headers: cookie ? { cookie } : {} })
const cookieOf = (setCookie: string) => setCookie.split(';')[0]
{
  check('before connecting, status says so', (await connectionStatus(owner)).connected === false)

  const started = startConnect(owner, request('/api/google'), {})
  const url = new URL(started.url)
  const p = url.searchParams
  check('the consent address is Google’s, for the authorization code flow', url.origin + url.pathname === 'https://accounts.google.com/o/oauth2/v2/auth' && p.get('response_type') === 'code')
  check('…with offline access and prompt=consent', p.get('access_type') === 'offline' && p.get('prompt') === 'consent')
  check('…asking for drive.file and nothing else', p.get('scope') === DRIVE_SCOPE)
  check('…sending the person back to /api/google on this address', p.get('redirect_uri') === 'http://localhost:5173/api/google')
  check('…with our client id and never the secret', p.get('client_id') === process.env.GOOGLE_CLIENT_ID && !started.url.includes('test-client-secret'))
  check('…and a state tied to this browser by an HttpOnly cookie', Boolean(p.get('state')) && /HttpOnly/.test(started.setCookie) && /SameSite=Lax/.test(started.setCookie) && started.setCookie.startsWith(`${STATE_COOKIE}=`))
  const withGmail = new URL(startConnect(owner, request('/api/google'), { gmail: true }).url).searchParams
  check('turning on Gmail asks for gmail.send on top, and does not keep an older grant', withGmail.get('scope') === `${DRIVE_SCOPE} ${GMAIL_SEND_SCOPE}` && withGmail.get('include_granted_scopes') === 'false')

  const state = p.get('state')!
  const before = googleCalls.length
  check('a callback with a bad state is refused', (await finishConnect(request(`/api/google?code=fake-code&state=${state}x`, cookieOf(started.setCookie)))).outcome === 'failed')
  check('…and one without the cookie', (await finishConnect(request(`/api/google?code=fake-code&state=${state}`))).outcome === 'failed')
  check('…before Google is asked anything', googleCalls.length === before)
  check('a bad code is refused', (await finishConnect(request(`/api/google?code=wrong&state=${state}`, cookieOf(started.setCookie)))).outcome === 'failed' && db.table('google_connections').length === 0)
  check('pressing Cancel at Google changes nothing', (await finishConnect(request(`/api/google?error=access_denied&state=${state}`, cookieOf(started.setCookie)))).outcome === 'declined' && db.table('google_connections').length === 0)

  const done = await finishConnect(request(`/api/google?code=fake-code&state=${state}`, cookieOf(started.setCookie)))
  const row = db.table('google_connections')[0]
  check('a good callback connects', done.outcome === 'connected' && row?.user_id === USER && row.firm_id === FIRM)
  check('…and clears the cookie', /Max-Age=0/.test(done.clearCookie))
  check('…storing the refresh token encrypted', typeof row.refresh_token_encrypted === 'string' && !String(row.refresh_token_encrypted).includes('fake-refresh-token') && decryptToken(String(row.refresh_token_encrypted), USER, KEY) === 'fake-refresh-token')
  const status = await connectionStatus(owner)
  check('status gives the address and what is allowed', status.connected && status.address === 'sample.counselor@example.com' && status.drive && !status.gmail)
  check('…and never a token', !JSON.stringify(status).includes('token'))
  check('a colleague has no connection of their own', (await connectionStatus(colleague)).connected === false)
  check('…and cannot read Drive through someone else’s', await throwsWith(() => browseDrive(THEM, { parent: 'kevin' }), 'not_connected'))
}

// ── 8. Browse and search ────────────────────────────────────────────────────

{
  check(
    'searching the whole Drive is refused',
    (await throwsWith(() => browseDrive(ME, { parent: 'root' }), 'refused')) &&
      (await throwsWith(() => browseDrive(ME, { parent: 'shared' }), 'refused')) &&
      (await throwsWith(() => browseDrive(ME, { parent: 'drives' }), 'refused')) &&
      (await throwsWith(() => browseDrive(ME, { parent: 'root', query: 'transcript' }), 'refused')),
  )
  const kevin = await browseDrive(ME, { parent: 'kevin' })
  check('a long folder comes in pages', Boolean(kevin.nextPageToken))
  const rest = await browseDrive(ME, { parent: 'kevin', pageToken: kevin.nextPageToken })
  const all = [...kevin.entries, ...rest.entries]
  check('a file too large or of a kind that cannot be stored says so', Boolean(all.find((e) => e.name.endsWith('.mp4'))?.blocked) && all.find((e) => e.name.startsWith('Full application'))?.blocked === REASON.tooLarge && Boolean(all.find((e) => e.name === 'Senior year survey')?.blocked))
  check('a shortcut shows as the file it points to', all.find((e) => e.name.includes('shortcut'))?.id === 'shared-rec')
  check('a picked folder can still be listed, without searching every drive', all.some((e) => e.kind === 'folder' || e.kind === 'file') && googleCalls.every((c) => c.url.searchParams.get('corpora') !== 'allDrives'))
}

// ── 9. Importing picked files ───────────────────────────────────────────────

{
  const pdf = await importDriveFile(owner, { fileId: 'emily-transcript', studentId: EMILY })
  check('a picked PDF enters the upload pipeline for the student', !pdf.already && pdf.document.student_id === EMILY && pdf.document.file_status === 'sorting' && pdf.document.uploaded_by_kind === 'counselor')
  check('…marked as from Google Drive, with a link that opens it there', pdf.document.source === 'google_drive' && pdf.document.drive_file_id === 'emily-transcript' && /^https:\/\/drive\.google\.com\//.test(pdf.document.drive_url ?? ''))
  check('…with its hash recorded and the bytes in storage', /^[0-9a-f]{64}$/.test(pdf.document.content_hash ?? '') && db.objects.has(`documents/${pdf.document.storage_path}`))
  const again = await importDriveFile(owner, { fileId: 'emily-transcript', studentId: EMILY })
  check('the same Drive file again is not stored twice', again.already && again.document.id === pdf.document.id && db.table('documents').length === 1)

  const before = downloads()
  const stored = db.objects.size
  const doc = await importDriveFile(owner, { fileId: 'emily-resume', studentId: EMILY })
  check('a Google Doc stays in Drive: a live row, nothing downloaded or stored', !doc.already && !doc.document.storage_path && doc.document.mime_type === 'application/vnd.google-apps.document' && downloads() === before && db.objects.size === stored, JSON.stringify({ path: doc.document.storage_path, mime: doc.document.mime_type }))
  check('…it waits to be filed like an upload, with a link that opens it in Drive', doc.document.file_status === 'sorting' && doc.document.source === 'google_drive' && doc.document.drive_file_id === 'emily-resume' && doc.document.uploaded_by_user === USER)
  const docAgain = await importDriveFile(owner, { fileId: 'emily-resume', studentId: EMILY })
  check('…and picked again, the answer is where it is', docAgain.already && docAgain.document.id === doc.document.id && docAgain.where?.kind === 'google')
  const loose = await importDriveFile(owner, { fileId: 'team-deadlines' })
  check('with no student, the file waits for one', loose.document.student_id === null && loose.document.file_status === 'sorting')
  const viaShortcut = await importDriveFile(owner, { fileId: 'kevin-shortcut' })
  check('a shortcut is followed to its target', viaShortcut.document.drive_file_id === 'shared-rec')
  check('a Google Form is refused', await throwsWith(() => importDriveFile(owner, { fileId: 'kevin-survey', studentId: EMILY }), 'refused'))
  check('a file over 25 MB is refused', await throwsWith(() => importDriveFile(owner, { fileId: 'kevin-scan', studentId: EMILY }), 'refused'))
  check('a folder is refused', await throwsWith(() => importDriveFile(owner, { fileId: 'kevin', studentId: EMILY }), 'refused'))
  check('a file that is not there is refused', await throwsWith(() => importDriveFile(owner, { fileId: 'no-such-file', studentId: EMILY }), 'refused'))
}

// ── 9b. The reported bug: an essay's Google Doc picked from Drive ───────────
// An essay is a documents row with kind 'essay', file_status null and the doc's
// id in drive_file_id. The old lookup (`.neq('file_status', 'uploading')`) did
// not find it (null <> 'uploading' is not true in SQL), downloaded the doc and
// hit the unique index: "This student already has that file from Google Drive",
// while the student's Documents tab showed nothing.
{
  // Two students of their own, so the linked-folder sync below (Kevin's) is not disturbed.
  const NOAH = '44444444-4444-4444-8444-444444444445'
  const MAYA = '55555555-5555-4555-8555-555555555556'
  db.table('students').push({ id: NOAH, firm_id: FIRM, first_name: 'Noah', last_name: 'Park', archived: false }, { id: MAYA, firm_id: FIRM, first_name: 'Maya', last_name: 'Ortiz', archived: false })
  const essayId = '77777777-7777-4777-8777-777777777771'
  db.table('documents').push({ id: essayId, firm_id: FIRM, student_id: NOAH, kind: 'essay', name: 'Personal statement', category: 'application', added_by: 'counselor', added_on: '2026-11-20', drive_file_id: 'office-checklist', drive_url: 'https://docs.google.com/document/d/office-checklist', file_status: null, storage_path: null, type_id: null, title: null, source: null, google_doc_owner: USER })
  const rows = () => db.table('documents').filter((d) => d.drive_file_id === 'office-checklist').length
  const before = downloads()
  const same = await importDriveFile(owner, { fileId: 'office-checklist', studentId: NOAH })
  check('essay doc picked for the same student: no second row', rows() === 1)
  check('…no download', downloads() === before)
  check('…already, and where says it is the essay', same.already && same.where?.kind === 'essay' && same.where.kind === 'essay' && same.where.essayId === essayId && same.where.studentId === NOAH && same.where.title === 'Personal statement', JSON.stringify(same.where))
  const loose = await importDriveFile(owner, { fileId: 'office-checklist' })
  check('picked with no student: already, naming the student, no unfiled copy', loose.already && loose.where?.kind === 'essay' && loose.where.studentName === 'Noah' && rows() === 1 && downloads() === before)
  let refusal = ''
  try {
    await importDriveFile(owner, { fileId: 'office-checklist', studentId: MAYA })
  } catch (error) {
    refusal = error instanceof Error ? error.message : ''
  }
  check('picked for another student: refused, an essay belongs to one student', refusal === 'This is Noah’s essay “Personal statement”. An essay belongs to one student.' && rows() === 1, refusal)
  check('another student may still get a copy of an ordinary Drive file', !(await importDriveFile(owner, { fileId: 'emily-transcript', studentId: NOAH })).already)
  check('the same file picked again for the same student (a second request) gets already, not a second row', (await importDriveFile(owner, { fileId: 'emily-transcript', studentId: NOAH })).already && db.table('documents').filter((d) => d.drive_file_id === 'emily-transcript' && d.student_id === NOAH).length === 1)
}

// ── 9c. How a Drive file stands (drive_check), Update the copy, Save a PDF copy ──
// Looked at when someone is there, through the signed-in member's own connection
// only. The fake Drive answers trashed (in the trash), 403 (forbidden) and 404 (removed).
{
  const ZOE = '44444444-4444-4444-8444-444444444446'
  db.table('students').push({ id: ZOE, firm_id: FIRM, first_name: 'Zoe', last_name: 'Lam', archived: false })
  // Filing, as the database function does it: the folder, the title, filed.
  db.rpc('file_document', (args) => {
    const row = db.table('documents').find((d) => d.id === args.document)
    if (row) Object.assign(row, { type_id: args.type, title: args.title, file_status: 'filed', ...(args.student ? { student_id: args.student } : {}) })
    return null
  })
  setDrive({})
  const copy = await importDriveFile(owner, { fileId: 'emily-transcript', studentId: ZOE })
  const live = await importDriveFile(owner, { fileId: 'emily-resume', studentId: ZOE })
  const rowOf = (id: string) => db.table('documents').find((d) => d.id === id)!
  Object.assign(rowOf(copy.document.id), { type_id: FOLDERS.transcripts, file_status: 'filed', drive_modified_at: '2020-01-01T00:00:00Z' })
  Object.assign(rowOf(live.document.id), { type_id: FOLDERS.other, file_status: 'filed' })
  const theirsId = '77777777-7777-4777-8777-777777777791'
  db.table('documents').push({ id: theirsId, firm_id: FIRM, student_id: ZOE, kind: 'other', name: 'A colleague’s copy', title: 'A colleague’s copy', category: 'other', added_by: 'counselor', added_on: '2026-11-20', drive_file_id: 'kevin-transcript', source: 'google_drive', storage_path: `${FIRM}/${ZOE}/${theirsId}/x.pdf`, file_status: 'filed', type_id: FOLDERS.transcripts, uploaded_by_user: OTHER_USER, drive_modified_at: '2020-01-01T00:00:00Z' })
  const ids = [copy.document.id, live.document.id, theirsId]
  const checked = await driveCheck(owner, { ids })
  check('drive_check: a stored copy older than Drive reads newer', rowOf(copy.document.id).drive_state === 'newer' && Boolean(rowOf(copy.document.id).drive_checked_at), String(rowOf(copy.document.id).drive_state))
  check('…a Google file kept in Drive reads current, and Drive’s time is noted', rowOf(live.document.id).drive_state === 'current' && Boolean(rowOf(live.document.id).drive_modified_at))
  check('…a colleague’s row is not touched (their connection, not mine)', rowOf(theirsId).drive_state === undefined && rowOf(theirsId).drive_checked_at === undefined)
  check('…and the rows are answered as they now stand', checked.documents.length === 2 && checked.documents.every((d) => d.drive_state))
  setDrive({ trashed: ['emily-resume'] })
  await driveCheck(owner, { ids: [live.document.id] })
  check('drive_check: in Drive’s trash reads gone', rowOf(live.document.id).drive_state === 'gone')
  setDrive({ forbidden: ['emily-resume'] })
  await driveCheck(owner, { ids: [live.document.id] })
  check('drive_check: Drive answering 403 reads no_access', rowOf(live.document.id).drive_state === 'no_access')
  setDrive({ removed: ['emily-resume'] })
  await driveCheck(owner, { ids: [live.document.id] })
  check('drive_check: Drive answering 404 reads gone', rowOf(live.document.id).drive_state === 'gone')
  setDrive({})
  check('drive_check by a colleague with no connection of their own checks nothing', (await driveCheck(colleague, { ids })).documents.length === 0)
  check('drive_check: the pure rule', driveStateOf({ storage_path: 'x', drive_modified_at: '2026-12-01T00:00:00Z' }, { modifiedTime: '2026-12-02T00:00:00Z' }) === 'newer' && driveStateOf({ storage_path: 'x', drive_modified_at: '2026-12-03T00:00:00Z' }, { modifiedTime: '2026-12-02T00:00:00Z' }) === 'current' && driveStateOf({ storage_path: null, drive_modified_at: null }, { trashed: true }) === 'gone' && driveStateOf({ storage_path: null, drive_modified_at: null }, 'forbidden') === 'no_access')

  const path = rowOf(copy.document.id).storage_path
  const updated = await updateCopy(owner, { documentId: copy.document.id })
  check('Update the copy from Drive: the same row, the same object path, up to date, shown as new again', updated.id === copy.document.id && updated.storage_path === path && rowOf(copy.document.id).drive_state === 'current' && rowOf(copy.document.id).opened_at === null && rowOf(copy.document.id).type_id === FOLDERS.transcripts)
  const refusedToColleague = await updateCopy(colleague, { documentId: copy.document.id }).then(() => undefined, (error: unknown) => (error instanceof Error ? error.message : ''))
  check('…a colleague cannot update a copy that came through my connection', refusedToColleague === 'Only the person whose Google connection added it can do this.', refusedToColleague)
  const before = db.table('documents').length
  const pdf = await savePdfCopy(owner, { documentId: live.document.id, today: '2026-12-07' })
  const made = db.table('documents').filter((d) => d.student_id === ZOE && typeof d.title === 'string' && d.title.endsWith('(PDF, 2026-12-07)'))
  check('Save a PDF copy: a second row, stored, in the same folder, with no Drive id', db.table('documents').length === before + 1 && made.length === 1 && Boolean(made[0].storage_path) && made[0].drive_file_id == null && made[0].type_id === FOLDERS.other && pdf.folderName !== undefined, JSON.stringify(made.map((d) => [d.title, d.type_id])))
  check('…and the live row is still the one row for that Drive file', db.table('documents').filter((d) => d.student_id === ZOE && d.drive_file_id === 'emily-resume').length === 1)
}

// ── 9d. The same Drive file imported twice at once, for the same student ────
// Two requests in flight together: one row, the other answered `already` with where it is.
// The colleague in this run has no Google connection of their own, so the two requests
// are the same member's, from two tabs; the database's unique index is what decides either way.
{
  const LEO = '44444444-4444-4444-8444-444444444447'
  db.table('students').push({ id: LEO, firm_id: FIRM, first_name: 'Leo', last_name: 'Sato', archived: false })
  setDrive({})
  for (const [label, fileId] of [['a Google Doc kept in Drive', 'emily-resume'], ['a PDF copied into storage', 'emily-transcript']] as const) {
    const both = await Promise.allSettled([importDriveFile(owner, { fileId, studentId: LEO }), importDriveFile(owner, { fileId, studentId: LEO })])
    const rows = db.table('documents').filter((d) => d.student_id === LEO && d.drive_file_id === fileId)
    const answers = both.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    const why = both.flatMap((r) => (r.status === 'rejected' ? [String((r.reason as Error).message)] : []))
    check(`two imports at once of ${label}: one row`, rows.length === 1, String(rows.length))
    check(`…one made it, the other is answered already, with where it is`, answers.length === 2 && answers.filter((a) => !a.already).length === 1 && answers.some((a) => a.already && a.where && a.document.id === rows[0]?.id), JSON.stringify({ answers: answers.map((a) => [a.already, a.where?.kind]), why }))
  }
}

// ── 10. A linked folder: sync in batches, interrupted, repeated ─────────────

/** How many synced rows were ever written to the database in a state other than filed. */
let unfiledWrites = 0
{
  const real = db.fetch
  db.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (watchingSync && url.pathname === '/rest/v1/documents' && (init.method === 'POST' || init.method === 'PATCH')) {
      const body = JSON.parse(String(init.body)) as { file_status?: string }
      if (init.method === 'POST' && body.file_status !== 'filed') unfiledWrites++
    }
    return real(input, init)
  }
}
let watchingSync = false

const kevinDocs = () => db.table('documents').filter((d) => d.student_id === KEVIN)
const byDrive = (id: string) => kevinDocs().find((d) => d.drive_file_id === id)
{
  check('a file cannot be linked as a folder', await throwsWith(() => linkFolder(owner, { folderId: 'kevin-sat', studentId: KEVIN }), 'refused'))
  const folder = await linkFolder(owner, { folderId: 'kevin', studentId: KEVIN })
  check('a folder is linked to the student', folder.name === 'Kevin Zhang' && folder.mine && folder.status === 'syncing')
  check('…and not twice', await throwsWith(() => linkFolder(owner, { folderId: 'kevin', studentId: KEVIN }), 'file'))
  check('a colleague sees the link, and that it is not theirs', (await listFolders(colleague, KEVIN))[0]?.mine === false)

  // Each call takes two files: the clock jumps past the 40 seconds after the second.
  let ticks = 0
  syncClock.now = () => Date.now() + Math.floor(ticks++ / 2) * 25_000
  process.env.GOOGLE_SYNC_BATCH = '2'
  watchingSync = true
  const first = await syncFolder(owner, { id: folder.id })
  check('the first call imports a batch and says more remains', first.more && first.folder.done === 2 && first.folder.total === 9 && kevinDocs().length === 2, `${first.folder.done} of ${first.folder.total}`)
  check('…handing back the rows it filed', first.documents.length === 2 && first.documents.every((d) => d.file_status === 'filed' && d.sorted_by === 'auto'))
  check('a synced file is written once, already filed: it is never readable before its folder is decided', unfiledWrites === 0, `${unfiledWrites} rows written unfiled`)

  // A second caller while one is under way does nothing.
  db.table('student_drive_folders')[0].lease_until = new Date(Date.now() + 60_000).toISOString()
  const busy = await syncFolder(colleague, { id: folder.id })
  check('two syncs of one folder never run together', busy.busy && kevinDocs().length === 2)
  // A sync whose function was cut off leaves its lease behind; once that time has passed the next call goes ahead.
  db.table('student_drive_folders')[0].lease_until = new Date(Date.now() - 1_000).toISOString()
  const leaseSync = google.fetch
  google.fetch = async () => new Response('{}', { status: 503 })
  const afterCutOff = await syncFolder(colleague, { id: folder.id })
  google.fetch = leaseSync
  check('a sync cut off part-way does not hold the folder once its lease has run out', !afterCutOff.busy && db.table('student_drive_folders')[0].lease_until === null)
  db.table('student_drive_folders')[0].status = 'syncing'
  db.table('student_drive_folders')[0].last_error = null
  db.table('student_drive_folders')[0].lease_until = null

  // Interrupted: the next file's row was made and the call died before the file was stored and checked.
  const queue = (db.table('student_drive_folders')[0].sync_state as { queue: { id: string }[] }).queue
  db.table('documents').push({ id: '77777777-7777-4777-8777-777777777777', firm_id: FIRM, student_id: KEVIN, drive_file_id: queue[0].id, file_status: 'uploading', storage_path: `${FIRM}/${KEVIN}/77777777-7777-4777-8777-777777777777/half.pdf`, content_hash: null, name: 'half', kind: 'other' })
  const listedBefore = listings()
  let calls = 1
  let result = await syncFolder(colleague, { id: folder.id })
  check('an interrupted sync carries on from where it stopped', result.folder.done === 4 && listedBefore === listings(), 'the folder was not read again')
  while (result.more && calls++ < 20) result = await syncFolder(owner, { id: folder.id })
  delete process.env.GOOGLE_SYNC_BATCH
  syncClock.now = () => Date.now()

  const docs = kevinDocs()
  const ids = docs.map((d) => d.drive_file_id).sort()
  check('the whole folder is imported, subfolders included', result.folder.status === 'idle' && Boolean(result.folder.lastSyncedAt) && ids.join() === ['kevin-activities', 'kevin-aid', 'kevin-ap', 'kevin-essay-doc', 'kevin-midyear', 'kevin-sat', 'kevin-transcript-copy', 'shared-rec'].sort().join(), `${docs.length} files in ${calls} calls`)
  const synced = (id: string) => docs.find((d) => d.drive_file_id === id)
  check('a synced Google Doc or Sheet stays in Drive: a filed live row, nothing stored', ['kevin-essay-doc', 'kevin-activities'].every((id) => !synced(id)?.storage_path && synced(id)?.file_status === 'filed' && String(synced(id)?.mime_type).startsWith('application/vnd.google-apps.')))
  check('…with no file twice, and the half-made row gone', new Set(ids).size === docs.length && !db.table('documents').some((d) => d.file_status === 'uploading'))
  check('every file is filed for the student, by the AI, like a student’s own upload', docs.every((d) => d.file_status === 'filed' && d.sorted_by === 'auto' && d.source === 'google_drive' && d.uploaded_by_user === USER))
  check('the Drive subfolder is given to the sorter as a hint', hints.includes('Testing / SAT') && hints.includes('Family finances') && byDrive('kevin-sat')?.type_id === FOLDERS.tests && byDrive('kevin-aid')?.type_id === FOLDERS.aid)
  check('a file the sorter was unsure of is marked to check', byDrive('kevin-essay-doc')?.needs_check === true && byDrive('kevin-sat')?.needs_check === false)
  const skipped = result.folder.skipped
  check('what was left out is listed with the reason, by name', skipped.some((s) => s.name.endsWith('.mp4')) && skipped.some((s) => s.name === 'call notes.txt') && skipped.some((s) => s.name.startsWith('Full application') && s.reason === REASON.tooLarge))
  check('…including a second file with the very same contents', skipped.some((s) => s.name === 'Kevin Zhang transcript grades 9-11.pdf' && s.reason === REASON.duplicate))
  check('…but not the Google Form', !skipped.some((s) => /survey/i.test(s.name)))
  const theirs = (await listFolders(colleague, KEVIN))[0]
  check('a colleague who did not link the folder gets the reasons and a count, never the file names', theirs.skipped.length > 0 && theirs.skipped.every((s) => s.name === '') && theirs.skippedCount === skipped.length && !JSON.stringify(theirs).includes('.mp4'))
  check('the server’s working state is never sent to the browser', !('sync_state' in result.folder) && !JSON.stringify(result.folder).includes('queue'))

  // Again, with nothing changed in Drive.
  const downloadsBefore = downloads()
  const repeat = await syncFolder(owner, { id: folder.id })
  check('a second sync imports nothing and downloads nothing', !repeat.more && repeat.documents.length === 0 && kevinDocs().length === 8 && downloads() === downloadsBefore)

  // Drive changes: one file edited, one removed, one added.
  const satBefore = { ...byDrive('kevin-sat')! }
  byDrive('kevin-sat')!.opened_at = '2026-11-20T00:00:00.000Z'
  setDrive({ touched: { 'kevin-sat': '2026-12-01T10:00:00.000Z' }, removed: ['kevin-ap'], added: [{ id: 'kevin-new', name: 'New essay draft.pdf', parent: 'kevin-essays' }] })
  const changed = await syncFolder(owner, { id: folder.id })
  const sat = byDrive('kevin-sat')!
  check('a file changed in Drive replaces the stored copy', sat.id === satBefore.id && sat.content_hash !== satBefore.content_hash && sat.storage_path === satBefore.storage_path && sat.type_id === satBefore.type_id)
  check('…which shows as new again', sat.opened_at === null && Date.parse(String(sat.drive_modified_at)) === Date.parse('2026-12-01T10:00:00.000Z'))
  check('a file added in Drive is imported', Boolean(byDrive('kevin-new')) && kevinDocs().length === 9)
  check('a file removed from Drive keeps its copy and shows “No longer in Drive”', Boolean(byDrive('kevin-ap')) && changed.folder.missingFileIds.join() === 'kevin-ap')

  // Deleted here.
  await deleteStoredFiles(owner, { documentId: String(byDrive('kevin-midyear')!.id) })
  const afterDelete = await syncFolder(owner, { id: folder.id })
  check('a file deleted here is not imported again', !byDrive('kevin-midyear') && afterDelete.folder.removedHere === 1 && afterDelete.documents.length === 0)
  await importRemovedAgain(owner, folder.id)
  const back = await syncFolder(owner, { id: folder.id })
  check('…unless the counselor asks', Boolean(byDrive('kevin-midyear')) && back.folder.removedHere === 0)

  // Google ends the grant (every 7 days in testing mode).
  setDrive({ expired: true })
  forgetAccessTokens()
  const expired = await syncFolder(colleague, { id: folder.id })
  check('when Google ends the grant, the folder says “Reconnect Google to sync” and nothing breaks', expired.folder.status === 'reconnect' && !expired.more && kevinDocs().length === 9)
  check('…status says to reconnect', (await connectionStatus(owner)).reconnect === true)
  check('…and every Drive feature says the same', (await throwsWith(() => browseDrive(ME, { parent: 'kevin' }), 'reconnect')) && (await throwsWith(() => accessTokenFor(ME), 'reconnect')))

  // Reconnecting puts it right.
  setDrive({})
  const again = startConnect(owner, request('/api/google'), {})
  await finishConnect(request(`/api/google?code=fake-code&state=${new URL(again.url).searchParams.get('state')}`, cookieOf(again.setCookie)))
  check('reconnecting lets the folder sync again', (await connectionStatus(owner)).reconnect === false && (await syncFolder(owner, { id: folder.id })).folder.status === 'idle')

  // The Picker's token is asked of Google for Drive alone, and handed over only when Google says so.
  {
    const real = google.fetch
    const asked: (string | null)[] = []
    google.fetch = (url, init) => {
      if (String(url).includes('oauth2.googleapis.com/token')) asked.push(new URLSearchParams(String(init?.body ?? '')).get('scope'))
      return real(url, init)
    }
    forgetAccessTokens()
    const token = await pickerTokenFor(ME)
    check('the Picker’s token is asked of Google for the Drive scope alone', asked.length === 1 && asked[0] === 'https://www.googleapis.com/auth/drive.file', JSON.stringify(asked))
    check('…and it is that Drive-only token that is handed to the browser, not the server’s own', token === 'fake-access-token-narrow' && (await accessTokenFor(ME)) === 'fake-access-token')
    google.fetch = async (url, init) =>
      String(url).includes('oauth2.googleapis.com/token') ? new Response(JSON.stringify({ access_token: 'too-wide', expires_in: 3600, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send' }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(url, init)
    forgetAccessTokens()
    check('a token Google says carries more than Drive is not handed to the browser', await throwsWith(() => pickerTokenFor(ME), 'google'))
    google.fetch = async (url, init) =>
      String(url).includes('oauth2.googleapis.com/token') ? new Response(JSON.stringify({ access_token: 'unsaid', expires_in: 3600, token_type: 'Bearer' }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(url, init)
    forgetAccessTokens()
    check('…nor one whose scope Google does not state', await throwsWith(() => pickerTokenFor(ME), 'google'))
    google.fetch = real
    forgetAccessTokens()
    const route = readFileSync(new URL('../api/google.ts', import.meta.url), 'utf8')
    check('the Picker action gives the browser the Drive-only token', /picker:[\s\S]{0,200}pickerTokenFor\(/.test(route) && !/picker:[\s\S]{0,200}accessTokenFor\(/.test(route))
  }

  // The person who linked the folder leaves the firm.
  const members = db.table('firm_members')
  const mine = members.splice(members.findIndex((m) => m.user_id === USER), 1)[0]
  forgetAccessTokens()
  const left = await syncFolder(colleague, { id: folder.id, restart: true })
  check('a folder linked by someone who has left the firm no longer syncs with their Google account', left.folder.status === 'reconnect' && left.documents.length === 0)
  members.push(mine)
  // A connection made in one firm is never used for another.
  check('a connection is never used for a firm it was not made in', await throwsWith(() => browseDrive({ userId: USER, firmId: '99999999-9999-4999-8999-999999999999' }, { parent: 'kevin' }), 'not_connected'))
  db.table('student_drive_folders')[0].status = 'idle'

  await unlinkFolder(colleague, folder.id)
  check('unlinking keeps the files already imported', (await listFolders(owner, KEVIN)).length === 0 && kevinDocs().length >= 9)
}

// ── 11. Gmail is asked for separately, and Drive survives a "no" ────────────

{
  // Google can hand back a permission given long ago. Asking for Drive alone never turns sending on.
  const real = google.fetch
  google.fetch = async (url, init) => {
    const res = await real(url, init)
    if (!url.endsWith('/token') || !(init?.body instanceof URLSearchParams) || init.body.get('grant_type') !== 'authorization_code') return res
    return new Response(JSON.stringify({ ...((await res.json()) as object), scope: `${DRIVE_SCOPE} ${GMAIL_SEND_SCOPE}` }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const driveOnly = startConnect(owner, request('/api/google'), {})
  await finishConnect(request(`/api/google?code=fake-code&state=${new URL(driveOnly.url).searchParams.get('state')}`, cookieOf(driveOnly.setCookie)))
  check('a Drive-only connect never records gmail.send, even if Google hands it back', (await connectionStatus(owner)).gmail === false)
  google.fetch = real
  const started = startConnect(owner, request('/api/google'), { gmail: true })
  const state = new URL(started.url).searchParams.get('state')
  const declined = await finishConnect(request(`/api/google?error=access_denied&state=${state}`, cookieOf(started.setCookie)))
  const status = await connectionStatus(owner)
  check('declining Gmail leaves the Drive connection as it was', declined.outcome === 'declined' && status.connected && status.drive && !status.gmail)
}

// ── 12. Disconnect ──────────────────────────────────────────────────────────

{
  const revokes = () => googleCalls.filter((c) => c.url.pathname === '/revoke').length
  const before = revokes()
  const status = await disconnect(owner)
  check('disconnect revokes the grant at Google, then deletes the row', revokes() === before + 1 && db.table('google_connections').length === 0 && status.connected === false)
  check('…after which Drive cannot be read', await throwsWith(() => browseDrive(ME, { parent: 'kevin' }), 'not_connected'))
}

// ── 12b. Revoking never holds up the delete, and the token never leaves the server ──

{
  const connectAgain = async () => {
    const started = startConnect(owner, request('/api/google'), {})
    await finishConnect(request(`/api/google?code=fake-code&state=${new URL(started.url).searchParams.get('state')}`, cookieOf(started.setCookie)))
    return db.table('google_connections').find((r) => r.user_id === USER)
  }
  const stored = await connectAgain()
  const status = await connectionStatus(owner)
  const said = JSON.stringify(status)
  check('the status the browser is sent holds no token, stored or plain', Boolean(stored) && !said.includes(String(stored?.refresh_token_encrypted)) && !said.includes(decryptToken(String(stored?.refresh_token_encrypted), USER, process.env.GOOGLE_TOKEN_KEY!)) && !/token/i.test(Object.keys(status).join(' ')))

  // Google never answers a revocation, unless the request is given up.
  const real = google.fetch
  let revokeSignal: AbortSignal | null | undefined
  google.fetch = (url, init) => {
    if (!url.endsWith('/revoke')) return real(url, init)
    revokeSignal = init?.signal
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('given up'))))
  }
  const limit = REVOKE_TIMEOUT_MS + 3_000
  const within = <T,>(work: Promise<T>) => Promise.race([work.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), limit))])
  const started = Date.now()
  const finished = await within(disconnect(owner))
  check('a revocation Google never answers is given up, and the row is deleted all the same', finished && Boolean(revokeSignal) && db.table('google_connections').length === 0 && Date.now() - started < limit)

  await connectAgain()
  revokeSignal = undefined
  const memberDone = await within(disconnectMember(ME))
  check('removing a member does not wait on Google for more than the revocation limit either', memberDone && Boolean(revokeSignal))
  db.table('google_connections').splice(0)

  // Google refusing the revocation outright does not keep the row either.
  google.fetch = (url, init) => (url.endsWith('/revoke') ? Promise.resolve(new Response('{"error":"invalid_token"}', { status: 400 })) : real(url, init))
  await connectAgain()
  await disconnect(owner)
  check('a revocation Google refuses still deletes the row', db.table('google_connections').length === 0)
  google.fetch = real
}

// ── 12c. Where the stored token can go, read from the code ──────────────────

{
  const files = (dir: string): string[] =>
    readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []))
  const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const serverFiles = [...files('server'), ...files('api'), ...files('shared')]
  const naming = serverFiles.filter((f) => source(f).includes('google_connections') && source(f).includes('refresh_token_encrypted'))
  check('only the connection module reads or writes the stored token', naming.length === 1 && naming[0] === 'server/google/connection.ts', naming.join(', '))
  const selectsElsewhere = serverFiles
    .filter((f) => f !== 'server/google/connection.ts')
    .flatMap((f) => [...source(f).matchAll(/from\('google_connections'\)\s*\.select\(([^)]*)\)/g)].map((m) => `${f}: ${m[1]}`))
  check("every other read of a connection names its columns, and none is the token", selectsElsewhere.length > 0 && selectsElsewhere.every((s) => !/\*|refresh/.test(s)), selectsElsewhere.join(' | '))
  const logLines = serverFiles.flatMap((f) => source(f).split('\n').filter((l) => /console\.(log|info|warn|error|debug)/.test(l)).map((l) => `${f}: ${l.trim()}`))
  check('no log line in the server prints a token', logLines.every((l) => !/refresh|access_token|tokens\.data|decryptToken|\btoken\b(?!s? )/i.test(l.replace(/'[^']*'/g, "''"))), logLines.filter((l) => /refresh|access_token|tokens\.data|decryptToken/i.test(l)).join(' | '))
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url)).map((f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8')).join('\n')
  check('no migration gives the signed-in or anonymous roles any right on the connections table', !/grant[^;]*on\s+(table\s+)?(public\.)?google_connections[^;]*to[^;]*(authenticated|anon|public)\b/i.test(migrations))
}

// ── 13. What was asked of Google, over the whole run ────────────────────────

check('Drive was only ever read: every Drive request is a GET', googleCalls.filter((c) => c.url.hostname === 'www.googleapis.com').every((c) => c.method === 'GET'))
check('the only other requests are the token exchange and revoke', googleCalls.filter((c) => c.url.hostname !== 'www.googleapis.com').every((c) => c.url.hostname === 'oauth2.googleapis.com' && ['/token', '/revoke'].includes(c.url.pathname)))
check('nothing was sent to Gmail', !googleCalls.some((c) => c.url.hostname.includes('gmail')))

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll Google checks passed.')
process.exit(failed ? 1 : 0)
