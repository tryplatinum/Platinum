// The one place that calls Claude. Server-side only: the API key is read from
// the environment by the SDK and never leaves this process.

import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { OUTPUTS, type AiErrorCode, type Feature, type FeatureInput, type FeatureOutput } from '../shared/contract.js'
import { PROMPTS, withProfile } from './prompts.js'
import { env } from './env.js'
import { log } from './log.js'
import { anthropicClient } from './anthropicClient.js'

export const DEFAULT_MODEL = 'claude-sonnet-5-5'

/** Set ANTHROPIC_MODEL to change the model for a deployment without a code change. */
export const modelName = () => env.anthropicModel() || DEFAULT_MODEL

/**
 * Optional faster model for the brief and the brainstorm only. Empty means those
 * calls stay on the main model. Parent-facing messages never use this.
 */
export const fastModelName = () => env.fastModel()

/** Room for the longest draft (a meeting with two bilingual parent updates) plus the model's thinking. */
const MAX_TOKENS = 16_000

/** A failure the browser can show to the counselor. */
export class AiError extends Error {
  code: AiErrorCode
  status: number
  constructor(code: AiErrorCode, message: string, status = 502) {
    super(message)
    this.code = code
    this.status = status
  }
}

// When Claude declines a request on safety grounds, the API can re-run it on
// another model inside the same call. On by default for the models that
// support it; set AI_REFUSAL_FALLBACK=off to disable. If the whole chain
// declines, we still surface a refusal error below.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const FALLBACK_MODELS = /^claude-(sonnet-5-5|opus-5-5|opus-5|fable-5)/
const fallbackOn = (model: string) => env.refusalFallback() && FALLBACK_MODELS.test(model)


export async function runFeature<F extends Feature>(
  feature: F,
  input: FeatureInput<F>,
  limits?: { maxTokens?: number; model?: string; /** How this counselor works (server/profilePrompt.ts). Added after the request; empty adds nothing. */ profile?: string },
): Promise<{ draft: FeatureOutput<F>; model: string }> {
  const client = anthropicClient()
  const prompt = PROMPTS[feature]
  const model = limits?.model?.trim() || modelName()

  // Thinking is left at the model's default (adaptive). Effort is set explicitly per feature.
  const request = {
    model,
    max_tokens: limits?.maxTokens ?? MAX_TOKENS,
    system: prompt.system,
    messages: [{ role: 'user' as const, content: withProfile(prompt.user(input), limits?.profile) }],
    output_config: { effort: prompt.effort, format: zodOutputFormat(OUTPUTS[feature]) },
  }

  try {
    let response
    if (fallbackOn(model)) {
      try {
        response = await client.beta.messages.parse({ ...request, betas: [FALLBACK_BETA], fallbacks: 'default' })
      } catch (error) {
        // If this model or account does not accept the fallback option, carry on without it.
        if (!(error instanceof Anthropic.BadRequestError)) throw error
        log.info('claude fallback request rejected', { kind: feature, ...requestHint(error) })
        response = await client.messages.parse(request)
      }
    } else {
      response = await client.messages.parse(request)
    }

    // Check why the model stopped before trusting the content.
    if (response.stop_reason === 'refusal') {
      throw new AiError('refusal', 'Claude declined to write this draft. Nothing was produced. You can edit the notes and try again, or write it yourself.', 422)
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AiError('max_tokens', 'The draft was cut off before it was finished, so it was discarded. Try again with shorter notes.', 422)
    }
    if (!response.parsed_output) {
      throw new AiError('upstream', 'Claude returned a draft that did not match the expected shape. Please try again.')
    }
    return { draft: response.parsed_output as FeatureOutput<F>, model: response.model }
  } catch (error) {
    throw toAiError(error, 'ANTHROPIC_MODEL', feature)
  }
}

/**
 * One structured call with its own system prompt and output schema, for a
 * feature outside PROMPTS (the essay tab, server/essays/ai.ts). The same
 * checks as runFeature: a refusal, a cut-off answer or the wrong shape is an
 * AiError, and nothing of the request is logged.
 */
export async function runStructured<T>(request: { system: string; user: string; schema: import('zod').ZodType<T>; maxTokens: number; effort: 'low' | 'medium' | 'high'; model?: string }): Promise<{ output: T; model: string }> {
  const client = anthropicClient()
  const model = request.model?.trim() || modelName()
  try {
    const response = await client.messages.parse({
      model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: [{ role: 'user', content: request.user }],
      output_config: { effort: request.effort, format: zodOutputFormat(request.schema as never) },
    })
    if (response.stop_reason === 'refusal') throw new AiError('refusal', 'Claude declined this request. Nothing was produced.', 422)
    if (response.stop_reason === 'max_tokens') throw new AiError('max_tokens', 'The answer was cut off before it was finished, so it was discarded. Try again.', 422)
    if (!response.parsed_output) throw new AiError('upstream', 'Claude returned an answer that did not match the expected shape. Please try again.')
    return { output: response.parsed_output as T, model: response.model }
  } catch (error) {
    throw toAiError(error, 'ANTHROPIC_MODEL')
  }
}

/** What a counselor reads when the server's own AI settings are wrong. */
const NOT_WORKING = 'Drafting with AI is not working on this server right now. Please try again later.'

// ── What a rejected request (400) says, safely ─────────────────────────────
// The API's message can quote the request (a prompt, a transcript), so it is
// never logged as text. What is logged instead: the error type, the parameter
// path the API names (output_config.format.schema, messages.0.content.0.text,
// max_tokens), and which of a fixed list of words the message contains. Each
// is a short plain token, so log.ts keeps it; nothing else of the message is.

const HINT_WORDS: readonly [RegExp, string][] = [
  // JSON schema keywords the structured-output compiler may refuse
  [/\bminLength\b/, 'minLength'], [/\bmaxLength\b/, 'maxLength'], [/\bminimum\b/, 'minimum'], [/\bmaximum\b/, 'maximum'],
  [/\bexclusiveM(?:in|ax)imum\b/, 'exclusiveBound'], [/\bmultipleOf\b/, 'multipleOf'], [/\bpattern\b/, 'pattern'], [/\bformat\b/, 'format'],
  [/\bminItems\b/, 'minItems'], [/\bmaxItems\b/, 'maxItems'], [/\buniqueItems\b/, 'uniqueItems'], [/\banyOf\b/, 'anyOf'], [/\ballOf\b/, 'allOf'],
  [/\boneOf\b/, 'oneOf'], [/\$ref\b/, 'ref'], [/\$defs\b|\bdefinitions\b/, 'defs'], [/\badditionalProperties\b/, 'additionalProperties'],
  [/\brequired\b/, 'required'], [/\benum\b/, 'enum'], [/\bconst\b/, 'const'], [/\brecursi/i, 'recursive'],
  // The schema's size
  [/too complex|complexity/i, 'too_complex'], [/grammar/i, 'grammar'], [/too large/i, 'too_large'], [/\bunion/i, 'union'], [/\boptional\b/i, 'optional'], [/\bnest|depth/i, 'depth'], [/\bschema\b/i, 'schema'],
  // Request parameters
  [/\bmax_tokens\b/, 'max_tokens'], [/\beffort\b/, 'effort'], [/\bthinking\b/, 'thinking'], [/\bbudget_tokens\b/, 'budget_tokens'],
  [/\bmodel\b/, 'model'], [/\bfallbacks?\b/, 'fallbacks'], [/\bbetas?\b|anthropic-beta/, 'beta'], [/\boutput_config\b/, 'output_config'],
  [/\boutput_format\b/, 'output_format'], [/\btemperature\b|\btop_[pk]\b/, 'sampling'], [/\bprefill/i, 'prefill'], [/\bsystem\b/, 'system'],
  [/\btool_choice\b/, 'tool_choice'],
  // The content itself
  [/surrogate/i, 'surrogate'], [/utf-?8|encod/i, 'encoding'], [/\bempty\b|non-empty/i, 'empty'],
  [/too long|prompt is too long|context (?:window|length)|exceed/i, 'too_long'], [/\bjson\b/i, 'json'],
  [/retention|zero data/i, 'retention'], [/not (?:supported|allowed|permitted)|unsupported/i, 'not_supported'], [/\binvalid\b/i, 'invalid'],
]

/** A parameter path as the API writes it at the start of its message ("output_config.format.schema: …"). Our own names only. */
const PARAM_PATH = /^\s*([A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z0-9_$]+){0,12})\s*:/
const clean = (path: string) => path.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80)

/** What a log line may say about a rejected request: never the message's text. Exported for the checks. */
export function requestHint(error: unknown): { errorType?: string; param?: string; hint?: string[]; requestRef?: string } {
  if (!(error instanceof Anthropic.APIError)) return {}
  const message = typeof error.apiMessage === 'string' ? error.apiMessage : ''
  const details = (error.details ?? null) as { param?: unknown } | null
  const stated = typeof details?.param === 'string' && /^[A-Za-z0-9_.$[\]-]{1,80}$/.test(details.param) ? details.param : undefined
  const path = stated ?? PARAM_PATH.exec(message)?.[1]
  const hint = [...new Set(HINT_WORDS.filter(([word]) => word.test(message)).map(([, token]) => token))]
  return {
    errorType: typeof error.type === 'string' && /^[a-z_]{1,40}$/.test(error.type) ? error.type : undefined,
    param: path ? clean(path) : undefined,
    hint: hint.length ? hint : undefined,
    requestRef: typeof error.requestID === 'string' && /^req_[A-Za-z0-9]{1,60}$/.test(error.requestID) ? error.requestID : undefined,
  }
}

/** Turns anything a Claude call threw into an AiError the caller can show. Shared by every call in this file. */
function toAiError(error: unknown, setting: string, feature?: string): AiError {
  if (error instanceof AiError) return error
  // Most specific first. Never pass the upstream message through: it can contain request details.
  // A setting is wrong on the server. Whoever runs it reads which one in the log; a counselor reads only that drafting is not working.
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    log.error('claude key refused', { setting: 'ANTHROPIC_API_KEY' }, error)
    return new AiError('no_key', NOT_WORKING, 503)
  }
  if (error instanceof Anthropic.NotFoundError) {
    log.error('claude model not found', { setting }, error)
    return new AiError('upstream', NOT_WORKING)
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiError('rate_limited', 'Claude is rate-limiting this account. Wait a moment and try again.', 429)
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiError('upstream', 'The server could not reach Claude. Please try again.')
  }
  if (error instanceof Anthropic.BadRequestError) {
    // The request itself was refused. Which part, as far as it can be said without the text.
    // Not the error itself: its message can quote the request, and log.ts's scrub cannot know every way a quote is written.
    log.error('claude request rejected', { status: 400, kind: feature, ...requestHint(error) })
    // The server's own request is wrong, like a missing model: trying again will not help, and no status code is shown.
    return new AiError('upstream', NOT_WORKING)
  }
  if (error instanceof Anthropic.APIError) {
    log.error('claude api error', {}, error)
    return new AiError('upstream', `Claude returned an error (${error.status ?? 'unknown'}). Please try again.`)
  }
  log.error('ai unexpected error', {}, error)
  return new AiError('server', 'Something went wrong while drafting. Please try again.', 500)
}

// ── A call with a file ──────────────────────────────────────────────────────
// Used to sort an uploaded file into a folder (server/documentSorting.ts). The
// file goes inline in the request as a document or image block, never through
// the Files API, so nothing is left stored at Anthropic.

/** The cheapest current model that reads PDFs and images. Sorting is a small, frequent job. */
export const DEFAULT_SORT_MODEL = 'claude-haiku-5-5'

/** Set ANTHROPIC_SORT_MODEL to sort files with another model. */
export const sortModelName = () => env.sortModel() || DEFAULT_SORT_MODEL

export const hasAnthropicKey = () => Boolean(env.anthropicKey())

/** A file as the model takes it: base64, with no line breaks. */
export type FileContent = { kind: 'pdf'; base64: string } | { kind: 'image'; mediaType: 'image/jpeg' | 'image/png'; base64: string }

/** Enough for a short structured answer and the little thinking a low-effort call does. */
const FILE_MAX_TOKENS = 4_000
/** An upload never waits long on this: past it, the file is settled without the model. */
const FILE_TIMEOUT_MS = 40_000

export async function runWithFile<Schema extends import('zod').ZodType>(request: {
  system: string
  text: string
  file?: FileContent
  schema: Schema
  effort: 'low' | 'medium' | 'high'
}): Promise<{ output: import('zod').infer<Schema>; model: string }> {
  const client = anthropicClient()
  const model = sortModelName()
  const file: Anthropic.ContentBlockParam[] = !request.file
    ? []
    : request.file.kind === 'pdf'
      ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: request.file.base64 } }]
      : [{ type: 'image', source: { type: 'base64', media_type: request.file.mediaType, data: request.file.base64 } }]
  try {
    // The file comes before the text, as the API recommends. Thinking is left at the model's default.
    const response = await client.messages.parse(
      {
        model,
        max_tokens: FILE_MAX_TOKENS,
        system: request.system,
        messages: [{ role: 'user', content: [...file, { type: 'text', text: request.text }] }],
        output_config: { effort: request.effort, format: zodOutputFormat(request.schema) },
      },
      { timeout: FILE_TIMEOUT_MS, maxRetries: 0 },
    )
    if (response.stop_reason === 'refusal') throw new AiError('refusal', 'Claude declined to read this file.', 422)
    if (response.stop_reason === 'max_tokens') throw new AiError('max_tokens', 'The answer was cut off before it was finished.', 422)
    if (!response.parsed_output) throw new AiError('upstream', 'Claude returned an answer that did not match the expected shape.')
    return { output: response.parsed_output, model: response.model }
  } catch (error) {
    throw toAiError(error, 'ANTHROPIC_SORT_MODEL')
  }
}
