// Makes golden.json: what each prompt builder produced before PR 55, for the
// inputs in inputs.json. Run against a copy of the code at 604bf9f (the merge
// before PR 55), never against today's code:
//
//   mkdir .old && git archive 604bf9f server shared src | tar -x -C .old
//   OLD=.old node --import tsx scripts/fixtures/prompts-before-pr55/make-golden.ts
//   rm -r .old
//
// scripts/test-part-d.ts compares today's prompts, with an empty profile, to it.

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const old = process.env.OLD
if (!old) throw new Error('Set OLD to a folder holding server/, shared/ and src/ as they were at 604bf9f.')
const prompts = (await import(pathToFileURL(resolve(old, 'server/prompts.ts')).href)) as {
  PROMPTS: Record<string, { system: string; effort: string; user: (input: unknown) => string }>
  agentSystemPrompt: (input: unknown) => string
}
const inputs = JSON.parse(readFileSync(new URL('./inputs.json', import.meta.url), 'utf8')) as { features: Record<string, unknown>; agent: Record<string, unknown> }

const features: Record<string, { system: string; effort: string; user: string }> = {}
for (const [feature, input] of Object.entries(inputs.features)) {
  const p = prompts.PROMPTS[feature]
  features[feature] = { system: p.system, effort: p.effort, user: p.user(input) }
}
const agent: Record<string, string> = {}
for (const [name, input] of Object.entries(inputs.agent)) agent[name] = prompts.agentSystemPrompt(input)

writeFileSync(new URL('./golden.json', import.meta.url), JSON.stringify({ madeFrom: '604bf9f', features, agent }, null, 1) + '\n')
console.log('wrote golden.json:', Object.keys(features).length, 'features and', Object.keys(agent).length, 'assistant prompts')
