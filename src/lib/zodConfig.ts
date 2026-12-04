// Imported first by the browser's entries (src/main.tsx and preview.tsx), before any schema runs.
//
// Zod can compile a schema into a function with `new Function`, and checks once whether it may.
// The site's Content Security Policy does not allow evaluating strings, so that check is reported
// as a policy violation on every page even though Zod then carries on without it. Telling Zod up
// front not to compile keeps the console clean and the policy strict; the results are the same.
//
// This writes Zod's own global setting (the object `z.config()` changes) without importing Zod,
// so the landing page's chunk stays free of it. scripts/check-headers.ts fails if Zod stops
// reading that name.

const zodGlobal = globalThis as { __zod_globalConfig?: { jitless?: boolean } }
;(zodGlobal.__zod_globalConfig ??= {}).jitless = true

export {}
