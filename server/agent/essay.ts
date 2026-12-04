import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { EssayBrainstormSchema } from '../../shared/agent.js'
import { AiError, fastModelName, modelName } from '../claude.js'
import type { ToolResult } from './types.js'
import { anthropicClient } from '../anthropicClient.js'
import { RECORD_DATA_RULE, inline, wrap } from '../dataText.js'


const SYSTEM = `You help a college counselor brainstorm an essay with a student. You never write essay text, paragraphs, openings, or sample sentences that could be pasted into the essay.

Return only structured brainstorming: questions to ask the student, angles to explore, gaps in the story, and materials to gather. At most 5 items in each list. Each item is at most 140 characters. When activities, interests or majors are listed, use them by name. Never say the record has no activities when a list is provided. Do not invent biography beyond that list.

${RECORD_DATA_RULE}`

/** Structured brainstorm only — no free-form essay draft. */
export async function essayBrainstorm(input: {
  prompt: string
  notes?: string
  studentFirstName?: string
  activities?: string[]
  interests?: string[]
  majors?: string[]
}): Promise<ToolResult> {
  const client = anthropicClient()
  const model = fastModelName() || modelName()
  const user = [
    input.studentFirstName ? `Student first name: ${inline(input.studentFirstName, 120)}` : '',
    input.activities?.length ? `Activities on the record: ${input.activities.map((a) => inline(a, 200)).join('; ')}` : '',
    input.interests?.length ? `Interests on the record: ${input.interests.map((a) => inline(a, 200)).join('; ')}` : '',
    input.majors?.length ? `Majors on the record: ${input.majors.map((a) => inline(a, 200)).join('; ')}` : '',
    wrap('essay_prompt', input.prompt),
    input.notes ? wrap('counselor_notes', input.notes) : '',
    'Brainstorm only. Do not write any essay text. If activities are listed, mention at least one by name.',
  ]
    .filter(Boolean)
    .join('\n\n')

  try {
    const response = await client.messages.parse({
      model,
      max_tokens: 700,
      system: SYSTEM,
      messages: [{ role: 'user', content: user }],
      output_config: { format: zodOutputFormat(EssayBrainstormSchema) },
    })
    if (response.stop_reason === 'refusal') {
      return { ok: false, error: 'Claude declined this brainstorming request.' }
    }
    if (!response.parsed_output) {
      return { ok: false, error: 'Brainstorming returned an unexpected shape.' }
    }
    return { ok: true, data: response.parsed_output }
  } catch (error) {
    if (error instanceof AiError) return { ok: false, error: error.message }
    return { ok: false, error: error instanceof Error ? error.message : 'Brainstorming failed.' }
  }
}
