// The small notification: offline checks, no keys and no network.
//
//   node --import tsx scripts/test-notices.ts

import { readFileSync } from 'node:fs'
import { NOTICES_AT_ONCE, NOTICE_EDGE, noticePlace, showing } from '../src/lib/notices.js'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail = '') {
  count++
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`)
}
const src = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')

// ── C1: one small size, at most three ───────────────────────────────────────
{
  const ui = src('components/ui.tsx')
  const notice = ui.slice(ui.indexOf('const NOTICE ='), ui.indexOf('export function NoticeLine'))
  check('a notification is one line: 32px with a mouse, 36px under a finger, 320px at most', notice.includes('min-h-8') && notice.includes('pointer-coarse:min-h-9') && notice.includes('max-w-[320px]'))
  check('…in the caption size, with 12px at its sides and the corners of a control', notice.includes('text-caption') && notice.includes('px-3') && notice.includes('rounded-control') && !notice.includes('rounded-full'))
  check('a long sentence is cut, and whole on hover and on focus', notice.includes('truncate') && notice.includes('group-hover/notice:whitespace-normal') && notice.includes('group-focus-within/notice:whitespace-normal'))
  check('its action is a text link with a 44px target under a finger, never a button shape', /NOTICE_ACTION =[\s\S]*?underline[\s\S]*?pointer-coarse:after:-inset-y-3\.5/.test(notice) && !/NOTICE_ACTION =[^\n]*\n[^\n]*(bg-|border )/.test(notice))
  check('every kind of notification is drawn by the one component', !/const TOAST\b|TOAST_LONG|TOAST_ACTION|rounded-full bg-primary/.test(ui) && (ui.match(/<NoticeLine/g) ?? []).length >= 5)
  check('only a not-sent or not-saved one is an alert; the rest are read politely', ui.includes("role={tone === 'alert' ? 'alert' : undefined}") && ui.includes('aria-live="polite"'))

  const n = (id: number, held = false) => ({ id, held })
  const ids = (list: { id: number }[]) => list.map((x) => x.id).join()
  check('three at once', NOTICES_AT_ONCE === 3)
  check('up to three show, oldest first', ids(showing([n(1), n(2), n(3)]).show) === '1,2,3' && showing([n(1), n(2), n(3)]).gone.length === 0)
  check('a fourth sends the oldest away', ids(showing([n(1), n(2), n(3), n(4)]).show) === '2,3,4' && ids(showing([n(1), n(2), n(3), n(4)]).gone) === '1')
  check('a countdown or an alert is not pushed out by passing ones', ids(showing([n(1, true), n(2), n(3), n(4)]).show) === '1,3,4' && ids(showing([n(1, true), n(2), n(3), n(4)]).gone) === '2')
  check('with three held, a passing one has no room', ids(showing([n(1, true), n(2, true), n(3, true), n(4)]).show) === '1,2,3' && ids(showing([n(1, true), n(2, true), n(3, true), n(4)]).gone) === '4')
  check('a fourth held one waits and is not lost', ids(showing([n(1, true), n(2, true), n(3, true), n(4, true)]).show) === '2,3,4' && showing([n(1, true), n(2, true), n(3, true), n(4, true)]).gone.length === 0)
}

// ── C2: out of the way ──────────────────────────────────────────────────────
{
  const stack = { width: 320, height: 112 }
  const wide = { width: 1440, height: 900 }
  const page = { left: 232, top: 12, right: 1428, bottom: 888 }
  const sidebar = { left: 0, top: 0, right: 232, bottom: 900 }
  const at = noticePlace({ viewport: wide, page, stack, obstacles: [], laptop: true })
  check('with a sidebar it is the bottom left of the page area, 16px from its edges', at.left === 248 && at.bottom === 28 && NOTICE_EDGE === 16)
  check('…so it is never over the sidebar', at.left >= sidebar.right + 16)
  const beside = noticePlace({ viewport: wide, page: { ...page, right: 924 }, stack, obstacles: [], laptop: true })
  check('…and with the assistant or the peek open it is still at the left of a narrower page', beside.left === 248 && beside.left + stack.width < 924)
  const phone = { width: 390, height: 844 }
  const bar = { left: 0, top: 788, right: 390, bottom: 844 }
  const onPhone = noticePlace({ viewport: phone, page: null, stack: { width: 320, height: 36 }, obstacles: [bar], laptop: false })
  check('on a phone it sits above the bottom bar', onPhone.left === 16 && phone.height - onPhone.bottom <= bar.top - 8)
  const decision = { left: 0, top: 712, right: 390, bottom: 788 }
  const above = noticePlace({ viewport: phone, page: null, stack: { width: 320, height: 36 }, obstacles: [bar, decision], laptop: false })
  check('…and above a decision bar when the page has one', phone.height - above.bottom <= decision.top - 8)
  const filled = { left: 260, top: 820, right: 420, bottom: 860 }
  const clear = noticePlace({ viewport: wide, page, stack, obstacles: [filled], laptop: true })
  const low = wide.height - clear.bottom
  check('it moves above a filled button it would cover', low <= filled.top - 8)
  const elsewhere = noticePlace({ viewport: wide, page, stack, obstacles: [{ left: 1200, top: 820, right: 1400, bottom: 860 }], laptop: true })
  check('a filled button somewhere else does not move it', elsewhere.bottom === at.bottom)
  const ui = src('components/ui.tsx')
  check('the stack keeps clear of decision bars, the bottom bar and filled buttons', ui.includes("'[data-decision-bar], [data-bottom-bar], button.bg-primary, a.bg-primary'") && ui.includes('noticePlace('))
}

console.log(failed === 0 ? `\nAll ${count} notification checks passed.` : `\n${failed} of ${count} notification checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
