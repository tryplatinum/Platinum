// A page's "?" text (lib/pageHelp.ts) as the paragraphs `PageHeader help` takes.

import { pageHelp, type HelpPage } from '../lib/pageHelp'
import { MOD_KEY } from './motion'

export function PageHelp({ page, name }: { page: HelpPage; name?: string }) {
  return (
    <>
      {pageHelp(page, { name, mod: MOD_KEY }).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </>
  )
}
