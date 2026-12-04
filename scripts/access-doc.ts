// Writes docs/ACCESS.md from docs/access.json, so the words and the table the
// checks read are one thing.
//
//   npm run docs:access
//
// scripts/test-access.ts fails when docs/ACCESS.md is not what this writes.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type Role = 'owner' | 'counselor' | 'student_account' | 'student_link' | 'anonymous'
type Cells = Record<Role, string>
export type Access = {
  about: string
  roles: Role[]
  values: Record<string, string>
  tables: Record<string, Record<'select' | 'insert' | 'update' | 'delete', Cells> & { note: string }>
  functions: Record<string, Cells & { note: string; rule?: string }>
  routes: Record<string, Cells & { note: string; then?: string }>
  screen: Record<string, { what: string; proof: string }>
}

const HEAD: Record<Role, string> = { owner: 'Owner', counselor: 'Counselor', student_account: 'Student sign-in', student_link: 'Student link', anonymous: 'Not signed in' }
const SHORT: Record<string, string> = { none: '—', refused: '—', allowed: 'yes', firm: 'firm', 'firm-open': 'firm, open folders', own: 'own', 'as-self': 'as self', public: 'yes', conditional: 'see note', harmless: 'about self', server: 'server', internal: 'database' }
const cell = (v: string) => SHORT[v] ?? v
const pipe = (s: string) => s.replace(/\|/g, '\\|')

export function renderAccess(a: Access): string {
  const roles = a.roles
  const head = (first: string) => `| ${first} | ${roles.map((r) => HEAD[r]).join(' | ')} | Note |\n| --- | ${roles.map(() => '---').join(' | ')} | --- |`
  const lines: string[] = []
  lines.push('# Who may do what')
  lines.push('')
  lines.push('Every operation in Platinum, against the five kinds of caller: a firm\'s owner, a counselor, a student signed in to their own account, someone holding a student link, and someone not signed in. This page is written from `docs/access.json` by `npm run docs:access`; `scripts/test-access.ts` (part of `npm run test:notes`) checks every cell against the database and the routes, and fails when an operation in the code is missing here or a cell is wrong.')
  lines.push('')
  lines.push('Every rule below is enforced by the database or the server. A screen that hides a button for a counselor does so only to save them a refusal.')
  lines.push('')
  lines.push('## What the cells mean')
  lines.push('')
  lines.push('| Cell | Meaning |\n| --- | --- |')
  for (const [k, v] of Object.entries(a.values)) lines.push(`| ${cell(k)} (\`${k}\`) | ${pipe(v)} |`)
  lines.push('')
  lines.push('A student link holds no sign-in: it reaches the database only through `/api/student`, which acts for that one student with the server\'s own access. In the database it is no one, the same as someone not signed in.')
  lines.push('')
  lines.push('## Owner-only actions on screen, and what refuses a counselor')
  lines.push('')
  lines.push('| Action | Refused by |\n| --- | --- |')
  for (const s of Object.values(a.screen)) lines.push(`| ${pipe(s.what)} | \`${s.proof}\` |`)
  lines.push('')
  lines.push('## Routes')
  lines.push('')
  lines.push('A cell is whether the route itself lets that caller through. Where the route passes the decision on to the database, the note says so and the function\'s own row below decides.')
  lines.push('')
  lines.push(head('Route'))
  for (const [k, r] of Object.entries(a.routes)) lines.push(`| \`${k}\` | ${roles.map((x) => cell(r[x])).join(' | ')} | ${pipe(r.note)}${r.then ? ` Decided by \`${r.then}\`.` : ''} |`)
  lines.push('')
  lines.push('## Database functions')
  lines.push('')
  lines.push(head('Function'))
  for (const [k, f] of Object.entries(a.functions)) lines.push(`| \`${k}\` | ${roles.map((x) => cell(f[x])).join(' | ')} | ${pipe(f.note)} |`)
  lines.push('')
  lines.push('## Tables')
  lines.push('')
  lines.push('Each cell is select / insert / update / delete.')
  lines.push('')
  lines.push(head('Table'))
  for (const [k, t] of Object.entries(a.tables)) {
    const four = (r: Role) => (['select', 'insert', 'update', 'delete'] as const).map((c) => cell(t[c][r])).join(' / ')
    lines.push(`| \`${k}\` | ${roles.map(four).join(' | ')} | ${pipe(t.note)} |`)
  }
  lines.push('')
  return lines.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const access = JSON.parse(readFileSync(new URL('../docs/access.json', import.meta.url), 'utf8')) as Access
  writeFileSync(new URL('../docs/ACCESS.md', import.meta.url), renderAccess(access))
  console.log('docs/ACCESS.md written from docs/access.json.')
}
