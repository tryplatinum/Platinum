// The security headers every page is served with (vercel.json, mirrored in public/_headers for
// other static hosts), checked offline. Part of `npm run test:notes`.
//
// It fails when a required header is missing on any path, when the Content Security Policy
// loosens (eval, inline script, a wildcard or a bare scheme in script-src, plugins, framing,
// a changed base or form target), when index.html gains an inline script the policy has no hash
// for, or when the pieces that keep the policy quiet (Zod told not to compile, the build's
// one-project narrowing) stop doing their job.

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { headersFor } from './serve-dist'
import { connectOnlyTo } from '../vite.config'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`)
}

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
type Rule = { source: string; headers: { key: string; value: string }[] }
const vercel = JSON.parse(read('vercel.json')) as { headers: Rule[] }

/** Every directive of a policy, by name. */
export function directives(policy: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/)
    if (name) out.set(name.toLowerCase(), values)
  }
  return out
}

/** What is wrong with a policy, as sentences; empty when it is as strict as this app needs. */
export function policyFaults(policy: string | undefined, inlineScripts: string[]): string[] {
  if (!policy) return ['no Content-Security-Policy']
  const d = directives(policy)
  const faults: string[] = []
  const exactly = (name: string, value: string) => {
    if ((d.get(name) ?? []).join(' ') !== value) faults.push(`${name} is not ${value}`)
  }
  if (!d.has('default-src')) faults.push('no default-src')
  exactly('object-src', "'none'")
  exactly('base-uri', "'self'")
  exactly('frame-ancestors', "'none'")
  exactly('form-action', "'self'")
  const script = d.get('script-src') ?? d.get('default-src') ?? []
  for (const bad of ["'unsafe-eval'", "'unsafe-inline'", "'wasm-unsafe-eval'", "'unsafe-hashes'", '*', 'http:', 'https:', 'data:', 'blob:'])
    if (script.includes(bad)) faults.push(`script-src allows ${bad}`)
  if (script.some((s) => s.includes('*'))) faults.push('script-src has a wildcard host')
  for (const body of inlineScripts) {
    const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`
    if (!script.includes(hash)) faults.push(`script-src has no hash for an inline script (${hash})`)
  }
  for (const name of ['connect-src', 'frame-src', 'img-src', 'font-src'])
    if ((d.get(name) ?? []).some((s) => s === '*' || s === 'https:' || s === 'http:')) faults.push(`${name} allows any host`)
  return faults
}

const REQUIRED: Record<string, (value: string) => boolean> = {
  'Strict-Transport-Security': (v) => /max-age=(\d+)/.test(v) && Number(/max-age=(\d+)/.exec(v)![1]) >= 31536000,
  'X-Content-Type-Options': (v) => v === 'nosniff',
  'Referrer-Policy': (v) => v === 'strict-origin-when-cross-origin' || v === 'no-referrer',
  // The meeting recorder needs the microphone and the call's tab audio, on our own pages only, never a frame's.
  'Permissions-Policy': (v) => /\bmicrophone=\(self\)(,|$)/.test(v) && /\bdisplay-capture=\(self\)(,|$)/.test(v) && /\bgeolocation=\(\)/.test(v) && /\bpayment=\(\)/.test(v),
  'Cross-Origin-Opener-Policy': (v) => v === 'same-origin-allow-popups',
  'Content-Security-Policy': (v) => v.length > 0,
}

const inlineScripts = (html: string) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])
const indexScripts = inlineScripts(read('index.html'))

// ── Every path gets every header ────────────────────────────────────────────
const PATHS = ['/', '/signin', '/signup', '/app/today', '/app/students/123', '/s', '/s/abc', '/join', '/invoice', '/privacy', '/terms', '/me', '/phone-setup', '/assets/index-abc.js', '/api/ai', '/preview.html']
for (const path of PATHS) {
  const got = headersFor(path, vercel.headers)
  const missing = Object.keys(REQUIRED).filter((k) => !(k in got) || !REQUIRED[k](got[k]))
  check(`${path} has every required header`, missing.length === 0, missing.length ? missing : undefined)
}
check('a page opened from a secret link, or an invitation, sends no referrer', ['/s', '/s/abc', '/join', '/invoice'].every((p) => headersFor(p, vercel.headers)['Referrer-Policy'] === 'no-referrer'))
check('every other page sends only its origin to another site', headersFor('/app/today', vercel.headers)['Referrer-Policy'] === 'strict-origin-when-cross-origin')

// ── The policy itself ──────────────────────────────────────────────────────
const policy = headersFor('/', vercel.headers)['Content-Security-Policy']
check('the Content Security Policy is as strict as the app needs', policyFaults(policy, indexScripts).length === 0, policyFaults(policy, indexScripts))
check('it is enforced, not only reported', vercel.headers.some((r) => r.headers.some((h) => h.key === 'Content-Security-Policy')) && !vercel.headers.some((r) => r.headers.some((h) => h.key === 'Content-Security-Policy-Report-Only')))
check('index.html has exactly one inline script, and the policy carries its hash', indexScripts.length === 1)
check('preview.html has no inline script', inlineScripts(read('preview.html')).length === 0)
const d = directives(policy ?? '')
check('Google\'s loader is the one outside script', (d.get('script-src') ?? []).filter((s) => s.startsWith('https://')).join(' ') === 'https://apis.google.com')
check('only Google\'s Picker and Drive hosts may be framed, besides the app\'s own previews', (d.get('frame-src') ?? []).every((s) => ["'self'", 'blob:'].includes(s) || /^https:\/\/(docs|drive|accounts)\.google\.com$|^https:\/\/content\.googleapis\.com$/.test(s)))

// The check catches the loosenings it is for.
check('…a policy with eval is refused', policyFaults("default-src 'self'; script-src 'self' 'unsafe-eval'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'", []).some((f) => f.includes('unsafe-eval')))
check('…a wildcard script host is refused', policyFaults("default-src 'self'; script-src 'self' https://*.example.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'", []).length > 0)
check('…a bare * is refused', policyFaults("default-src 'self'; script-src *; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'", []).length > 0)
check('…an inline script with no hash is refused', policyFaults(policy, ['console.log(1)']).some((f) => f.includes('no hash')))
check('…the headers before this change were missing what is required', (() => {
  const before: Rule[] = [{ source: '/(s|join)', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] }]
  return Object.keys(REQUIRED).some((k) => !(k in headersFor('/app/today', before)))
})())

// ── Other static hosts get the same ────────────────────────────────────────
const netlify = read('public/_headers')
const global = Object.fromEntries((vercel.headers.find((r) => r.source === '/(.*)')?.headers ?? []).map((h) => [h.key, h.value]))
check('public/_headers carries the same headers for every page', Object.entries(global).every(([k, v]) => netlify.includes(`  ${k}: ${v}`)) && /^\/\*$/m.test(netlify))

// ── What keeps the policy quiet ────────────────────────────────────────────
const main = read('src/main.tsx')
check('Zod is told not to compile before anything else in the app runs', /^import '\.\/lib\/zodConfig'$/m.test(main) && main.indexOf("import './lib/zodConfig'") < main.indexOf('import '+"'@fontsource"))
check('…and in the preview', /^import '\.\/src\/lib\/zodConfig'$/m.test(read('preview.tsx')))
check('…through the setting Zod still reads', read('node_modules/zod/v4/core/core.js').includes('__zod_globalConfig') && read('src/lib/zodConfig.ts').includes('__zod_globalConfig'))
check('a build that knows its project narrows connections to it', connectOnlyTo('https://abcdefghij.supabase.co') === "connect-src 'self' blob: https://abcdefghij.supabase.co wss://abcdefghij.supabase.co")
check('…and adds nothing for a missing, plain-http or malformed address', [undefined, '', 'http://abc.supabase.co', 'not a url', 'https://a b.co'].every((u) => connectOnlyTo(u) === undefined))

// ── How many server functions ──────────────────────────────────────────────
// Vercel's plan deploys at most twelve functions, and every file in api/ is one, so a thirteenth fails the whole deployment.
const MAX_FUNCTIONS = 12
/** Every file Vercel would make a function of: anything in api/ but a name, or a folder, that starts with "_" or ".", and type declarations. */
const functionFiles = (dir: string): string[] =>
  readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true })
    .filter((e) => !e.name.startsWith('_') && !e.name.startsWith('.'))
    .flatMap((e) => (e.isDirectory() ? functionFiles(`${dir}/${e.name}`) : /\.(ts|tsx|js|mjs|cjs)$/.test(e.name) && !e.name.endsWith('.d.ts') ? [`${dir}/${e.name}`] : []))
const functions = functionFiles('api')
check(`api/ holds at most ${MAX_FUNCTIONS} function files`, functions.length > 0 && functions.length <= MAX_FUNCTIONS, `${functions.length}: ${functions.join(', ')}`)

console.log(failed === 0 ? `\nAll ${count} header checks passed.` : `\n${failed} of ${count} header checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
