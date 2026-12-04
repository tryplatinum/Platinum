// The first import of every script that writes to the linked Supabase project
// (or spends on a paid service through it): test:isolation, test:ai,
// test:agent, test:phone:db, import:colleges and build:programs, and the
// helper scripts/testAccounts.ts they share.
//
// The linked project is production. These scripts make accounts, firms and
// rows there and delete them again; a mistake costs real data. So a script
// stops here unless ALLOW_LINKED_WRITES=1 is set for that one run:
//
//   ALLOW_LINKED_WRITES=1 npm run test:isolation
//
// It always says which project it would touch, by the project's reference
// taken from the URL, and never prints a key. scripts/test-safe-defaults.ts
// fails if a script that loads the project's keys does not import this first.

import './loadEnv.js'
import { basename } from 'node:path'

/** The project reference from a Supabase URL ("abcd…" in https://abcd….supabase.co), or the host for another URL. */
export function projectOf(url: string): string {
  try {
    const host = new URL(url).hostname
    const match = /^([a-z0-9]+)\.supabase\.(co|in|net)$/i.exec(host)
    return match ? match[1]! : host
  } catch {
    return 'no project (the URL is not set)'
  }
}

const script = basename(process.argv[1] ?? 'this script')
const project = projectOf(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')

if (process.env.ALLOW_LINKED_WRITES !== '1') {
  console.error(
    [
      `${script} writes to the Supabase project ${project}.`,
      'It did not run. The linked project is the live one: set ALLOW_LINKED_WRITES=1 for this one run if that is what you mean,',
      `  ALLOW_LINKED_WRITES=1 npm run <script>`,
    ].join('\n'),
  )
  process.exit(2)
}
console.log(`${script} will write to the Supabase project ${project} (ALLOW_LINKED_WRITES=1).`)
