// Opt-in, never part of test:notes. Reproduces the 400 invalid_request_error
// production showed for automatic transcript drafting (Dec 2026: "The compiled
// grammar is too large", from transcriptDraft's output schema; see GRAMMAR SIZE
// in shared/contract.ts). Makes REAL calls to Anthropic, at most MAX_CALLS,
// with invented data only, built as server/claude.ts runFeature builds them.
// Prints only each call's status, error type and the API's error message.
//
// Loads .env, then .env.local if present (overrides), like test:agent, and like
// it stops unless ALLOW_LINKED_WRITES=1 is set for the run (scripts/linkedGuard.ts:
// it spends on a paid service). It touches no database.
//
//   ALLOW_LINKED_WRITES=1 node --import tsx scripts/repro-transcript-400.ts                          # every case (7 calls)
//   ALLOW_LINKED_WRITES=1 node --import tsx scripts/repro-transcript-400.ts --only transcriptDraft   # cases whose label starts so

import './linkedGuard.js'
import './loadEnv.js'
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { readFileSync } from 'node:fs'
import { INPUTS, OUTPUTS, type Feature, type FeatureInput } from '../shared/contract.js'
import { PROMPTS, withProfile } from '../server/prompts.js'
import { modelName } from '../server/claude.js'

const MAX_CALLS = 10

if (!process.env.ANTHROPIC_API_KEY?.trim()) {
  console.error('Missing in .env: ANTHROPIC_API_KEY')
  process.exit(1)
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 120_000 })
const model = modelName()
console.log(`model: ${model}`)

// ── Invented inputs ─────────────────────────────────────────────────────────
const fixture = (JSON.parse(readFileSync(new URL('./fixtures/prompts-before-pr55/inputs.json', import.meta.url), 'utf8')) as { features: Record<string, { facts?: unknown }> }).features
const facts = fixture.draftFromMeeting.facts

const english = [
  '[00:05] Counselor: Thanks for coming in, Kevin. Let us look at where the Common App essay stands.',
  '[00:21] Kevin: I finished the second draft on Sunday. I think the ending is still weak.',
  '[01:02] Counselor: Agreed. Can you send me the revised ending by Friday, December 12?',
  '[01:10] Kevin: Yes, I will send it by Friday.',
  '[02:40] Parent: Should we book the campus visit to Harrow University in January?',
  '[02:55] Counselor: Let us decide that next meeting, once the early results are in.',
  '[03:30] Kevin: I also have a robotics tournament this Saturday.',
  '[04:12] Counselor: I will email you the scholarship list tomorrow.',
].join('\n')

// Mixed English and Traditional Chinese, as a family meeting may be: each line as it was said.
const mixed = [
  '[00:04] Counselor: Hi Mei, hi Mrs. Lin. Today let us go over the UC application and the essay.',
  '[00:19] 林太太: 老師好。美美的申請文章寫得怎麼樣了?',
  '[00:31] Counselor: The second draft is good. Mei, can you send me the activities list by December 15?',
  '[00:44] Mei: 好的,我十二月十五號之前寄給你。',
  '[01:20] 林太太: 我們想問一下,一月份要不要去參觀 Harrow University?',
  '[01:36] Counselor: Let us decide that after the early decision results.',
  '[02:05] Mei: 這個週末我有鋼琴比賽。',
  '[02:30] Counselor: 我明天會把獎學金的清單寄給你們。',
].join('\n')

const meeting = { title: 'Essay check-in', date: '2026-12-04' }

function valid<F extends Feature>(feature: F, input: unknown): FeatureInput<F> {
  const parsed = INPUTS[feature].safeParse(input)
  if (!parsed.success) {
    console.error(`invented ${feature} input does not match the contract:`, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
    process.exit(1)
  }
  return parsed.data as FeatureInput<F>
}

const agreementsInput = valid('meetingAgreements', { meeting, source: english, condensed: false })
const draftInput = valid('transcriptDraft', { facts, meeting, source: english, condensed: false, familyMessages: true, studentLanguage: 'en', alreadyDrafted: [] })
const mixedInput = valid('transcriptDraft', { facts, meeting: { title: 'UC application check-in', date: '2026-12-04' }, source: mixed, condensed: false, familyMessages: true, studentLanguage: 'zh-Hant', alreadyDrafted: [] })
const only = process.argv.includes('--only') ? (process.argv[process.argv.indexOf('--only') + 1] ?? '') : ''
const controlInput = valid('draftFromMeeting', fixture.draftFromMeeting)

// ── The request, built as server/claude.ts runFeature builds it ─────────────
function request<F extends Feature>(feature: F, input: FeatureInput<F>) {
  const prompt = PROMPTS[feature]
  return {
    model,
    max_tokens: 16_000,
    system: prompt.system,
    messages: [{ role: 'user' as const, content: withProfile(prompt.user(input), undefined) }],
    output_config: { effort: prompt.effort, format: zodOutputFormat(OUTPUTS[feature]) },
  }
}

let calls = 0
async function call(label: string, send: () => Promise<{ stop_reason: string | null }>) {
  if (only && !label.startsWith(only)) return
  if (calls >= MAX_CALLS) {
    console.log(`${label}: skipped (call limit ${MAX_CALLS} reached)`)
    return
  }
  calls++
  try {
    const response = await send()
    console.log(`${label}: status 200, stop_reason ${response.stop_reason}`)
  } catch (error) {
    if (error instanceof Anthropic.APIError) {
      console.log(`${label}: status ${error.status ?? 'none'}, type ${error.type ?? 'none'}, message: ${error.apiMessage ?? '(none)'}`)
    } else {
      console.log(`${label}: not an API error: ${error instanceof Error ? error.name : typeof error}`)
    }
  }
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

for (const [label, feature, input] of [['transcriptDraft en', 'transcriptDraft', draftInput], ['transcriptDraft zh-Hant mixed', 'transcriptDraft', mixedInput], ['meetingAgreements en', 'meetingAgreements', agreementsInput]] as const) {
  const body = request(feature, input as never)
  await call(`${label} (beta, fallbacks default)`, () => client.beta.messages.parse({ ...body, betas: [FALLBACK_BETA], fallbacks: 'default' } as never))
  await call(`${label} (plain)`, () => client.messages.parse(body as never))
}
// A control that works in production today: the counselor's notes path.
await call('draftFromMeeting (plain, control)', () => client.messages.parse(request('draftFromMeeting', controlInput) as never))

console.log(`calls made: ${calls}`)
