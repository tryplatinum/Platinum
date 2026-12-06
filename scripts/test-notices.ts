// The small notification: offline checks, no keys and no network.
//
//   node --import tsx scripts/test-notices.ts

import { readFileSync, readdirSync } from 'node:fs'
import { NOTICES_AT_ONCE, NOTICE_EDGE, assistantDraftLine, countdownLine, countdowns, draftsReadyLine, noticePlace, remindersLine, replyLine, seesReview, sentLines, showing, type SentRow } from '../src/lib/notices.js'
import { asOneNotice, notifyQueued, onNotify, queuedInThisTab, settleQueued, type Notice } from '../src/lib/notify.js'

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

// ── C3: the countdown ───────────────────────────────────────────────────────
{
  const at = (s: number) => `2026-12-03T10:00:${String(s).padStart(2, '0')}Z`
  check('one message: "Sending in 9s", then "Sending now"', countdownLine(1, 9) === 'Sending in 9s' && countdownLine(1, 0) === 'Sending now')
  check('several: "3 messages, sending in 9s"', countdownLine(3, 9) === '3 messages, sending in 9s' && countdownLine(3, 0) === '3 messages, sending now')
  check('when all but one were undone it reads as one message', countdownLine(1, 4) === 'Sending in 4s')
  check('an automatic reminder names who it goes to', countdownLine(1, 9, ['Nora Vale']) === 'Sending to Nora in 9s' && countdownLine(1, 0, ['Nora Vale']) === 'Sending to Nora now')
  check('several automatic reminders name the first and count the rest', countdownLine(2, 9, ['Nora Vale', 'Helen Vale']) === 'Reminders to Nora and Helen, sending in 9s' && countdownLine(3, 9, ['Nora Vale', 'Helen Vale', 'Theo Marsh']) === 'Reminders to Nora and 2 others, sending in 9s')
  check('a cut notification opens in place when its text is pressed, for a touch screen with no hover, and does not leave while open', (() => { const ui = readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8'); return /onClick=\{cut \|\| opened \? \(\) => setOpened\(!opened\) : undefined\}/.test(ui) && /if \(stays \|\| !ms \|\| held \|\| opened \|\| !onClose\) return/.test(ui) })())
  check('a reminder the switch sent reads “Sent automatically by a reminder rule” in its bubble', readFileSync(new URL('../src/components/messages/SentBubble.tsx', import.meta.url), 'utf8').includes('Sent automatically by a reminder rule') && !readFileSync(new URL('../src/components/messages/SentBubble.tsx', import.meta.url), 'utf8').includes('By a reminder rule'))
  check('the countdown notice passes the names of automatic reminders', /trigger === 'automatic'/.test(readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8')))
  const one = countdowns([{ id: 'a', sendAfter: at(10) }])
  check('one queued message is one countdown', one.length === 1 && one[0].messageId === 'a' && one[0].also === undefined)
  const three = countdowns([
    { id: 'a', sendAfter: at(10) },
    { id: 'b', sendAfter: at(12) },
    { id: 'c', sendAfter: at(11) },
  ])
  check('messages queued by one press are one countdown, and its Undo covers them all', three.length === 1 && [three[0].messageId, ...(three[0].also ?? [])].join() === 'a,b,c')
  check('…which runs until the last of them goes', three[0].sendAfter === at(12))
  const mixed = countdowns([
    { id: 'a', sendAfter: at(10) },
    { id: 'w', sendAfter: at(10), byHand: true },
    { id: 'b', sendAfter: at(10) },
  ])
  check('one to be sent by hand keeps its own notice and is never counted as sending', mixed.length === 2 && [mixed[0].messageId, ...(mixed[0].also ?? [])].join() === 'a,b' && mixed[1].messageId === 'w' && mixed[1].also === undefined)
  check('nothing queued, nothing said', countdowns([]).length === 0)

  const seen: Notice[] = []
  const stop = onNotify((n) => seen.push(n))
  notifyQueued([{ id: 'x', sendAfter: at(10) }])
  check('a save that queued one message tells it at once', seen.length === 1 && seen[0].kind === 'queue' && seen[0].messageId === 'x')
  seen.length = 0
  await asOneNotice(async () => {
    notifyQueued([{ id: 'a', sendAfter: at(10) }])
    await Promise.resolve()
    notifyQueued([{ id: 'b', sendAfter: at(11) }])
    notifyQueued([{ id: 'w', sendAfter: at(11), byHand: true }])
    check('…but a run of several saves holds its countdowns back', seen.length === 0)
  })
  const run = seen.filter((n) => n.kind === 'queue')
  check('…and tells them as one, with one Undo for all (the automatic reminders, the Inbox’s Approve all)', run.length === 2 && run[0].kind === 'queue' && [run[0].messageId, ...(run[0].also ?? [])].join() === 'a,b' && run[0].sendAfter === at(11))
  seen.length = 0
  await asOneNotice(async () => undefined)
  check('a run that queued nothing says nothing', seen.length === 0)
  stop()

  const ui = src('components/ui.tsx')
  check('the ring is 14px and the figures are tabular, so the line does not change width as it counts', ui.includes('size={14}') && /NOTICE_TEXT = 'nums /.test(ui))
  check('the automatic reminders and the Inbox’s "Approve all" each run as one notice', src('services/automaticReminders.ts').includes('await asOneNotice(') && src('components/ApprovalCard.tsx').includes('await asOneNotice('))
  check('the store tells what one save queued through the one rule', /notifyQueued\(queued\.map\(/.test(src('store/store.ts')))
}

// ── C4: a draft is ready ────────────────────────────────────────────────────
{
  const at = (pathname: string, search = '') => ({ pathname, search })
  const ready = draftsReadyLine({ ok: true, firstName: 'Nora', studentId: 's1', where: at('/app/today'), waiting: false })
  check('a meeting’s drafts finish while the counselor is elsewhere: one line, with Review opening them', ready?.message === 'Drafts for Nora are ready' && ready.action.label === 'Review' && ready.action.to === '/app/meetings?student=s1')
  check('…nothing while Log meeting is still open and waiting for them', draftsReadyLine({ ok: true, firstName: 'Nora', studentId: 's1', where: at('/app/today'), waiting: true }) === null)
  check('…nothing on that student’s review, or on their own page', draftsReadyLine({ ok: true, firstName: 'Nora', studentId: 's1', where: at('/app/meetings', '?student=s1'), waiting: false }) === null && draftsReadyLine({ ok: true, firstName: 'Nora', studentId: 's1', where: at('/app/students/s1', '?tab=meetings'), waiting: false }) === null)
  check('…but it is said on another student’s review, and on the calendar', seesReview(at('/app/meetings', '?student=s2'), 's1') === false && seesReview(at('/app/meetings', '?tab=calendar'), 's1') === false)
  const failedLine = draftsReadyLine({ ok: false, firstName: 'Nora', studentId: 's1', where: at('/app'), waiting: false })
  check('drafts that could not be written are said too, with See why', failedLine?.message === 'Drafts for Nora could not be written' && failedLine.action.label === 'See why')

  const one = assistantDraftLine({ drafts: [{ about: 'Helen Vale', studentId: 's1' }], panelShowsThem: false })
  check('the assistant makes a draft: "Draft for Helen Vale is ready", with Review', one?.message === 'Draft for Helen Vale is ready' && one.action.label === 'Review' && one.action.to === '/app?student=s1')
  check('…nothing while its panel is open on that thread', assistantDraftLine({ drafts: [{ about: 'Helen Vale', studentId: 's1' }], panelShowsThem: true }) === null)
  check('…several are one line', assistantDraftLine({ drafts: [{ about: 'Helen Vale', studentId: 's1' }, { about: 'Nora Vale', studentId: 's2' }], panelShowsThem: false })?.message === '2 drafts are ready')
  check('…and a reply that proposed nothing says nothing', assistantDraftLine({ drafts: [], panelShowsThem: false }) === null)

  const first = remindersLine({ due: ['a', 'b'], told: null, where: at('/app/today') })
  check('reminders: the first load on a device says nothing, and remembers what is due', first.line === null && first.told.join() === 'a,b')
  const again = remindersLine({ due: ['a', 'b'], told: ['a', 'b'], where: at('/app/today') })
  check('…a reload with the same reminders says nothing', again.line === null)
  const more = remindersLine({ due: ['a', 'b', 'c', 'd'], told: ['a', 'b'], where: at('/app/today') })
  check('…two that became due since are one line: "2 reminders to review"', more.line?.message === '2 reminders to review' && more.line.action.label === 'Review' && more.told.length === 4)
  check('…one reads "1 reminder to review"', remindersLine({ due: ['a', 'c'], told: ['a'], where: at('/app/students') }).line?.message === '1 reminder to review')
  const inbox = remindersLine({ due: ['a', 'c'], told: ['a'], where: at('/app') })
  check('…nothing on the Inbox, where they are on the page, and they count as told', inbox.line === null && inbox.told.join() === 'a,c')

  const reply = { id: 'r1', fromName: 'Helen Vale', fromAddress: 'helen.vale@example.com', conversation: 'c1' }
  check('a reply that was there at load is not news', replyLine({ before: null, now: [reply], where: at('/app/today') }) === null)
  const came = replyLine({ before: [], now: [reply], where: at('/app/today') })
  check('a reply arrives: "Helen Vale replied", with View opening it', came?.message === 'Helen Vale replied' && came.action.label === 'View' && came.action.to === '/app/messages?message=reply-r1')
  check('…nothing while its conversation is the one open', replyLine({ before: [], now: [reply], where: at('/app/messages', '?c=c1'), openConversation: 'c1' }) === null)
  check('…said on Messages when another conversation is open', replyLine({ before: [], now: [reply], where: at('/app/messages', '?c=c2'), openConversation: 'c2' })?.message === 'Helen Vale replied')
  check('…nothing for one already seen, or already here', replyLine({ before: [], now: [{ ...reply, seenAt: '2026-12-03T10:00:00Z' }], where: at('/app') }) === null && replyLine({ before: ['r1'], now: [reply], where: at('/app') }) === null)
  check('…several are one line', replyLine({ before: [], now: [reply, { ...reply, id: 'r2' }], where: at('/app/today') })?.message === '2 replies')

  check('Log meeting waits for its own drafts and opens the review itself, with no line', /draftMeetingNow\(id, mode, \(\) => here\.current[,)]/.test(src('components/forms.tsx')) && !src('components/forms.tsx').includes('Drafts are ready for your review'))
  check('the reminders line is said once a load, and remembered on the device by firm', /if \(!toldAtLoad\)/.test(src('services/draftNotices.ts')) && src('services/draftNotices.ts').includes('platinum.reminders-told.'))
}

// ── C5: a message has gone ──────────────────────────────────────────────────
{
  const row = (id: string, status: SentRow['status'], more: Partial<SentRow> = {}): SentRow => ({ id, status, toName: 'Helen Vale', trigger: 'approved', delivers: true, ...more })
  const mine = new Set(['a', 'b', 'c'])
  const waiting = sentLines([row('a', 'queued'), row('b', 'sending')], mine)
  check('nothing while a message is still in its 10 seconds or being sent', waiting.lines.length === 0 && waiting.settled.length === 0)
  const one = sentLines([row('a', 'sent')], mine)
  check('sent: "Sent to Helen Vale", with View opening the conversation, for 4 seconds', one.lines.length === 1 && one.lines[0].message === 'Sent to Helen Vale' && one.lines[0].action.label === 'View' && one.lines[0].action.to === '/app/messages?message=a' && one.lines[0].ms === 4000 && !one.lines[0].alert)
  check('…and it is said once', one.settled.join() === 'a' && sentLines([row('a', 'sent')], new Set(['b'])).lines.length === 0)
  const three = sentLines([row('a', 'sent'), row('b', 'sent'), row('c', 'sent', { toName: 'Nora Vale' })], mine)
  check('several at once are one line: "3 messages sent"', three.lines.length === 1 && three.lines[0].message === '3 messages sent' && three.settled.length === 3)
  const auto = sentLines([row('a', 'sent', { trigger: 'automatic', toName: 'Nora' })], mine)
  check('sent by the switch, it says so: "Reminder sent to Nora automatically"', auto.lines[0]?.message === 'Reminder sent to Nora automatically')
  check('…and several: "2 reminders sent automatically"', sentLines([row('a', 'sent', { trigger: 'automatic' }), row('b', 'sent', { trigger: 'automatic' })], mine).lines[0]?.message === '2 reminders sent automatically')
  const lost = sentLines([row('a', 'failed')], mine)
  check('not sent: "Not sent to Helen Vale" with See why, in the alert colour, and it stays', lost.lines.length === 1 && lost.lines[0].message === 'Not sent to Helen Vale' && lost.lines[0].action.label === 'See why' && lost.lines[0].alert === true && lost.lines[0].ms === undefined)
  const both = sentLines([row('a', 'sent'), row('b', 'failed', { toName: 'Nora Vale' })], mine)
  check('one sent and one not are two lines, each its own', both.lines.map((l) => l.message).join(' / ') === 'Sent to Helen Vale / Not sent to Nora Vale')
  check('a text the phone did not confirm is said as not confirmed, and stays', sentLines([row('a', 'sending', { detail: 'phone_unknown' })], mine).lines[0]?.message === 'Not confirmed to Helen Vale' && sentLines([row('a', 'sending', { detail: 'phone_unknown' })], mine).lines[0]?.alert === true)
  check('…one still waiting for the phone is not said yet', sentLines([row('a', 'sending', { detail: 'phone_waiting' })], mine).lines.length === 0)
  const undone = sentLines([row('a', 'cancelled')], mine)
  check('an undone message says nothing and is finished with', undone.lines.length === 0 && undone.settled.join() === 'a')
  const byHand = sentLines([row('a', 'failed', { delivers: false }), row('b', 'sent', { delivers: false })], mine)
  check('one copied to send by hand (WeChat, LINE) is never said to be sent or not sent', byHand.lines.length === 0 && byHand.settled.length === 2)
  check('a teammate’s message, or one from before this tab opened, is never told', sentLines([row('z', 'sent'), row('y', 'failed')], mine).lines.length === 0)

  check('it reads the rows the browser already reloads, and asks the server nothing', !/fetch\(|callGoogle|supabase|runDispatch/.test(src('services/sentNotices.ts')) && src('services/sentNotices.ts').includes('useStore.subscribe'))
  seenIds: {
    notifyQueued([{ id: 'q1', sendAfter: '2026-12-03T10:00:10Z' }])
    check('what this tab queued is remembered until its end is said', queuedInThisTab().has('q1'))
    settleQueued(['q1'])
    check('…and then let go', !queuedInThisTab().has('q1'))
    break seenIds
  }
}

// ── C6: quiet by design ─────────────────────────────────────────────────────
{
  const files: string[] = []
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const at = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir)
      if (entry.isDirectory()) walk(at)
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(readFileSync(at, 'utf8'))
    }
  }
  walk(new URL('../src/', import.meta.url))
  const all = files.join('\n')
  check('nothing leaves the page: no browser notification and no permission prompt', !/Notification\.requestPermission|new Notification\(|serviceWorker\.register|showNotification\(/.test(all))
  // The meeting recorder's AudioContext only measures the room and mixes the call's audio in: it is never connected to the speakers.
  // An uploaded recording is decoded in an OfflineAudioContext, which renders to memory and never plays.
  const recorder = src('services/recorder.ts') + src('services/transcriptUpload.ts')
  const others = all.replace(src('services/recorder.ts'), '').replace(src('services/transcriptUpload.ts'), '')
  check('no sound', !/new Audio\(|AudioContext|\.play\(\)/.test(others) && !/new Audio\(|\.play\(\)|\.destination\b|new AudioContext\b/.test(src('services/transcriptUpload.ts')) && !/new Audio\(|\.play\(\)|\.destination\b/.test(recorder))
  check('"Approved." and "Discarded." are not said: the row leaving is the sign', !/toast\(\s*'(Approved|Discarded)\.'\s*\)/.test(all) && !all.includes("'Skipped this week.'"))
  check('…and an approval that queues says nothing beside its countdown', !/toast\([^)\n]*Approved\. Sending in/.test(all) && !all.includes('Queued again. Undo is on the toast.'))
  check('the Inbox’s "Approve all" says only what did not happen', /if \(unsaid\) toast\(unsaid\)/.test(src('components/ApprovalCard.tsx')) && !src('components/ApprovalCard.tsx').includes('`Approved ${'))
  const css = src('index.css')
  const reduced = css.slice(css.indexOf('A notification with reduced motion'), css.indexOf('/* A toast on its way out. */'))
  check('with reduced motion a notification fades in and out and does not slide', /prefers-reduced-motion: reduce/.test(reduced) && /\[data-notice\]\.motion-toast \{\s*animation: fade-in 150ms linear !important;/.test(reduced) && /\[data-notice\]\.motion-toast-out \{\s*animation: fade-out 120ms linear forwards !important;/.test(reduced))
  check('…and it is kept on the page for the moment the fade takes', !/reducedMotion\(\) \? 0 : TOAST_LEAVE_MS/.test(src('components/ui.tsx')))
}

console.log(failed === 0 ? `\nAll ${count} notification checks passed.` : `\n${failed} of ${count} notification checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
