// Offline checks that a saved address is followed only when it is safe to
// follow: the rule itself, the screens that draw a link from stored data, and
// the store paths that save one. No keys and no network.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isGoogleConsentUrl, safeHref } from '../shared/safeUrl.js'

let failed = 0
let count = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  count++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `\n      ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

// ── The rule ────────────────────────────────────────────────────────────────

const REFUSED = [
  'javascript:alert(1)',
  'JavaScript:alert(1)',
  'JAVASCRIPT:alert(1)',
  '  javascript:alert(1)',
  '\u0000javascript:alert(1)',
  '\u001fjavascript:alert(1)',
  'java\tscript:alert(1)',
  'java\nscript:alert(1)',
  'java\rscript:alert(1)',
  'javascript&colon;alert(1)',
  '&#106;avascript:alert(1)',
  '&#x6A;avascript:alert(1)',
  'jav&#x09;ascript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'DATA:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  'vbscript:msgbox(1)',
  'file:///etc/passwd',
  'blob:https://example.org/uuid',
  'ftp://example.org/file',
  '//evil.example/path',
  '\\\\evil.example\\share',
  '/relative/path',
  'example.org',
  'https:',
  'https://',
  'mailto:',
  'https://exam\u2028ple.org',
  'https://exa\u0007mple.org/',
  '',
  ' ',
]
for (const url of REFUSED) check(`refused: ${JSON.stringify(url)}`, safeHref(url) === undefined, safeHref(url))
check('a value that is not a string is refused', [undefined, null, 1, {}, ['https://example.org']].every((v) => safeHref(v) === undefined))
check('an address over 4,000 characters is refused', safeHref(`https://example.org/${'a'.repeat(4000)}`) === undefined)

const KEPT: [string, string][] = [
  ['https://docs.google.com/document/d/abc/edit', 'https://docs.google.com/document/d/abc/edit'],
  ['HTTPS://Example.org/Path?q=1#top', 'https://example.org/Path?q=1#top'],
  ['  https://example.org/a  ', 'https://example.org/a'],
  ['https://exa\tmple.org/', 'https://example.org/'],
  ['https://example.org/\u0007', 'https://example.org/'],
  ['http://school.example.edu/page', 'http://school.example.edu/page'],
  ['mailto:counselor@example.com', 'mailto:counselor@example.com'],
  ['https://example.org/a?javascript:alert(1)', 'https://example.org/a?javascript:alert(1)'],
]
for (const [given, want] of KEPT) check(`kept: ${JSON.stringify(given)}`, safeHref(given) === want, safeHref(given))
check('http: can be refused where only https: is wanted', safeHref('http://example.org', { http: false }) === undefined && safeHref('https://example.org', { http: false }) === 'https://example.org/')
check('mailto: can be refused', safeHref('mailto:a@example.com', { mailto: false }) === undefined)

check('Connect Google goes to Google’s consent screen', isGoogleConsentUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=x'))
check('…or to this site’s own callback in development', isGoogleConsentUrl('http://localhost:5173/api/google?code=fake-code&state=s', 'http://localhost:5173'))
check('…and nowhere else', !isGoogleConsentUrl('https://accounts.google.com.evil.example/o/oauth2') && !isGoogleConsentUrl('https://evil.example/') && !isGoogleConsentUrl('javascript:alert(1)') && !isGoogleConsentUrl('http://accounts.google.com/o/oauth2') && !isGoogleConsentUrl('https://evil.example/api/google', 'http://localhost:5173') && !isGoogleConsentUrl('http://localhost:5173/app', 'http://localhost:5173'))

// ── The screens ─────────────────────────────────────────────────────────────
// Every file under src/ is read: a link drawn from stored data goes through ExternalLink,
// or (in a menu, or a button that opens a tab) through safeHref first.

const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (/\.(ts|tsx)$/.test(name) && !path.endsWith('database.types.ts')) files.push(path)
  }
}
walk(new URL('../src', import.meta.url).pathname)
walk(new URL('../shared', import.meta.url).pathname)
const sources = files.map((path) => ({ path: path.slice(path.indexOf('/src/') >= 0 ? path.indexOf('/src/') + 1 : path.indexOf('/shared/') + 1), text: readFileSync(path, 'utf8') }))

check('no screen writes HTML from a string', sources.every((s) => !/dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(s.text)), sources.filter((s) => /dangerouslySetInnerHTML|innerHTML\s*=/.test(s.text)).map((s) => s.path))
// A stored address is one held on a record: a task's attachment, a document, a folder, a handout.
const STORED = /<a\b[^>]*\bhref=\{\s*(a|doc|folder|content|attachment|link|file|item\.(url|driveUrl))\.(url|driveUrl)\s*\}/
check('no screen draws a raw <a href> from a stored address', sources.every((s) => !STORED.test(s.text)), sources.filter((s) => STORED.test(s.text)).map((s) => s.path))
const opens = sources.filter((s) => /window\.open\(/.test(s.text))
check('a new tab is opened only for an address that passed the rule', opens.every((s) => /safeHref\(/.test(s.text) && !/window\.open\([^)]*\.url\b/.test(s.text)), opens.map((s) => s.path))
check('…with no opener and no referrer', opens.every((s) => (s.text.match(/window\.open\([^)]*\)/g) ?? []).every((call) => /noopener/.test(call) && /noreferrer/.test(call))))
const blanks = sources.filter((s) => /target=["']_blank["']/.test(s.text))
check('every link that opens a new tab carries rel="noopener noreferrer"', blanks.every((s) => (s.text.match(/<a\b[^>]*target=["']_blank["'][^>]*>/g) ?? []).every((tag) => /rel=["']noopener noreferrer["']/.test(tag))), blanks.map((s) => s.path))
const menu = sources.find((s) => s.path.endsWith('files/browser/Menu.tsx'))
check('a menu item is a link only after the rule', Boolean(menu && /const href = item\.href \? safeHref\(item\.href\)/.test(menu.text) && !/href=\{item\.href\}/.test(menu.text)))
const google = sources.find((s) => s.path.endsWith('services/google.ts'))
check('Connect Google checks where it is sending the browser', Boolean(google && /isGoogleConsentUrl\(url/.test(google.text)))
const external = sources.find((s) => s.path.endsWith('components/ExternalLink.tsx'))
check('ExternalLink shows a refused address as text', Boolean(external && /if \(!safe\) return <span>/.test(external.text) && /rel="noopener noreferrer"/.test(external.text)))

// ── Text that ends up inside a database filter ──────────────────────────────
// The college searches put states, regions, program codes and ids inside PostgREST filter
// strings. Each is checked by its schema first; hostile text never reaches the filter.

const { searchCollegesInput } = await import('../server/collegeTools.js')
const { listPreferencesInput } = await import('../server/collegeListDrafts.js')
const HOSTILE = ['CA),id.gt.(0', 'CA,name.eq.x', 'C"', '*', '11*,name.eq.x', '11),or(id.gt.0', '%', 'a_b', "1107'", '1107;drop']
check('a state, region or program code with filter syntax in it is refused (college search)', HOSTILE.every((v) => !searchCollegesInput.safeParse({ states: [v] }).success && !searchCollegesInput.safeParse({ regions: [v] }).success && !searchCollegesInput.safeParse({ cipCodes: [v] }).success))
check('…and in a list draft’s preferences', HOSTILE.every((v) => !listPreferencesInput.safeParse({ states: [v] }).success && !listPreferencesInput.safeParse({ regions: [v] }).success))
check('…an id must be a number', !searchCollegesInput.safeParse({ unitids: ['1),id.gt.(0'] }).success && !listPreferencesInput.safeParse({ exclude: [{ unitid: '1)', name: 'x' }] }).success)
check('…while plain values pass', searchCollegesInput.safeParse({ states: ['CA'], regions: ['Far West'], cipCodes: ['11.07', '11'], unitids: [110635], name: 'St. Mary’s & co' }).success)
// The phone gateway's wake gate and the Drive lease put only a time the server made into their filters.
const wake = readFileSync(new URL('../server/phoneGateway/wake.ts', import.meta.url), 'utf8')
const drive = readFileSync(new URL('../server/google/driveFiles.ts', import.meta.url), 'utf8')
check('the wake gate’s filter holds only a time the server made', /const cutoff = new Date\(Date\.now\(\) - WAKE_GAP_MS\)\.toISOString\(\)/.test(wake) && /\.or\(`last_wake_at\.is\.null,last_wake_at\.lt\.\$\{cutoff\}`\)/.test(wake))
check('the Drive lease’s filter holds only a time the server made', /const nowIso = new Date\(startedAt\)\.toISOString\(\)/.test(drive) && /\.or\(`lease_until\.is\.null,lease_until\.lt\.\$\{nowIso\}`\)/.test(drive))

// ── The student's page takes https only ─────────────────────────────────────
const { STUDENT_WRITE } = await import('../shared/student.js')
const attach = (url: string) => STUDENT_WRITE.safeParse({ action: 'attach_link', taskId: '00000000-0000-4000-8000-000000000001', name: 'x', url, today: '2026-12-04' }).success
check('the student page’s server refuses an http: link', !attach('http://school.example.edu/page') && !attach('javascript:alert(1)') && !attach('data:text/html,x') && attach('https://docs.google.com/document/d/abc'))
const view = readFileSync(new URL('../src/screens/student/StudentView.tsx', import.meta.url), 'utf8')
check('…and the student page refuses one before sending, and draws an attachment only when it is https', /const href = safeHref\(.*\{ http: false, mailto: false \}\)/.test(view) && /<ExternalLink href=\{a\.url\} http=\{false\} mailto=\{false\}/.test(view))

// ── The store's save paths ──────────────────────────────────────────────────
// The store reads the build's settings (import.meta.env), which only Vite supplies.

globalThis.fetch = (async () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
const { createServer } = await import('vite')
const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
const { emptyAppData, useStore } = (await vite.ssrLoadModule('/src/store/store.ts')) as typeof import('../src/store/store')
const firm = { name: 'Alder & Vine', weeklyTextDay: 0, sortFilesAutomatically: true, counselorName: 'Sarah Lee', counselorFirstName: 'Sarah' }
useStore.setState({ account: { status: 'ready', userId: 'u', email: 'sarah@alderandvine.example', firmId: 'f', role: 'owner' }, load: 'ready', mode: 'firm', data: { ...emptyAppData(), firm } })
const studentId = useStore.getState().addStudent({ firstName: 'Rosa', lastName: 'Delgado', gradYear: 2027, school: 'Marlow Ridge High School', city: 'San Jose', preferredChannel: 'email' })
useStore.getState().addTask({ studentId, title: 'Upload the transcript', category: 'application', owner: 'student', dueDate: '2026-12-20' } as never)
const taskId = useStore.getState().data.tasks[0]?.id
check('the store has a task to attach to', Boolean(taskId))
useStore.getState().attachToTask(taskId, { kind: 'link', name: 'Bad', url: 'javascript:alert(1)' }, 'counselor')
useStore.getState().attachToTask(taskId, { kind: 'link', name: 'Bad', url: ' JaVa\tScRiPt:alert(1)' }, 'student')
check('a task keeps no attachment whose address may not be followed', useStore.getState().data.tasks[0].attachments.length === 0, useStore.getState().data.tasks[0].attachments)
useStore.getState().attachToTask(taskId, { kind: 'link', name: 'Essay', url: 'https://docs.google.com/document/d/abc' }, 'counselor')
check('…and keeps one that may', useStore.getState().data.tasks[0].attachments.map((a) => a.url).join() === 'https://docs.google.com/document/d/abc')
useStore.getState().attachToTask(taskId, { kind: 'link', name: 'Plain', url: 'http://school.example.edu/page' }, 'student')
check('a student’s own page attaches no http: link', useStore.getState().data.tasks[0].attachments.length === 1)
useStore.getState().attachToTask(taskId, { kind: 'link', name: 'Plain', url: 'http://school.example.edu/page' }, 'counselor')
check('…while a counselor’s link form still takes one, as it always has', useStore.getState().data.tasks[0].attachments.length === 2)
useStore.getState().addDocument({ studentId, name: 'A link', kind: 'other', category: 'other', addedBy: 'counselor', url: 'data:text/html,<script>alert(1)</script>' })
const saved = useStore.getState().data.documents.find((d) => d.name === 'A link')
check('a document saved as a link keeps no address that may not be followed', Boolean(saved) && saved?.url === undefined, saved)
await useStore.getState().whenSaved()
await vite.close()

console.log(failed === 0 ? `\nAll ${count} link checks passed.` : `\n${failed} of ${count} link checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
