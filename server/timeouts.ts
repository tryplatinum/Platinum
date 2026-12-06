// How long the server waits for each service it calls, in one table.
//
// Every route has a maxDuration (api/*.ts `config`; a route that sets none gets
// the platform's default, which depends on the plan: we assume 10 seconds).
// A call to another service must give up before the route itself is cut off,
// so the person gets a sentence and not a dead request.
//
// Retries: a READ (an HTTP GET or HEAD) that fails fast (no connection, 429,
// 502, 503, 504) is tried again at most twice, after 250ms and 750ms. A call
// that timed out is not tried again: there is no time left for it. A write is
// never tried again here, and a send never is: a message that may have left is
// not sent a second time (the transports and the dispatcher decide that, and
// they only ever refuse).

/** Each route's maxDuration in seconds, as set in api/*.ts. A check reads the routes and compares. */
export const ROUTE_SECONDS = {
  agent: 120,
  ai: 120,
  colleges: 120,
  dispatch: 60,
  documents: 60,
  google: 60,
  zoom: 60,
  phone: 60,
  student: 60,
  translate: 60,
  /** api/account.ts sets none: the platform default, assumed 10 seconds. */
  account: 10,
  health: 10,
} as const

/** One call to the database, storage or auth (server/supabase.ts). Inside the 10 seconds assumed for account. */
export const SUPABASE_CALL_MS = 8_000
/** One call to storage (server/supabase.ts): a file of up to 25 MB, inside the 60-second routes that move files. */
export const STORAGE_CALL_MS = 25_000
/** One call to a Google API (server/google/config.ts). The Google routes have 60 seconds. */
export const GOOGLE_CALL_MS = 25_000
/** One call to Zoom (server/zoom/config.ts). The Zoom route has 60 seconds. A revocation uses a shorter limit of its own. */
export const ZOOM_CALL_MS = 25_000
/**
 * One request to Groq's speech-to-text (server/transcribe/groq.ts): at most 24 MB and about 10
 * minutes of audio. A call that timed out is not tried again inside the same 60-second route.
 */
export const GROQ_CALL_MS = 40_000

/**
 * The model client's own defaults, for every Anthropic client the server makes.
 * The SDK's defaults are ten minutes and two retries, far past any route. One
 * retry of a call that failed; 2 × 50s stays inside the 120-second routes.
 */
export const MODEL_CLIENT = { timeout: 50_000, maxRetries: 1 } as const
/** Translation for the counselor runs inside a 60-second route. */
export const MODEL_TRANSLATE = { timeout: 40_000, maxRetries: 0 } as const
/** The whole assistant turn, inside the 120-second agent route. Each model call gets what is left of it. */
export const AGENT_TURN_MS = 105_000
/** A model round is not started with less than this left of the turn. */
export const AGENT_MIN_ROUND_MS = 12_000

/** Waits before the second and third try of a read. */
export const READ_RETRY_DELAYS_MS = [250, 750] as const
/** Answers worth asking again for a read: too many requests, and the gateway errors. */
export const RETRY_STATUSES = new Set([429, 502, 503, 504])

function methodOf(input: unknown, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
}

const timedOut = (error: unknown): boolean => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * fetch with a time limit, and up to two more tries for a read that failed
 * fast. A caller's own signal wins over the limit. A write is sent once.
 */
export function timedFetch(limitMs: number, base: typeof fetch = (...args) => fetch(...args), sleep: (ms: number) => Promise<void> = wait): typeof fetch {
  return async (input, init) => {
    const method = methodOf(input, init)
    const read = method === 'GET' || method === 'HEAD'
    for (let attempt = 0; ; attempt++) {
      const signal = init?.signal ?? AbortSignal.timeout(limitMs)
      const last = !read || attempt >= READ_RETRY_DELAYS_MS.length
      try {
        const res = await base(input, { ...init, signal })
        if (last || !RETRY_STATUSES.has(res.status)) return res
      } catch (error) {
        if (last || timedOut(error)) throw error
      }
      await sleep(READ_RETRY_DELAYS_MS[attempt])
    }
  }
}
