// Offline checks that screens can be read and used without colour, without a mouse, and
// under a finger. Each one guards a fault found by driving every page (items 2.10 and 4.6).
// The drive itself needs a browser and is kept out of the repository; these read the source.

import { readFileSync, readdirSync } from 'node:fs'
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
  check('on a laptop the popover closes when Tab takes the focus out of it', /addEventListener\('focusout', left\)/.test(pop) && /onClose\('none'\)/.test(pop))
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

// ── Under a finger every control is at least 44px each way ─────────────────
{
  const css = src('src/index.css')
  const control = css.slice(css.indexOf('@utility control {'), css.indexOf('@utility control {') + 160)
  check('a control is 44px wide as well as tall under a finger', /pointer: coarse\)[^}]*min-height: 44px;[^}]*min-width: 44px;/.test(control))
  const ui = src('src/components/ui.tsx')
  check('a text button is 44px each way under a finger', /const TEXT = '[^']*pointer-coarse:min-h-11[^']*pointer-coarse:min-w-11/.test(ui))
  check('a section\'s link ("All", "Calendar") is too', /export function SectionLink[\s\S]{0,260}pointer-coarse:min-h-11 pointer-coarse:min-w-11/.test(ui))
  check('Today\'s schedule links are too', /TEXT_LINK = '[^']*pointer-coarse:min-h-11/.test(src('src/components/today/Schedule.tsx')))
  check('a season line dot is pressed through 44px around it under a finger', /pointer-coarse:before:-inset-\[10px\]/.test(src('src/components/today/SeasonLine.tsx')))
  check('Today\'s and the Inbox\'s rows are 44px tall under a finger', [src('src/screens/counselor/Today.tsx'), src('src/components/today/FollowUps.tsx'), src('src/screens/counselor/Approvals.tsx')].every((f) => /min-h-10[^"]*pointer-coarse:min-h-11/.test(f)))
  check('Settings\' sections are 44px tall under a finger', /pointer-coarse:h-11/.test(src('src/screens/counselor/Settings.tsx')))
  const all = (['src/components', 'src/screens'] as const).flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => `${d}/${f}`))
  const tallOnly = all.filter((f) => (src(f).match(/['"`][^'"`\n]*pointer-coarse:min-h-11[^'"`\n]*['"`]/g) ?? []).some((c) => !/pointer-coarse:(min-)?w-11/.test(c)))
  check('nothing grows to 44px tall under a finger without growing to 44px wide', tallOnly.length === 0, tallOnly)
  check('a segmented choice is 44px tall under a finger', /'text-label min-h-8 rounded-md px-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11'/.test(ui))
  check('a dialog\'s and the assistant\'s close buttons are 44px under a finger', /aria-label="Close" className="[^"]*pointer-coarse:h-11 pointer-coarse:w-11/.test(ui) && /aria-label="Close assistant" className="[^"]*pointer-coarse:h-11 pointer-coarse:w-11/.test(src('src/components/agent/AgentPanel.tsx')))
  check('the legal pages\' links are 44px under a finger', (src('src/screens/Legal.tsx').match(/pointer-coarse:min-h-11 pointer-coarse:min-w-11/g) ?? []).length >= 3)
}

console.log(failed === 0 ? `\nAll ${count} accessibility checks passed.` : `\n${failed} of ${count} accessibility checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
