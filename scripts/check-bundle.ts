// What the browser is sent must never hold a server setting. Run after `npm run build`:
// `npm run check:bundle`. It reads every file under `dist/` and fails when it finds
//   - the name of a setting the server reads (taken from `server/`, `api/` and `shared/`
//     each time, so a new setting is covered without editing this file), or
//   - something shaped like a server key (an Anthropic key, a Google client secret,
//     a Supabase service key or secret key, a private key block), or
//   - the value of a server setting present in this process or in `.env.local`.
// It prints the file and the kind of thing found, never what was found.
// `--self-test` plants one of each in a temporary folder and checks each is caught.

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SOURCES = ['server', 'api', 'shared']

/** Settings the browser build may mention by name: they say nothing about a key. */
const HARMLESS = new Set(['NODE_ENV', 'VERCEL'])

function filesUnder(dir: string, keep: (path: string) => boolean): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...filesUnder(path, keep))
    else if (keep(path)) out.push(path)
  }
  return out
}

/** Every setting name the server side reads, however it reads it. */
export function serverSettingNames(root = ROOT): string[] {
  const names = new Set<string>()
  const read = [
    /process\.env\.([A-Z][A-Z0-9_]+)/g,
    /process\.env\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\]/g,
    // a small reader such as env('GOOGLE_CLIENT_SECRET') or a schema key in server/env.ts
    /\b(?:env|readEnv|setting|required|optional)\(\s*['"]([A-Z][A-Z0-9_]+)['"]/g,
  ]
  for (const dir of SOURCES) {
    for (const file of filesUnder(join(root, dir), (p) => /\.tsx?$/.test(p))) {
      const text = readFileSync(file, 'utf8')
      for (const rx of read) for (const m of text.matchAll(rx)) names.add(m[1])
      if (/(^|\/)env\.ts$/.test(file)) {
        // server/env.ts: every UPPER_CASE key of its schema is a setting.
        for (const m of text.matchAll(/^\s*([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\s*:/gm)) names.add(m[1])
      }
    }
  }
  return [...names].filter((n) => !n.startsWith('VITE_') && !HARMLESS.has(n)).sort()
}

interface Shape {
  kind: string
  test: (text: string) => boolean
}

function decodeJwtRole(token: string): string | undefined {
  try {
    const body = token.split('.')[1]
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')).role
  } catch {
    return undefined
  }
}

const SHAPES: Shape[] = [
  { kind: 'an Anthropic key', test: (t) => /sk-ant-[A-Za-z0-9_-]{20,}/.test(t) },
  { kind: 'a Google client secret', test: (t) => /GOCSPX-[A-Za-z0-9_-]{20,}/.test(t) },
  { kind: 'a Google refresh token', test: (t) => /\b1\/\/0[A-Za-z0-9_-]{30,}/.test(t) },
  { kind: 'a Supabase secret key', test: (t) => /sb_secret_[A-Za-z0-9_-]{20,}/.test(t) },
  { kind: 'a private key block', test: (t) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t) },
  {
    kind: 'a Supabase service role token',
    test: (t) => [...t.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)].some((m) => decodeJwtRole(m[0]) === 'service_role'),
  },
]

/** Values of server settings known here: this process's environment and `.env.local`, if present. */
function knownValues(names: string[], root = ROOT): Map<string, string> {
  const values = new Map<string, string>()
  const local = join(root, '.env.local')
  const file = existsSync(local) ? readFileSync(local, 'utf8') : ''
  for (const name of names) {
    const fromFile = file.match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'\\r\\n]*)`, 'm'))?.[1]?.trim()
    for (const value of [process.env[name]?.trim(), fromFile]) {
      // Short values ("log", "on", "1", a model name) are settings, not secrets, and would match by chance.
      if (value && value.length >= 16) values.set(`the value of ${name}`, value)
    }
  }
  return values
}

export interface Hit {
  file: string
  kind: string
}

export function scan(dir: string, names: string[], values: Map<string, string>): Hit[] {
  const hits: Hit[] = []
  const nameRx = names.length ? new RegExp(`(?<![A-Za-z0-9_])(${names.map((n) => n.replace(/[^A-Z0-9_]/g, '')).join('|')})(?![A-Za-z0-9_])`, 'g') : null
  for (const file of filesUnder(dir, () => true)) {
    const text = readFileSync(file, 'latin1')
    const where = relative(dir, file)
    const seen = new Set<string>()
    const add = (kind: string) => {
      if (seen.has(kind)) return
      seen.add(kind)
      hits.push({ file: where, kind })
    }
    if (nameRx) for (const m of text.matchAll(nameRx)) add(`the setting name ${m[1]}`)
    for (const shape of SHAPES) if (shape.test(text)) add(shape.kind)
    for (const [kind, value] of values) if (text.includes(value)) add(kind)
  }
  return hits
}

/**
 * The preview's switches (`preview.html?empty=1&profile=…&offline=1…`) live in `preview.tsx` and the files it
 * imports, which only `preview.html` loads. The production build must hold neither that page nor any of them.
 */
export const PREVIEW_MARKERS = ['draftfail', 'drafthang', 'lastowner', '__preview', 'preview.backend', 'preview.history', 'preview.sample', 'preview.files']

export function previewHits(dir: string): Hit[] {
  const hits: Hit[] = []
  for (const file of filesUnder(dir, () => true)) {
    const where = relative(dir, file)
    if (/(^|\/)preview\.html$/.test(where)) hits.push({ file: where, kind: 'the preview page' })
    const text = readFileSync(file, 'latin1')
    for (const marker of PREVIEW_MARKERS) if (text.includes(marker)) hits.push({ file: where, kind: `the preview's ${marker}` })
  }
  return hits
}

function selfTest(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'check-bundle-'))
  // Built at run time so this file holds nothing shaped like a key.
  const fill = (n: number) => 'A1b2C3d4'.repeat(Math.ceil(n / 8)).slice(0, n)
  const jwt = (role: string) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ role, iss: 'x' })).toString('base64url'), 'Zz9Yy8Xx7'.repeat(5)].join('.')
  const planted: Record<string, string> = {
    'a.js': `const k = "${'sk-' + 'ant-' + fill(40)}"`,
    'b.js': `const s = "${'GOC' + 'SPX-' + fill(28)}"`,
    'c.js': `const t = "${jwt('service_role')}"`,
    'd.js': `const n = process.env.SUPABASE_SERVICE_ROLE_KEY`,
    'e.js': `${'-----BEGIN ' + 'PRIVATE KEY-----'}\n${fill(64)}`,
    'f.js': `const v = "${fill(30)}"`,
    'ok.js': `const anon = "${jwt('anon')}"; const env = process.env.NODE_ENV; const v = import.meta.env.VITE_SUPABASE_URL`,
  }
  for (const [name, text] of Object.entries(planted)) writeFileSync(join(dir, name), text)
  const hits = scan(dir, ['SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY'], new Map([['the value of TEST_SECRET', fill(30)]]))
  rmSync(dir, { recursive: true, force: true })
  const has = (file: string, kind: string) => hits.some((h) => h.file === file && h.kind === kind)
  const checks: [string, boolean][] = [
    ['an Anthropic key is caught', has('a.js', 'an Anthropic key')],
    ['a Google client secret is caught', has('b.js', 'a Google client secret')],
    ['a service role token is caught', has('c.js', 'a Supabase service role token')],
    ['a server setting name is caught', has('d.js', 'the setting name SUPABASE_SERVICE_ROLE_KEY')],
    ['a private key block is caught', has('e.js', 'a private key block')],
    ['a known value is caught', has('f.js', 'the value of TEST_SECRET')],
    ['the public anon token, NODE_ENV and a VITE_ name pass', !hits.some((h) => h.file === 'ok.js')],
    ['the names read from server/ include the service role key and the Anthropic key', serverSettingNames().includes('SUPABASE_SERVICE_ROLE_KEY') && serverSettingNames().includes('ANTHROPIC_API_KEY')],
    ['the names read from server/ include names read through a helper', serverSettingNames().includes('GOOGLE_CLIENT_SECRET') && serverSettingNames().includes('GOOGLE_TOKEN_KEY')],
    ['no VITE_ name is treated as a server setting', !serverSettingNames().some((n) => n.startsWith('VITE_'))],
    ['a preview switch or the preview page in the build is caught', (() => {
      const d = mkdtempSync(join(tmpdir(), 'check-preview-'))
      writeFileSync(join(d, 'preview.html'), '<html></html>')
      writeFileSync(join(d, 'x.js'), 'if (params.get("draftfail")) {}')
      writeFileSync(join(d, 'ok.js'), 'const empty = 1')
      const found = previewHits(d)
      rmSync(d, { recursive: true, force: true })
      return found.some((h) => h.file === 'preview.html') && found.some((h) => h.file === 'x.js') && !found.some((h) => h.file === 'ok.js')
    })()],
  ]
  let failed = 0
  for (const [name, ok] of checks) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
    if (!ok) failed++
  }
  console.log(failed ? `\n${failed} bundle self-checks FAILED.` : `\nAll ${checks.length} bundle self-checks passed.`)
  return failed === 0
}

if (process.argv.includes('--self-test')) {
  process.exit(selfTest() ? 0 : 1)
}

const dist = join(ROOT, 'dist')
if (!existsSync(dist)) {
  console.error('There is no dist/ folder. Run `npm run build` first.')
  process.exit(2)
}
const names = serverSettingNames()
const hits = [...scan(dist, names, knownValues(names)), ...previewHits(dist)]
if (hits.length) {
  console.error(`The browser build holds ${hits.length} thing(s) it must not:`)
  for (const h of hits) console.error(`  dist/${h.file}: ${h.kind}`)
  process.exit(1)
}
console.log(`The browser build holds no server setting and nothing of the preview: ${filesUnder(dist, () => true).length} files checked against ${names.length} setting names, ${SHAPES.length} key shapes and ${PREVIEW_MARKERS.length} preview markers.`)
