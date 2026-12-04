// Offline checks for the server's front door: its settings (server/env.ts),
// the one request handler every route goes through (server/http.ts), and the
// rate limit (server/rateLimit.ts with the take_rate_limit function).
// No network, no keys, no database but the in-memory stand-in.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { MissingSetting, PLATFORM, SCRIPT_ONLY, SETTINGS, env, requireSettings, setting } from '../server/env.js'

let failed = 0
let count = 0
export function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) console.log(`PASS  ${name}`)
  else {
    failed++
    console.log(`FAIL  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
  }
}

const root = new URL('..', import.meta.url).pathname
const filesUnder = (dir: string): string[] =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name)
    return statSync(join(root, path)).isDirectory() ? filesUnder(path) : path.endsWith('.ts') ? [path] : []
  })

// ── Settings: one read of process.env, and .env.example agrees with it ──────
{
  const server = [...filesUnder('api'), ...filesUnder('server')]
  const readers = server.filter((file) => file !== join('server', 'env.ts') && /process\.env/.test(readFileSync(join(root, file), 'utf8')))
  check('no file under api/ or server/ reads process.env except server/env.ts', readers.length === 0, readers)

  const example = readFileSync(join(root, '.env.example'), 'utf8')
  const listed = [...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1])
  const serverNames = listed.filter((name) => !name.startsWith('VITE_') && !(SCRIPT_ONLY as readonly string[]).includes(name))
  const known = Object.keys(SETTINGS)
  check('every setting server/env.ts reads is in .env.example', known.every((name) => listed.includes(name)), known.filter((name) => !listed.includes(name)))
  check('every server name in .env.example is read through server/env.ts', serverNames.every((name) => known.includes(name)), serverNames.filter((name) => !known.includes(name)))
  check('no setting in server/env.ts is a browser (VITE_) name', known.every((name) => !name.startsWith('VITE_')))
  check('the platform names are not hand-set in .env.example', PLATFORM.every((name) => !listed.includes(name)))

  const saved = { ...process.env }
  try {
    process.env.ANTHROPIC_MODEL = '  claude-test  '
    check('a value is trimmed', env.anthropicModel() === 'claude-test')
    process.env.ANTHROPIC_MODEL = 'bad\u0001value'
    check('a value with a control character is treated as not set', env.anthropicModel() === '')
    process.env.ANTHROPIC_MODEL = 'x'.repeat(9000)
    check('a value over 8,192 characters is treated as not set', env.anthropicModel() === '')
    delete process.env.SUPABASE_URL
    process.env.VITE_SUPABASE_URL = 'https://public.example'
    check('SUPABASE_URL falls back to the public VITE_ name', env.supabaseUrl() === 'https://public.example')
    process.env.AGENT_DAILY_LIMIT = 'lots'
    check('a number that does not read as one keeps its default', env.agentDailyLimit() === 200)
    process.env.AGENT_DAILY_LIMIT = '12.7'
    check('a number is rounded down as before', env.agentDailyLimit() === 12)
    process.env.GMAIL_REPLIES = 'yes'
    check('GMAIL_REPLIES is on only when it says on', !env.gmailReplies())
    delete process.env.SUPABASE_SERVICE_ROLE_KEY
    process.env.ANTHROPIC_API_KEY = 'secret-value-for-test'
    let named = ''
    try {
      requireSettings('ANTHROPIC_API_KEY', 'SUPABASE_SERVICE_ROLE_KEY')
    } catch (error) {
      named = error instanceof MissingSetting ? error.message : ''
    }
    check('a missing setting is named, and a present one is not', named.includes('SUPABASE_SERVICE_ROLE_KEY') && !named.includes('ANTHROPIC_API_KEY'), named)
    check('the message never holds a value', !named.includes('secret-value-for-test'))
    check('setting() reads the live value each time', ((process.env.TRANSPORT = 'LOG'), env.transport() === 'log') && ((process.env.TRANSPORT = ''), setting('TRANSPORT') === ''))
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
    Object.assign(process.env, saved)
  }
}

export function done() {
  console.log(failed === 0 ? `\nAll ${count} front door checks passed.` : `\n${failed} of ${count} front door checks FAILED.`)
  process.exit(failed === 0 ? 0 : 1)
}

done()
