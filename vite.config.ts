import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { FAVICON, PRODUCT_NAME } from './src/brand'

// The app is a static single-page site plus its server functions: api/ai.ts
// (AI drafts), api/documents.ts (stored files), api/colleges.ts (the college
// directory and list drafts), api/google.ts (the Google connection and Drive),
// api/zoom.ts (the Zoom connection), all for signed-in counselors,
// api/account.ts (invitations and members), and api/student.ts (the student
// link, and a parent's invoice link as its action invoice_page).
// On Vercel those files deploy as functions. In `npm run dev` the plugin below
// mounts the very same files under /api/, so the checks they
// make are the ones production makes, and there is nothing else to run locally.
// (`vite preview` serves only the static build: no AI, no student link.)
//
// Deep links such as /app/students/s-kevin rely on the host falling back to
// index.html: see vercel.json and public/_redirects.

/** Server-side settings read from .env.local in dev. None of these reach the browser. */
const SERVER_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_SORT_MODEL',
  'AI_REFUSAL_FALLBACK',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SEND_ALLOWLIST',
  'TRANSPORT',
  'TRANSPORT_EMAIL',
  'TRANSPORT_TEXT',
  'PHONE_WAKE_FAKE',
  'PUBLIC_APP_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_TOKEN_KEY',
  'GOOGLE_REDIRECT_URI',
  'GOOGLE_FAKE',
  'GOOGLE_FAKE_STATE',
  'GOOGLE_SYNC_BATCH',
  'MEET_LINKS',
  'ESSAY_DOCS',
  'ZOOM_LINKS',
  'ZOOM_CLIENT_ID',
  'ZOOM_CLIENT_SECRET',
  'ZOOM_TOKEN_KEY',
  'ZOOM_REDIRECT_URI',
  'ZOOM_FAKE',
  'ZOOM_FAKE_STATE',
  'ZOOM_RECORDINGS',
  'MEET_RECORDINGS',
  'RECORDING',
  'GROQ_API_KEY',
  'GROQ_FAKE',
  'AGENT_DAILY_LIMIT',
  'AGENT_MAX_ROUNDS',
  'AGENT_FAST_MODEL',
  'ALLOW_LOG_TRANSPORT',
]

const FUNCTIONS = ['ai', 'student', 'documents', 'colleges', 'dispatch', 'google', 'zoom', 'agent', 'phone', 'translate', 'account', 'health']

function devApi(): Plugin {
  return {
    name: 'platinum-dev-api',
    apply: 'serve',
    configureServer(server) {
      // Tells the server code it is running under `npm run dev`. GOOGLE_FAKE=1 is refused without it.
      process.env.PLATINUM_DEV_SERVER = '1'
      for (const name of FUNCTIONS) server.middlewares.use(`/api/${name}`, async (req, res) => {
        try {
          const handlers = (await server.ssrLoadModule(`/api/${name}.ts`)) as Record<string, ((request: Request) => Response | Promise<Response>) | undefined>
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(chunk as Buffer)
          const headers = new Headers()
          for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(key, value)
          const method = req.method ?? 'GET'
          // The real host and the query string are kept: Google's redirect arrives as a GET with ?code=&state=,
          // and the address it came to must be the one registered with Google.
          const query = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
          const request = new Request(`http://${req.headers.host ?? 'localhost'}/api/${name}${query}`, {
            method,
            headers,
            body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
          })
          const handler = handlers[method]
          const response = handler
            ? await handler(request)
            : new Response(JSON.stringify({ ok: false, code: 'method_not_allowed', message: 'This address does not take that kind of request.' }), { status: 405, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', allow: Object.keys(handlers).filter((k) => /^[A-Z]+$/.test(k)).join(', ') } })
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(response.body ? await response.text() : undefined)
        } catch (error) {
          console.error('[dev api]', error)
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ ok: false, code: 'server', message: 'The local server function crashed. See the terminal.' }))
        }
      })
    },
  }
}

/** index.html takes the product name and favicon from src/brand.ts, like everything else. */
function brandHtml(): Plugin {
  return {
    name: 'brand-html',
    transformIndexHtml: (html) => html.replaceAll('%PRODUCT_NAME%', PRODUCT_NAME).replaceAll('%FAVICON%', FAVICON),
  }
}

/**
 * The Content Security Policy in vercel.json allows the browser to call any Supabase project
 * (`https://*.supabase.co`), because vercel.json cannot read the build's settings. A build that
 * knows its project narrows that to the one project here: the page carries a second policy, for
 * connections only, and a browser enforces both. Without a project URL nothing is added.
 */
export function connectOnlyTo(projectUrl: string | undefined): string | undefined {
  if (!projectUrl) return undefined
  let url: URL
  try {
    url = new URL(projectUrl)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || !/^[a-z0-9.-]+$/i.test(url.host)) return undefined
  return `connect-src 'self' blob: https://${url.host} wss://${url.host}`
}

function connectPolicy(projectUrl: string | undefined): Plugin {
  return {
    name: 'connect-policy',
    apply: 'build',
    transformIndexHtml: (html) => {
      const policy = connectOnlyTo(projectUrl)
      return policy ? html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`) : html
    },
  }
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // The invented Google Drive is for `npm run dev` only. A build, or anything on Vercel, refuses to start with it.
  if ((env.GOOGLE_FAKE ?? process.env.GOOGLE_FAKE) === '1' && (command !== 'serve' || process.env.VERCEL)) {
    throw new Error('GOOGLE_FAKE=1 is only for `npm run dev`. Remove it before building or deploying.')
  }
  if ((env.ZOOM_FAKE ?? process.env.ZOOM_FAKE) === '1' && (command !== 'serve' || process.env.VERCEL)) {
    throw new Error('ZOOM_FAKE=1 is only for `npm run dev`. Remove it before building or deploying.')
  }
  // The same for recorded wake emails.
  if ((env.PHONE_WAKE_FAKE ?? process.env.PHONE_WAKE_FAKE) === '1' && (command !== 'serve' || process.env.VERCEL)) {
    throw new Error('PHONE_WAKE_FAKE=1 is only for `npm run dev`. Remove it before building or deploying.')
  }
  for (const key of SERVER_ENV) if (env[key] && !process.env[key]) process.env[key] = env[key]
  // The version "Report a problem" writes into its email: the package version and, on Vercel, the commit that was built.
  const commit = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7)
  const version = [process.env.npm_package_version ?? '0.0.0', commit && `(${commit})`].filter(Boolean).join(' ')
  return { plugins: [react(), tailwindcss(), devApi(), brandHtml(), connectPolicy(env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL)], define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) } }
})
