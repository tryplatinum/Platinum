// Offline checks for the landing page's CSS (src/landing/**/*.css), read as text. No browser, no network.
//
//   - Every rule starts with `.lt` (the app can render this page inside itself), and every keyframe is named lt-…
//   - The engine's custom properties (--in, --out, --p, --mx, --my) are registered globally with @property in
//     engine.css, so no CSS or script outside src/landing/ may use those names.
//   - A rule that reads --in, --out or --p has no `filter` and no `letter-spacing` (they would be restyled and
//     re-laid-out every scroll frame; put them in a rule of their own).
//   - `visibility: visible` is never written under src/landing/: inside a scene it would show through a hidden
//     scene (`visibility: inherit` follows the section).
//
//   node --import tsx scripts/test-landing-css.ts      (also run by npm run test:notes)

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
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

const root = fileURLToPath(new URL('..', import.meta.url))
function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, found)
    else found.push(path)
  }
  return found
}
const rel = (path: string) => relative(root, path).split('\\').join('/')
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule {
  selector: string
  body: string
  /** The at-rules it sits inside, outermost first. */
  inside: string[]
}

/** The style rules of a stylesheet, nested ones (@media, @supports, @container) included; @keyframes and @property are skipped, and returned by name. */
function parse(css: string) {
  const rules: Rule[] = []
  const keyframes: string[] = []
  const atRules: string[] = []
  const go = (text: string, inside: string[]) => {
    let i = 0
    while (i < text.length) {
      const open = text.indexOf('{', i)
      const semi = text.indexOf(';', i)
      if (semi >= 0 && (open < 0 || semi < open)) {
        const statement = text.slice(i, semi).trim()
        if (statement.startsWith('@')) atRules.push(statement)
        i = semi + 1
        continue
      }
      if (open < 0) break
      let depth = 1
      let j = open + 1
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth++
        else if (text[j] === '}') depth--
        j++
      }
      const prelude = text.slice(i, open).trim()
      const body = text.slice(open + 1, j - 1)
      if (prelude.startsWith('@keyframes')) keyframes.push(prelude.replace('@keyframes', '').trim())
      else if (prelude.startsWith('@property')) atRules.push(prelude)
      else if (/^@(media|supports|container|layer)/.test(prelude)) go(body, [...inside, prelude])
      else if (prelude.startsWith('@')) atRules.push(prelude)
      else rules.push({ selector: prelude, body, inside })
      i = j
    }
  }
  go(stripComments(css), [])
  return { rules, keyframes, atRules }
}

/** Splits a selector list at the commas that are not inside parentheses or brackets. */
function selectors(list: string) {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && depth === 0) {
      out.push(list.slice(start, i).trim())
      start = i + 1
    }
  }
  out.push(list.slice(start).trim())
  return out.filter(Boolean)
}

const landing = join(root, 'src/landing')
const landingCss = walk(landing).filter((f) => f.endsWith('.css'))
check('the landing page has stylesheets', landingCss.length >= 10, landingCss.length)

// ── Scope ──
const reads = /var\(\s*--(in|out|p)\s*[,)]/
for (const file of landingCss) {
  const { rules, keyframes } = parse(readFileSync(file, 'utf8'))
  const loose = rules.flatMap((r) => selectors(r.selector).filter((s) => !/^\.lt(?![\w-])/.test(s)))
  check(`${rel(file)}: every selector starts with .lt`, loose.length === 0, loose.slice(0, 5))
  check(`${rel(file)}: every keyframe is named lt-…`, keyframes.every((k) => k.startsWith('lt-')), keyframes.filter((k) => !k.startsWith('lt-')))
  const slow = rules.filter((r) => reads.test(r.body) && /(^|[\s;{])(filter|letter-spacing)\s*:/.test(r.body)).map((r) => r.selector.slice(0, 80))
  check(`${rel(file)}: no filter or letter-spacing in a rule that reads --in, --out or --p`, slow.length === 0, slow)
  check(`${rel(file)}: no visibility: visible`, !/visibility\s*:\s*visible/.test(stripComments(readFileSync(file, 'utf8'))))
}

// ── The engine's properties are registered once, and used nowhere else ──
const engine = stripComments(readFileSync(join(landing, 'engine/engine.css'), 'utf8'))
for (const [name, initial] of [['--in', '1'], ['--out', '0'], ['--p', '0'], ['--mx', '0'], ['--my', '0']] as const) {
  const at = new RegExp(`@property\\s+${name}\\s*\\{([^}]*)\\}`).exec(engine)?.[1] ?? ''
  check(`engine.css registers ${name} as a number that does not inherit, starting at ${initial}`, /syntax\s*:\s*['"]<number>['"]/.test(at) && /inherits\s*:\s*false/.test(at) && new RegExp(`initial-value\\s*:\\s*${initial}\\s*(;|$)`).test(at.trim()), at)
}

const name = /--(in|out|p|mx|my)(?![\w-])/
const outside = walk(join(root, 'src')).filter((f) => !f.startsWith(landing) && /\.(css|tsx?)$/.test(f))
const using = outside.filter((f) => name.test(f.endsWith('.css') ? stripComments(readFileSync(f, 'utf8')) : readFileSync(f, 'utf8')))
check(`no file outside src/landing/ uses --in, --out, --p, --mx or --my (${outside.length} files read)`, using.length === 0, using.map(rel))


// ── The Firm's hidden rows cannot out-rank the rules that reveal them ──
/** Specificity of one selector as [ids, classes, elements]: :where() counts nothing, :is() and :not() count their strongest argument. */
function specificity(selector: string): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0]
  let rest = selector
  // :where() counts nothing, whatever is inside it (arguments may nest parentheses).
  for (let at = rest.indexOf(':where('); at >= 0; at = rest.indexOf(':where(')) {
    let depth = 0
    let end = at + ':where'.length
    do {
      if (rest[end] === '(') depth++
      else if (rest[end] === ')') depth--
      end++
    } while (depth > 0 && end < rest.length)
    rest = `${rest.slice(0, at)} ${rest.slice(end)}`
  }
  const take = (re: RegExp, add: (m: RegExpExecArray) => void) => {
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
      add(m)
      rest = rest.replace(m[0], ' ')
    }
  }
  const inner = /:(where|is|not|has)\(([^()]*)\)/
  for (let m = inner.exec(rest); m; m = inner.exec(rest)) {
    if (m[1] !== 'where') {
      const best = selectors(m[2]).map(specificity).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] ?? [0, 0, 0]
      for (let i = 0; i < 3; i++) total[i] += best[i]
    }
    rest = rest.replace(m[0], ' ')
  }
  take(/#[\w-]+/, () => total[0]++)
  take(/\[[^\]]*\]|\.[\w-]+|:[\w-]+(?!\()/, () => total[1]++)
  take(/(^|[\s>+~])[a-z][\w-]*/i, () => total[2]++)
  return total
}
const higher = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
{
  const firm = parse(readFileSync(join(landing, 'scenes/firm/firm.css'), 'utf8')).rules.map((r, order) => ({ ...r, order }))
  const hide = firm.filter((r) => /visibility\s*:\s*hidden/.test(r.body))
  const reveal = firm.filter((r) => /visibility\s*:\s*inherit/.test(r.body))
  const lost: string[] = []
  for (const h of hide) for (const v of reveal) for (const hs of selectors(h.selector)) for (const vs of selectors(v.selector)) {
    const d = higher(specificity(hs), specificity(vs))
    if (d > 0 || (d === 0 && h.order > v.order)) lost.push(`${hs.slice(0, 60)} beats ${vs.slice(0, 60)}`)
  }
  check(`firm.css: a hide rule (visibility: hidden) never out-ranks, or follows an equal, reveal rule (${hide.length} hide, ${reveal.length} reveal)`, hide.length > 0 && reveal.length > 0 && lost.length === 0, lost.slice(0, 4))
}

// ── The checker itself sees what it should ──
const sample = parse('.lt .a,.other .b{color:red}@media (max-width:1px){.x{top:0}}@keyframes nope{from{top:0}}')
check('the parser finds a stray selector, one inside @media, and a keyframe', sample.rules.flatMap((r) => selectors(r.selector)).filter((s) => !/^\.lt(?![\w-])/.test(s)).join('|') === '.other .b|.x' && sample.keyframes.join() === 'nope')

console.log(failed === 0 ? `\nAll ${count} landing CSS checks passed.` : `\n${failed} of ${count} landing CSS checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
