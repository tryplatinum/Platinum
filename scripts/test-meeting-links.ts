// Offline checks for a meeting's video link and the firm's default way of
// meeting: what a link may be, how the form starts, who may change the
// setting, what the database refuses, and the five places a link must never
// reach (the student page, the assistant's tools, its prompts, the logs and the
// calendar event). No keys and no network: the database is PGlite with the
// whole migration chain, Supabase is the in-memory stand-in, Google is the
// invented calendar and the model is a fixed answer.
//
//   node --import tsx scripts/test-meeting-links.ts      (also run by npm run test:notes)

import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { FIRM_VIDEO_DEFAULTS, VIDEO_LINK_MAX, availableProviders, firmMeets, providerLabel, validateVideoLink, withoutVideo } from '../shared/meetingLinks.js'
import { meetingFrom } from '../shared/caseload.js'
import { MEET_NOTE, ZOOM_NOTE, defaultLinkChoice, linkChoices, meetActive, meetOffered, meetUnavailable, meetingAhead, meetingSettingView, placeOptions, zoomActive } from '../src/lib/meetingVideo.js'
import { asService, asUser, chain, refusal } from './pgliteChain.js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
// Written straight to stdout: console.* is listened to below, for what the server logs.
const say = (line: string) => process.stdout.write(`${line}\n`)
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  say(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

// An invented link with a passcode in it. None of its parts may reach anywhere but the firm's own screens.
const LINK = 'https://video.example/j/8551234567?pwd=Q1w2e3r4Passcode'
// The invented calendar's Meet link: the link and its code. Its host alone may be named, like any host.
const MEET_LINK = 'https://meet.google.com/aaa-bbbb-ccc'
// A Zoom join link, passcode included. It may appear only in an approved notice, never on the student page, in a tool, a prompt, a log or a calendar event.
const ZOOM_LINK = 'https://us02web.zoom.us/j/12345678901?pwd=ZoomPasscode99'
const PARTS = [LINK, 'video.example', '8551234567', 'Q1w2e3r4Passcode', MEET_LINK, 'aaa-bbbb-ccc', ZOOM_LINK, '12345678901', 'ZoomPasscode99']
const leaked = (text: string) => PARTS.filter((part) => text.includes(part))
// A log may name the host, to say which service failed. What opens the meeting (its path, its passcode) never.
const opens = (text: string) => [LINK, '/j/', '8551234567', 'Q1w2e3r4Passcode'].filter((part) => text.includes(part))

// ── What a link may be ──────────────────────────────────────────────────────
{
  const ok = validateVideoLink(`  ${LINK}  `)
  check('an https link is kept, trimmed', ok.ok && ok.link === LINK)
  const refused = (raw: string) => {
    const r = validateVideoLink(raw)
    return r.ok ? '' : r.reason
  }
  check('http is refused, and the sentence says to use https', /https:\/\//.test(refused('http://video.example/j/1')), refused('http://video.example/j/1'))
  check('javascript: is refused with a sentence', refused('javascript:alert(1)').endsWith('.') && refused('javascript:alert(1)').length > 20, refused('javascript:alert(1)'))
  check('data:, mailto:, an address with no scheme and plain words are refused', ['data:text/html,hi', 'mailto:a@b.example', '//video.example/j/1', 'video.example/j/1', 'join me'].every((raw) => refused(raw) !== ''))
  check(`a link over ${VIDEO_LINK_MAX} characters is refused`, refused(`https://video.example/${'a'.repeat(VIDEO_LINK_MAX)}`).includes('2,048'))
  check('an empty link is refused, and the sentence offers No video link', refused('').includes('No video link') && refused('   ').includes('No video link'))
  check('every refusal is one plain sentence', ['', 'http://x.example', 'javascript:alert(1)', `https://x.example/${'a'.repeat(3000)}`].every((raw) => /^[A-Z].*\.$/.test(refused(raw))))
}

// ── Providers ───────────────────────────────────────────────────────────────
{
  check('Google Meet and Zoom can be chosen only when the server has each; pasting a link is not a firm’s choice', JSON.stringify(availableProviders()) === '[]' && JSON.stringify(availableProviders({ googleMeet: true, zoom: true })) === '["google_meet","zoom"]' && JSON.stringify(availableProviders({ zoom: true })) === '["zoom"]' && JSON.stringify(availableProviders({ googleMeet: true })) === '["google_meet"]')
  check('a stored "Paste a link" reads as None', firmMeets('manual') === 'none' && firmMeets('google_meet') === 'google_meet' && firmMeets('none') === 'none')
  check('a firm’s default is none, manual, google_meet or zoom', JSON.stringify(FIRM_VIDEO_DEFAULTS) === '["none","manual","google_meet","zoom"]')
  check('each has a name a counselor reads', providerLabel('none') === 'None' && providerLabel('manual') === 'Paste a link' && providerLabel('google_meet') === 'Google Meet' && providerLabel('zoom') === 'Zoom')
  const meeting = meetingFrom({ id: 'm', firm_id: 'f', student_id: 's', seq: 1, title: 't', date: '2026-12-10', time: '16:00', duration_min: 45, location: null, status: 'scheduled', transcript: null, agenda: null, brief: null, ai: null, recap: null, google_event_id: null, google_sync: null, created_at: '', updated_at: '', video_link: LINK, video_provider: 'manual', video_external_id: null, counselor_id: null })
  check('a meeting row is read with its link and provider', meeting.videoLink === LINK && meeting.videoProvider === 'manual')
  check('a provider the app does not know is read as none', meetingFrom({ id: 'm', video_provider: 'skype' } as never).videoProvider === undefined)
  check('a meeting from before the migration (no video columns) reads with no link', meetingFrom({ id: 'm', title: 't' } as never).videoLink === undefined)
  check('withoutVideo takes off all three fields', JSON.stringify(withoutVideo({ id: 'm', videoLink: LINK, videoProvider: 'manual', videoExternalId: 'x' })) === '{"id":"m"}')
}

// ── The Schedule dialog: Who, Where, and a new Online meeting's link ────────
// Decided by Aaron on Dec 4 (after PR 67): a new meeting's link can be chosen while scheduling it.
{
  const form = src('src/components/forms.tsx')
  const modal = form.slice(form.indexOf('export function MeetingFormModal'), form.indexOf('/** Cancel this meeting, with "Also notify"'))
  check('Who: a new meeting chooses its student; a reschedule names the student and cannot change it', modal.includes('<Field label="Who">') && /\{meeting \? \(\s*<p className="text-body py-2">\{student \? fullName\(student\) : ''\}<\/p>\s*\) : \(\s*<select/.test(modal))
  check('Where: a list of Online and In-person, Online first; a place saved before stays offered, so a reschedule keeps it', JSON.stringify(placeOptions()) === '["Online","In-person"]' && JSON.stringify(placeOptions('Zoom')) === '["Online","In-person","Zoom"]' && JSON.stringify(placeOptions('In-person')) === '["Online","In-person"]' && modal.includes("location: meeting?.location ?? 'Online'") && modal.includes('placeOptions(meeting?.location)'))
  check('the link is offered only for a new Online meeting; a reschedule keeps its own', modal.includes("const offersLink = !meeting && f.location === 'Online'") && modal.includes("const link: LinkChoice = !offersLink ? 'none'") && modal.includes('changeMeeting(meeting.id, fields)') && !/changeMeeting\(meeting\.id, \{[^}]*video/.test(modal))
  const status = { available: true, connected: true, drive: true, gmail: false, calendar: true, meetLinks: true, repliesAvailable: false, replies: false, driveReconnect: false, reconnect: false }
  const usable = (s: typeof status | undefined) => linkChoices(s).filter((c) => !c.disabled).map((c) => c.value).join()
  check('the choices: Google Meet always listed, then Paste a link and No link', [status, { ...status, meetLinks: false }, { ...status, calendar: false }, undefined].every((s) => JSON.stringify(linkChoices(s).map((c) => c.label)) === '["Google Meet","Paste a link","No link"]'))
  check('…Google Meet can be chosen only where Meet can be added; elsewhere it is greyed out', usable(status) === 'meet,paste,none' && usable({ ...status, meetLinks: false }) === 'paste,none' && usable({ ...status, calendar: false }) === 'paste,none' && usable({ ...status, reconnect: true }) === 'paste,none' && usable(undefined) === 'paste,none')
  check('…with the reason said under it, one for each thing missing', meetUnavailable(status) === undefined && meetUnavailable(undefined) === undefined && meetUnavailable({ ...status, available: false }) === 'Google isn’t set up on this server, so Meet can’t be added.' && meetUnavailable({ ...status, meetLinks: false }) === 'Google Meet links aren’t turned on for Platinum yet.' && meetUnavailable({ ...status, connected: false }) === 'Connect Google in Settings → Connectors to use Meet.' && meetUnavailable({ ...status, reconnect: true }) === 'Reconnect Google in Settings → Connectors to use Meet.' && meetUnavailable({ ...status, calendar: false }) === 'Turn on Google Calendar in Settings → Connectors to use Meet.')
  check('…and a greyed-out choice is never the one used, even if it was picked before', modal.includes('choices.some((c) => c.value === linkPicked && !c.disabled)') && modal.includes('{noMeet && <p className="text-caption text-muted">{noMeet}</p>}') && src('src/components/ui.tsx').includes('disabled={o.disabled}') && src('src/components/ui.tsx').includes('options.filter((o) => !o.disabled).map((o) => o.value)'))
  check('…starting on Google Meet when the firm meets on it and Meet can be added here, otherwise on No link', defaultLinkChoice(status, 'google_meet') === 'meet' && defaultLinkChoice(status, 'none') === 'none' && defaultLinkChoice({ ...status, meetLinks: false }, 'google_meet') === 'none' && defaultLinkChoice(undefined, undefined) === 'none')
  check('a pasted link passes the https rule before anything is saved, and is kept as one the counselor added', modal.includes('validateVideoLink(pasted)') && modal.includes('if (checkedLink && !checkedLink.ok) return setWrongLink(checkedLink.reason)') && modal.includes("{ videoLink: checkedLink.link, videoProvider: 'manual' as const }"))
  check('the choice goes to the calendar request: Google Meet asks for one, anything else asks for none, whatever the firm’s default', modal.includes("scheduleMeeting({ studentId: f.studentId, ...fields, ...video }, { meet: link === 'meet' })") && src('src/lib/meetings.ts').includes('if (options.meet !== undefined) chooseMeet(id, options.meet)') && src('src/lib/calendarSync.ts').includes("callGoogle<PutAnswer>('calendar_put', { meetingId, ...(chosen === undefined ? {} : { meet: chosen }) })"))
  check('…and the notices wait for a link when Google Meet was chosen, or when Zoom will make one', modal.includes("const providerActive = link === 'meet' || zoomWill") && modal.includes('zoomActive(zoomStatus, firmVideo)'))
  check('…and it saves only through scheduleMeeting and changeMeeting', !/addMeeting|updateMeeting/.test(modal))
  check('the student’s page has "Schedule a meeting" beside "Log a meeting", opening this dialog for that student', src('src/screens/counselor/StudentPage.tsx').includes("<Button onClick={() => setModal('schedule')}>Schedule a meeting</Button>") && src('src/screens/counselor/StudentPage.tsx').includes("{modal === 'schedule' && <MeetingFormModal studentId={student.id} onClose={() => setModal(undefined)} />}"))
  check('the meeting’s dialog from the Calendar is titled "<student’s full name>: <about>"', src('src/components/meeting/MeetingPeek.tsx').includes('title={`${fullName(student)}: ${meetingName(meeting)}`}'))
  const meetings = src('src/lib/meetings.ts')
  check('scheduleMeeting and changeMeeting still refuse a link that fails the rule, for one a provider writes later', meetings.includes('addMeeting(checkedLink({ ...meeting, counselorId }))') && meetings.includes('updateMeeting(id, checkedLink(patch))') && meetings.includes('validateVideoLink(fields.videoLink)'))
  check('a link alone does not touch the calendar event', /const ON_THE_CALENDAR = \['title', 'date', 'time', 'durationMin', 'location'\] as const/.test(meetings))
}

// ── The meeting's own page shows it, to the firm ────────────────────────────
{
  const brief = src('src/components/meeting/BriefCard.tsx')
  const join = src('src/components/meeting/JoinLink.tsx')
  check('the meeting shows "Join link", or nothing when there is none', brief.includes("label: 'Join link'") && brief.includes('hide: !meeting.videoLink'))
  check('…with Open, through ExternalLink and https only, and Copy', join.includes('<ExternalLink href={link} http={false} mailto={false}') && join.includes('Open') && join.includes('copyText(link)') && join.includes('Copy'))
  check('the Meetings screen and the student’s Meetings tab both show the meeting through that card', src('src/screens/counselor/Meetings.tsx').includes('<BriefCard') && src('src/screens/counselor/student/MeetingsTab.tsx').includes('<BriefCard'))

  // Add link, Create Meet link, Remove link: on the card of a meeting that has not ended.
  const actions = src('src/components/meeting/MeetingLinkActions.tsx')
  check('the Meetings screen, its Calendar dialog and the student’s Meetings tab offer the link actions; the Overview does not', src('src/screens/counselor/Meetings.tsx').includes('linkActions />') && src('src/components/meeting/MeetingPeek.tsx').includes('linkActions />') && src('src/screens/counselor/student/MeetingsTab.tsx').includes('linkActions />') && !src('src/screens/counselor/student/Overview.tsx').includes('linkActions'))
  check('…only on a meeting that has not ended: no link shows "Add link", a link shows "Remove link" after Open and Copy', brief.includes('const actions = linkActions && meetingAhead(meeting)') && brief.includes('{actions && <AddLinks meeting={meeting} />}') && brief.includes('<JoinLink link={meeting.videoLink}>{actions && <RemoveLink meeting={meeting} />}</JoinLink>') && join.indexOf('Copy') < join.indexOf('{children}'))
  const hour = 3_600_000
  const at = (offset: number) => {
    const d = new Date(Date.now() + offset)
    const pad = (n: number) => String(n).padStart(2, '0')
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
  }
  check('a meeting is "ahead" until it ends, and a held one never is', meetingAhead({ status: 'scheduled', ...at(2 * hour), durationMin: 30 }) && meetingAhead({ status: 'scheduled', ...at(-0.25 * hour), durationMin: 45 }) && !meetingAhead({ status: 'scheduled', ...at(-2 * hour), durationMin: 30 }) && !meetingAhead({ status: 'completed', ...at(2 * hour), durationMin: 30 }))
  const form = src('src/components/forms.tsx')
  const addLink = form.slice(form.indexOf('export function AddLinkModal'))
  check('"Add link" checks the link with the https rule and saves it as one the counselor added, through changeMeeting', addLink.includes('validateVideoLink(link)') && addLink.includes("changeMeeting(meeting.id, { videoLink: checked.link, videoProvider: 'manual', videoExternalId: undefined })") && addLink.includes('<NotSaved>{wrong ?? problem}</NotSaved>'))
  check('"Remove link" asks first, then clears all three fields through changeMeeting', actions.includes("title: 'Remove link'") && actions.includes('changeMeeting(meeting.id, { videoLink: undefined, videoProvider: undefined, videoExternalId: undefined })'))
  check('"Create Meet link" is offered only where Meet can be added, and runs the calendar request with meet: true', actions.includes('const offered = meetOffered(useGoogleStatus(), meeting)') && actions.includes('createMeetLink(meeting.id)') && src('src/lib/calendarSync.ts').includes("callGoogle<PutAnswer>('calendar_put', { meetingId, meet: true })"))
  const status = { available: true, connected: true, drive: true, gmail: false, calendar: true, meetLinks: true, repliesAvailable: false, replies: false, driveReconnect: false, reconnect: false }
  check('Meet is offered on a meeting only with the server’s switch on and this counselor’s Calendar connected, and never on one linked from Google', meetOffered(status, {}) && meetOffered(status, { googleSync: 'synced' }) && !meetOffered(status, { googleSync: 'linked' }) && !meetOffered({ ...status, meetLinks: false }, {}) && !meetOffered({ ...status, calendar: false }, {}) && !meetOffered({ ...status, reconnect: true }, {}) && !meetOffered(undefined, {}))
  check('a new meeting’s notices wait for Meet only when the switch is on, the Calendar is connected and the firm meets on Google Meet', meetActive(status, 'google_meet') && !meetActive(status, 'none') && !meetActive(status, 'manual') && !meetActive(status, 'missing') && !meetActive(status, undefined) && !meetActive({ ...status, meetLinks: false }, 'google_meet') && !meetActive({ ...status, calendar: false }, 'google_meet'))
  check('npm run dev passes MEET_LINKS from .env and .env.local to the server code', /const SERVER_ENV = \[[^\]]*'MEET_LINKS'/.test(src('vite.config.ts')))
  check('…and the dialog starts from that, for a new meeting only', form.includes('defaultLinkChoice(googleStatus, firmVideo)') && src('src/lib/meetingVideo.ts').includes("(meetActive(s, firm) ? 'meet' : 'none')"))
}

// ── Settings, Meetings ──────────────────────────────────────────────────────
{
  const owner = meetingSettingView('owner', 'none')
  const counselor = meetingSettingView('counselor', 'manual')
  check('an owner is offered None and nothing else until a provider exists', owner.editable && JSON.stringify(owner.options) === JSON.stringify([{ value: 'none', label: 'None' }]))
  const page = src('src/screens/counselor/Settings.tsx')
  check('…so Settings lists no Meetings section until the server has Meet or Zoom', page.includes('const providerStatus = { googleMeet: googleStatus?.meetLinks === true, zoom: zoomStatus?.zoomLinks === true }') && page.includes('const providers = availableProviders(providerStatus).length > 0') && page.includes('const videoKept = !providers ? false') && page.includes("s.key === 'meetings' ? videoKept === true"))
  check('Google Meet and Zoom are not in the list without it, not even turned off', owner.options.every((o) => o.value !== 'google_meet' && o.value !== 'zoom'))
  check('a counselor sees the setting, read only, with the reason; a stored "Paste a link" reads as None', !counselor.editable && counselor.current === 'None' && counselor.caption === 'Only the firm’s owner can change this.')
  const meetOwner = meetingSettingView('owner', 'google_meet', { googleMeet: true })
  check('with Meet on the server: None or Google Meet, nothing else', JSON.stringify(meetOwner.options) === JSON.stringify([{ value: 'none', label: 'None' }, { value: 'google_meet', label: 'Google Meet' }]))
  check('…under Google Meet it says what a counselor needs and what happens when Meet can’t be added', meetOwner.caption === MEET_NOTE && MEET_NOTE === 'Each counselor needs Google Calendar connected. If Meet can’t be added, the meeting is saved without a link.' && meetingSettingView('counselor', 'google_meet', { googleMeet: true }).caption.endsWith(MEET_NOTE))
  const zoomOwner = meetingSettingView('owner', 'zoom', { zoom: true })
  check('with Zoom on the server: None or Zoom', JSON.stringify(zoomOwner.options) === JSON.stringify([{ value: 'none', label: 'None' }, { value: 'zoom', label: 'Zoom' }]) && zoomOwner.caption === ZOOM_NOTE)
  const zoomStatus = { zoomLinks: true, connected: true, reconnect: false }
  check('a new meeting’s notices wait for Zoom only when the switch is on, this counselor is connected and the firm meets on Zoom', zoomActive(zoomStatus, 'zoom') && !zoomActive(zoomStatus, 'none') && !zoomActive({ ...zoomStatus, connected: false }, 'zoom') && !zoomActive({ ...zoomStatus, reconnect: true }, 'zoom') && !zoomActive({ zoomLinks: false, connected: true, reconnect: false }, 'zoom'))
  const stored = meetingSettingView('owner', 'manual', { googleMeet: true })
  check('…a stored "Paste a link" is shown as None, and the owner’s next choice is saved over it', stored.value === 'none' && stored.current === 'None')
  const settings = src('src/screens/counselor/Settings.tsx')
  const section = settings.slice(settings.indexOf('function MeetingSettings'), settings.indexOf('// ── Appearance'))
  check('the section is "Meetings" with the row "How your firm meets"', settings.includes("{ key: 'meetings', label: 'Meetings' }") && section.includes('title="Meetings"') && section.includes('label="How your firm meets"'))
  check('only an editable view has a control; everyone else reads the value', /view\.editable \? \(\s*<SegmentedControl/.test(section) && /\) : \(\s*<span className="text-body">\{view\.current\}<\/span>/.test(section))
  check('…the control shows the value as read, and saves any choice that differs from what is stored, so a stored "Paste a link" is replaced', section.includes('value={view.value}') && section.includes('if (next === stored) return'))
  check('the section names no provider and disables nothing', !/Zoom|Google Meet|disabled/.test(section))
}

// ── The database ────────────────────────────────────────────────────────────
{
  const { db, applied } = await chain()
  check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000014_meeting_links.sql'))
  const person = async (email: string) => {
    const id = randomUUID()
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
    return id
  }
  const owner = await person('owner@harborlight.example')
  const counselor = await person('counselor@harborlight.example')
  const firm = (await asUser(db, owner, (tx) => tx.query<{ id: string }>(`select public.create_firm('Harbor Light College Advising', 'Rowan Ashby') as id`))).rows[0].id
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Jules Marlow')`, [firm, counselor])
  const student = randomUUID()
  await asService(db, (tx) => tx.query(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Tessa', 'Wren', 2027)`, [student, firm]))
  const meeting = (extra: string, values: unknown[] = []) =>
    refusal(() => asService(db, (tx) => tx.query(`insert into public.meetings (firm_id, student_id, title, date, time, status${extra ? `, ${extra.split('=')[0]}` : ''}) values ($1, $2, 'Check-in', '2026-12-10', '16:00', 'scheduled'${extra ? ', $3' : ''})`, [firm, student, ...values])))
  const checkFailed = (r: Awaited<ReturnType<typeof refusal>>) => r?.code === '23514'
  check('a meeting with an https link is stored', (await meeting('video_link=', [LINK])) === undefined)
  check('a meeting with no link is stored', (await meeting('')) === undefined)
  check('the database refuses an http link', checkFailed(await meeting('video_link=', ['http://video.example/j/1'])))
  check('…a javascript: link', checkFailed(await meeting('video_link=', ['javascript:alert(1)'])))
  check('…a link over 2,048 characters', checkFailed(await meeting('video_link=', [`https://video.example/${'a'.repeat(2048)}`])))
  check('…an empty link and one with a space in it', checkFailed(await meeting('video_link=', [''])) && checkFailed(await meeting('video_link=', ['https://video.example/j/1 x'])))
  check('…a provider it does not know', checkFailed(await meeting('video_provider=', ['skype'])) && (await meeting('video_provider=', ['zoom'])) === undefined)
  check('…a provider id over 255 characters', checkFailed(await meeting('video_external_id=', ['x'.repeat(256)])) && (await meeting('video_external_id=', ['x'.repeat(255)])) === undefined)
  const saved = randomUUID()
  const save = await refusal(() => asUser(db, counselor, (tx) => tx.query(`select public.save_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { meetings: [{ id: saved, student_id: student, title: 'Essay review', date: '2026-12-11', time: '16:00', duration_min: 45, status: 'scheduled', video_link: LINK, video_provider: 'manual' }] } })])))
  const stored = (await asService(db, (tx) => tx.query<{ video_link: string; video_provider: string }>('select video_link, video_provider from public.meetings where id = $1', [saved]))).rows[0]
  check('a counselor’s save writes the link through save_changes, with no change to that function', save === undefined && stored?.video_link === LINK && stored.video_provider === 'manual', save?.message)
  const refused = await refusal(() => asUser(db, counselor, (tx) => tx.query(`select public.apply_changes($1, $2::jsonb)`, [firm, JSON.stringify({ upsert: { meetings: [{ id: randomUUID(), student_id: student, title: 'x', date: '2026-12-11', time: '16:00', status: 'scheduled', video_link: 'javascript:alert(1)' }] } })])))
  check('…and the same check refuses a bad link that comes through apply_changes', refused?.code === '23514')
  const read = async () => (await asService(db, (tx) => tx.query<{ v: string }>('select default_video_provider as v from public.firms where id = $1', [firm]))).rows[0].v
  check('a new firm meets with no link by default', (await read()) === 'none')
  const byCounselor = await asUser(db, counselor, (tx) => tx.query(`update public.firms set default_video_provider = 'manual' where id = $1`, [firm]))
  check('a counselor cannot change how the firm meets', (byCounselor.affectedRows ?? 0) === 0 && (await read()) === 'none')
  const byOwner = await asUser(db, owner, (tx) => tx.query(`update public.firms set default_video_provider = 'manual' where id = $1`, [firm]))
  check('the owner can', byOwner.affectedRows === 1 && (await read()) === 'manual')
  check('…to none, manual, google_meet or zoom only', checkFailed(await refusal(() => asUser(db, owner, (tx) => tx.query(`update public.firms set default_video_provider = 'teams' where id = $1`, [firm])))))
  check('a counselor reads the firm’s default', (await asUser(db, counselor, (tx) => tx.query<{ v: string }>('select default_video_provider as v from public.firms where id = $1', [firm]))).rows[0]?.v === 'manual')
  await db.close()
}

// ── The one message a link may go in: a meeting notice the counselor approved ─
{
  const { noticeText, timeZoneName } = await import('../shared/meetingNotice.js')
  const { reminderQueue } = await import('../src/lib/reminders.js')
  const { recapNotice, essayFeedbackNotice } = await import('../src/lib/undoSend.js')
  const { buildSeed } = await import('../src/data/seed.js')
  const notice = noticeText({ kind: 'scheduled', recipient: 'student', language: 'en', counselorName: 'Rowan Ashby', studentFirstName: 'Tessa', date: '2026-12-10', time: '16:00', timeZoneName: timeZoneName('America/Los_Angeles', 'en'), durationMinutes: 45, link: LINK })
  check('the link is in the meeting notice’s text, on its "Join:" line', notice.includes(`\nJoin: ${LINK}\n`))
  check('…and not in a cancellation', !noticeText({ kind: 'cancelled', recipient: 'parent', language: 'zh-Hant', counselorName: 'Rowan Ashby', studentFirstName: 'Tessa', date: '2026-12-10', time: '16:00', timeZoneName: 'x', durationMinutes: 45, link: LINK }).includes('video.example'))
  // A sample firm where every meeting carries the link: nothing else built for a student may pick it up.
  const sample = buildSeed()
  const data = { ...sample, meetings: sample.meetings.map((m) => ({ ...m, videoLink: LINK, videoProvider: 'manual' as const })) }
  const bodies = [
    ...reminderQueue(data).flatMap((r) => [r.message.body, r.message.bodyEn ?? '']),
    ...data.meetings.flatMap((m) => data.students.filter((s) => s.id === m.studentId).map((s) => recapNotice(s, m))),
    ...data.students.map((s) => essayFeedbackNotice(s, 'Rowan', 'Personal statement')),
  ]
  check(`it is in no other message built for a student: reminders, recaps, essay feedback (${bodies.length} checked)`, bodies.length > 10 && bodies.every((b) => leaked(b).length === 0))
}

// ── Where a link must never go ──────────────────────────────────────────────
process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.ANTHROPIC_API_KEY = 'test-key-never-used'
process.env.GOOGLE_CLIENT_ID = 'links-client.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'links-secret'
process.env.GOOGLE_TOKEN_KEY = Buffer.alloc(32, 9).toString('base64')
process.env.PUBLIC_APP_URL = 'https://app.example'
for (const name of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'VERCEL', 'NODE_ENV', 'GOOGLE_FAKE', 'GOOGLE_FAKE_STATE', 'SEND_ALLOWLIST']) delete process.env[name]

const store = fakeSupabase()
const toModel: string[] = []
const outside: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await store.fetch(input, init)
  if (answer) return answer
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.origin === 'https://api.anthropic.com') {
    toModel.push(input instanceof Request ? await input.text() : String(init?.body ?? ''))
    return new Response(JSON.stringify({ id: 'msg_links', type: 'message', role: 'assistant', model: 'stand-in', content: [{ type: 'text', text: 'Noted.' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'content-type': 'application/json' } })
  }
  outside.push(url.origin)
  throw new Error('An offline test tried to leave the machine')
}) as typeof fetch

// Everything the server writes to the console from here on.
const written: string[] = []
const realConsole = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug }
for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) console[method] = (...args: unknown[]) => void written.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))

const F = { firm: 'cccccccc-0000-4000-8000-000000000001', owner: 'cccccccc-0000-4000-8000-0000000000a1', student: 'cccccccc-0000-4000-8000-0000000000a3', meeting: 'cccccccc-0000-4000-8000-0000000000a5', thread: 'cccccccc-0000-4000-8000-0000000000a6', meet: 'cccccccc-0000-4000-8000-0000000000a7', newMeeting: 'cccccccc-0000-4000-8000-0000000000a8', zoom: 'cccccccc-0000-4000-8000-0000000000aa' }
const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
const LINK_TOKEN = 'MeetingLinksTokenForTheStudentPage_01234567'
for (const [table, row] of [
  ['firms', { id: F.firm, name: 'Harbor Light College Advising', default_video_provider: 'manual', time_zone: 'America/Los_Angeles' }],
  ['firm_members', { firm_id: F.firm, user_id: F.owner, role: 'owner', display_name: 'Rowan Ashby' }],
  ['students', { id: F.student, firm_id: F.firm, first_name: 'Tessa', last_name: 'Wren', grad_year: 2027, archived: false, onboarded_on: '2026-09-01', activities: [] }],
  // Every row holds all three video fields, as a read of `*` would. What the code chooses to pass on is what is checked.
  ['meetings', { id: F.meeting, firm_id: F.firm, student_id: F.student, title: 'Princeton essay review', date: soon, time: '16:00', duration_min: 45, location: 'Online', status: 'scheduled', transcript: null, agenda: null, brief: null, ai: null, recap: null, google_event_id: null, google_sync: null, video_link: LINK, video_provider: 'manual', video_external_id: '8551234567' }],
  // One whose link Google Meet made on the counselor's own event.
  ['meetings', { id: F.meet, firm_id: F.firm, student_id: F.student, title: 'Activities list review', date: soon, time: '17:00', duration_min: 30, location: 'Online', status: 'scheduled', transcript: null, agenda: null, brief: null, ai: null, recap: null, google_event_id: 'fakemade1', google_sync: 'synced', video_link: MEET_LINK, video_provider: 'google_meet', video_external_id: 'aaa-bbbb-ccc' }],
  ['meetings', { id: F.zoom, firm_id: F.firm, student_id: F.student, title: 'College list check', date: soon, time: '15:00', duration_min: 30, location: 'Online', status: 'scheduled', transcript: null, agenda: null, brief: null, ai: null, recap: null, google_event_id: null, google_sync: null, video_link: ZOOM_LINK, video_provider: 'zoom', video_external_id: '12345678901' }],
  ['student_links', { id: 'cccccccc-0000-4000-8000-0000000000a9', firm_id: F.firm, student_id: F.student, token_hash: createHash('sha256').update(LINK_TOKEN).digest('hex'), expires_at: '2099-01-01T00:00:00.000Z', revoked_at: null }],
  // The notice the counselor approved, which is the one message that carries the link.
  ['outbox', { id: 'cccccccc-0000-4000-8000-0000000000b1', firm_id: F.firm, student_id: F.student, to_kind: 'student', to_name: 'Tessa Wren', parent_id: null, channel: 'text', language: 'en', kind: 'meeting_notice', body: `Hi Tessa, you have a meeting with Rowan Ashby on Thursday, December 10 at 4:00 PM Pacific Time. It runs 45 minutes.\nJoin: ${LINK}\n\nRowan Ashby`, body_en: null, trigger: 'approved', task_id: null, note: null, dedupe_key: null, status: 'sent', sent_at: '2026-12-04T20:00:00.000Z', send_after: '2026-12-04T20:00:10.000Z', approved_by: F.owner, approved_at: '2026-12-04T20:00:00.000Z', approval: { by: 'Rowan Ashby', byId: F.owner, at: '2026-12-04T20:00:00.000Z' }, provider_message_id: null, error: null, delivery_detail: null, meeting_id: F.meeting }],
] as const) store.table(table).push({ seq: 1, created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z', ...row })
store.users.set('owner-token', F.owner)
store.people.set(F.owner, { email: 'rowan@harborlight.example', confirmed: true })
store.rpc('reserve_agent_call', () => true)

const { limiter } = await import('../server/rateLimit.js')
let next = 0
async function send(handler: (request: Request) => Promise<Response>, init: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  limiter.forget()
  const headers: Record<string, string> = { 'x-forwarded-for': `10.88.0.${next++ % 250}`, ...(init.headers ?? {}) }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  const response = await handler(new Request('http://localhost/api/x', { method: init.method ?? 'POST', headers, body: init.body === undefined ? null : JSON.stringify(init.body) }))
  return { status: response.status, text: await response.text() }
}

// 1. The student page, by link (and a student's sign-in, which gets the same page).
{
  const student = await import('../api/student.js')
  const page = await send(student.GET, { method: 'GET', headers: { 'x-student-token': LINK_TOKEN } })
  check('the student page shows the meeting, and the one whose link Meet made', page.status === 200 && page.text.includes('Princeton essay review') && page.text.includes('Activities list review'), String(page.status))
  check('…and not its link, though the meeting’s sent notice holds it', leaked(page.text).length === 0 && !/video/i.test(page.text) && !page.text.includes('meeting_notice'), leaked(page.text).join(', '))
  check('server/studentLink.ts reads meetings by named columns and names no video column', !/video/i.test(src('server/studentLink.ts')) && !/from\('meetings'\)\.select\('\*'\)/.test(src('server/studentLink.ts')))
  check('the student’s screens never read a video link', !/videoLink|video_link/.test(src('src/screens/student/StudentView.tsx')))
}

// 2. The assistant: its prompt, the student's header and every meeting tool.
{
  const agent = await import('../api/agent.js')
  toModel.length = 0
  const answer = await send(agent.POST, { headers: { authorization: 'Bearer owner-token' }, body: { studentId: F.student, message: 'When do I see Tessa next?' } })
  check('the assistant was asked about the student with the meeting', answer.status === 200 && toModel.length > 0 && toModel.some((body) => body.includes('Princeton essay review')), `${answer.status} ${answer.text.slice(0, 120)}`)
  check('…and nothing of the link went into the system prompt, the summary or the turn', toModel.every((body) => leaked(body).length === 0), toModel.flatMap(leaked).join(', '))

  const { createClient } = await import('@supabase/supabase-js')
  const { runTool } = await import('../server/agent/tools.js')
  const client = createClient(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer owner-token' } } })
  const service = createClient(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false } })
  const ctx = { firmId: F.firm, counselorId: F.owner, counselorName: 'Rowan Ashby', counselorFirstName: 'Rowan', firmName: 'Harbor Light College Advising', studentId: F.student, threadId: F.thread, user: client, service, createdProposals: [], today: new Date().toISOString().slice(0, 10) } as never
  for (const [tool, input] of [
    ['list_meetings', { studentId: F.student }],
    ['search_meetings', { keyword: 'Princeton' }],
    ['list_recent_messages', { limit: 10 }],
    ['list_pending_review', {}],
    ['list_reminders_due', {}],
    ['get_student', {}],
    ['list_calendar', {}],
  ] as const) {
    const result = await runTool(ctx, tool, { ...input })
    const text = JSON.stringify(result)
    check(`${tool}: its result holds nothing of the link`, leaked(text).length === 0 && !/video/i.test(text), `${leaked(text).join(', ')} ${text.slice(0, 160)}`)
  }
  const listed = await runTool(ctx, 'list_meetings', { studentId: F.student })
  check('…and list_meetings did find the meeting, and the one with a Meet link', JSON.stringify(listed).includes('Princeton essay review') && JSON.stringify(listed).includes('Activities list review') && JSON.stringify(listed).includes('College list check'))
  toModel.length = 0
  const brief = await runTool(ctx, 'prepare_meeting_brief', { meetingId: F.meeting })
  check('prepare_meeting_brief: nothing of the link in what it asked the model or what it answered', toModel.every((body) => leaked(body).length === 0) && leaked(JSON.stringify(brief)).length === 0, toModel.flatMap(leaked).join(', '))
  const agentFiles = ['server/agent/run.ts', 'server/agent/summary.ts', 'server/agent/brief.ts', 'server/prompts.ts', 'server/agent/toolDefinitions.ts']
  check('no assistant file or prompt names a video column', agentFiles.every((f) => !/video/i.test(src(f))), agentFiles.filter((f) => /video/i.test(src(f))).join(', '))
  check('the assistant’s copy of the caseload has every meeting’s video taken off', src('server/agent/tools.ts').includes('meetings: data.meetings.map(withoutVideo)'))
}

// 3. The calendar event.
{
  const { CALENDAR_SCOPE, DRIVE_SCOPE } = { CALENDAR_SCOPE: (await import('../shared/calendar.js')).CALENDAR_SCOPE, DRIVE_SCOPE: (await import('../shared/google.js')).DRIVE_SCOPE }
  const { eventPayload } = await import('../shared/calendar.js')
  const { putEvent } = await import('../server/google/calendar.js')
  const { google } = await import('../server/google/config.js')
  const { forgetAccessTokens } = await import('../server/google/connection.js')
  const { fakeGoogle, resetFakeCalendar } = await import('../server/google/fakeDrive.js')
  const { encryptToken } = await import('../server/google/secrets.js')
  const { createClient } = await import('@supabase/supabase-js')
  const sent: unknown[] = []
  google.fetch = (url, init) => {
    if (typeof init?.body === 'string') sent.push(init.body)
    sent.push(url)
    return fakeGoogle(url, init)
  }
  resetFakeCalendar()
  store.table('google_connections').push({ user_id: F.owner, firm_id: F.firm, google_address: 'rowan.counselor@example.com', scopes: [DRIVE_SCOPE, CALENDAR_SCOPE], refresh_token_encrypted: encryptToken('fake-refresh-token', F.owner, process.env.GOOGLE_TOKEN_KEY!), connected_at: new Date().toISOString(), last_error: null })
  forgetAccessTokens()
  const me = { ok: true as const, userId: F.owner, firmId: F.firm, role: 'owner' as const, client: createClient(FAKE_SUPABASE_URL, 'anon', { auth: { persistSession: false } }) as never }
  const made = await putEvent(me, new Request('https://app.example/api/google', { method: 'POST' }), F.meeting)
  const body = sent.map(String).join('\n')
  check('a meeting with a link is put on the calendar', made.sync === 'synced' && body.includes('Princeton essay review'), made.sync)
  check('…and nothing of the link is in what was sent to Google', leaked(body).length === 0, leaked(body).join(', '))
  sent.length = 0
  const zoomed = await putEvent(me, new Request('https://app.example/api/google', { method: 'POST' }), F.zoom)
  const zoomBody = sent.map(String).join('\n')
  check('a meeting with a Zoom link is put on the calendar with no Zoom link in the event', zoomed.sync === 'synced' && leaked(zoomBody).length === 0 && !zoomBody.includes('zoom.us'), leaked(zoomBody).join(', '))
  const payload = eventPayload({ id: F.meeting, title: 'Essay review', date: soon, time: '16:00', durationMin: 45, location: 'Online', videoLink: LINK } as never, 'Tessa', 'https://app.example/app/meetings', 'America/Los_Angeles')
  check('the event body is built field by field: a link on the meeting is not in it', leaked(JSON.stringify(payload)).length === 0)
  const calendarCode = src('server/google/calendar.ts')
  const videoLines = calendarCode.split('\n').filter((l) => /video/i.test(l))
  check('server/google/calendar.ts reads a meeting’s video_link only to know whether it has one, and the firm’s default; it builds the event field by field', videoLines.length === 4 && videoLines.every((l) => /select\('video_link'\)|own\.data\.video_link\) return false|select\('default_video_provider'\)|default_video_provider === 'google_meet'/.test(l)) && calendarCode.includes('eventPayload({ id: meeting.id, title: meeting.title, date: meeting.date, time: meeting.time, durationMin: meeting.duration_min, location: meeting.location }'), videoLines.join(' | '))

  // With MEET_LINKS=on a new meeting's event asks Google for a Meet. The link comes back to the counselor only.
  const { meetPause } = await import('../server/google/calendar.js')
  const { FAKE_MEET_LINK } = await import('../server/google/fakeDrive.js')
  process.env.MEET_LINKS = 'on'
  meetPause.ms = 0
  const firmRow = store.table('firms').find((f) => f.id === F.firm)!
  firmRow.default_video_provider = 'google_meet'
  store.table('meetings').push({ id: F.newMeeting, firm_id: F.firm, student_id: F.student, title: 'Supplement planning', date: soon, time: '18:00', duration_min: 30, location: 'Online', status: 'scheduled', google_event_id: null, google_sync: null, video_link: null, video_provider: null, video_external_id: null })
  sent.length = 0
  const meet = await putEvent(me, new Request('https://app.example/api/google', { method: 'POST' }), F.newMeeting)
  check('a new meeting for a firm that meets on Meet gets its Meet link back from the invented calendar', meet.meet?.status === 'made' && meet.meet.link === MEET_LINK && FAKE_MEET_LINK === MEET_LINK, JSON.stringify(meet.meet))
  const bodies = sent.filter((s): s is string => typeof s === 'string' && s.startsWith('{')).map((s) => JSON.parse(s) as { description?: string; location?: string; conferenceData?: unknown })
  check('…the Meet link is not in the event’s description or place, in any write', bodies.length > 0 && bodies.every((b) => !/meet\.google\.com/i.test(`${b.description ?? ''} ${b.location ?? ''}`)))
  check('…what was sent about it is the request for one and nothing more', bodies.filter((b) => b.conferenceData).length === 1 && bodies.every((b) => !b.conferenceData || JSON.stringify(Object.keys(b.conferenceData as object)) === '["createRequest"]'))
  const { fakeCalendarEvents } = await import('../server/google/fakeDrive.js')
  const kept = fakeCalendarEvents().find((e) => e.id === meet.eventId)
  check('…and the event on the calendar carries it only as its conference, as Google keeps it', Boolean(kept?.conference) && !/meet\.google\.com/i.test(`${kept?.summary} ${kept?.location}`))
  check('…nothing is written on the meeting by the server: the browser keeps the link', store.table('meetings').find((m) => m.id === F.newMeeting)?.video_link === null)
  delete process.env.MEET_LINKS
  firmRow.default_video_provider = 'manual'
}

// 4. The logs.
{
  const { line, scrub } = await import('../server/log.js')
  const logged = JSON.stringify(line('error', `could not open ${LINK}`, { setting: LINK, code: 'https://video.example/j/8551234567', outcome: LINK }, new Error(`refused ${LINK} for "${LINK}"`)))
  check('a log line keeps nothing that opens a meeting: not in the event, a field or an error', opens(logged).length === 0 && !logged.includes('"setting"') && !logged.includes('"outcome"') && !logged.includes('"code"'), logged)
  check('…a link in free text keeps its host only', scrub('see https://meet.example/abc-defg-hij now') === 'see https://meet.example/… now', scrub('see https://meet.example/abc-defg-hij now'))
  check('nothing the server wrote in this run holds any part of the link', written.length > 0 && written.every((text) => leaked(text).length === 0), written.filter((t) => leaked(t).length > 0).slice(0, 2).join(' | '))
}

check('nothing tried to reach anything outside the stand-ins', outside.length === 0, outside.join(', '))
Object.assign(console, realConsole)
globalThis.fetch = realFetch

say(failed ? `\n${failed} of ${count} meeting link checks FAILED.` : `\nAll ${count} meeting link checks passed.`)
process.exit(failed ? 1 : 0)
