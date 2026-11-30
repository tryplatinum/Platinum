// Offline check: every file a Vercel function loads must import its neighbours
// with a ".js" ending. Vercel compiles each file on its own and Node then
// resolves the imports strictly, so "./dates" loads in Vite and in tsx but
// crashes the function in production before it can answer.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const seen = new Set<string>()
const problems: string[] = []

// A statement that loads code at run time: not "import type" and not "export type".
const STATEMENT = /(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/g
const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function sourceOf(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier)
  const candidates = [base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base]
  return candidates.find((path) => /\.tsx?$/.test(path) && existsSync(path)) ?? null
}

function walk(file: string): void {
  if (seen.has(file)) return
  seen.add(file)
  const text = readFileSync(file, 'utf8')
  const specifiers = [...text.matchAll(STATEMENT), ...text.matchAll(DYNAMIC)].map((match) => match[1]!)
  for (const specifier of specifiers) {
    if (!specifier.startsWith('.')) continue
    const name = relative(root, file)
    if (!/\.(js|json)$/.test(specifier)) {
      problems.push(`${name}: "${specifier}" needs a ".js" ending`)
      const guess = sourceOf(file, `${specifier}.js`)
      if (guess) walk(guess)
      continue
    }
    if (specifier.endsWith('.json')) continue
    const source = sourceOf(file, specifier)
    if (!source) problems.push(`${name}: "${specifier}" does not point at a file`)
    else walk(source)
  }
}

const apiDir = resolve(root, 'api')
for (const entry of readdirSync(apiDir)) {
  if (entry.endsWith('.ts')) walk(resolve(apiDir, entry))
}

if (problems.length > 0) {
  console.error(`Function imports: ${problems.length} problem(s). These load locally and crash on Vercel.`)
  for (const line of problems) console.error(`  ${line}`)
  process.exit(1)
}
console.log(`Function imports: ${seen.size} files reached from api/, every relative import ends in ".js".`)
