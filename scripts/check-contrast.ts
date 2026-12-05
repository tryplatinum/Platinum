// Contrast of every text and background pair the design uses, in both themes,
// read from the tokens in src/index.css. Text needs 4.5:1. `--color-faint`
// (inactive sidebar icons, placeholder text, never under 14px) and the edges
// that are the only way to see a control need 3:1. No network, no keys.
//
//   node --import tsx scripts/check-contrast.ts

import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')

/** The declarations of the first block that starts with `opener`. */
function block(opener: string): Record<string, string> {
  const start = css.indexOf(opener)
  if (start < 0) throw new Error(`No block "${opener}" in src/index.css`)
  const open = css.indexOf('{', start)
  let depth = 1
  let end = open + 1
  while (depth > 0 && end < css.length) {
    if (css[end] === '{') depth++
    if (css[end] === '}') depth--
    end++
  }
  const found: Record<string, string> = {}
  for (const match of css.slice(open + 1, end - 1).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) found[match[1]] = match[2].trim()
  return found
}

const light = block('@theme {')
const themes: Record<string, Record<string, string>> = { light, dark: { ...light, ...block(":root[data-theme='dark'] {") } }

function hex(theme: string, token: string, depth = 0): string {
  const value = themes[theme][`--color-${token}`]
  if (!value) throw new Error(`--color-${token} is not set (${theme})`)
  const ref = value.match(/^var\(--color-([\w-]+)\)$/)
  if (ref) {
    if (depth > 8) throw new Error(`--color-${token} refers to itself`)
    return hex(theme, ref[1], depth + 1)
  }
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`--color-${token} is "${value}": only six-digit hex values can be checked`)
  return value.toLowerCase()
}

function luminance(colour: string): number {
  const channel = (at: number) => {
    const v = Number.parseInt(colour.slice(at, at + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

interface Pair {
  fore: string
  back: string
  min: number
  what: string
}

const pairs: Pair[] = []
// Text on every surface it is set on.
for (const fore of ['heading', 'ink', 'muted', 'accent', 'bad', 'warn', 'good']) for (const back of ['canvas', 'surface', 'surface-2', 'paper', 'accent-soft']) pairs.push({ fore, back, min: 4.5, what: 'text' })
// Faint: sidebar icons on the desk, placeholders in inputs and search fields.
for (const back of ['canvas', 'surface', 'surface-2']) pairs.push({ fore: 'faint', back, min: 3, what: 'faint, 14px or larger' })
pairs.push({ fore: 'on-primary', back: 'primary', min: 4.5, what: 'filled button, notification' })
pairs.push({ fore: 'on-primary', back: 'bad', min: 4.5, what: 'a notification that stays: not sent, not saved' })
pairs.push({ fore: 'on-primary', back: 'primary-hover', min: 4.5, what: 'filled button, hover' })
pairs.push({ fore: 'heading', back: 'line', min: 4.5, what: 'quiet button, hover' })
pairs.push({ fore: 'accent-hover', back: 'accent-soft-2', min: 4.5, what: 'count on the selected tab' })
for (let i = 1; i <= 6; i++) pairs.push({ fore: `portrait-ink-${i}`, back: `portrait-${i}`, min: 4.5, what: 'portrait' })
// Edges that are the only way to see a control, and marks that carry a state.
for (const back of ['surface', 'canvas']) pairs.push({ fore: 'line-strong', back, min: 3, what: 'input border, tick box' })
// The student's own app: their message bubble and the counselor's, and the tab bar.
pairs.push({ fore: 'ink', back: 'accent-soft-2', min: 4.5, what: 'the student’s own message' })
pairs.push({ fore: 'ink', back: 'surface-2', min: 4.5, what: 'a counselor’s message on the student’s page' })
for (const fore of ['heading', 'muted']) pairs.push({ fore, back: 'surface', min: 4.5, what: 'the student’s tab bar' })
pairs.push({ fore: 'accent', back: 'paper', min: 4.5, what: 'the student’s “New comments” and links' })
for (const fore of ['primary', 'bad', 'warn', 'good', 'accent']) pairs.push({ fore, back: 'surface', min: 3, what: 'dot, rule, focus ring' })
pairs.push({ fore: 'primary', back: 'accent-soft', min: 3, what: 'selected row’s rule' })

let failed = 0
for (const theme of ['light', 'dark']) {
  console.log(`\n${theme}`)
  console.log(`${'text'.padEnd(18)}${'on'.padEnd(16)}${'ratio'.padEnd(8)}${'needs'.padEnd(7)}use`)
  for (const pair of pairs) {
    const value = ratio(hex(theme, pair.fore), hex(theme, pair.back))
    const ok = value >= pair.min
    if (!ok) failed++
    console.log(`${pair.fore.padEnd(18)}${pair.back.padEnd(16)}${value.toFixed(2).padEnd(8)}${String(pair.min).padEnd(7)}${pair.what}${ok ? '' : '   FAIL'}`)
  }
}

console.log(failed ? `\n${failed} FAILED` : `\nAll ${pairs.length * 2} pairs pass.`)
process.exit(failed ? 1 : 0)
