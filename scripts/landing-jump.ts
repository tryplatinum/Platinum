// A browser check of the landing page's scroll engine: does the pinned theater
// ever jump? NOT part of test:notes. No new dependency: it finds a Chromium
// already on this machine, starts it headless and talks the DevTools protocol
// over Node's own WebSocket (Node 22+).
//
//   npm run build && npm run serve:dist            (in another terminal)
//   node --import tsx scripts/landing-jump.ts [url] [--out folder] [--only desktop|mobile] [--full] [--rate 6]
//
//   url      default http://localhost:4173/ (scripts/serve-dist.ts)
//   --out    where the frames, contact sheets and log go (default: a new folder under the OS temp dir)
//   --full   also, at both viewports: hidden scenes leak nothing and nothing covers the live scene's
//            controls; every scene arrives after bottom → top with no transition running; a real Tab
//            and Shift+Tab walk reaches every control in order, visible and on top (screenshots of
//            first paint, top after a visit, each arrival and two focused controls go to --out).
//            Then the fling test, the anchors, reduced motion and the overflow widths. Needs a .theater.
//   --only   desktop or mobile limits the sweeps and the per-viewport checks; none skips the sweeps
//   CHROME   environment variable: the browser to use, instead of looking for one
//
// For each viewport (1440×900, and 390×844 as a phone with touch) it throttles
// the CPU six times, records a screencast, sends a 60px wheel event every 16ms
// from the top to the bottom and back up, and logs once an animation frame in
// the page: scrollY, the document's height and the `.theater`'s top and height.
// It asserts: while main is pinned the theater's top is 0 and its height is the
// viewport's in every frame; scrollY never decreases while scrolling down; the
// document's height never changes. The frames are laid out as a contact sheet
// (contact-<viewport>.html, and a .png of it) in the output folder.
//
// Against a page with no `.theater` (main's build, the old engine) it tracks
// the <section> at the viewport's centre instead and counts the frames where
// that section moved back down while the page scrolled down (a slip and snap).
// It says so in its output. A page that is not the landing page at all (an error
// page, an empty build, nothing to scroll) stops the run with exit code 2.

import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ease, frameAt, layoutTimeline, settledAt } from '../src/landing/engine/timeline.js'
import { SCENES, SCENE_ORDER } from '../src/landing/story.js'
import type { SceneId } from '../src/landing/contract.js'

// ── Arguments ────────────────────────────────────────────────────────────────

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  if (i < 0) return undefined
  const value = args[i + 1]
  args.splice(i, 2)
  return value
}
const out = resolve(flag('--out') ?? mkdtempSync(join(tmpdir(), 'landing-jump-')))
const only = flag('--only')
const rate = Number(flag('--rate') ?? 6)
const full = args.includes('--full')
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:4173/'
mkdirSync(out, { recursive: true })

let failures = 0
let checks = 0
function check(name: string, pass: boolean, detail = '') {
  checks++
  if (!pass) failures++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ── The browser ──────────────────────────────────────────────────────────────

function findBrowser(): string {
  if (process.env.CHROME) {
    if (existsSync(process.env.CHROME)) return process.env.CHROME
    throw new Error(`CHROME is set to ${process.env.CHROME}, which does not exist`)
  }
  const found: string[] = []
  const pw = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright') : join(process.env.HOME ?? '', process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')
  if (existsSync(pw)) {
    const dirs = readdirSync(pw)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    for (const d of dirs) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium']) found.push(join(pw, d, rel))
    }
  }
  const pf = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean) as string[]
  for (const base of pf) found.push(join(base, 'Google/Chrome/Application/chrome.exe'), join(base, 'Microsoft/Edge/Application/msedge.exe'))
  found.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge')
  const hit = found.find((p) => existsSync(p))
  if (!hit) throw new Error('No Chromium, Chrome or Edge found. Set CHROME to a browser executable.')
  return hit
}

async function launch(): Promise<{ proc: ChildProcess; ws: string; profile: string }> {
  const exe = findBrowser()
  const profile = mkdtempSync(join(tmpdir(), 'landing-jump-profile-'))
  console.log(`Browser: ${exe}`)
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const ws = await new Promise<string>((ok, fail) => {
    let text = ''
    const timer = setTimeout(() => fail(new Error(`The browser did not open a DevTools port:\n${text}`)), 20000)
    proc.stderr!.on('data', (chunk: Buffer) => {
      text += chunk.toString()
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(text)
      if (m) {
        clearTimeout(timer)
        ok(m[1])
      }
    })
    proc.on('exit', (code) => fail(new Error(`The browser exited (${code}):\n${text}`)))
  })
  return { proc, ws, profile }
}

// ── A small DevTools protocol client ─────────────────────────────────────────

type Params = Record<string, unknown>
interface Message {
  id?: number
  method?: string
  params?: Params
  result?: Params
  error?: { message: string }
  sessionId?: string
}

class Cdp {
  private next = 1
  private waiting = new Map<number, { ok: (v: Params) => void; fail: (e: Error) => void }>()
  private listeners: ((m: Message) => void)[] = []
  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as Message
      if (m.id !== undefined) {
        const w = this.waiting.get(m.id)
        this.waiting.delete(m.id)
        if (m.error) w?.fail(new Error(m.error.message))
        else w?.ok(m.result ?? {})
      } else for (const l of this.listeners) l(m)
    })
  }
  static open(address: string) {
    const ws = new WebSocket(address)
    return new Promise<Cdp>((ok, fail) => {
      ws.addEventListener('open', () => ok(new Cdp(ws)))
      ws.addEventListener('error', () => fail(new Error(`Could not connect to ${address}`)))
    })
  }
  send(method: string, params: Params = {}, sessionId?: string): Promise<Params> {
    const id = this.next++
    this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise((ok, fail) => this.waiting.set(id, { ok, fail }))
  }
  on(listener: (m: Message) => void) {
    this.listeners.push(listener)
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener)
    }
  }
  close() {
    this.ws.close()
  }
}

class Page {
  constructor(
    private cdp: Cdp,
    readonly session: string,
  ) {}
  send(method: string, params: Params = {}) {
    return this.cdp.send(method, params, this.session)
  }
  on(method: string, fn: (p: Params) => void) {
    return this.cdp.on((m) => {
      if (m.sessionId === this.session && m.method === method) fn(m.params ?? {})
    })
  }
  once(method: string, timeout = 30000) {
    return new Promise<Params>((ok, fail) => {
      const timer = setTimeout(() => {
        off()
        fail(new Error(`Timed out waiting for ${method}`))
      }, timeout)
      const off = this.on(method, (p) => {
        clearTimeout(timer)
        off()
        ok(p)
      })
    })
  }
  async eval<T>(expression: string): Promise<T> {
    const r = (await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }
    if (r.exceptionDetails) throw new Error(`In the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expression.slice(0, 200)}`)
    return r.result.value
  }
  async goto(address: string) {
    const loaded = this.once('Page.loadEventFired')
    await this.send('Page.navigate', { url: address })
    await loaded
    // The landing page is a lazy chunk: wait for its sections (a dev server can take a while).
    if (/^https?:/.test(address)) {
      const end = Date.now() + 20000
      while (Date.now() < end && !(await this.eval<boolean>(`!!document.querySelector('.lt section')`))) await sleep(100)
      // A page that is not the landing page (an error page, a 403, an empty build) is a failure, never a pass.
      const shape = await this.eval<{ sections: number; tall: boolean; title: string }>(
        `({ sections: document.querySelectorAll('.lt section').length, tall: document.documentElement.scrollHeight > innerHeight + 1, title: document.title })`,
      )
      if (shape.sections === 0) throw new Error(`${address} shows no landing page: no .lt section after 20s (title "${shape.title}")`)
      if (!shape.tall) throw new Error(`${address}: the document is no taller than the viewport, so there is nothing to scroll`)
    }
    await this.eval('document.fonts.ready.then(() => 1)')
    await this.frames(4)
    await sleep(300)
  }
  /** Waits for n animation frames in the page. */
  frames(n = 2) {
    return this.eval(`new Promise(r => { let k = ${n}; const f = () => (--k ? requestAnimationFrame(f) : r(1)); requestAnimationFrame(f) })`)
  }
  /** Waits until scrollY has not changed for `quiet` ms (smooth scrolling has ended). */
  async settle(quiet = 400, max = 8000) {
    const end = Date.now() + max
    let last = -1
    let since = Date.now()
    while (Date.now() < end) {
      const y = await this.eval<number>('scrollY')
      if (y !== last) {
        last = y
        since = Date.now()
      } else if (Date.now() - since >= quiet) break
      await sleep(50)
    }
    await this.frames(3)
  }
}

// ── What the page logs once an animation frame ───────────────────────────────

const RECORDER = `(() => {
  if (window.__jump) return
  const log = []
  let on = false, phase = ''
  const tick = () => {
    if (!on) return
    const theater = document.querySelector('.lt .theater')
    let top = NaN, h = NaN, pinned = false, fallback = !theater, id = ''
    if (theater) {
      const r = theater.getBoundingClientRect(), m = theater.parentElement.getBoundingClientRect()
      top = r.top; h = r.height
      pinned = m.top <= 0 && m.bottom >= innerHeight
    } else {
      const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2)
      const s = at && at.closest('section')
      if (s) { const r = s.getBoundingClientRect(); top = r.top; h = r.height; id = s.id || s.className }
    }
    log.push({ t: performance.now(), phase, y: scrollY, sh: document.documentElement.scrollHeight, vh: innerHeight, top, h, pinned, fallback, id })
    requestAnimationFrame(tick)
  }
  window.__jump = {
    start(p) { phase = p; if (!on) { on = true; requestAnimationFrame(tick) } },
    phase(p) { phase = p },
    stop() { on = false; return log.splice(0) },
  }
})()`

interface Row {
  t: number
  phase: string
  y: number
  sh: number
  vh: number
  top: number
  h: number
  pinned: boolean
  fallback: boolean
  id: string
}

interface Viewport {
  name: string
  width: number
  height: number
  mobile: boolean
}
const VIEWPORTS: Viewport[] = [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
]

async function setViewport(page: Page, vp: Viewport) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile })
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile, maxTouchPoints: vp.mobile ? 5 : 1 })
}

// ── The sweep ────────────────────────────────────────────────────────────────

async function sweep(page: Page, vp: Viewport) {
  console.log(`\n── ${vp.name} ${vp.width}×${vp.height}${vp.mobile ? ' (phone, touch)' : ''}, CPU ÷${rate} ──`)
  await setViewport(page, vp)
  await page.goto(url)
  await page.eval('scrollTo(0, 0)')
  await page.frames(3)
  await page.send('Emulation.setCPUThrottlingRate', { rate })

  const frames: { data: string; y: number; t: number }[] = []
  const offFrame = page.on('Page.screencastFrame', (p) => {
    const meta = p.metadata as { scrollOffsetY?: number; timestamp?: number }
    frames.push({ data: String(p.data), y: meta.scrollOffsetY ?? NaN, t: meta.timestamp ?? 0 })
    void page.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => undefined)
  })
  await page.send('Page.startScreencast', { format: 'jpeg', quality: 55, maxWidth: Math.min(vp.width, 720), maxHeight: Math.min(vp.height, 720), everyNthFrame: 1 })
  await page.eval(`window.__jump.start('down')`)

  const wheel = async (deltaY: number, done: () => Promise<boolean>) => {
    let k = 0
    const t0 = Date.now()
    for (;;) {
      void page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(vp.width / 2), y: Math.round(vp.height / 2), deltaX: 0, deltaY, pointerType: 'mouse' }).catch(() => undefined)
      k++
      if (k % 20 === 0 && (await done())) break
      if (k > 4000) throw new Error('The sweep did not reach its end')
      const wait = t0 + k * 16 - Date.now()
      if (wait > 0) await sleep(wait)
    }
    return k
  }
  const atBottom = () => page.eval<boolean>('scrollY >= document.documentElement.scrollHeight - innerHeight - 1')
  const atTop = () => page.eval<boolean>('scrollY <= 0')
  const down = await wheel(60, atBottom)
  await sleep(500)
  await page.eval(`window.__jump.phase('up')`)
  const up = await wheel(-60, atTop)
  await sleep(500)
  const log = await page.eval<Row[]>('window.__jump.stop()')
  await page.send('Page.stopScreencast')
  offFrame()
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 })

  // ── Assertions ──
  if (log.length === 0) throw new Error(`${vp.name}: the page logged no animation frame during the sweep`)
  const fallback = log.some((r) => r.fallback)
  if (fallback) console.log('NOTE  no .theater on this page: tracking the <section> at the viewport’s centre instead (the old engine).')
  console.log(`      ${down} wheel events down, ${up} up; ${log.length} animation frames logged; ${frames.length} screencast frames`)
  if (!fallback) {
    const pinned = log.filter((r) => r.pinned)
    const maxTop = Math.max(0, ...pinned.map((r) => Math.abs(r.top)))
    const maxH = Math.max(0, ...pinned.map((r) => Math.abs(r.h - r.vh)))
    check(`${vp.name}: while main is pinned the theater’s top is 0 in every frame`, pinned.length > 0 && maxTop === 0, `${pinned.length} pinned frames, max |top| ${maxTop}px`)
    check(`${vp.name}: while main is pinned the theater is exactly the viewport’s height`, pinned.length > 0 && maxH < 0.01, `max |height − viewport| ${maxH}px`)
  } else {
    // A section that moves back down while the page scrolls down slipped and snapped back.
    let snaps = 0
    let held = 0
    for (let i = 1; i < log.length; i++) {
      const a = log[i - 1]
      const b = log[i]
      if (a.phase !== 'down' || b.phase !== 'down' || a.id !== b.id || !a.id) continue
      if (b.y > a.y && b.top > a.top + 0.5) snaps++
      if (Math.abs(b.top) < 0.5) held++
    }
    const tracked = log.filter((r) => r.id).length
    check(`${vp.name}: the section in view never moves back down while scrolling down (fallback tracking)`, tracked > 0 && snaps === 0, `${tracked} frames tracked a section, ${snaps} moved back, ${held} held at top 0`)
  }
  const downRows = log.filter((r) => r.phase === 'down')
  let backwards = 0
  for (let i = 1; i < downRows.length; i++) if (downRows[i].y < downRows[i - 1].y) backwards++
  check(`${vp.name}: scrollY never decreases during the down sweep`, backwards === 0 && downRows.length > 0, `${downRows.length} frames, ${backwards} backwards`)
  const heights = new Set(log.map((r) => r.sh))
  check(`${vp.name}: the document’s height never changes during the sweep`, heights.size === 1, [...heights].join(', ') + 'px')

  // ── The contact sheet ──
  const dir = join(out, vp.name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  frames.forEach((f, i) => writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(f.data, 'base64')))
  writeFileSync(join(out, `log-${vp.name}.json`), JSON.stringify(log))
  const cols = vp.mobile ? 12 : 8
  const cellW = vp.mobile ? 120 : 220
  const html = `<!DOCTYPE html><meta charset="utf-8"><title>Landing sweep: ${vp.name}</title>
<style>body{margin:0;background:#222;color:#ddd;font:11px/1.2 system-ui}h1{font-size:14px;margin:8px}.g{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:4px;padding:4px}
figure{margin:0;position:relative}img{display:block;width:100%;outline:1px solid #f0f}figcaption{position:absolute;left:2px;top:2px;background:rgba(0,0,0,.7);padding:1px 3px}</style>
<h1>${url} · ${vp.name} ${vp.width}×${vp.height} · CPU ÷${rate} · ${frames.length} frames (magenta outline = the viewport's edge)</h1>
<div class="g">${frames.map((f, i) => `<figure><img src="${vp.name}/f${String(i).padStart(4, '0')}.jpg" alt=""><figcaption>${i} · y ${Math.round(f.y)}</figcaption></figure>`).join('')}</div>`
  const sheet = join(out, `contact-${vp.name}.html`)
  writeFileSync(sheet, html)
  // A picture of the sheet, for anyone who cannot open the HTML. The first 160 frames.
  await page.send('Emulation.setDeviceMetricsOverride', { width: cols * (cellW + 4) + 4, height: 900, deviceScaleFactor: 1, mobile: false })
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await page.goto(pathToFileURL(sheet).href)
  const shot = (await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: cols * (cellW + 4) + 4, height: Math.min(await page.eval<number>('document.documentElement.scrollHeight'), 7000), scale: 1 } })) as { data: string }
  writeFileSync(join(out, `contact-${vp.name}.png`), Buffer.from(shot.data, 'base64'))
  console.log(`      contact sheet: ${sheet}`)
}

// ── The fuller checks (new engine only) ──────────────────────────────────────

const SCENE_STATE = `(() => {
  const main = document.querySelector('.lt main'), theater = document.querySelector('.lt .theater')
  return {
    y: scrollY, mainTop: main.getBoundingClientRect().top + scrollY, vh: theater.offsetHeight,
    still: document.querySelector('.lt').hasAttribute('data-still'),
    scenes: [...document.querySelectorAll('.lt .act')].map(s => ({ id: s.id, live: s.hasAttribute('data-live'), done: s.hasAttribute('data-done'),
      step: s.getAttribute('data-step'), in: s.style.getPropertyValue('--in'), out: s.style.getPropertyValue('--out'), p: s.style.getPropertyValue('--p'),
      vis: getComputedStyle(s).visibility, top: s.getBoundingClientRect().top + scrollY, h: s.offsetHeight })),
    active: document.activeElement && document.activeElement.id,
  }
})()`
interface State {
  y: number
  mainTop: number
  vh: number
  still: boolean
  scenes: { id: SceneId; live: boolean; done: boolean; step: string | null; in: string; out: string; p: string; vis: string; top: number; h: number }[]
  active: string | null
}

function expected(state: State) {
  const timeline = layoutTimeline(
    state.scenes.map((s) => SCENES[s.id]),
    state.vh,
  )
  return { timeline, frame: frameAt(timeline, state.y - state.mainTop) }
}

async function fling(page: Page) {
  console.log('\n── fling: random jumps across the page (desktop) ──')
  await setViewport(page, VIEWPORTS[0])
  await page.goto(url)
  const max = await page.eval<number>('document.documentElement.scrollHeight - innerHeight')
  let rnd = 7
  const random = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647
  let bad = 0
  let first = ''
  const n = 120
  for (let i = 0; i < n; i++) {
    const y = i % 10 === 9 ? (i % 20 === 9 ? 0 : max) : Math.round(random() * max)
    await page.eval(`scrollTo({ top: ${y}, behavior: 'instant' })`)
    await page.frames(2)
    const s = await page.eval<State>(SCENE_STATE)
    const { frame } = expected(s)
    const live = s.scenes.filter((x) => x.live).length
    const errs: string[] = []
    if (live < 1 || live > 2) errs.push(`${live} live`)
    s.scenes.forEach((sc, k) => {
      const f = frame[k]
      if (sc.live !== f.live) errs.push(`${sc.id} live ${sc.live}, want ${f.live}`)
      if (sc.live !== (sc.vis === 'visible')) errs.push(`${sc.id} visibility ${sc.vis}`)
      if (!f.live) return
      const want = { in: ease(f.arrived).toFixed(3), out: f.covered.toFixed(3), p: f.progress.toFixed(3), step: String(f.step), done: f.arrived >= 1 }
      if (sc.in !== want.in || sc.out !== want.out || sc.p !== want.p || sc.step !== want.step || sc.done !== want.done) errs.push(`${sc.id} ${JSON.stringify({ in: sc.in, out: sc.out, p: sc.p, step: sc.step, done: sc.done })} want ${JSON.stringify(want)}`)
    })
    if (errs.length) {
      bad++
      first ||= `y ${s.y}: ${errs.join('; ')}`
    }
  }
  check(`fling: after ${n} random jumps every scene’s data-live, --in, --out, --p, data-step and data-done match the timeline`, bad === 0, bad ? `${bad} bad, first: ${first}` : `${n} positions`)
}

const LINKS: [string, SceneId][] = [
  ['.lt-skip', 'reply'],
  ['header a[href="#after"]', 'after'],
  ['header a[href="#caseload"]', 'caseload'],
  ['header a[href="#essays"]', 'essays'],
  ['header a[href="#firm"]', 'firm'],
  ['header a.btn[href="#reply"]', 'reply'],
  ['header a[href="#top"]', 'top'],
]

async function anchors(page: Page, label: string, reduce: boolean) {
  for (const [selector, id] of LINKS) {
    // Start from somewhere else each time.
    const from = id === 'top' ? 'document.documentElement.scrollHeight / 2' : '0'
    await page.eval(`scrollTo({ top: ${from}, behavior: 'instant' })`)
    await page.frames(3)
    await page.eval(`document.querySelector(${JSON.stringify(selector)}).click()`)
    await page.settle()
    const s = await page.eval<State>(SCENE_STATE)
    const me = s.scenes.find((x) => x.id === id)!
    if (reduce) {
      const max = await page.eval<number>('document.documentElement.scrollHeight - innerHeight')
      const landed = Math.abs(s.y - Math.min(max, me.top)) <= 1
      check(`${label}: ${selector} lands on #${id} and focuses it`, landed && s.active === id, `scrollY ${s.y}, section at ${Math.round(me.top)}, focus ${s.active}`)
    } else {
      const { timeline, frame } = expected(s)
      const k = s.scenes.findIndex((x) => x.id === id)
      const want = Math.round(s.mainTop + settledAt(timeline, k))
      check(
        `${label}: ${selector} lands on #${id} settled (--in 1, data-done, alone) and focuses it`,
        me.in === '1.000' && me.done && me.live && s.scenes.filter((x) => x.live).length === 1 && Math.abs(s.y - want) <= 1 && s.active === id && frame[k].live,
        `scrollY ${s.y} (want ${want}), --in ${me.in}, step ${me.step}, focus ${s.active}`,
      )
    }
  }
}

async function fuller(page: Page) {
  for (const vp of VIEWPORTS) {
    if (only && only !== vp.name && only !== 'none') continue
    await leaks(page, vp)
    await arrivals(page, vp)
    await keyboard(page, vp)
  }
  await fling(page)

  console.log('\n── anchors and the skip link (desktop) ──')
  await setViewport(page, VIEWPORTS[0])
  await page.goto(url)
  await anchors(page, 'anchors', false)
  for (const id of ['essays', 'reply'] as SceneId[]) {
    await page.goto('about:blank')
    await page.goto(`${url.split('#')[0]}#${id}`)
    await page.settle()
    const s = await page.eval<State>(SCENE_STATE)
    const me = s.scenes.find((x) => x.id === id)!
    check(`a #${id} in the address on load lands there settled and focused`, me.in === '1.000' && me.done && s.active === id, `scrollY ${s.y}, --in ${me.in}, focus ${s.active}`)
  }

  console.log('\n── reduced motion ──')
  await page.goto(url.split('#')[0])
  // Watch every frame across the switch: once data-still is on, no section may be hidden, and no section or
  // descendant may be holding its old visibility in a running transition.
  const SWITCH_WATCH = `new Promise(done => {
    const rows = []
    let k = 0
    const look = () => {
      const acts = [...document.querySelectorAll('.lt .act')]
      const still = document.querySelector('.lt').hasAttribute('data-still')
      const hidden = acts.filter(a => getComputedStyle(a).visibility !== 'visible').map(a => a.id)
      const vis = acts.flatMap(a => a.getAnimations({ subtree: true })).filter(t => t instanceof CSSTransition && t.transitionProperty === 'visibility' && t.playState === 'running').length
      rows.push({ k, still, hidden, vis })
      if (++k < 12) requestAnimationFrame(look); else done(rows)
    }
    requestAnimationFrame(look)
  })`
  const watching = page.eval<{ k: number; still: boolean; hidden: string[]; vis: number }[]>(SWITCH_WATCH)
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const watched = await watching
  const afterStill = watched.filter((w) => w.still)
  const badFrames = afterStill.filter((w) => w.hidden.length > 0 || w.vis > 0)
  check(
    'reduced motion switched on at runtime: from the first frame with data-still, all eight sections are visible and no visibility transition runs',
    afterStill.length > 0 && badFrames.length === 0,
    badFrames.length ? `${badFrames.length} of ${afterStill.length} frames bad; first: frame ${badFrames[0].k}, hidden ${badFrames[0].hidden.join(',') || 'none'}, ${badFrames[0].vis} visibility transitions running` : `${afterStill.length} frames watched`,
  )
  await page.frames(4)
  const r = await page.eval<State & { sticky: number; mainH: string; bar: string }>(`(() => { const s = ${SCENE_STATE}; s.sticky = [...document.querySelectorAll('.lt *')].filter(e => getComputedStyle(e).position === 'sticky').length; s.mainH = document.querySelector('.lt main').style.height; return s })()`)
  check('reduced motion, switched on at runtime: data-still on .lt and main has no set height', r.still && r.mainH === '', `main height "${r.mainH}"`)
  check('reduced motion: nothing is sticky', r.sticky === 0, `${r.sticky} sticky`)
  check(
    'reduced motion: all eight sections visible, in document order, in their final state',
    r.scenes.length === 8 &&
      r.scenes.every((s, i) => s.vis === 'visible' && s.h > 0 && s.live && s.done && s.in === '1' && s.out === '0' && s.p === '1' && s.step === String(SCENES[s.id].steps.length) && (i === 0 || s.top >= r.scenes[i - 1].top + r.scenes[i - 1].h - 1)) &&
      r.scenes.map((s) => s.id).join() === SCENE_ORDER.join(),
    r.scenes.map((s) => `${s.id}@${Math.round(s.top)}+${s.h} ${s.vis} live ${s.live} done ${s.done} in ${s.in} out ${s.out} p ${s.p} step ${s.step}`).join(' | '),
  )
  await page.eval(`scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) / 2, behavior: 'instant' })`)
  await page.frames(3)
  const bar = await page.eval<string>(`document.querySelector('.lt .bar').style.transform`)
  check('reduced motion: the progress bar follows the document', /scaleX\(0\.(4|5)\d*\)/.test(bar), bar)
  await anchors(page, 'reduced motion', true)
  // A fresh load with reduced motion from the start, then switched off.
  await page.goto(url.split('#')[0])
  const fresh = await page.eval<State>(SCENE_STATE)
  check('reduced motion from the first paint: data-still, eight visible sections', fresh.still && fresh.scenes.every((s) => s.vis === 'visible'))
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await page.frames(4)
  const back = await page.eval<State & { mainH: string; pos: string }>(`(() => { const s = ${SCENE_STATE}; s.mainH = document.querySelector('.lt main').style.height; s.pos = getComputedStyle(document.querySelector('.lt .theater')).position; return s })()`)
  check('reduced motion switched off at runtime: pinned again, main tall, one scene live', !back.still && back.pos === 'sticky' && back.mainH !== '' && back.scenes.filter((s) => s.live).length === 1, `main ${back.mainH}, ${back.pos}`)

  console.log('\n── horizontal overflow ──')
  for (const width of [360, 390, 1280, 1440, 1920]) {
    const vp = { name: String(width), width, height: width < 900 ? 800 : 900, mobile: width < 900 }
    await setViewport(page, vp)
    await page.goto(url.split('#')[0])
    let worst = 0
    for (const id of SCENE_ORDER) {
      const s = await page.eval<State>(SCENE_STATE)
      const { timeline } = expected(s)
      await page.eval(`scrollTo({ top: ${Math.round(s.mainTop + settledAt(timeline, SCENE_ORDER.indexOf(id)))}, behavior: 'instant' })`)
      await page.frames(2)
      worst = Math.max(worst, await page.eval<number>('document.documentElement.scrollWidth - innerWidth'))
    }
    await page.eval(`scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })`)
    await page.frames(2)
    worst = Math.max(worst, await page.eval<number>('document.documentElement.scrollWidth - innerWidth'))
    check(`no horizontal overflow at ${width} wide (every scene settled, and the footer)`, worst <= 0, `scrollWidth − width = ${worst}`)
  }
}

// ── Leaks, arrivals and the keyboard (new engine only, both viewports) ───────

const FOCUSABLE = `'a[href],button,input,select,textarea,summary,[tabindex]'`

/** In the page: what shows from scenes that are not live, and whether anything covers the live scene's controls. */
const LEAKS = `(() => {
  const acts = [...document.querySelectorAll('.lt .act')]
  let leaked = 0, sample = ''
  for (const a of acts) if (!a.hasAttribute('data-live')) for (const el of a.querySelectorAll('*')) {
    if (getComputedStyle(el).visibility === 'visible') { leaked++; sample ||= a.id + ' ' + el.tagName.toLowerCase() + '.' + String(el.className).split(' ').join('.') }
  }
  const live = acts.filter(a => a.hasAttribute('data-live'))
  let covered = 0, checked = 0, csample = ''
  if (live.length === 1) for (const el of live[0].querySelectorAll(${FOCUSABLE})) {
    if (el.tabIndex < 0 || el.disabled) continue
    const cs = getComputedStyle(el)
    if (cs.visibility !== 'visible' || cs.pointerEvents === 'none') continue
    let o = 1
    for (let e = el; e && e !== live[0].parentElement; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
    if (o < 0.05) continue
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    checked++
    const hit = document.elementFromPoint(x, y)
    if (!hit || !(hit === el || el.contains(hit))) {
      covered++
      csample ||= live[0].id + ' ' + el.tagName.toLowerCase() + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30) + '" under ' + (hit ? ((hit.closest('.act') || {}).id || 'page') + ' ' + hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ').join('.') : 'nothing')
    }
  }
  return { leaked, sample, covered, checked, csample, live: live.map(a => a.id) }
})()`
interface Leaks {
  leaked: number
  sample: string
  covered: number
  checked: number
  csample: string
  live: string[]
}

async function shot(page: Page, name: string) {
  const r = (await page.send('Page.captureScreenshot', { format: 'png' })) as { data: string }
  writeFileSync(join(out, name), Buffer.from(r.data, 'base64'))
}

async function scrollToY(page: Page, y: number, frames = 3) {
  await page.eval(`scrollTo({ top: ${Math.round(y)}, behavior: 'instant' })`)
  await page.frames(frames)
}

/** Scrolls through the whole page a third of a screen at a time, so every scene is seen at every step. */
async function visitAll(page: Page) {
  const s = await page.eval<State>(SCENE_STATE)
  const max = await page.eval<number>('document.documentElement.scrollHeight - innerHeight')
  for (let y = 0; y <= max; y += s.vh / 3) await scrollToY(page, y, 2)
  await scrollToY(page, max, 2)
}

async function leaks(page: Page, vp: Viewport) {
  console.log(`\n── ${vp.name}: hidden scenes show nothing; nothing covers the live scene’s controls ──`)
  await setViewport(page, vp)
  await page.goto('about:blank')
  await page.goto(url.split('#')[0])
  await shot(page, `first-paint-${vp.name}.png`)
  const results: { where: string; r: Leaks }[] = []
  results.push({ where: 'first paint', r: await page.eval<Leaks>(LEAKS) })
  const s = await page.eval<State>(SCENE_STATE)
  const { timeline } = expected(s)
  const settle = async (tag: string) => {
    for (let i = 0; i < timeline.scenes.length; i++) {
      await scrollToY(page, s.mainTop + settledAt(timeline, i))
      await sleep(80)
      results.push({ where: `${tag} ${timeline.scenes[i].id} settled`, r: await page.eval<Leaks>(LEAKS) })
    }
  }
  await settle('first pass:')
  await visitAll(page)
  await scrollToY(page, 0)
  await sleep(1200)
  results.push({ where: 'top after a full visit', r: await page.eval<Leaks>(LEAKS) })
  await shot(page, `top-after-visit-${vp.name}.png`)
  await settle('after a visit:')
  let rnd = 11
  const random = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647
  const max = await page.eval<number>('document.documentElement.scrollHeight - innerHeight')
  for (let i = 0; i < 40; i++) {
    await scrollToY(page, random() * max, 2)
    results.push({ where: `random ${i}`, r: await page.eval<Leaks>(LEAKS) })
  }
  const leakedAt = results.filter((x) => x.r.leaked > 0)
  const coveredAt = results.filter((x) => x.r.covered > 0)
  const checked = results.reduce((n, x) => n + x.r.checked, 0)
  check(
    `${vp.name}: no element inside a scene that is not live is visible`,
    leakedAt.length === 0,
    `${results.length} positions, ${leakedAt.length} with leaks${leakedAt[0] ? `; first: ${leakedAt[0].where}, ${leakedAt[0].r.leaked} elements, e.g. ${leakedAt[0].r.sample}` : ''}`,
  )
  check(
    `${vp.name}: at every position with one live scene, elementFromPoint at each visible control’s centre is that control`,
    coveredAt.length === 0 && checked > 0,
    `${checked} control checks; ${coveredAt.length} positions with a covered control${coveredAt[0] ? `; first: ${coveredAt[0].where}: ${coveredAt[0].r.csample}` : ''}`,
  )
}

/** In the page: scroll to y, then sample the scene's running transitions over its first 50ms live. */
const ARRIVE = (id: string, y: number) => `new Promise(done => {
  const s = document.getElementById(${JSON.stringify(id)})
  const t0 = performance.now(), seen = []
  let liveAt = -1
  const probe = () => {
    const now = performance.now()
    if (liveAt < 0 && s.hasAttribute('data-live')) liveAt = now
    if (liveAt >= 0) {
      const run = s.getAnimations({ subtree: true }).filter(a => a instanceof CSSTransition && a.playState === 'running')
      seen.push({ t: Math.round(now - liveAt), n: run.length, what: run.slice(0, 3).map(a => a.transitionProperty + ' on ' + (a.effect && a.effect.target ? a.effect.target.tagName.toLowerCase() + '.' + String(a.effect.target.className).split(' ').join('.') : '?')).join(', ') })
    }
    if (liveAt >= 0 && now - liveAt > 50) return done({ seen, step: s.getAttribute('data-step') })
    if (now - t0 > 2000) return done({ seen, step: s.getAttribute('data-step'), never: true })
    requestAnimationFrame(probe)
  }
  scrollTo({ top: ${Math.round(y)}, behavior: 'instant' })
  requestAnimationFrame(probe)
  setTimeout(probe, 25); setTimeout(probe, 50)
})`
interface Arrive {
  seen: { t: number; n: number; what: string }[]
  step: string | null
  never?: boolean
}

/** In the page: which of the Film's items show (visible, opaque). */
const FILM_ITEMS = `(() => {
  const f = document.getElementById('after')
  const on = el => el && getComputedStyle(el).visibility === 'visible' && Number(getComputedStyle(el).opacity) > 0.9
  return { step: f.getAttribute('data-step'), note: on(f.querySelector('.note')), cards: [...f.querySelectorAll('.card')].filter(on).length, letter: on(f.querySelector('.letter')) }
})()`

async function arrivals(page: Page, vp: Viewport) {
  console.log(`\n── ${vp.name}: after bottom → top, each scene arrives in a complete state ──`)
  await setViewport(page, vp)
  await page.goto('about:blank')
  await page.goto(url.split('#')[0])
  await visitAll(page)
  const s = await page.eval<State>(SCENE_STATE)
  const { timeline } = expected(s)
  const max = await page.eval<number>('document.documentElement.scrollHeight - innerHeight')
  let bad = 0
  let first = ''
  for (let i = 1; i < timeline.scenes.length; i++) {
    const w = timeline.scenes[i]
    await scrollToY(page, max)
    await sleep(150)
    await scrollToY(page, 0)
    await sleep(150)
    const y = s.mainTop + w.start + (w.bodyStart - w.start) * 0.5
    const r = await page.eval<Arrive>(ARRIVE(w.id, y))
    await sleep(70)
    await shot(page, `arrive-${vp.name}-${i}-${w.id}.png`)
    const running = r.seen.filter((x) => x.n > 0)
    const errs: string[] = []
    if (r.never) errs.push('never became live')
    if (running.length) errs.push(`${running[0].n} transitions running ${running[0].t}ms after it became live (${running[0].what})`)
    if (w.id === 'after') {
      const f = await page.eval<{ step: string; note: boolean; cards: number; letter: boolean }>(FILM_ITEMS)
      const k = Number(f.step)
      const want = { note: k <= 2, cards: k === 2 ? 4 : 0, letter: k === 3 }
      if (f.note !== want.note || f.cards !== want.cards || f.letter !== want.letter) errs.push(`the Film at step ${k} shows ${JSON.stringify(f)}, want ${JSON.stringify(want)}`)
    }
    if (errs.length) {
      bad++
      first ||= `${w.id}: ${errs.join('; ')}`
    }
  }
  check(`${vp.name}: after bottom → top, every scene enters with no CSS transition running in its first 50ms live, and the Film shows exactly its step’s items`, bad === 0, bad ? `${bad} of ${timeline.scenes.length - 1} scenes bad; first: ${first}` : `${timeline.scenes.length - 1} scenes`)
}

/** In the page: every control Tab could reach, in document order; kept on window for the walk. */
const LIST = `(() => {
  const list = [...document.querySelectorAll('.lt ' + ${FOCUSABLE}.split(',').join(', .lt '))].filter(el => el.tabIndex >= 0 && !el.disabled && !(el.type === 'hidden') && !el.closest('[inert]') && el.getClientRects().length > 0)
  window.__jlist = list
  return list.map(el => ({ scene: (el.closest('.act') || {}).id || '', what: el.tagName.toLowerCase() + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 28) + '"' }))
})()`
const FOCUS_NOW = `(() => {
  const el = document.activeElement
  const k = window.__jlist.indexOf(el)
  const act = el.closest('.act')
  const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
  const x = r.left + r.width / 2, y = r.top + r.height / 2
  const hit = document.elementFromPoint(x, y)
  return { k, scene: act ? act.id : '', what: el.tagName.toLowerCase() + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 28) + '"',
    live: !act || act.hasAttribute('data-live'), vis: cs.visibility === 'visible', size: r.width > 0 && r.height > 0,
    inView: x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, top: !!hit && (hit === el || el.contains(hit)),
    under: hit ? ((hit.closest('.act') || {}).id || 'page') + ' ' + hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ').join('.') : 'nothing',
    r3: !!el.closest('.firm .r3'), lang: !!el.closest('.film .letter .pick') }
})()`
interface Focused {
  k: number
  scene: string
  what: string
  live: boolean
  vis: boolean
  size: boolean
  inView: boolean
  top: boolean
  under: string
  r3: boolean
  lang: boolean
  /** Outside the scenes, checked again after 400ms. */
  late?: boolean
}

async function press(page: Page, back: boolean) {
  const base = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: back ? 8 : 0 }
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base })
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  await page.frames(2)
}

async function keyboard(page: Page, vp: Viewport) {
  console.log(`\n── ${vp.name}: Tab and Shift+Tab, skip link to footer and back ──`)
  await setViewport(page, vp)
  await page.goto('about:blank')
  await page.goto(url.split('#')[0])
  await scrollToY(page, 0)
  const list = await page.eval<{ scene: string; what: string }[]>(LIST)
  const inScenes = list.filter((x) => x.scene).length
  console.log(`      ${list.length} focusable controls listed from the DOM, ${inScenes} of them in scenes`)
  await page.eval('document.activeElement && document.activeElement.blur()')
  for (const back of [false, true]) {
    const seen: Focused[] = []
    const goal = back ? 0 : list.length - 1
    let shotR3 = false
    let shotLang = false
    for (let n = 0; n < list.length * 2 + 20; n++) {
      await press(page, back)
      let f = await page.eval<Focused>(FOCUS_NOW)
      // Outside the scenes (the skip link, header, footer) the page's own CSS may ease a control in: look again once it has.
      if (!f.scene && !(f.vis && f.size && f.inView && f.top)) {
        await sleep(400)
        f = { ...(await page.eval<Focused>(FOCUS_NOW)), late: true }
      }
      seen.push(f)
      if (!back && f.r3 && !shotR3) {
        shotR3 = true
        await shot(page, `focus-${vp.name}-firm-row3.png`)
      }
      if (!back && f.lang && !shotLang) {
        shotLang = true
        await shot(page, `focus-${vp.name}-film-language.png`)
      }
      if (f.k === goal) break
    }
    const order = seen.map((f) => f.k).filter((k) => k >= 0)
    // Forward starts with nothing focused; back starts on the last control, which Shift+Tab leaves.
    const want = back ? list.slice(0, -1).map((_, i) => list.length - 2 - i) : list.map((_, i) => i)
    let firstOff = -1
    for (let i = 0; i < Math.max(order.length, want.length); i++)
      if (order[i] !== want[i]) {
        firstOff = i
        break
      }
    const extras = seen.filter((f) => f.k < 0)
    const label = back ? 'Shift+Tab' : 'Tab'
    check(
      `${vp.name}: ${label} reaches every listed control exactly once, in document order`,
      firstOff < 0,
      firstOff < 0 ? `${order.length} controls, ${extras.length} added while walking, ${seen.filter((f) => f.late).length} outside the scenes needed 400ms to ease in` : `at #${firstOff}: got ${order[firstOff] ?? 'nothing'} (${seen.find((f) => f.k === order[firstOff])?.what ?? ''}), want ${want[firstOff]} (${list[want[firstOff]]?.scene} ${list[want[firstOff]]?.what}); ${order.length} reached of ${list.length}`,
    )
    const badShow = seen.filter((f) => !(f.live && f.vis && f.size && f.inView && f.top))
    check(
      `${vp.name}: ${label}: each control, when focused, is in a live scene, visible, laid out, in the viewport and on top`,
      badShow.length === 0,
      badShow.length ? `${badShow.length} bad; first: ${badShow[0].scene} ${badShow[0].what} ${JSON.stringify({ live: badShow[0].live, vis: badShow[0].vis, size: badShow[0].size, inView: badShow[0].inView, top: badShow[0].top, under: badShow[0].under })}` : `${seen.length} focus moves`,
    )
    if (!back) check(`${vp.name}: Tab reached a Firm row-3 control and a Film letter language button (screenshots taken)`, shotR3 && shotLang)
  }
}

// ── Run ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`Page: ${url}\nOutput: ${out}`)
  const { proc, ws, profile } = await launch()
  const cdp = await Cdp.open(ws)
  try {
    const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
    const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
    const page = new Page(cdp, sessionId)
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER })
    for (const vp of VIEWPORTS) if (!only || only === vp.name) await sweep(page, vp)
    if (full) {
      const hasTheater = await (async () => {
        await setViewport(page, VIEWPORTS[0])
        await page.goto(url)
        return page.eval<boolean>(`!!document.querySelector('.lt .theater')`)
      })()
      if (hasTheater) await fuller(page)
      else console.log('\nNOTE  --full skipped: this page has no .theater (not the new engine).')
    }
  } finally {
    cdp.close()
    proc.kill()
    await sleep(300)
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      // The browser may still hold the profile for a moment on Windows.
    }
  }
  console.log(failures === 0 ? `\nAll ${checks} landing browser checks passed. Output in ${out}` : `\n${failures} of ${checks} landing browser checks FAILED. Output in ${out}`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e: unknown) => {
  console.error(e)
  process.exit(2)
})
