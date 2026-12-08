// Offline checks of essay templates, the fourth kind in the firm's Templates
// library: the content is refused with essay text in it or over its caps; a
// template makes an essay whose draft is empty and whose plan page starts with
// the template's starter, saved as the counselor's words, with no build and no
// model call; `Save as template` carries only the kind, the prompt and the
// limit; the migration applies on the offline database chain, and a member of
// another firm can neither read nor use one. No keys, no network: the database
// is PGlite (scripts/pgliteChain.ts). Only invented people and firms.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { EssayDoc, EssayPlan } from '../shared/essayWorkspace'
import { ESSAY_TEMPLATE_CAPS, TEMPLATE_KINDS, parseTemplateContent } from '../shared/templates'
import { templateFromEssay } from '../src/lib/essayHome'
import { MIGRATIONS, asUser, chain, migrationFiles, refusal } from './pgliteChain'

let failed = 0
let count = 0
function check(name: string, pass: boolean, detail = ''): void {
  count++
  if (!pass) failed++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !detail ? '' : `  (${detail})`}`)
}

// ── The content ───────────────────────────────────────────────────────────────
{
  const ok = (content: unknown) => parseTemplateContent('essay', content).ok
  check('`essay` is the fourth kind', TEMPLATE_KINDS.join() === 'task_plan,message,handout,essay')
  check('a kind alone is a template; a prompt, a limit and a starter may be added', ok({ promptKind: 'why_college' }) && ok({ promptKind: 'activity', prompt: 'Describe one activity.', limit: { max: 150, unit: 'words' }, planStarter: 'What did it ask of them?' }))
  check('refused: a field for essay text (text, draft, body, essay, story)', ['text', 'draft', 'body', 'essay', 'story'].every((field) => !ok({ promptKind: 'personal_statement', [field]: 'I was nine when…' })))
  check('refused: essay text inside the limit', !ok({ promptKind: 'activity', limit: { max: 150, unit: 'words', text: 'x' } }))
  check('refused: an unknown kind, or none', !ok({ promptKind: 'poem' }) && !ok({ prompt: 'Why us?' }))
  check('refused: a prompt or a starter over its cap', !ok({ promptKind: 'other', prompt: 'x'.repeat(ESSAY_TEMPLATE_CAPS.prompt + 1) }) && !ok({ promptKind: 'other', planStarter: 'x'.repeat(ESSAY_TEMPLATE_CAPS.planStarter + 1) }) && ok({ promptKind: 'other', planStarter: 'x'.repeat(ESSAY_TEMPLATE_CAPS.planStarter) }))
  check('refused: a limit of 0, a fraction, or over the cap, or an unknown unit', [0, 2.5, ESSAY_TEMPLATE_CAPS.limit + 1].every((max) => !ok({ promptKind: 'other', limit: { max, unit: 'words' } })) && !ok({ promptKind: 'other', limit: { max: 100, unit: 'pages' } }))
}

// ── Save as template ──────────────────────────────────────────────────────────
{
  const row = { essayId: 'e1', studentId: 's1', studentName: 'Maya Chen', name: 'Maya’s personal statement', promptKind: 'personal_statement' as const, prompt: 'Tell us about yourself.', limit: { unit: 'words' as const, max: 650 }, count: 612, needLine: 'New draft today', stage: 'Drafting', final: false, dueSoon: false, open: 'draft' as const }
  const carried = templateFromEssay(row)
  check('`Save as template` carries the kind, the prompt and the limit, and nothing else', JSON.stringify(carried) === JSON.stringify({ promptKind: 'personal_statement', prompt: 'Tell us about yourself.', limit: { max: 650, unit: 'words' } }), JSON.stringify(carried))
  check('…none of the student’s words, the essay’s name or its counts travel into it', !/Maya|612|New draft|Drafting/.test(JSON.stringify(carried)) && parseTemplateContent('essay', carried).ok)
  check('…an essay with no kind or limit gives `Other` and no limit', JSON.stringify(templateFromEssay({ limit: { unit: 'words' } })) === JSON.stringify({ promptKind: 'other' }))
}

// ── Making an essay from one ──────────────────────────────────────────────────
{
  // newEssay.ts reaches services that read the build's settings (import.meta.env): loaded through Vite's own loader.
  const { createServer } = await import('vite')
  const vite = await createServer({ configFile: false, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } })
  const load = <T>(path: string) => vite.ssrLoadModule(path) as Promise<T>
  const { createEssay } = await load<typeof import('../src/screens/counselor/essay/newEssay')>('/src/screens/counselor/essay/newEssay.ts')
  const { setPlanBackend } = await load<typeof import('../src/services/essayPlan')>('/src/services/essayPlan.ts')
  const { setEssayFactsBackend } = await load<typeof import('../src/services/essayFacts')>('/src/services/essayFacts.ts')
  const calls: string[] = []
  let saved: EssayDoc | undefined
  const answer = async () => ({}) as EssayPlan
  setPlanBackend({
    get: answer,
    savePage: async (_id, page) => {
      calls.push('savePage')
      saved = page
      return {} as EssayPlan
    },
    build: async () => (calls.push('build'), {} as EssayPlan),
    refresh: async () => (calls.push('refresh'), {} as EssayPlan),
    addPoint: answer,
    editPoint: answer,
    removePoint: answer,
    setStep: answer,
    finishStep: answer,
  })
  setEssayFactsBackend({ forStudent: async () => [], forAll: async () => ({ facts: [], more: false }), setDetails: async () => void calls.push('setDetails') })
  const made: Record<string, unknown>[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    calls.push('fetch')
    return new Response('{}')
  }) as typeof fetch
  const result = await createEssay({
    studentId: 's1',
    who: { firmId: 'f1', userId: 'u1' },
    colleges: [],
    addDocument: (input) => (made.push(input as unknown as Record<string, unknown>), 'essay-1'),
    input: { name: 'Why Halden', promptKind: 'why_college', prompt: 'Why us?', limit: 250, limitUnit: 'words' },
    planStarter: 'Two things only this college has.\nOne class to name, and why.',
  })
  globalThis.fetch = realFetch
  check('the essay is made with an empty draft: no text and no drafts', made.length === 1 && made[0].drafts === undefined && !('text' in made[0]) && made[0].essayPrompt === 'Why us?' && made[0].wordLimit === 250, JSON.stringify(made[0]))
  const lines = saved?.blocks.map((b) => (b.type === 'paragraph' ? b.runs.map((r) => r.text).join('') : '')) ?? []
  check('its plan page starts with the starter as ordinary paragraphs, one a line', lines.join(' | ') === 'Two things only this college has. | One class to name, and why.' && saved?.blocks.every((b) => b.type === 'paragraph' && b.runs.every((r) => !r.note && !r.suggestion)) === true, lines.join(' | '))
  check('…saved through the page save, as the person’s own words, with no build, no refresh and no other request', calls.join() === 'setDetails,savePage' && !result.note, calls.join())
  calls.length = 0
  await createEssay({ studentId: 's1', who: { firmId: 'f1', userId: 'u1' }, colleges: [], addDocument: () => 'essay-2', input: { name: 'Blank', promptKind: 'other', prompt: '', limitUnit: 'words' } })
  check('a blank essay saves no plan page', calls.join() === 'setDetails', calls.join())
  const plan = readFileSync(new URL('../src/screens/counselor/essay/usePlanDoc.tsx', import.meta.url), 'utf8')
  check('opening the just-made essay does not build its starter page', /const refreshed = useRef\(fresh === true\)/.test(plan) && /fresh: params\.get\('new'\) === '1'/.test(readFileSync(new URL('../src/screens/counselor/essay/EssayWorkspace.tsx', import.meta.url), 'utf8')))
  const screen = readFileSync(new URL('../src/screens/counselor/EssayQueue.tsx', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  check('the Essays page calls no model and sends nothing', !/callAi|agentClient|approve|outbox|dispatch|transport|build\(/i.test(screen))
  await vite.close()
}

// ── The migration, on the offline database chain ──────────────────────────────
{
  const FILE = '20261215000028_essay_templates.sql'
  const sql = readFileSync(`${MIGRATIONS}/${FILE}`, 'utf8').replace(/--.*$/gm, '')
  check(`${FILE} is the last in the chain and only replaces the kind check`, migrationFiles().at(-1) === FILE && /alter table public\.templates drop constraint templates_kind_check;/.test(sql) && /add constraint templates_kind_check check \(kind in \('task_plan', 'message', 'handout', 'essay'\)\)/.test(sql) && !/\b(create|grant|revoke|policy|update|delete|insert)\b/i.test(sql))
  const { db, applied } = await chain()
  check('the whole chain applies with it', applied.includes(FILE))
  const person = async (email: string) => {
    const id = randomUUID()
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email])
    return id
  }
  const owner = await person('owner@northgate.example')
  const counselor = await person('counselor@northgate.example')
  const other = await person('owner@elsewhere.example')
  const firm = ((await asUser(db, owner, (tx) => tx.query<{ id: string }>(`select public.create_firm('Northgate College Counseling', 'Avery Stone') as id`))).rows[0] as { id: string }).id
  await asUser(db, other, (tx) => tx.query(`select public.create_firm('Elsewhere Advising', 'Rowan Hale')`))
  await db.query(`insert into public.firm_members (firm_id, user_id, role, display_name) values ($1, $2, 'counselor', 'Dana Whitlock')`, [firm, counselor])
  const content = JSON.stringify({ promptKind: 'why_college', prompt: 'Why us?', limit: { max: 250, unit: 'words' } })
  const id = randomUUID()
  await asUser(db, counselor, (tx) => tx.query(`insert into public.templates (id, firm_id, kind, name, content) values ($1, $2, 'essay', 'Why this college', $3::jsonb)`, [id, firm, content]))
  const mine = await asUser(db, owner, (tx) => tx.query(`select kind from public.templates where id = $1`, [id]))
  check('a counselor makes an essay template; the firm’s owner reads it', (mine.rows[0] as { kind?: string } | undefined)?.kind === 'essay')
  const theirs = await asUser(db, other, (tx) => tx.query(`select id from public.templates where id = $1`, [id]))
  check('a member of another firm cannot read it', theirs.rows.length === 0)
  const changed = await asUser(db, other, (tx) => tx.query(`update public.templates set name = 'Taken' where id = $1 returning id`, [id]))
  check('…nor change it', changed.rows.length === 0)
  check('…nor make one in this firm', Boolean(await refusal(() => asUser(db, other, (tx) => tx.query(`insert into public.templates (firm_id, kind, name, content) values ($1, 'essay', 'Mine now', $2::jsonb)`, [firm, content])))))
  check('a fifth kind is still refused', Boolean(await refusal(() => asUser(db, counselor, (tx) => tx.query(`insert into public.templates (firm_id, kind, name, content) values ($1, 'poem', 'No', '{}'::jsonb)`, [firm])))))
}

console.log(failed === 0 ? `\nAll ${count} essay template checks passed.` : `\n${failed} of ${count} essay template checks FAILED.`)
process.exit(failed === 0 ? 0 : 1)
