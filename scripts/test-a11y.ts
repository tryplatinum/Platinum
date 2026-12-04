// Offline checks that screens can be read and used without colour, without a mouse, and
// under a finger. Each one guards a fault found by driving every page (items 2.10 and 4.6).
// The drive itself needs a browser and is kept out of the repository; these read the source.

import { readFileSync } from 'node:fs'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `  (${JSON.stringify(detail)})` : ''}`)
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

// ── A near deadline on the roster is not told by colour alone ──────────────
{
  const table = src('src/components/StudentTable.tsx')
  const deadline = table.slice(table.indexOf('function Deadline'), table.indexOf('function Deadline') + 900)
  check('a near or late deadline on the roster is bold as well as red', /'text-bad font-semibold'/.test(deadline))
  check('…and a screen reader hears how far away it is', /sr-only[^<]*\{dueText\(d\.date\)\}/.test(deadline))
}

// ── The season line's phone sheet holds the keyboard, as a modal dialog must ──
{
  const line = src('src/components/today/SeasonLine.tsx')
  const pop = line.slice(line.indexOf('function SeasonPopover'))
  check('the sheet says it is modal', /role="dialog" aria-modal/.test(pop))
  check('…and Tab and Shift+Tab stay inside it', /e\.key === 'Tab' && sheet/.test(pop) && /e\.shiftKey/.test(pop))
}

console.log(failed === 0 ? `\nAll ${count} accessibility checks passed.` : `\n${failed} of ${count} accessibility checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
