// Offline checks that the server never waits on another service longer than
// its route may run, tries a read again only when that is safe, and never
// tries a write or a send again.
//
//   node --import tsx scripts/test-reliability.ts

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  AGENT_MIN_ROUND_MS,
  AGENT_TURN_MS,
  GOOGLE_CALL_MS,
  GROQ_CALL_MS,
  MODEL_CLIENT,
  MODEL_TRANSLATE,
  READ_RETRY_DELAYS_MS,
  ROUTE_SECONDS,
  STORAGE_CALL_MS,
  SUPABASE_CALL_MS,
  ZOOM_CALL_MS,
  timedFetch,
} from '../server/timeouts.js'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail?: unknown) {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${!pass && detail !== undefined ? `  (${JSON.stringify(detail).slice(0, 300)})` : ''}`)
}

const root = new URL('..', import.meta.url).pathname
const read = (path: string) => readFileSync(join(root, path), 'utf8')
function files(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name)
    return statSync(join(root, path)).isDirectory() ? files(path) : /\.ts$/.test(name) ? [path] : []
  })
}

// ── timedFetch ──────────────────────────────────────────────────────────────
const noWait = async () => undefined
function stub(answers: (number | 'network' | 'timeout' | 'hang')[]) {
  const calls: { method: string; signal?: AbortSignal }[] = []
  const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', signal: init?.signal ?? undefined })
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]
    if (answer === 'network') throw new TypeError('fetch failed')
    if (answer === 'timeout') throw new DOMException('The operation timed out.', 'TimeoutError')
    if (answer === 'hang')
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason ?? new DOMException('aborted', 'AbortError'))))
    return new Response('{}', { status: answer })
  }) as typeof fetch
  return { base, calls }
}

{
  const s = stub([503, 503, 200])
  const res = await timedFetch(1_000, s.base, noWait)('http://x/rest/v1/students')
  check('a read that got 503 is tried again, and the third answer is used', res.status === 200 && s.calls.length === 3)
}
{
  const s = stub([503])
  const res = await timedFetch(1_000, s.base, noWait)('http://x/rest/v1/students')
  check('a read is tried at most twice more', res.status === 503 && s.calls.length === 1 + READ_RETRY_DELAYS_MS.length)
}
{
  const s = stub(['network', 200])
  const res = await timedFetch(1_000, s.base, noWait)('http://x/rest/v1/students', { method: 'HEAD' })
  check('a read that lost its connection is tried again', res.status === 200 && s.calls.length === 2)
}
{
  const s = stub([503, 200])
  const res = await timedFetch(1_000, s.base, noWait)('http://x/rest/v1/outbox', { method: 'PATCH', body: '{}' })
  check('a write is sent once, whatever comes back', res.status === 503 && s.calls.length === 1)
}
{
  const s = stub(['network', 200])
  let thrown = false
  try {
    await timedFetch(1_000, s.base, noWait)('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: '{}' })
  } catch {
    thrown = true
  }
  check('a send that lost its connection is not sent again', thrown && s.calls.length === 1)
}
{
  const s = stub(['timeout', 200])
  let thrown = false
  try {
    await timedFetch(1_000, s.base, noWait)('http://x/rest/v1/students')
  } catch {
    thrown = true
  }
  check('a read that timed out is not tried again: there is no time left for it', thrown && s.calls.length === 1)
}
{
  const s = stub(['hang'])
  const started = Date.now()
  // AbortSignal.timeout's timer does not keep the process alive on its own.
  const keepAlive = setTimeout(() => undefined, 3_000)
  let name = ''
  try {
    await timedFetch(80, s.base, noWait)('http://x/rest/v1/students')
  } catch (error) {
    name = (error as Error).name
  }
  clearTimeout(keepAlive)
  check('a call that never answers gives up at its limit', name === 'TimeoutError' && Date.now() - started < 2_000, { name, ms: Date.now() - started })
}
{
  const s = stub([200])
  const own = new AbortController()
  await timedFetch(1_000, s.base, noWait)('http://x', { signal: own.signal })
  check("a caller's own signal is kept", s.calls[0].signal === own.signal)
}

// ── Every limit inside its route ────────────────────────────────────────────
const declared: Record<string, number> = {}
for (const path of files('api')) {
  const name = path.replace(/^api\//, '').replace(/\.ts$/, '')
  const found = /maxDuration:\s*(\d+)/.exec(read(path))
  if (found) declared[name] = Number(found[1])
}
const table = ROUTE_SECONDS as Record<string, number>
const routes = files('api').map((p) => p.replace(/^api\//, '').replace(/\.ts$/, ''))
const mismatched = routes.filter((name) => (declared[name] ?? 10) !== table[name])
check('the table of route times matches every api/*.ts (10 seconds assumed where none is set)', mismatched.length === 0, { mismatched, declared })
const shortest = Math.min(...Object.values(table)) * 1000
check('one database call gives up inside the shortest route', SUPABASE_CALL_MS + READ_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) < shortest)
check('one storage call gives up inside the routes that move files', STORAGE_CALL_MS < table.documents * 1000 && STORAGE_CALL_MS < table.student * 1000 && STORAGE_CALL_MS < table.google * 1000)
check('one Google call gives up inside the routes that call Google', GOOGLE_CALL_MS < table.google * 1000 && GOOGLE_CALL_MS < table.dispatch * 1000)
check('one Zoom call gives up inside its route', ZOOM_CALL_MS < table.zoom * 1000)
check('one Groq call gives up inside the 60-second routes that transcribe', GROQ_CALL_MS < Math.min(table.documents, table.zoom, table.dispatch) * 1000)
check('a model call and its one retry fit inside the 120-second routes', MODEL_CLIENT.timeout * (MODEL_CLIENT.maxRetries + 1) < Math.min(table.ai, table.agent, table.colleges) * 1000)
check('translation fits inside its 60-second route, with no retry', MODEL_TRANSLATE.timeout < table.translate * 1000 && MODEL_TRANSLATE.maxRetries === 0)
check("the assistant's whole turn ends inside its route", AGENT_TURN_MS < table.agent * 1000 && AGENT_MIN_ROUND_MS < AGENT_TURN_MS)

// ── Every client the server makes uses those limits ─────────────────────────
const server = [...files('server'), ...files('api')]
const anthropic = server.filter((p) => read(p).split('\n').some((line) => line.includes('new Anthropic(') && !line.includes('...MODEL_CLIENT')))
check('every model client the server makes has the time limit', anthropic.length === 0, anthropic)
const supabase = read('server/supabase.ts')
const made = (supabase.match(/createClient<Database>\(/g) ?? []).length
const timed = (supabase.match(/fetch: timed/g) ?? []).length
check('every Supabase client the server makes has the time limit', made > 0 && made === timed, { made, timed })
check('no other file makes a Supabase client', server.filter((p) => p !== 'server/supabase.ts' && /createClient\(|createClient</.test(read(p))).length === 0)
check('every call to Google goes through the time limit', /timedFetch\(GOOGLE_CALL_MS\)/.test(read('server/google/config.ts')))
check('every call to Zoom goes through the time limit', /timedFetch\(ZOOM_CALL_MS\)/.test(read('server/zoom/config.ts')))
check('every call to Groq goes through the time limit', /timedFetch\(GROQ_CALL_MS,/.test(read('server/transcribe/groq.ts')))
const raw = server.filter((p) => !['server/timeouts.ts', 'server/google/config.ts', 'server/zoom/config.ts'].includes(p) && /(^|[^.\w])fetch\(/.test(read(p)))
check('nothing else on the server calls fetch directly', raw.length === 0, raw)
check("the assistant's rounds stop before the turn's time runs out", /turnEnds - Date\.now\(\) < AGENT_MIN_ROUND_MS/.test(read('server/agent/run.ts')) && /maxRetries: 0/.test(read('server/agent/run.ts')))

console.log(failed === 0 ? `\nAll ${count} reliability checks passed.` : `\n${failed} of ${count} reliability checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
