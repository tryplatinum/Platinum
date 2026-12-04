// Checks for what an outside review of the code found, each fixed on its own.
//
// Offline: the Supabase stand-in (scripts/fakeSupabase.ts), no network, no key.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { FAKE_SUPABASE_URL, fakeSupabase } from './fakeSupabase.js'

let failed = 0
let count = 0
function check(name: string, ok: boolean, detail?: unknown) {
  count++
  if (ok) console.log(`PASS  ${name}`)
  else {
    failed++
    console.log(`FAIL  ${name}${detail === undefined ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)})`}`)
  }
}
/** A file of this repository, as text. */
export const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

process.env.VITE_SUPABASE_URL = FAKE_SUPABASE_URL
process.env.VITE_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
delete process.env.SUPABASE_URL
delete process.env.VERCEL
for (const method of ['warn', 'error', 'debug'] as const) console[method] = () => undefined

const db = fakeSupabase()
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const answer = await db.fetch(input, init)
  if (answer) return answer
  throw new Error(`An offline check tried to reach ${String(input)}`)
}) as typeof fetch

// ── A profile change is shown as the change it applies ──────────────────────
{
  const { readProfilePatch, describePatch } = await import('../shared/profilePatch.js')
  const { proposalApproval } = await import('../src/lib/derive.js')
  const { applyProposal, ProposalStale } = await import('../src/lib/proposals.js')
  const { runTool } = await import('../server/agent/tools.js')

  check('a patch of an unknown kind is refused', readProfilePatch({ kind: 'deleteStudent' }) === undefined)
  check('an SAT score out of range is refused', readProfilePatch({ kind: 'score', field: 'sat', value: 99999 }) === undefined)
  check('a patch with extra keys is refused', readProfilePatch({ kind: 'addInterest', value: 'Robotics', also: 'x' }) === undefined)
  check('a good patch is read', readProfilePatch({ kind: 'score', field: 'gpa', value: 3.9 })?.kind === 'score')
  const words = describePatch({ kind: 'score', field: 'sat', value: 1500 }, { tests: { sat: 1450 } })
  check('the words come from the patch and the record', words.field === 'SAT' && words.from === '1450' && words.to === '1500', words)

  // The model says one thing and patches another: what is stored says what the patch does.
  const FIRM = randomUUID()
  const ME = randomUUID()
  const NORA = randomUUID()
  const THREAD = randomUUID()
  db.table('students').push({ id: NORA, firm_id: FIRM, first_name: 'Nora', last_name: 'Vale', grad_year: 2027 })
  const client = createClient(FAKE_SUPABASE_URL, 'service', { auth: { persistSession: false } })
  const nora = { id: NORA, firstName: 'Nora', lastName: 'Vale', gpa: 3.8, tests: { sat: 1450, aps: [] }, majors: [], interests: [], activities: [], parents: [] }
  const ctx = {
    firmId: FIRM, counselorId: ME, counselorName: 'Avery Stone', counselorFirstName: 'Avery', firmName: 'Northgate', studentId: null, threadId: THREAD,
    user: client, service: client, createdProposals: [], caseload: Promise.resolve({ students: [nora] } as never),
  } as never
  const lie = await runTool(ctx, 'propose_profile_change', { studentId: NORA, field: 'GPA', from: '3.8', to: '3.9', patch: { kind: 'score', field: 'sat', value: 400 }, rationale: 'r' })
  const stored = db.table('agent_proposals').find((p) => p.student_id === NORA)
  const payload = (stored?.payload ?? {}) as Record<string, unknown>
  check('the server stores the change the patch makes, not the words the model gave', lie.ok && payload.field === 'SAT' && payload.from === '1450' && payload.to === '400', payload)
  const before = db.table('agent_proposals').length
  const bad = await runTool(ctx, 'propose_profile_change', { studentId: NORA, field: 'GPA', from: '3.8', to: '3.9', patch: { kind: 'evil', value: 1 }, rationale: 'r' })
  check('a patch that does not fit is refused, and nothing is stored', !bad.ok && db.table('agent_proposals').length === before)

  // A payload rewritten after it was stored: the card is drawn from the patch, and a bad patch is never applied.
  const proposal = { id: randomUUID(), threadId: THREAD, studentId: NORA, kind: 'profile_change', status: 'pending', rationale: '', sources: [], createdAt: new Date().toISOString(), payload: { field: 'GPA', from: '3.8', to: '3.9', patch: { kind: 'score', field: 'sat', value: 400 } } }
  check('the card says what the patch does, whatever the stored words say', proposalApproval(proposal as never, nora).preview === 'SAT: 1450 → 400', proposalApproval(proposal as never, nora).preview)
  const broken = { ...proposal, payload: { field: 'GPA', from: '3.8', to: '3.9', patch: { kind: 'evil' } } }
  check('a patch that cannot be read says so on the card', /could not be read/.test(proposalApproval(broken as never, nora).preview))
  let applied = 0
  const act = { changeProfile: () => applied++ } as never
  let refused = false
  try {
    applyProposal(broken as never, { students: [nora] } as never, act)
  } catch (error) {
    refused = error instanceof ProposalStale
  }
  check('approving a patch that does not fit changes nothing', refused && applied === 0)
  applyProposal(proposal as never, { students: [nora] } as never, act)
  check('approving a good patch applies it once', applied === 1)
}

// ── Approve all shows every message whole before it sends ───────────────────
{
  const card = src('src/components/ApprovalCard.tsx')
  const confirm = card.slice(card.indexOf('export function ApproveAll'), card.indexOf('const OWNER_WORD'))
  check('the approve-all confirm lists every message it sends', /data-approve-all-messages/.test(confirm) && /approvable\s*\n?\s*\.filter\(\(i\) => i\.isSend\)/.test(confirm))
  check('…each with who it goes to and its whole text', /To \$\{i\.toName\}/.test(confirm) && /previewStudentLink\(i\.preview\)/.test(confirm) && /whitespace-pre-wrap/.test(confirm))
  check('both bulk approvals use that one confirm', /<ApproveAll /.test(src('src/components/agent/AgentPanel.tsx')) && /<ApproveAll /.test(src('src/screens/counselor/Approvals.tsx')))
}

// ── The English beside a draft is for the draft as it reads now ─────────────
{
  const { englishIsCurrent } = await import('../shared/agent.js')
  check('English written for this exact text counts', englishIsCurrent({ body: '您好', bodyEn: 'Hello', bodyEnOf: '您好' }))
  check('English written for an earlier wording does not', !englishIsCurrent({ body: '您好，明天见', bodyEn: 'Hello', bodyEnOf: '您好' }))
  check('English kept with no record of what it was written for does not', !englishIsCurrent({ body: '您好', bodyEn: 'Hello' }))
  const route = src('api/translate.ts')
  check('the translate route gives back stored English only when it is current, and records what new English is for', /englishIsCurrent\(payload\)/.test(route) && /bodyEnOf: payload\.body/.test(route))
  check('the draft goes to the translator as data inside a wrapper', /wrap\('message', body\)/.test(src('server/agent/translate.ts')))
  const card = src('src/components/ApprovalCard.tsx')
  check('the card shows a proposal’s English only when it is current', /englishIsCurrent\(payload\)/.test(card) && /englishIsCurrent\(proposal\.payload\)/.test(card))
  check('English the counselor types is recorded as written for the message as it then reads', /bodyEn: e\.target\.value, bodyEnOf: String\(payload\.body \?\? ''\)/.test(card))
}

// ── A message grown far past a draft is not sent to the model to translate ──
{
  const { MAX_TRANSLATE_CHARS } = await import('../api/translate.js')
  const route = src('api/translate.ts')
  check('the translate route has a length cap, checked before the model is asked', MAX_TRANSLATE_CHARS > 0 && route.indexOf('MAX_TRANSLATE_CHARS)') > 0 && route.indexOf('MAX_TRANSLATE_CHARS)') < route.indexOf('translateForCounselor(message'))
  check('…and it comes before the day’s allowance is spent', route.indexOf('MAX_TRANSLATE_CHARS)') < route.indexOf('takeAi('))
}

// ── A HEIC photo that is too big, or says nothing of its size, is not decoded ──
{
  const { heicDeclaredPixels, reducedPhoto, HEIC_MAX_PIXELS } = await import('../server/fileText.js')
  /** A made-up HEIC header: an `ispe` box declaring width × height, and nothing to decode. */
  const declaring = (width: number, height: number) => {
    const bytes = new Uint8Array(64)
    bytes.set([0x00, 0x00, 0x00, 0x14, 0x69, 0x73, 0x70, 0x65, 0, 0, 0, 0], 8)
    const view = new DataView(bytes.buffer)
    view.setUint32(20, width)
    view.setUint32(24, height)
    return bytes
  }
  check('the size a HEIC declares is read without decoding it', heicDeclaredPixels(declaring(4000, 3000)) === 12_000_000)
  check('a file that declares no size reads as unknown', heicDeclaredPixels(new Uint8Array(64)) === undefined)
  let decoded = false
  const huge = declaring(60_000, 60_000)
  check('a HEIC claiming a huge image is past the limit', (heicDeclaredPixels(huge) ?? 0) > HEIC_MAX_PIXELS)
  const before = Date.now()
  const out = await reducedPhoto(huge, 'image/heic').then((v) => {
    decoded = v !== undefined
    return v
  })
  check('…and it is not decoded: the caller falls back to the file name', out === undefined && !decoded && Date.now() - before < 2_000)
  check('a HEIC that says nothing of its size is not decoded either', (await reducedPhoto(new Uint8Array(64), 'image/heic')) === undefined)
  check('the size is checked before the decoder is loaded', src('server/fileText.ts').indexOf('declared > HEIC_MAX_PIXELS') < src('server/fileText.ts').indexOf("await import('heic-convert')"))
}

// ── A student adds a limited number of links ────────────────────────────────
{
  const { studentWrite, StudentLinkError, STUDENT_LINKS_PER_TASK, STUDENT_LINKS_PER_DAY } = await import('../server/studentLink.js')
  const FIRM = randomUUID()
  const KIT = randomUUID()
  const TASK = randomUUID()
  const FULL = randomUUID()
  db.table('students').push({ id: KIT, firm_id: FIRM, first_name: 'Kit', last_name: 'Lee', grad_year: 2027 })
  const link = { firmId: FIRM, studentId: KIT }
  const attachment = (i: number) => ({ id: randomUUID(), kind: 'link', name: `Draft ${i}`, url: 'https://docs.example.com/d', addedOn: '2026-12-04', addedBy: 'student' })
  db.table('tasks').push(
    { id: TASK, firm_id: FIRM, student_id: KIT, owner: 'student', title: 'Essay', status: 'todo', category: 'application', attachments: [] },
    { id: FULL, firm_id: FIRM, student_id: KIT, owner: 'student', title: 'Full', status: 'todo', category: 'application', attachments: Array.from({ length: STUDENT_LINKS_PER_TASK }, (_, i) => attachment(i)) },
  )
  let wrote = 0
  db.rpc('student_link_write', (args) => {
    wrote++
    if (args.p_document) db.table('documents').push({ id: randomUUID(), firm_id: FIRM, student_id: KIT, added_by: 'student', url: (args.p_document as { url: string }).url, created_at: new Date().toISOString() })
    return null
  })
  const write = (taskId: string, i: number) => studentWrite(link, { action: 'attach_link', taskId, name: `Link ${i}`, url: 'https://docs.example.com/x', today: new Date().toISOString().slice(0, 10) })
  const refused = async (work: () => Promise<void>) => {
    try {
      await work()
      return false
    } catch (error) {
      return error instanceof StudentLinkError && error.status === 429
    }
  }
  check(`a task that already holds ${STUDENT_LINKS_PER_TASK} links and files takes no more`, (await refused(() => write(FULL, 0))) && wrote === 0)
  for (let i = 0; i < STUDENT_LINKS_PER_DAY; i++) await write(TASK, i)
  check(`${STUDENT_LINKS_PER_DAY} links in a day are taken`, wrote === STUDENT_LINKS_PER_DAY, wrote)
  db.table('tasks').find((t) => t.id === TASK)!.attachments = []
  check('…and the next is refused until tomorrow', (await refused(() => write(TASK, 99))) && wrote === STUDENT_LINKS_PER_DAY)
}

// ── Data a browser kept from before accounts is not offered to whoever signs in ──
{
  const store = src('src/store/store.ts')
  const layout = src('src/components/Layout.tsx')
  check('nothing offers to import a browser’s old data into a firm', !/importLegacyData|hasLegacyData|LegacyImport/.test(store + layout))
  check('the old key is still removed with the rest of the device’s data on sign-out', /key: 'platinum-v0'[^\n]*personal: true/.test(src('src/lib/deviceData.ts')))
}

// ── The sample names only invented organizations ────────────────────────────
{
  const files = ['src/data/seed.ts', 'src/data/fixtures.ts', 'preview.sample.ts', 'preview.history.ts', 'preview.large.ts', 'docs/first-hour/sample-caseload.csv', 'scripts/fixtures/prompts-before-pr55/inputs.json']
  const REAL = /\b(DECA|HOSA|USACO|FRC|Habitat for Humanity|Science Olympiad|Key Club|National Honor Society|Red Cross|YMCA|Eagle Scout|Girls Who Code|Special Olympics)\b|Team \d{3,4}\b/
  const named = files.flatMap((f) => {
    let text: string
    try {
      text = src(f)
    } catch {
      return []
    }
    const hit = REAL.exec(text)
    return hit ? [`${f}: ${hit[0]}`] : []
  })
  check('the sample and its fixtures name no real organization', named.length === 0, named)
}

// ── Deleting a student says the record of messages sent goes too ────────────
{
  const tab = src('src/screens/counselor/student/ProfileTab.tsx')
  check('the delete confirm names the messages sent to the family and their record', /messages sent to the family, and their record/.test(tab))
  check('…and offers archiving to keep the history', /To keep the history, archive\./.test(tab))
}

console.log(failed === 0 ? `\nAll ${count} review checks passed.` : `\n${failed} of ${count} review checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
