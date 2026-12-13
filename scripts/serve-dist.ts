// Serves a built `dist/` with the headers and the page fallback that vercel.json gives
// production, so the Content Security Policy and the other headers can be tried in a
// browser before a deploy. Static files only: /api/* is answered with 404 here.
//
//   npm run build && node --import tsx scripts/serve-dist.ts [port] [extra dist folder]
//
// An extra folder (for example a build of preview.html) is looked in first.

import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'

interface HeaderRule {
  source: string
  headers: { key: string; value: string }[]
}

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { headers: HeaderRule[] }

/** vercel.json's sources here are plain paths with regex groups: anchored, they are regular expressions. */
export function headersFor(path: string, rules: HeaderRule[] = config.headers): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rule of rules) if (new RegExp(`^${rule.source}$`).test(path)) for (const h of rule.headers) out[h.key] = h.value
  return out
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 4173)
  const roots = [process.argv[3], 'dist'].filter((r): r is string => Boolean(r)).map((r) => join(process.cwd(), r))
  createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0])
    for (const [key, value] of Object.entries(headersFor(path))) res.setHeader(key, value)
    if (path.startsWith('/api/')) {
      res.statusCode = 404
      res.end()
      return
    }
    const safe = normalize(path).replace(/^(\.\.[/\\])+/, '')
    let file: string | undefined
    for (const root of roots) {
      const candidate = join(root, safe)
      if (candidate.startsWith(root) && existsSync(candidate) && statSync(candidate).isFile()) {
        file = candidate
        break
      }
    }
    file ??= join(roots[roots.length - 1], 'index.html')
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    res.end(readFileSync(file))
  }).listen(port, () => console.log(`Serving ${roots.join(' then ')} with vercel.json's headers on http://localhost:${port}`))
}
