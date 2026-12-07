// The plan editor tools with the real model, on invented plan pages: what
// `Dig deeper` (planDig), `What is missing?` with its common topic check
// (planMissing) and `Threads in this page` (planThreads) answer, and whether
// each answer passed the word caps and the essay guard.
//
//   npm run eval:plan-tools                 (reads ANTHROPIC_API_KEY from ./.env.local)
//   npm run eval:plan-tools -- /path/.env.local
//
// Eighteen model calls, one try each (the server would ask a refused answer
// once more). Never part of test:notes. Prints what came back; writes nothing.
//
// It touches no database. It reads one setting from the file, the Anthropic
// key, and never prints it; every Supabase setting is removed from this
// process before anything else is loaded. The prompts are built by the same
// functions the server uses and the answers are checked by the server's own
// checks. Everyone and everything on the pages is invented.

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// ── The one setting, and no database ────────────────────────────────────────

for (const name of Object.keys(process.env)) if (/SUPABASE/i.test(name)) delete process.env[name]
const envFile = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../.env.local'))
const settings = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
const keyLine = settings.split(/\r?\n/).find((line) => /^\s*ANTHROPIC_API_KEY\s*=/.test(line))
const key = keyLine?.slice(keyLine.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '') ?? ''
if (!key) {
  console.log(`No ANTHROPIC_API_KEY in ${envFile}. Nothing was run.`)
  process.exit(0)
}
process.env.ANTHROPIC_API_KEY = key
delete process.env.AI_REFUSAL_FALLBACK

const { runStructured, modelName } = await import('../server/claude.js')
const { ESSAY_MODEL_OUTPUTS } = await import('../shared/essayAi.js')
const { PLAN_DIG_SYSTEM, PLAN_MISSING_SYSTEM, PLAN_THREADS_SYSTEM, planDigUser, planMissingUser, planThreadsUser } = await import('../server/essays/prompts.js')
const { checkPlanDig, checkPlanMissing, checkPlanThreads } = await import('../server/essays/ai.js')

// ── Six invented plan pages ─────────────────────────────────────────────────
// Two thin, two rich, one on a common topic, one in Chinese. `dig` is the line
// `Dig deeper` is pressed on; `draft` is the student's essay so far, for the guard.

interface Page {
  name: string
  prompt: string
  lines: string[]
  dig: number
  draft: string
}

const PAGES: Page[] = [
  {
    name: 'thin, one idea',
    prompt: 'Share an essay on any topic of your choice.',
    lines: ['Something about the bakery job.', 'Maybe the early mornings.'],
    dig: 0,
    draft: '',
  },
  {
    name: 'thin, a list of activities',
    prompt: 'Describe an activity that has been meaningful to you.',
    lines: ['Debate, robotics, piano.', 'Robotics probably.', 'Avoid listing awards.', 'Ask about the team.'],
    dig: 1,
    draft: 'I joined the robotics team in ninth grade because my friend dared me to.',
  },
  {
    name: 'rich, a repair stall',
    prompt: 'Reflect on something you built or fixed.',
    lines: [
      'Tessa spends Saturdays at her uncle’s repair stall in the Halden market.',
      'She started by sweeping and now repairs radios on her own.',
      'The first radio she fixed alone belonged to a neighbour who cried when it played.',
      'She keeps a notebook of every fault she has seen, with sketches.',
      'Her uncle hands her the keys now when he travels.',
      'Avoid the science fair medal, it is in the activities list.',
      'The ending could be about what she listens for now.',
    ],
    dig: 2,
    draft: 'Every Saturday I unlock the shutters of the stall before the market wakes up, and the first sound is always the hum of the old fluorescent light above the bench.',
  },
  {
    name: 'rich, a community garden',
    prompt: 'Describe a community you belong to and your place in it.',
    lines: [
      'Marcus helped start a garden on an empty lot behind the Linden Street library.',
      'He wrote the watering rota and texts everyone on Sunday nights.',
      'An older neighbour taught him to save seeds; he now runs the seed swap.',
      'He measured the soil and found lead, and the group built raised beds.',
      'He is quiet in school but the gardeners call him the mayor.',
      'Maybe end on the seed swap table in March.',
    ],
    dig: 4,
    draft: 'The lot behind the library was mostly glass and dandelions when we first walked it with a borrowed measuring tape.',
  },
  {
    name: 'a common topic: a lost competition',
    prompt: 'Recount a time when you faced a challenge, setback, or failure.',
    lines: ['The essay is about losing the regional swim final by a tenth of a second.', 'She trained for two years for it.', 'The loss taught her resilience.', 'Show how she came back stronger next season.'],
    dig: 2,
    draft: 'I touched the wall and looked up at the board, and my name was second.',
  },
  {
    name: 'in Chinese',
    prompt: 'Describe a place where you feel perfectly content.',
    lines: ['写外婆家楼下的豆腐店。', '每天清晨五点石磨的声音。', '她在那里帮忙了三个暑假。', '结尾也许写她自己第一次点卤。'],
    dig: 1,
    draft: '那年夏天我在外婆的小镇上学会了做豆腐。',
  },
]

// ── Asking, and checking as the server does ────────────────────────────────

let calls = 0
async function ask(feature: 'planDig' | 'planMissing' | 'planThreads', system: string, user: string, maxTokens: number): Promise<unknown> {
  calls++
  const { output } = await runStructured({ system, user, schema: ESSAY_MODEL_OUTPUTS[feature] as never, maxTokens, effort: 'medium' })
  return output
}
const verdict = (result: { problem?: string; value?: unknown }) => (result.problem ? `REFUSED (${result.problem === 'echo' ? 'repeats the essay' : 'word cap or shape'})` : result.value ? 'passed the caps and the guard' : 'empty')
const failure = (error: unknown) => (error instanceof Error ? error.message : 'failed')

console.log(`Model: ${modelName()}\n`)
for (const page of PAGES) {
  const text = page.lines.join('\n')
  const essays = page.draft ? [page.draft] : []
  console.log(`━━ ${page.name} ━━`)

  try {
    const out = (await ask('planDig', PLAN_DIG_SYSTEM, planDigUser({ prompt: page.prompt, page: text, line: page.lines[page.dig] }), 300)) as Parameters<typeof checkPlanDig>[0]
    console.log(`Dig deeper on “${page.lines[page.dig]}”\n  ${out.question}\n  → ${verdict(checkPlanDig(out, essays))}`)
  } catch (error) {
    console.log(`Dig deeper: the call failed: ${failure(error)}`)
  }

  try {
    const out = (await ask('planMissing', PLAN_MISSING_SYSTEM, planMissingUser({ prompt: page.prompt, page: text, essay: page.draft }), 600)) as Parameters<typeof checkPlanMissing>[0]
    console.log(`What is missing?\n${out.notes.map((n) => `  - ${n}`).join('\n') || '  (no notes)'}\n  common: ${out.common ?? 'null'}\n  → ${verdict(checkPlanMissing(out, essays))}`)
  } catch (error) {
    console.log(`What is missing?: the call failed: ${failure(error)}`)
  }

  const lines = page.lines.map((t, i) => ({ id: `b${i + 1}`, text: t }))
  if (lines.length < 4) console.log('Threads in this page: fewer than four lines, so the page asks nothing (“Write a little more first”).')
  else
    try {
      const out = (await ask('planThreads', PLAN_THREADS_SYSTEM, planThreadsUser({ prompt: page.prompt, lines }), 600)) as Parameters<typeof checkPlanThreads>[0]
      const checked = checkPlanThreads(out, essays, new Set(lines.map((l) => l.id)))
      const kept = checked.value?.threads ?? []
      console.log(`Threads in this page (as answered)\n${out.threads.map((t) => `  - ${t.name} [${t.lineIds.join(', ')}]`).join('\n') || '  (none)'}\n  kept after the check: ${kept.map((t) => `${t.name} · ${t.lineIds.length}`).join(' | ') || 'none'}\n  → ${verdict(checked)}`)
    } catch (error) {
      console.log(`Threads in this page: the call failed: ${failure(error)}`)
    }
  console.log('')
}
console.log(`${calls} model calls.`)
