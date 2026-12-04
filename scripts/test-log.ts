// Offline checks for server/log.ts: a log line never holds a name, an address,
// a phone number, a token, a message body, notes or a prompt, and every server
// file writes its lines through it.
//
//   node --import tsx scripts/test-log.ts

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { line, log, scrub, setAction, setCaller, withRequest } from '../server/log.js'
import { route, ok } from '../server/http.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail?: unknown) {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== undefined ? `  (${JSON.stringify(detail).slice(0, 300)})` : ''}`)
}

// ── What must never survive ─────────────────────────────────────────────────
const SECRETS = {
  email: 'helen.vale@example.com',
  phone: '+1 (408) 555-0147',
  phone2: '408-555-0147',
  bearer: 'Bearer abc.def.ghi-the-session',
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJlLXRoYXQtaXMtbG9uZw',
  anthropic: 'sk-ant-api03-AbCdEf0123456789xyz',
  google: 'GOCSPX-AbCdEf0123456789',
  refresh: '1//0gAbCdEfGhIjKlMnOpQrStUv',
  hex: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  base64: 'QWxhZGRpbjpvcGVuIHNlc2FtZQ0aKzX9vQ2wP8ZtLm3Yk7Rb',
  rowValue: 'Nora Vale',
  link: 'https://app.example/s#k3y5ecr3tT0kenValue',
}

const pgError = {
  message: `duplicate key value violates unique constraint "parents_email_key"`,
  code: '23505',
  details: `Key (email)=(${SECRETS.email}) already exists.`,
  hint: `Check the row for "${SECRETS.rowValue}".`,
}
const pgLine = JSON.stringify(line('error', 'save failed', {}, pgError))
check('a database error keeps its message and code', pgLine.includes('parents_email_key') && pgLine.includes('23505'), pgLine)
check("…and never its details or hint, which quote the row", !pgLine.includes(SECRETS.email) && !pgLine.includes(SECRETS.rowValue) && !pgLine.includes('details') && !pgLine.includes('hint'), pgLine)

const message = [
  `send to ${SECRETS.email} failed`,
  `number ${SECRETS.phone} and ${SECRETS.phone2}`,
  `auth ${SECRETS.bearer}`,
  `token ${SECRETS.jwt}`,
  `key ${SECRETS.anthropic} and ${SECRETS.google}`,
  `refresh ${SECRETS.refresh}`,
  `hash ${SECRETS.hex}`,
  `blob ${SECRETS.base64}`,
  `Key (name)=(${SECRETS.rowValue}) already exists`,
  `Failing row contains (1, ${SECRETS.rowValue}, ${SECRETS.email})`,
  `the name "${SECRETS.rowValue}" was refused`,
  `open ${SECRETS.link}`,
].join('; ')
const scrubbed = JSON.stringify(line('error', 'failed', {}, new Error(message)))
for (const [kind, secret] of Object.entries(SECRETS)) {
  const parts = kind === 'bearer' ? ['abc.def.ghi-the-session'] : kind === 'link' ? ['k3y5ecr3tT0kenValue'] : [secret]
  check(`an error message loses the ${kind}`, parts.every((p) => !scrubbed.includes(p)), scrubbed)
}
check('…and keeps the shape of what went wrong', scrubbed.includes('send to [email] failed') && scrubbed.includes('Bearer [token]') && scrubbed.includes('[jwt]') && scrubbed.includes('[key]'), scrubbed)
check('a plain database identifier in quotes is kept', scrub('relation "public.documents" does not exist').includes('"public.documents"'))
check('a short number such as a status or a count is kept', scrub('HTTP 503 after 3 tries').includes('503') && scrub('HTTP 503 after 3 tries').includes('3 tries'))
check('control characters are taken out', !scrub('a\u0000b\nc').includes('\n') && !scrub('a\u0000b').includes('\u0000'))
check('a message is cut at 300 characters', scrub('x'.repeat(2000)).length <= 300)
check('a string thrown as an error is scrubbed too', !JSON.stringify(line('error', 'e', {}, `to ${SECRETS.email}`)).includes(SECRETS.email))
check('an object that is not an error gives only "unknown"', JSON.stringify(line('error', 'e', {}, { to: SECRETS.email, body: 'hello' })).includes('"error":"unknown"'))
const withStack = new Error('boom')
withStack.stack = `Error: boom\n    at send (${SECRETS.email})`
check('a stack is never written', !JSON.stringify(line('error', 'e', {}, withStack)).includes('stack') && !JSON.stringify(line('error', 'e', {}, withStack)).includes(SECRETS.email))

// ── Fields ──────────────────────────────────────────────────────────────────
const fields = JSON.stringify(
  line('info', 'x', {
    name: SECRETS.rowValue,
    email: SECRETS.email,
    body: 'Hello Helen, Nora has a deadline',
    notes: 'met today',
    prompt: 'You are the assistant',
    address: '1 Main St',
    phone: SECRETS.phone,
    status: 200,
    code: 'rate_limited',
    kind: 'Nora Vale',
    to: SECRETS.email,
  } as never),
)
for (const banned of ['name', 'email', 'body', 'notes', 'prompt', 'address', 'phone']) check(`a field called "${banned}" is dropped`, !fields.includes(`"${banned}"`), fields)
check('an allowed field holding words with a space is dropped', !fields.includes('Nora Vale'), fields)
check('an unmasked recipient in "to" is dropped', !fields.includes(SECRETS.email), fields)
check('allowed plain fields are kept', fields.includes('"status":200') && fields.includes('"code":"rate_limited"'), fields)
const masked = JSON.stringify(line('info', '[transport:log]', { to: 'n…@example.com', bodyLength: 120, channel: 'email' }))
check('a recipient masked by maskRecipient is kept', masked.includes('n…@example.com') && masked.includes('"bodyLength":120'), masked)
check('…and a masked phone too', JSON.stringify(line('info', 'x', { to: '…0147' })).includes('…0147'))

// ── The request's own context ───────────────────────────────────────────────
const inRequest = withRequest({ requestId: 'req-1', route: 'documents' }, () => {
  setCaller('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')
  setAction('upload')
  setAction('Nora Vale') // not a plain word: ignored
  setCaller('not a uuid?', undefined)
  return line('error', 'e')
})
check('a line inside a request carries route, action, request id, firm and user', inRequest.route === 'documents' && inRequest.action === 'upload' && inRequest.requestId === 'req-1' && inRequest.firmId === '11111111-1111-1111-1111-111111111111' && inRequest.userId === '22222222-2222-2222-2222-222222222222', inRequest)
check('outside a request there is no request context', line('info', 'x').requestId === undefined)

// ── Every request writes one line, through the front door ───────────────────
{
  const printed: string[] = []
  const saved = { log: console.log, error: console.error }
  console.log = (text: string) => printed.push(String(text))
  console.error = (text: string) => printed.push(String(text))
  try {
    const okRoute = route({ name: 'probe', method: 'POST' }, async () => ok({ ok: true }))
    await okRoute(new Request('http://x/api/probe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim', text: SECRETS.email }) }))
    const badRoute = route({ name: 'probe', method: 'POST' }, async () => {
      throw new Error(`could not reach ${SECRETS.email} with ${SECRETS.anthropic}`)
    })
    await badRoute(new Request('http://x/api/probe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
    log.info('outside')
  } finally {
    console.log = saved.log
    console.error = saved.error
  }
  const parsed = printed.map((text) => {
    try {
      return JSON.parse(text) as Record<string, unknown>
    } catch {
      return { unparsed: text }
    }
  })
  check('every line is one JSON object', parsed.every((p) => !('unparsed' in p)), printed)
  const access = parsed.filter((p) => p.event === 'request')
  check('each request writes one line with its route, action, status, outcome and duration', access.length === 2 && access[0].route === 'probe' && access[0].action === 'claim' && access[0].status === 200 && access[0].outcome === 'ok' && typeof access[0].ms === 'number', access)
  check('…and a failed one says so', access[1]?.status === 500 && access[1]?.outcome === 'failed', access)
  check('the unhandled error is logged under its request id, scrubbed', parsed.some((p) => p.event === 'unhandled' && typeof p.requestId === 'string' && String(p.error).includes('[email]')) && printed.every((text) => !text.includes(SECRETS.email) && !text.includes(SECRETS.anthropic)), printed)
}

// ── Nothing under api/ or server/ writes to the console but log.ts ──────────
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}
const root = new URL('..', import.meta.url).pathname
const writers = [...files(join(root, 'api')), ...files(join(root, 'server'))].filter((path) => !path.endsWith(join('server', 'log.ts')) && /\bconsole\.(log|warn|error|info|debug|trace)\b/.test(readFileSync(path, 'utf8')))
check('no file under api/ or server/ calls console.* except server/log.ts', writers.length === 0, writers.map((p) => p.slice(root.length)))

// ── A server failure on screen carries its reference ────────────────────────
{
  const { requestRef, withRef } = await import('../src/lib/requestRef.js')
  const id = '3f9a2c1d-0000-4000-8000-000000000000'
  const failedRes = { status: 500, headers: new Headers({ 'x-request-id': id }) }
  check('a server failure ends with "(ref …)" and the id\'s first eight characters', withRef('Something went wrong. Please try again.', failedRes) === 'Something went wrong. Please try again. (ref 3f9a2c1d)')
  check('…read from the body when the header is missing', requestRef({ status: 503, headers: new Headers() }, { requestId: id }) === '3f9a2c1d')
  check('a refusal a person can act on has no reference', withRef('Sign in again.', { status: 401, headers: new Headers({ 'x-request-id': id }) }) === 'Sign in again.')
  check('a reference is never added twice', withRef('x (ref 3f9a2c1d)', failedRes) === 'x (ref 3f9a2c1d)')
  check('an id that is not a plain id is not shown', requestRef({ status: 500, headers: new Headers({ 'x-request-id': '<b>x</b>' }) }) === undefined)
  const services = ['files', 'google', 'phone', 'aiClient', 'account', 'studentLink', 'colleges', 'agentClient'].filter((name) => !readFileSync(join(root, 'src', 'services', `${name}.ts`), 'utf8').includes('withRef('))
  check('every service that calls a server route adds the reference', services.length === 0, services)
}

console.log(failed === 0 ? `\nAll ${count} log checks passed.` : `\n${failed} of ${count} log checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
