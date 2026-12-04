// The one place a model client is made. Every call the server makes to the
// model goes through a client from here, so each has the same time limit and
// the same cap on retries.
//
// Time: each request may take ANTHROPIC_TIMEOUT_MS, and is tried at most
// ANTHROPIC_MAX_RETRIES more times on a timeout or a busy answer. Together they
// stay under the shortest function time limit that calls the model (60 seconds,
// api/translate.ts and api/documents.ts); a route with 120 seconds can make
// two calls in a row inside it.

import Anthropic from '@anthropic-ai/sdk'
import { env } from './env.js'
import { MODEL_CLIENT } from './timeouts.js'

/** One request's time limit (server/timeouts.ts, kept inside each route's time). */
export const ANTHROPIC_TIMEOUT_MS = MODEL_CLIENT.timeout
/** Further tries after the first, on a timeout or a 429/5xx. The SDK waits between them. */
export const ANTHROPIC_MAX_RETRIES = MODEL_CLIENT.maxRetries

let shared: Anthropic | undefined

/** The server's model client. Made once, with the key from the settings and the limits above. */
export function anthropicClient(): Anthropic {
  shared ??= new Anthropic({ apiKey: env.anthropicKey() || undefined, ...MODEL_CLIENT })
  return shared
}

/** Offline checks only: put a stand-in in place of the real client (undefined puts the real one back). */
export function setAnthropicClientForChecks(client: Anthropic | undefined): void {
  shared = client
}
