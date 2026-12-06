// Offline checks that the safe choice is the default:
//
//   * every script that writes to the linked Supabase project stops unless
//     ALLOW_LINKED_WRITES=1, says which project, and never prints a key;
//   * with no transport setting, every channel goes to the log transport;
//   * the switches made for local work (GOOGLE_FAKE, ZOOM_FAKE, PHONE_WAKE_FAKE,
//     ALLOW_LOG_TRANSPORT, VITE_AGENT_MOCK) cannot act on a production
//     deployment or in a production build.
//
// No network and no keys: the scripts are started in an empty folder, so no
// .env.local is read, and they stop before they connect to anything.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) console.log(`PASS  ${name}`)
  else {
    failed++
    console.log(`FAIL  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
  }
}

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const scriptsDir = join(root, 'scripts')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }

// ── Scripts that write to the linked project stop unless asked ──────────────
const HELPERS = new Set(['loadEnv.ts', 'linkedGuard.ts'])
const viaEnvFile = new Set(
  Object.values(pkg.scripts)
    .filter((command) => command.includes('--env-file'))
    .flatMap((command) => [...command.matchAll(/scripts\/([\w.-]+\.ts)/g)].map((m) => m[1]!)),
)
const firstImport = (text: string) => /^import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/m.exec(text)?.[1]
const linked: string[] = []
for (const name of readdirSync(scriptsDir).filter((n) => n.endsWith('.ts') && !HELPERS.has(n))) {
  const text = readFileSync(join(scriptsDir, name), 'utf8')
  const loadsKeys = /from '\.\/testAccounts\.js'|import '\.\/loadEnv\.js'/.test(text) || viaEnvFile.has(name) || name === 'testAccounts.ts'
  if (!loadsKeys) continue
  linked.push(name)
  check(`${name} imports the linked-project guard before anything else`, firstImport(text) === './linkedGuard.js', firstImport(text))
}
const named = ['test-isolation.ts', 'test-ai.ts', 'test-agent.ts', 'test-phone-claim.ts', 'import-colleges.ts', 'build-cip-programs.ts', 'testAccounts.ts']
check('every script known to write to the linked project is among them', named.every((n) => linked.includes(n)), named.filter((n) => !linked.includes(n)))

const tsx = import.meta.resolve('tsx')
const empty = mkdtempSync(join(tmpdir(), 'platinum-guard-'))
const KEY_VALUE = 'service-role-value-never-printed'
function run(file: string, extra: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['--import', tsx, file], {
    cwd: empty,
    encoding: 'utf8',
    timeout: 180_000,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', VITE_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_SERVICE_ROLE_KEY: KEY_VALUE, VITE_SUPABASE_ANON_KEY: 'anon-value', ...extra },
  })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

const stopped = run(join(scriptsDir, 'linkedGuard.ts'))
check('the guard stops without ALLOW_LINKED_WRITES=1', stopped.status === 2, stopped)
check('…and names the project it would touch', stopped.out.includes('abcdefghijklmnopqrst'), stopped.out)
check('…and never prints a key', !stopped.out.includes(KEY_VALUE) && !stopped.out.includes('anon-value'))
const allowed = run(join(scriptsDir, 'linkedGuard.ts'), { ALLOW_LINKED_WRITES: '1' })
check('with ALLOW_LINKED_WRITES=1 it lets the script go on, and still says which project', allowed.status === 0 && allowed.out.includes('abcdefghijklmnopqrst'), allowed)
const wrongValue = run(join(scriptsDir, 'linkedGuard.ts'), { ALLOW_LINKED_WRITES: 'true' })
check('any other value of ALLOW_LINKED_WRITES does not count', wrongValue.status === 2)

for (const name of named.filter((n) => n !== 'testAccounts.ts')) {
  const started = Date.now()
  const result = run(join(scriptsDir, name))
  check(`${name} stops before it does anything`, result.status === 2 && result.out.includes(`${name} writes to the Supabase project abcdefghijklmnopqrst`) && !result.out.includes(KEY_VALUE), { status: result.status, ms: Date.now() - started, out: result.out.slice(0, 200) })
}

// ── With no transport setting, nothing leaves ───────────────────────────────
for (const name of ['TRANSPORT', 'TRANSPORT_EMAIL', 'TRANSPORT_TEXT', 'ALLOW_LOG_TRANSPORT', 'VERCEL', 'VERCEL_ENV', 'NODE_ENV', 'GOOGLE_FAKE', 'PHONE_WAKE_FAKE', 'ZOOM_FAKE', 'GROQ_FAKE', 'PLATINUM_DEV_SERVER']) delete process.env[name]
const { getTransport } = await import('../server/transport/index.js')
const { LogTransport } = await import('../server/transport/log.js')
const channels = ['email', 'text', 'wechat', 'line', undefined] as const
check('with no transport setting at all, every channel uses the log transport', channels.every((channel) => getTransport(channel) instanceof LogTransport))

// ── Switches for local work do nothing in production ────────────────────────
const { env } = await import('../server/env.js')
const quiet = console.warn
console.warn = () => undefined
check('ALLOW_LOG_TRANSPORT is off when not set', env.logTransportAllowed() === false)
process.env.ALLOW_LOG_TRANSPORT = 'true'
check('ALLOW_LOG_TRANSPORT=true counts in local work', env.logTransportAllowed() === true)
process.env.VERCEL = '1'
process.env.VERCEL_ENV = 'preview'
check('…and on a preview deployment (staging)', env.logTransportAllowed() === true)
process.env.VERCEL_ENV = 'production'
check('…but never on the production deployment', env.logTransportAllowed() === false)
const { transportCaps } = await import('../server/agent/channels.js')
const caps = await transportCaps('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
check('so on production the log transport cannot make email or text look sendable', caps.email.ok === false && caps.text.ok === false, caps)
delete process.env.ALLOW_LOG_TRANSPORT

const { fakeMode } = await import('../server/google/config.js')
const { fakeMode: zoomFake } = await import('../server/zoom/config.js')
const { wakeFake } = await import('../server/phoneGateway/wake.js')
const { groqFakeMode: groqFake } = await import('../server/transcribe/groq.js')
const throws = (fn: () => unknown) => {
  try {
    fn()
    return false
  } catch {
    return true
  }
}
process.env.GOOGLE_FAKE = '1'
process.env.PHONE_WAKE_FAKE = '1'
process.env.ZOOM_FAKE = '1'
process.env.GROQ_FAKE = '1'
check('GOOGLE_FAKE=1 on a deployment refuses to run', throws(() => fakeMode()))
check('PHONE_WAKE_FAKE=1 on a deployment refuses to run', throws(() => wakeFake()))
check('ZOOM_FAKE=1 on a deployment refuses to run', throws(() => zoomFake()))
check('GROQ_FAKE=1 on a deployment refuses to run', throws(() => groqFake()))
delete process.env.VERCEL
delete process.env.VERCEL_ENV
check('…and outside the dev server too', throws(() => fakeMode()) && throws(() => wakeFake()) && throws(() => zoomFake()) && throws(() => groqFake()))
process.env.PLATINUM_DEV_SERVER = '1'
check('…they work only under npm run dev', fakeMode() === true && wakeFake() === true && zoomFake() === true && groqFake() === true)
for (const name of ['GOOGLE_FAKE', 'PHONE_WAKE_FAKE', 'ZOOM_FAKE', 'GROQ_FAKE', 'PLATINUM_DEV_SERVER']) delete process.env[name]
console.warn = quiet

const agentClient = readFileSync(join(root, 'src/services/agentClient.ts'), 'utf8')
check('the canned assistant (VITE_AGENT_MOCK) is refused in a production build', /AGENT_MOCK = import\.meta\.env\.VITE_AGENT_MOCK === 'true' && !import\.meta\.env\.PROD/.test(agentClient) && !/import\.meta\.env\.VITE_AGENT_MOCK === 'true' \?/.test(agentClient))

console.log(failed === 0 ? `\nAll ${count} safe-default checks passed.` : `\n${failed} of ${count} safe-default checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
