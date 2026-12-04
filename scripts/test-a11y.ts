// Offline checks that screens can be read and used without colour, without a mouse, and
// under a finger. Each one guards a fault found by driving every page (items 2.10 and 4.6).
// The drive itself needs a browser and is kept out of the repository; these read the source.

import { readFileSync } from 'node:fs'
import { focusOwner, menuClosed, rememberMenuOpener } from '../src/lib/menuOpener.js'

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

// ── A dialog opened from a menu item gives the focus back to the menu's button ──
{
  const button = { isConnected: true, closest: () => null } as unknown as Element
  const menu = {} as Element
  const item = { closest: (s: string) => (s === '[role="menu"]' ? menu : null) } as unknown as Element
  rememberMenuOpener(menu, button)
  check('from an item still in its menu, the owner is the menu\'s button', focusOwner(item) === button)
  menuClosed(button)
  const t = Date.now()
  check('just after the menu closed and nothing has the focus, the owner is the menu\'s button', focusOwner(null, t + 50) === button)
  check('…but not a while later', focusOwner(null, t + 5_000) === null)
  const ui = src('src/components/ui.tsx')
  check('every Modal remembers its opener through focusOwner', /opener\.current \?\?= focusOwner\(document\.activeElement\)/.test(ui))
  check('the menu says when it closes', /menuClosed\(from\)/.test(src('src/components/files/browser/Menu.tsx')))
}

console.log(failed === 0 ? `\nAll ${count} accessibility checks passed.` : `\n${failed} of ${count} accessibility checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
