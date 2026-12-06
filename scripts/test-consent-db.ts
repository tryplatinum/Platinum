// What the database itself enforces about consent to texts, the stop list, the
// firm's time zone, what leaving a firm removes, and deleting a firm.
// Offline: the whole migration chain runs in PGlite (see scripts/pgliteChain.ts).
//
//   node --import tsx scripts/test-consent-db.ts      (also run by npm run test:notes)

import { randomUUID } from 'node:crypto'
import { asService, asUser, chain, refusal, type Db } from './pgliteChain'
import { AGED, cutoff, projectRef } from './retention-report'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const { db, applied } = await chain()
check(`the migration chain runs clean through ${applied.at(-1)}`, applied.includes('20261215000011_consent.sql'))

const one = async <T>(tx: Db, sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows[0]
async function person(email: string): Promise<string> {
  const id = randomUUID()
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
  return id
}
const as = <T>(userId: string, sql: string, params: unknown[] = []) => asUser(db, userId, (tx) => tx.query<T>(sql, params))
const refused = (userId: string, sql: string, params: unknown[] = []) => refusal(() => as(userId, sql, params))
const service = <T>(sql: string, params: unknown[] = []) => asService(db, (tx) => tx.query<T>(sql, params))
const n = async (sql: string, params: unknown[] = []) => Number(((await service<{ n: number }>(sql, params)).rows[0] as { n: number }).n)

const owner = await person('owner@northgate.example')
const counselor = await person('counselor@northgate.example')
const otherOwner = await person('owner@elsewhere.example')
const firm = (await asUser(db, owner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).id
const otherFirm = (await asUser(db, otherOwner, (tx) => one<{ id: string }>(tx, `select public.create_firm('Elsewhere Advising', 'Rowan Hale') as id`))).id
await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
const student = randomUUID()
const parent = randomUUID()
const otherStudent = randomUUID()
const otherParent = randomUUID()
await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Emily', 'Chen', 2027), ($3, $4, 'Leo', 'Park', 2027)`, [student, firm, otherStudent, otherFirm])
await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, phone) values ($1, $2, $3, 'Helen Chen', 'Mother', 'en', 'text', '+15551230001'), ($4, $5, $6, 'Mina Park', 'Mother', 'en', 'text', '+15551230002')`, [parent, firm, student, otherParent, otherFirm, otherStudent])

const consent = (extra: Record<string, unknown> = {}) => {
  const row = { firm_id: firm, student_id: student, contact_kind: 'parent', parent_id: parent, agreed_by: 'self', agreed_on: '2026-12-01', wording_version: 'texts-2026-12-04', ...extra }
  const cols = Object.keys(row)
  return { sql: `insert into public.contact_consents (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id, recorded_by`, params: Object.values(row) }
}

// ── Consent ─────────────────────────────────────────────────────────────────
{
  const c = consent({ recorded_by: owner })
  const made = await as<{ id: string; recorded_by: string }>(counselor, c.sql, c.params)
  const row = made.rows[0]
  check('a member records a parent’s consent', Boolean(row?.id))
  check('…and who recorded it is the signed-in person, whatever the row said', row?.recorded_by === counselor)

  const other = consent({ firm_id: otherFirm, student_id: otherStudent, parent_id: otherParent })
  check('a member cannot record consent in another firm', (await refused(counselor, other.sql, other.params)) !== undefined)
  const crossed = consent({ parent_id: otherParent })
  check('…nor point a consent at another firm’s parent', (await refused(counselor, crossed.sql, crossed.params)) !== undefined)
  const sibling = randomUUID()
  await service(`insert into public.students (id, firm_id, first_name, last_name, grad_year) values ($1, $2, 'Ava', 'Chen', 2028)`, [sibling, firm])
  const wrongChild = consent({ student_id: sibling })
  check('…nor tie a parent to a student who is not theirs', (await refused(counselor, wrongChild.sql, wrongChild.params))?.code === '23514')
  const guardianForParent = consent({ agreed_by: 'guardian' })
  check('a guardian agrees only for a student, never for a parent', (await refused(counselor, guardianForParent.sql, guardianForParent.params)) !== undefined)

  const seenByOther = await as(otherOwner, `select id from public.contact_consents`)
  check('another firm reads none of it', seenByOther.rows.length === 0)

  const changed = await refused(counselor, `update public.contact_consents set agreed_on = '2020-01-01' where id = $1`, [row.id])
  check('a recorded consent cannot be rewritten', changed?.code === '42501')
  const withdrawn = await as<{ withdrawn_at: string; withdrawn_by: string }>(owner, `update public.contact_consents set withdrawn_at = '2000-01-01', withdrawn_by = $2 where id = $1 returning withdrawn_at, withdrawn_by`, [row.id, counselor])
  check('it can be withdrawn, stamped now and by the signed-in person', withdrawn.rows[0]?.withdrawn_by === owner && new Date(withdrawn.rows[0].withdrawn_at).getFullYear() >= 2026)
  const again = await refused(counselor, `update public.contact_consents set withdrawn_at = null where id = $1`, [row.id])
  check('…and once withdrawn it cannot be brought back', again?.code === '42501')
  const deleted = await refused(owner, `delete from public.contact_consents where id = $1 returning id`, [row.id])
  check('a consent is never deleted by a member, not even the owner', deleted !== undefined && (await n(`select count(*)::int as n from public.contact_consents where id = $1`, [row.id])) === 1)

  const s = consent({ contact_kind: 'student', parent_id: null, agreed_by: 'guardian' })
  check('a guardian’s consent for a student is its own row', (await refused(owner, s.sql, s.params)) === undefined)
}

// ── Stop list ───────────────────────────────────────────────────────────────
{
  const add = (who: string, f: string, channel: string, value: string) => refused(who, `insert into public.contact_stops (firm_id, channel, value, added_by) values ($1, $2, $3, $4)`, [f, channel, value, otherOwner])
  check('a member adds a number', (await add(counselor, firm, 'text', '+15551230001')) === undefined)
  check('…kept as it is compared: +digits only', (await add(counselor, firm, 'text', '(555) 123-0001')) !== undefined)
  check('an address is kept in lower case only', (await add(counselor, firm, 'email', 'Mom@Example.com')) !== undefined && (await add(counselor, firm, 'email', 'mom@example.com')) === undefined)
  check('the same number twice is one row', (await add(owner, firm, 'text', '+15551230001'))?.code === '23505')
  check('who added it is the signed-in person', (await n(`select count(*)::int as n from public.contact_stops where firm_id = $1 and added_by = $2`, [firm, counselor])) === 2)
  check('another firm cannot add to this firm’s list', (await add(otherOwner, firm, 'text', '+15559990000')) !== undefined)
  check('…nor read it', (await as(otherOwner, `select id from public.contact_stops where firm_id = $1`, [firm])).rows.length === 0)
  const removed = await as(counselor, `delete from public.contact_stops where firm_id = $1 and channel = 'email' returning id`, [firm])
  check('a member can take an address off the list', removed.rows.length === 1)
  const foreign = await as(otherOwner, `delete from public.contact_stops where firm_id = $1 returning id`, [firm])
  check('…another firm cannot', foreign.rows.length === 0)
}

// ── Time zone ───────────────────────────────────────────────────────────────
{
  const zone = (await service<{ time_zone: string }>(`select time_zone from public.firms where id = $1`, [firm])).rows[0]?.time_zone
  check('every firm starts in Pacific time', zone === 'America/Los_Angeles')
  check('the owner changes it to another US zone', (await refused(owner, `update public.firms set time_zone = 'America/New_York' where id = $1`, [firm])) === undefined && (await n(`select count(*)::int as n from public.firms where id = $1 and time_zone = 'America/New_York'`, [firm])) === 1)
  check('…but not to a zone outside the list', (await refused(owner, `update public.firms set time_zone = 'Europe/London' where id = $1`, [firm]))?.code === '23514')
  const byCounselor = await as(counselor, `update public.firms set time_zone = 'America/Chicago' where id = $1 returning id`, [firm])
  check('a counselor cannot change it', byCounselor.rows.length === 0)
}

// ── Leaving takes the member's conversation with it ────────────────────────
{
  const thread = randomUUID()
  await service(`insert into public.agent_threads (id, firm_id, counselor_id, student_id, title) values ($1, $2, $3, $4, 'About Emily')`, [thread, firm, counselor, student])
  await service(`insert into public.agent_messages (thread_id, firm_id, role, content) values ($1, $2, 'user', '[{"type":"text","text":"How is Emily doing?"}]'::jsonb)`, [thread, firm])
  const proposal = randomUUID()
  await service(`insert into public.agent_proposals (id, firm_id, student_id, thread_id, kind, payload, status) values ($1, $2, $3, $4, 'message', '{}'::jsonb, 'pending')`, [proposal, firm, student, thread])
  const left = await refused(counselor, `select public.leave_firm()`)
  check('the counselor leaves the firm', left === undefined, left?.message)
  check('…their assistant conversation’s messages are gone', (await n(`select count(*)::int as n from public.agent_messages where thread_id = $1`, [thread])) === 0)
  check('…and its title', (await n(`select count(*)::int as n from public.agent_threads where id = $1 and title is null`, [thread])) === 1)
  check('…while a draft it left in the firm’s Inbox stays', (await n(`select count(*)::int as n from public.agent_proposals where id = $1`, [proposal])) === 1)
  check('…and no profile, count or observation of theirs is left in the firm', (await n(`select (select count(*) from public.counselor_profiles where user_id = $1) + (select count(*) from public.counselor_touches where user_id = $1) + (select count(*) from public.observations where user_id = $1) as n`, [counselor])) === 0)
}

// ── Recording consent and meeting transcripts (20261215000021) ──────────────
{
  // The counselor left above; they join again for these checks and go at the end.
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
  const consentOf = async () => (await service<{ at: string | null; by: string | null; method: string | null; party: string | null; parent_id: string | null; opt_out: boolean }>(`select recording_consent_at at, recording_consent_by by, recording_consent_method method, recording_consent_party party, recording_consent_parent_id parent_id, recording_opt_out opt_out from public.students where id = $1`, [student])).rows[0]
  const set = (who: string, method: string | null, at: string | null, optOut: boolean, party: string | null = method ? 'parent' : null, parentId: string | null = method && party !== 'student_adult' ? parent : null) =>
    refused(who, `select public.set_recording_consent($1, $2, $3, $4, $5, $6)`, [student, method, at, optOut, party, parentId])
  check('a student starts with no recording consent and no opt-out', (await consentOf()).at === null && (await consentOf()).opt_out === false)
  check('a counselor records verbal consent from the student’s mother', (await set(counselor, 'verbal', '2026-12-01T10:00:00Z', false)) === undefined)
  const given = await consentOf()
  check('…recorded as given by that counselor, on that day, verbally', given.by === counselor && given.method === 'verbal' && given.at !== null)
  check('…with the mother as the party who agreed', given.party === 'parent' && given.parent_id === parent)
  check('consent is written, verbal or by email only', (await set(counselor, 'nodded', null, false))?.code === '22023')
  check('consent cannot be dated in the future', (await set(counselor, 'written', '2099-01-01T00:00:00Z', false))?.code === '22023')
  check('another firm’s owner cannot set it', (await set(otherOwner, 'written', null, false))?.code === '42501')
  check('consent needs who agreed', (await set(counselor, 'written', null, false, null, null))?.code === '22023')
  check('…a party of parent, guardian or the adult student only', (await set(counselor, 'written', null, false, 'neighbor', null))?.code === '22023')
  check('…a parent party needs a parent', (await set(counselor, 'written', null, false, 'parent', null))?.code === '22023')
  check('…and that parent is this student’s, not another family’s', (await set(counselor, 'written', null, false, 'parent', otherParent))?.code === '22023')
  check('…the adult student names no parent', (await set(counselor, 'written', null, false, 'student_adult', parent))?.code === '22023')
  check('the student, 18 or over, can be the one who agreed', (await set(counselor, 'written', null, false, 'student_adult')) === undefined && (await consentOf()).party === 'student_adult' && (await consentOf()).parent_id === null)
  check('the database refuses a parent id with the adult student as party', (await refusal(() => service(`update public.students set recording_consent_parent_id = $1 where id = $2`, [parent, student]))) !== undefined)
  check('…and a parent of another student', (await refusal(() => service(`update public.students set recording_consent_party = 'parent', recording_consent_parent_id = $1 where id = $2`, [otherParent, student]))) !== undefined)
  await set(counselor, 'verbal', '2026-12-01T10:00:00Z', false)
  // A whole-row save of the student (what the store sends) leaves consent as it is.
  await as(owner, `update public.students set first_name = 'Emily', recording_consent_at = null, recording_consent_method = null, recording_consent_by = null, recording_opt_out = true where id = $1`, [student])
  const kept = await consentOf()
  check('saving the student row keeps consent and opt-out as they were', kept.by === counselor && kept.method === 'verbal' && kept.opt_out === false)
  const named = await refused(owner, `insert into public.students (id, firm_id, first_name, last_name, grad_year, recording_consent_at, recording_consent_method, recording_consent_by) values ($1, $2, 'Ivy', 'Lin', 2028, now(), 'written', $3)`, [randomUUID(), firm, counselor])
  check('a new student row from a browser cannot carry consent in someone’s name', named === undefined && (await n(`select count(*)::int n from public.students where first_name = 'Ivy' and recording_consent_at is null and recording_consent_by is null`)) === 1)
  check('the opt-out is recorded, and taking consent back clears who and how', (await set(owner, null, null, true)) === undefined && (await consentOf()).opt_out === true && (await consentOf()).by === null && (await consentOf()).method === null && (await consentOf()).party === null && (await consentOf()).parent_id === null)
  // A guardian who agreed and is later deleted: the party stays, the id empties,
  // and the opt-out can still be changed without choosing again.
  const guardian = randomUUID()
  await service(`insert into public.parents (id, firm_id, student_id, name, relationship, language, channel, email) values ($1, $2, $3, 'Rowan Ellery', 'Guardian', 'en', 'email', 'rowan@example.com')`, [guardian, firm, student])
  check('a guardian of the student can be the one who agreed', (await set(owner, 'email', null, false, 'guardian', guardian)) === undefined && (await consentOf()).parent_id === guardian)
  await service(`delete from public.parents where id = $1`, [guardian])
  const orphan = await consentOf()
  check('deleting that guardian keeps the consent and the party, and empties the id', orphan.method === 'email' && orphan.party === 'guardian' && orphan.parent_id === null)
  check('…and the opt-out still changes without choosing again', (await set(owner, 'email', orphan.at, true, 'guardian', null)) === undefined && (await consentOf()).opt_out === true)
  check('…but new consent from a parent needs a parent', (await set(owner, 'email', null, false, 'parent', null))?.code === '22023')
  await set(owner, 'written', null, false)

  // Transcripts: members read them, nobody writes them from a browser, one ready per meeting.
  const meeting = randomUUID()
  const otherMeeting = randomUUID()
  await service(`insert into public.meetings (id, firm_id, student_id, title, date, time, status) values ($1, $2, $3, 'Check-in', current_date, '16:00', 'scheduled')`, [meeting, firm, student])
  await service(`insert into public.meetings (id, firm_id, student_id, title, date, time, status) values ($1, $2, $3, 'Check-in', current_date, '16:00', 'scheduled')`, [otherMeeting, otherFirm, otherStudent])
  const make = async (status = 'transcribing') => ((await service<{ id: string }>(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status, created_by) values ($1, $2, $3, 'upload_audio', $4, $5) returning id`, [firm, student, meeting, status, counselor])).rows[0] as { id: string }).id
  const first = await make()
  check('a member cannot write a transcript', (await refused(counselor, `insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status) values ($1, $2, $3, 'paste', 'transcribing')`, [firm, student, meeting]))?.code === '42501')
  check('…nor change one', (await refused(owner, `update public.meeting_transcripts set status = 'cancelled' where id = $1`, [first]))?.code === '42501')
  check('a member of the firm reads it', ((await as(counselor, `select id from public.meeting_transcripts where id = $1`, [first])).rows.length) === 1)
  check('another firm’s owner does not', ((await as(otherOwner, `select id from public.meeting_transcripts where id = $1`, [first])).rows.length) === 0)
  check('a transcript names a meeting of the same student', (await refusal(() => service(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status) values ($1, $2, $3, 'paste', 'transcribing')`, [firm, randomUUID(), meeting]))) !== undefined)
  check('…and of the same firm', (await refusal(() => service(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status) values ($1, $2, $3, 'paste', 'transcribing')`, [firm, student, otherMeeting]))) !== undefined)
  check('a member cannot make a transcript ready', (await refused(owner, `select public.ready_transcript($1, 'Text', null, 'en', 60)`, [first])) !== undefined)
  await service(`select public.ready_transcript($1, 'First text', '[]'::jsonb, 'en', 60)`, [first])
  const second = await make()
  await service(`select public.ready_transcript($1, 'Second text', '[]'::jsonb, 'zh', 90)`, [second])
  const states = (await service<{ id: string; status: string }>(`select id, status from public.meeting_transcripts where meeting_id = $1`, [meeting])).rows
  check('a newer ready transcript replaces the older one', states.find((r) => r.id === first)?.status === 'replaced' && states.find((r) => r.id === second)?.status === 'ready')
  check('a meeting has one ready transcript at a time', (await refusal(() => service(`update public.meeting_transcripts set status = 'ready' where id = $1`, [first]))) !== undefined)
  check('a ready transcript holds its text', (await refusal(() => service(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status, ready_at) values ($1, $2, $3, 'paste', 'replaced', now())`, [firm, student, meeting]))) !== undefined)
  check('one recording at a time per meeting', (await make('recording')) !== '' && (await refusal(() => make('recording'))) !== undefined)
  check('a transcript cannot move to another meeting or maker', (await refusal(() => service(`update public.meeting_transcripts set created_by = $1 where id = $2`, [owner, second]))) !== undefined)
  await service(`delete from public.meeting_transcripts where id = $1`, [first])
  const noted = (await service<{ prefix: string }>(`select prefix from public.recordings_to_remove where firm_id = $1`, [firm])).rows.map((r) => r.prefix)
  check('a deleted transcript notes its audio prefix for the server to remove', noted.includes(`${firm}/${meeting}/${first}/`))
  check('no member reads that list', (await refused(owner, `select * from public.recordings_to_remove`))?.code === '42501')

  // Part 2: drafting state, condensed notes and "what was agreed" (migration 22). Written by the server only.
  const agreed = { who: 'student', name: 'Emily', what: 'Send the essay draft by Friday', due: '2026-12-11', decided: true, at_seconds: 65, quote: 'I will send it Friday' }
  const setAgreements = (value: unknown) => refusal(() => service(`update public.meeting_transcripts set agreements = $1::jsonb where id = $2`, [JSON.stringify(value), second]))
  check('the server keeps what was agreed in its shape', (await setAgreements([agreed, { who: 'parent', what: 'Book the campus visit', decided: false, quote: 'We can book it', name: null, due: null, at_seconds: null }])) === undefined)
  const misshapen: unknown[] = [[{ ...agreed, who: 'teacher' }], [{ ...agreed, what: 'x'.repeat(301) }], [{ ...agreed, chance: 'high' }], [{ ...agreed, at_seconds: 1.5 }], [{ ...agreed, due: '2027-02-30' }], [{ ...agreed, quote: '' }], { not: 'a list' }, Array.from({ length: 41 }, () => agreed)]
  const misshapenKept: number[] = []
  for (const [i, value] of misshapen.entries()) if ((await setAgreements(value)) === undefined) misshapenKept.push(i)
  check('…but not another kind of person, a word too many, an unknown key, a part-second, a day that does not exist, no quote, not a list, or more than 40', misshapenKept.length === 0, misshapenKept.join(', '))
  check('a member reads what was agreed', ((await as<{ agreements: unknown[] }>(counselor, `select agreements from public.meeting_transcripts where id = $1`, [second])).rows[0]?.agreements?.length) === 2)
  check('…another firm does not', ((await as(otherOwner, `select agreements from public.meeting_transcripts where id = $1`, [second])).rows.length) === 0)
  check('a member cannot change what was agreed or the drafting state', (await refused(owner, `update public.meeting_transcripts set agreements = '[]'::jsonb, draft_status = 'queued' where id = $1`, [second]))?.code === '42501')
  const pending = await make()
  check('only a ready transcript is drafted from', (await refusal(() => service(`update public.meeting_transcripts set draft_status = 'queued' where id = $1`, [pending]))) !== undefined)
  check('drafting carries its claim time', (await refusal(() => service(`update public.meeting_transcripts set draft_status = 'drafting' where id = $1`, [second]))) !== undefined)
  check('an error is a short code, and only on a failure', (await refusal(() => service(`update public.meeting_transcripts set draft_status = 'failed', draft_error = 'The model said no' where id = $1`, [second]))) !== undefined && (await refusal(() => service(`update public.meeting_transcripts set draft_status = 'queued', draft_error = 'timeout' where id = $1`, [second]))) !== undefined && (await refusal(() => service(`update public.meeting_transcripts set draft_status = 'failed', draft_error = 'timeout' where id = $1`, [second]))) === undefined)
  check('condensed notes are at most 40,000 characters', (await refusal(() => service(`update public.meeting_transcripts set condensed = repeat('a', 40001) where id = $1`, [second]))) !== undefined)
  await service(`update public.meeting_transcripts set draft_status = 'drafting', drafted_at = now(), draft_error = null where id = $1`, [second])

  const meetingStamp = async () => ((await service<{ updated_at: string }>(`select updated_at::text from public.meetings where id = $1`, [meeting])).rows[0] as { updated_at: string }).updated_at
  const auto = { transcriptId: second, at: '2026-12-06T10:00:00Z', fingerprints: {} }
  const ai = { decided: ['Essay plan'], progress: [], watch: [], notes: [], notesReview: 'pending', draftTasks: [{ id: 't1', title: 'Send the essay draft', review: 'pending' }], parentUpdates: [], profileChanges: [], source: 'claude', auto }
  const save = (stamp: string | null, value: unknown = ai, agreements: unknown = [agreed], transcript = second) =>
    refusal(() => service(`select public.save_transcript_drafts($1, $2::timestamptz, $3::jsonb, $4::jsonb, $5::jsonb, true)`, [transcript, stamp, value === null ? null : JSON.stringify(value), JSON.stringify({ summary: 'Recap.' }), agreements === null ? null : JSON.stringify(agreements)]))
  check('a member cannot finish a drafting run', (await refused(owner, `select public.save_transcript_drafts($1, null, null, null, null, false)`, [second])) !== undefined)
  check('drafts from a transcript must name it in ai.auto', (await save(null, { ...ai, auto: undefined }))?.code === '22023' && (await save(null, { ...ai, auto: { ...auto, transcriptId: first } }))?.code === '22023')
  check('a meeting changed since the run read it: refused with PT409, nothing saved', (await save('2001-01-01T00:00:00Z'))?.code === 'PT409' && (await n(`select count(*)::int n from public.meetings where id = $1 and ai is null`, [meeting])) === 1 && (await n(`select count(*)::int n from public.meeting_transcripts where id = $1 and draft_status = 'drafting'`, [second])) === 1)
  check('…and with the meeting as read: drafts, recap, completed, agreements and ready, all at once', (await save(await meetingStamp())) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and ai -> 'auto' ->> 'transcriptId' = $2 and recap ->> 'summary' = 'Recap.' and status = 'completed'`, [meeting, second])) === 1 && (await n(`select count(*)::int n from public.meeting_transcripts where id = $1 and draft_status = 'ready' and drafted_at is not null and jsonb_array_length(agreements) = 1`, [second])) === 1)
  check('a run that leaves the drafts alone (p_ai null) keeps them and the agreements it is not given', (await save(null, null, null)) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and ai -> 'auto' ->> 'transcriptId' = $2`, [meeting, second])) === 1 && (await n(`select count(*)::int n from public.meeting_transcripts where id = $1 and jsonb_array_length(agreements) = 1`, [second])) === 1)
  check('a replaced transcript is never saved over', (await save(null, { ...ai, auto: { ...auto, transcriptId: first } }, [agreed], first)) !== undefined)

  // Q25: the units a transcript took. The server adds; an owner reads the week's sum; nobody reads the column.
  const addUnits = (transcript: string, units: number) => service<{ total: number }>(`select public.add_transcript_ai_units($1, $2) as total`, [transcript, units])
  check('ai units start at 0', (await n(`select ai_units n from public.meeting_transcripts where id = $1`, [second])) === 0)
  await addUnits(second, 4)
  await addUnits(second, 1)
  await addUnits(second, 2)
  check('…the server adds to them, wave by wave and retry by retry, never resets', (await n(`select ai_units n from public.meeting_transcripts where id = $1`, [second])) === 7)
  check('…0 or more than 100 at once is refused', (await refusal(() => addUnits(second, 0)))?.code === '22023' && (await refusal(() => addUnits(second, 101)))?.code === '22023')
  check('…a member cannot add to them, nor set them', (await refused(owner, `select public.add_transcript_ai_units($1, 1)`, [second])) !== undefined && (await refused(owner, `update public.meeting_transcripts set ai_units = 0 where id = $1`, [second])) !== undefined)
  check('…a member (owner or counselor) cannot read the column', (await refused(counselor, `select ai_units from public.meeting_transcripts where id = $1`, [second]))?.code === '42501' && (await refused(owner, `select ai_units from public.meeting_transcripts where id = $1`, [second]))?.code === '42501' && (await refused(counselor, `select * from public.meeting_transcripts where id = $1`, [second]))?.code === '42501')
  check('…but still reads every other column', ((await as(counselor, `select id, firm_id, student_id, meeting_id, source, status, capture, language, body, segments, audio_seconds, parts, consent_ticked, created_by, created_at, ready_at, failed_at, error_code, condensed, agreements, draft_status, drafted_at, draft_error from public.meeting_transcripts where id = $1`, [second])).rows.length) === 1)
  // Every column of meeting_transcripts is either granted to members or listed here as owner-only.
  // A new column left out of migration 22's column grant fails here, by name, instead of members silently losing it.
  const OWNER_ONLY_COLUMNS = ['ai_units']
  const tableColumns = (await service<{ c: string }>(`select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'meeting_transcripts' order by ordinal_position`)).rows.map((r) => r.c)
  const memberColumns = (await service<{ c: string }>(`select a.attname c from pg_attribute a where a.attrelid = 'public.meeting_transcripts'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT') order by a.attname`)).rows.map((r) => r.c)
  const lists = `members' allowed columns: [${memberColumns.join(', ')}]; owner-only: [${OWNER_ONLY_COLUMNS.join(', ')}]`
  check('meeting_transcripts has columns to check', tableColumns.length > 20 && memberColumns.length > 20, tableColumns.length > 20 && memberColumns.length > 20 ? '' : lists)
  for (const column of tableColumns) {
    const member = memberColumns.includes(column)
    const ownerOnly = OWNER_ONLY_COLUMNS.includes(column)
    check(`meeting_transcripts.${column} is in exactly one of members' allowed columns or owner-only`, member !== ownerOnly, member === ownerOnly ? `${column} is ${member ? 'in both' : 'in neither'}. ${lists}` : '')
  }
  for (const column of OWNER_ONLY_COLUMNS) check(`owner-only meeting_transcripts.${column} still exists`, tableColumns.includes(column), tableColumns.includes(column) ? '' : lists)

  // An older transcript of the firm (ready 8 days ago) is not in the week.
  const older = ((await service<{ id: string }>(`insert into public.meeting_transcripts (firm_id, student_id, meeting_id, source, status, body, ready_at, created_by) values ($1, $2, $3, 'paste', 'replaced', 'Older.', now() - interval '8 days', $4) returning id`, [firm, student, meeting, counselor])).rows[0] as { id: string }).id
  check('…counted on a replaced transcript too', ((await addUnits(older, 30)).rows[0] as { total: number }).total === 30)
  const week = async (who: string, firmId = firm) => ((await as<{ w: { units: number; meetings: number } }>(who, `select public.transcript_ai_units_week($1) as w`, [firmId])).rows[0] as { w: { units: number; meetings: number } }).w
  const expected = await n(`select coalesce(sum(ai_units), 0)::int n from public.meeting_transcripts where firm_id = $1 and ready_at >= now() - interval '7 days'`, [firm])
  const ownerWeek = await week(owner)
  check('the owner reads the week: units over the firm’s transcripts ready in the last 7 days, and their meetings', ownerWeek.units === expected && ownerWeek.units >= 7 && ownerWeek.units < 37 && ownerWeek.meetings === 1, JSON.stringify(ownerWeek))
  check('…a counselor of the firm is refused', (await refused(counselor, `select public.transcript_ai_units_week($1)`, [firm]))?.code === '42501')
  check('…another firm’s owner is refused for this firm, and sees nothing of it in their own', (await refused(otherOwner, `select public.transcript_ai_units_week($1)`, [firm]))?.code === '42501' && (await week(otherOwner, otherFirm)).units === 0)

  // A signed-in save from a page with an older copy keeps the server's drafts.
  check('a stale browser save (no drafts) keeps the server’s drafts, recap and status, and saves the rest', (await refused(counselor, `update public.meetings set ai = null, recap = null, status = 'scheduled', title = 'Check-in, renamed' where id = $1`, [meeting])) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and ai -> 'auto' ->> 'transcriptId' = $2 and recap is not null and status = 'completed' and title = 'Check-in, renamed'`, [meeting, second])) === 1)
  check('…and so does a save carrying drafts from an older run', (await refused(counselor, `update public.meetings set ai = $1::jsonb where id = $2`, [JSON.stringify({ ...ai, draftTasks: [], auto: { ...auto, at: '2026-12-05T10:00:00Z' } }), meeting])) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and jsonb_array_length(ai -> 'draftTasks') = 1`, [meeting])) === 1)
  check('a page that has the drafts approves, edits and discards them as before', (await refused(counselor, `update public.meetings set ai = $1::jsonb, recap = null where id = $2`, [JSON.stringify({ ...ai, draftTasks: [{ id: 't1', title: 'Send the essay draft by Friday', review: 'approved' }] }), meeting])) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and ai -> 'draftTasks' -> 0 ->> 'review' = 'approved' and recap is null`, [meeting])) === 1)
  check('the server itself is not held', (await refusal(() => service(`update public.meetings set ai = null where id = $1`, [meeting]))) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and ai is null`, [meeting])) === 1)
  check('a member switches automatic recording on for themselves only', (await refused(counselor, `insert into public.counselor_profiles (firm_id, user_id, auto_record) values ($1, $2, true)`, [firm, counselor])) === undefined && (await refused(counselor, `insert into public.counselor_profiles (firm_id, user_id, auto_record) values ($1, $2, true)`, [firm, owner])) !== undefined)
  check('automatic recording is off unless turned on', (await n(`select count(*)::int n from public.counselor_profiles where auto_record`)) === 1)
  const bucket = (await service<{ public: boolean; file_size_limit: number }>(`select public, file_size_limit from storage.buckets where id = 'recordings'`)).rows[0]
  check('the recordings bucket is private, 25 MB an object', bucket?.public === false && Number(bucket?.file_size_limit) === 26214400)
  check('no storage policy lets a signed-in person reach it', (await n(`select count(*)::int n from pg_policies where schemaname = 'storage' and (qual like '%recordings%' or with_check like '%recordings%')`)) === 0)
  // Whose meeting it is: the member who scheduled it.
  const mine = randomUUID()
  check('a counselor schedules a meeting in their own name', (await refused(counselor, `insert into public.meetings (id, firm_id, student_id, title, date, time, status, counselor_id) values ($1, $2, $3, 'Essay review', current_date, '15:00', 'scheduled', $4)`, [mine, firm, student, counselor])) === undefined)
  check('a meeting cannot name a member of another firm', (await refused(owner, `insert into public.meetings (firm_id, student_id, title, date, time, status, counselor_id) values ($1, $2, 'Essay review', current_date, '15:00', 'scheduled', $3)`, [firm, student, otherOwner])) !== undefined)
  check('a whole-row save naming the same counselor keeps it', (await refused(owner, `update public.meetings set title = 'Essay review, part 2', counselor_id = $1 where id = $2`, [counselor, mine])) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id = $2`, [mine, counselor])) === 1)
  check('a save that leaves it out keeps it too', (await refused(owner, `update public.meetings set counselor_id = null where id = $1`, [mine])) === undefined && (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id = $2`, [mine, counselor])) === 1)
  check('a meeting is not moved into another member’s name', (await refused(owner, `update public.meetings set counselor_id = $1 where id = $2`, [owner, mine]))?.code === '42501')
  check('…by its own counselor either', (await refused(counselor, `update public.meetings set counselor_id = $1 where id = $2`, [owner, mine]))?.code === '42501')
  await service(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firm, counselor])
  check('a member who leaves takes their own recording switch, and the transcripts they made stay with the firm', (await n(`select count(*)::int n from public.counselor_profiles where user_id = $1`, [counselor])) === 0 && (await n(`select count(*)::int n from public.meeting_transcripts where created_by = $1`, [counselor])) > 0)
  check('…and their meetings stay with the firm, with no counselor, so they never record by themselves', (await n(`select count(*)::int n from public.meetings where id = $1 and counselor_id is null`, [mine])) === 1)
}

// ── Deleting a firm ─────────────────────────────────────────────────────────
{
  const helper = await person('second@northgate.example')
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Kai Moreno')`, [firm, helper])
  check('a counselor cannot delete the firm', (await refused(helper, `select public.delete_firm('Northgate College Counseling')`))?.code === '42501')
  check('the owner cannot while another member remains', (await refused(owner, `select public.delete_firm('Northgate College Counseling')`))?.code === 'PI011')
  await service(`delete from public.firm_members where firm_id = $1 and user_id = $2`, [firm, helper])
  check('…nor with the name typed wrong', (await refused(owner, `select public.delete_firm('Northgate')`))?.code === '22023')
  check('nobody signed in cannot call it', (await refusal(() => db.query(`set role anon; select public.delete_firm('x')`).finally(() => db.query('reset role')))) !== undefined)

  const tables = (await service<{ t: string }>(`select c.relname as t from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'firm_id' and not a.attisdropped`)).rows.map((r) => r.t)
  const countAll = async (f: string) => {
    const out: Record<string, number> = {}
    for (const t of tables) out[t] = await n(`select count(*)::int as n from public.${t} where firm_id = $1`, [f])
    return out
  }
  const otherBefore = await countAll(otherFirm)
  const before = await countAll(firm)
  check('the firm holds rows before (students, parents, consents, stops, members)', before.students > 0 && before.parents > 0 && before.contact_consents > 0 && before.firm_members === 1)
  const gone = await refused(owner, `select public.delete_firm('  Northgate College Counseling ')`)
  check('the last member, an owner, deletes it with the name typed', gone === undefined, gone?.message)
  const after = await countAll(firm)
  // The server-only list of audio to remove outlives the firm's rows on purpose: the server empties it.
  const left = Object.entries(after).filter(([t, v]) => v > 0 && t !== 'recordings_to_remove')
  check('the firm’s transcripts go with it, and their audio is noted for the server to remove', before.meeting_transcripts > 0 && after.meeting_transcripts === 0 && after.recordings_to_remove >= before.recordings_to_remove + before.meeting_transcripts)
  check(`no row of the firm is left in any of ${tables.length} tables`, left.length === 0, left.map(([t, v]) => `${t}:${v}`).join(', '))
  check('the firm row itself is gone', (await n(`select count(*)::int as n from public.firms where id = $1`, [firm])) === 0)
  const otherAfter = await countAll(otherFirm)
  check('another firm is untouched, table by table', JSON.stringify(otherAfter) === JSON.stringify(otherBefore))
  check('the owner’s sign-in is kept (deleting the account is its own step)', (await n(`select count(*)::int as n from auth.users where id = $1`, [owner])) === 1)
}

// ── The retention report reads columns that exist ──────────────────────────
{
  const missing: string[] = []
  for (const { table, column } of AGED) {
    const found = await n(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2`, [table, column])
    if (found !== 1) missing.push(`${table}.${column}`)
  }
  check('every table and column the retention report counts exists', missing.length === 0, missing.join(', '))
  check('its cut-off is the stated age before now', cutoff(730, new Date('2026-12-04T00:00:00Z')) === '2024-12-04T00:00:00.000Z')
  check('it names the project by its ref only', projectRef('https://abcdefgh.supabase.co') === 'abcdefgh' && projectRef('nonsense') === 'unknown')
}

console.log(failed === 0 ? `\nAll ${count} consent and deletion checks passed.` : `\n${failed} of ${count} consent and deletion checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
