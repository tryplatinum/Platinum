// Offline checks for deleting an account and deleting a firm, through
// /api/account, against the in-memory stand-in for Supabase. No keys, no network.
//
//   node --import tsx scripts/test-deletion.ts      (also run by npm run test:notes)
//
// What the database does when the firm row goes (every table cascading from
// it) is checked in PGlite by scripts/test-consent-db.ts. Here: who may ask,
// the typed name, the order (Google revoked, stored files removed, then the
// database), and that another firm is untouched.

import { POST as account } from '../api/account.js'
import { google } from '../server/google/config.js'
import { fakeGoogle } from '../server/google/fakeDrive.js'
import { encryptToken } from '../server/google/secrets.js'
import { readFileSync } from 'node:fs'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.GOOGLE_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64')
delete process.env.GOOGLE_FAKE

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline test tried to reach ${new URL(input instanceof Request ? input.url : String(input)).origin}`)
}) as typeof fetch
const googleCalls: string[] = []
google.fetch = (url, init) => {
  googleCalls.push(new URL(url).pathname)
  return fakeGoogle(url, init)
}
for (const method of ['info', 'warn', 'error', 'debug'] as const) console[method] = () => {}

const FIRM = '11111111-1111-4111-8111-111111111111'
const OTHER = '99999999-9999-4999-8999-999999999999'
const OWNER = '22222222-2222-4222-8222-222222222222'
const COUNSELOR = '33333333-3333-4333-8333-333333333333'
const OTHER_OWNER = '44444444-4444-4444-8444-444444444444'
const LONER = '55555555-5555-4555-8555-555555555555'
const STUDENT = '66666666-6666-4666-8666-666666666661'
const OTHER_STUDENT = '66666666-6666-4666-8666-666666666662'
const DOC = '77777777-7777-4777-8777-777777777771'
const OTHER_DOC = '77777777-7777-4777-8777-777777777772'

db.table('firms').push({ id: FIRM, name: 'Northgate College Counseling' }, { id: OTHER, name: 'Elsewhere Advising' })
db.table('firm_members').push(
  { id: 'm1', firm_id: FIRM, user_id: OWNER, role: 'owner', display_name: 'Avery Stone' },
  { id: 'm2', firm_id: FIRM, user_id: COUNSELOR, role: 'counselor', display_name: 'Dana Whitlock' },
  { id: 'm3', firm_id: OTHER, user_id: OTHER_OWNER, role: 'owner', display_name: 'Rowan Hale' },
)
db.table('students').push({ id: STUDENT, firm_id: FIRM, first_name: 'Emily', last_name: 'Chen', grad_year: 2027 }, { id: OTHER_STUDENT, firm_id: OTHER, first_name: 'Leo', last_name: 'Park', grad_year: 2027 })
const path = `${FIRM}/${STUDENT}/${DOC}/transcript.pdf`
const otherPath = `${OTHER}/${OTHER_STUDENT}/${OTHER_DOC}/transcript.pdf`
db.table('documents').push(
  { id: DOC, firm_id: FIRM, student_id: STUDENT, storage_path: path, file_status: 'filed', original_filename: 'transcript.pdf', title: 'Transcript', seq: 1, type_id: null },
  { id: OTHER_DOC, firm_id: OTHER, student_id: OTHER_STUDENT, storage_path: otherPath, file_status: 'filed', original_filename: 'transcript.pdf', title: 'Transcript', seq: 1, type_id: null },
)
db.objects.set(`documents/${path}`, new Uint8Array([1, 2, 3]))
db.objects.set(`documents/${otherPath}`, new Uint8Array([4, 5, 6]))
db.table('google_connections').push({ user_id: OWNER, firm_id: FIRM, google_address: 'avery@gmail.example', scopes: [], refresh_token_encrypted: encryptToken('fake-refresh-token-avery', OWNER, process.env.GOOGLE_TOKEN_KEY!), connected_at: new Date().toISOString(), last_error: null })
for (const [token, id, email] of [
  ['owner-token', OWNER, 'avery@northgate.example'],
  ['counselor-token', COUNSELOR, 'dana@northgate.example'],
  ['other-token', OTHER_OWNER, 'rowan@elsewhere.example'],
  ['loner-token', LONER, 'sam@nowhere.example'],
] as const) {
  db.users.set(token, id)
  db.people.set(id, { email, confirmed: true })
}

let from = 0
async function call(body: unknown, token?: string) {
  const response = await account(
    new Request('http://localhost/api/account', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.1.0.${from++ % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
  )
  const text = await response.text()
  return { status: response.status, body: JSON.parse(text) as { ok: boolean; code?: string; message?: string }, text }
}

// The database's part, as the stand-in: delete_firm takes the firm row (the cascade is proved in PGlite).
const firmDeletes: Record<string, unknown>[] = []
db.rpc('delete_firm', (args) => {
  firmDeletes.push(args)
  const firms = db.table('firms')
  firms.splice(firms.findIndex((f) => f.id === FIRM), 1)
  const members = db.table('firm_members')
  for (let i = members.length - 1; i >= 0; i--) if (members[i].firm_id === FIRM) members.splice(i, 1)
  return null
})
const leaves: unknown[] = []
db.rpc('leave_firm', () => {
  leaves.push(1)
  const members = db.table('firm_members')
  members.splice(members.findIndex((m) => m.user_id === COUNSELOR), 1)
  return { google: false, phone: false, cancelled: 0 }
})

// ── Deleting a firm ─────────────────────────────────────────────────────────
{
  const byCounselor = await call({ action: 'delete_firm', confirm: 'Northgate College Counseling' }, 'counselor-token')
  check('a counselor cannot delete the firm', byCounselor.status === 403 && firmDeletes.length === 0)
  const others = await call({ action: 'delete_firm', confirm: 'Northgate College Counseling' }, 'owner-token')
  check('the owner cannot while another member remains', others.status === 409 && others.body.code === 'members_remain' && firmDeletes.length === 0)
  check('…and nothing was removed on the way: the file and the Google grant are still there', db.objects.has(`documents/${path}`) && db.table('google_connections').length === 1 && !googleCalls.includes('/revoke'))
  const noName = await call({ action: 'delete_firm' }, 'owner-token')
  check('a request with no typed name is refused', noName.status === 400 && firmDeletes.length === 0)
  const wrong = await call({ action: 'delete_firm', confirm: 'Elsewhere Advising' }, 'owner-token')
  check('another firm’s name does not delete this one', wrong.status === 400 && firmDeletes.length === 0)
  const nobody = await call({ action: 'delete_firm', confirm: 'Northgate College Counseling' })
  check('nobody signed in is refused', nobody.status === 401)
}

// ── Deleting an account ─────────────────────────────────────────────────────
{
  const wrongName = await call({ action: 'delete_account', confirm: 'Avery Stone' }, 'counselor-token')
  check('a counselor must type their own name, not someone else’s', wrongName.status === 400 && leaves.length === 0 && db.people.has(COUNSELOR))
  const gone = await call({ action: 'delete_account', confirm: '  dana whitlock ' }, 'counselor-token')
  check('a counselor deletes their account: they leave the firm, then the sign-in goes', gone.status === 200 && leaves.length === 1 && !db.people.has(COUNSELOR), gone.text)
  const firmLeft = await call({ action: 'delete_account', confirm: 'Avery Stone' }, 'owner-token')
  check('the firm’s last member is told to delete the firm first', firmLeft.status === 409 && firmLeft.body.code === 'members_remain' && db.people.has(OWNER))
  const loner = await call({ action: 'delete_account', confirm: 'sam@nowhere.example' }, 'loner-token')
  check('someone in no firm deletes their sign-in by typing their email address', loner.status === 200 && !db.people.has(LONER))
}

// ── The firm, once its owner is its last member ─────────────────────────────
{
  const before = googleCalls.filter((p) => p === '/revoke').length
  const done = await call({ action: 'delete_firm', confirm: ' northgate college counseling' }, 'owner-token')
  check('the last member, an owner, deletes the firm with its name typed', done.status === 200 && firmDeletes.length === 1, done.text)
  check('…the database was asked with the firm’s own name', firmDeletes[0]?.confirm_name === 'Northgate College Counseling')
  // The stored connection row goes with the firm (the cascade, checked in PGlite); the grant itself only this server can revoke.
  check('…the owner’s Google grant was revoked at Google first', googleCalls.filter((p) => p === '/revoke').length === before + 1)
  check('…the firm’s stored file was removed, object and row', !db.objects.has(`documents/${path}`) && !db.table('documents').some((d) => d.id === DOC))
  check('another firm is untouched: its file, its row, its firm and its owner', db.objects.has(`documents/${otherPath}`) && db.table('documents').some((d) => d.id === OTHER_DOC) && db.table('firms').some((f) => f.id === OTHER) && db.table('firm_members').some((m) => m.user_id === OTHER_OWNER))
  check('the owner’s sign-in is kept', db.people.has(OWNER))
  const after = await call({ action: 'delete_account', confirm: 'avery@northgate.example' }, 'owner-token')
  check('…and then they can delete it, by their email, since they are in no firm', after.status === 200 && !db.people.has(OWNER))
}

// ── What /privacy and /terms say about it ──────────────────────────────────
{
  const legal = readFileSync(new URL('../src/screens/Legal.tsx', import.meta.url), 'utf8')
  check('both pages say they are a draft', legal.includes('Draft: not yet reviewed by a lawyer.'))
  check('no company name or address is made up: it is a marked blank on both pages', (legal.match(/<Blank>Legal name and postal address/g) ?? []).length === 2)
  check('the AI provider not training on the data is marked for confirmation, not asserted', /<Blank>Confirm, from Anthropic’s commercial terms/.test(legal) && !/Anthropic[^.]*does not (use|train)/.test(legal.replace(/<Blank>[^<]*<\/Blank>/g, '')))
  check('the privacy page names the processors, export and deletion, retention, Do Not Track, the minimum age and a contact', ['Supabase', 'Vercel', 'Anthropic', 'Download my data', 'delete your account', 'Nothing is deleted by age', 'Do Not Track', 'at least 13', '<Contact />', 'Limited Use'].every((t) => legal.includes(t)))
  check('the terms put the families’ agreement on the firm, say drafts can be wrong, and that no essay is written for submission', ['The firm is responsible for having the agreement', 'Drafts are written by AI and can be wrong', 'does not write essays for students to submit'].every((t) => legal.includes(t)))
}

console.log(failed === 0 ? `\nAll ${count} deletion checks passed.` : `\n${failed} of ${count} deletion checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
