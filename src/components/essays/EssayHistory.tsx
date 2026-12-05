// The History tab: every version, newest first, with who saved it, when, its
// words and what it changed. Pick two to see the words added and removed.
// Restore saves an older version's text as a new version; nothing is removed.
// `viewer: 'student'` is the same list on the student's own page, where the
// student's own versions say "You".

import { useState } from 'react'
import { Button, Empty, Pill, cx, useConfirm, useToast } from '../ui'
import { changeWords, historyRows, whenSaved } from './history'
import type { EssaySession } from './session'
import { WordDiffView } from './WordDiffView'

export function EssayHistory({ session, members, studentFirstName, viewer = 'counselor' }: { session: EssaySession; members: Readonly<Record<string, string>> | undefined; studentFirstName: string; viewer?: 'counselor' | 'student' }) {
  const confirm = useConfirm()
  const toast = useToast()
  const snap = session.snapshot
  const rows = historyRows(snap.versions, members, studentFirstName).map((r) => (viewer === 'student' && r.version.source === 'student' ? { ...r, who: 'You' } : r))
  const [picked, setPicked] = useState<string[]>([])
  if (rows.length === 0) return <Empty title="No versions yet.">The first is saved a few seconds after typing stops.</Empty>

  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id].slice(-2)))
  const pair = picked.length === 2 ? rows.filter((r) => picked.includes(r.version.id)).sort((a, b) => a.n - b.n) : undefined

  return (
    <div className="flex flex-col gap-4">
      <p className="text-caption text-muted">Pick two versions to see what changed between them.</p>
      {pair && <WordDiffView from={pair[0].version.body} to={pair[1].version.body} fromLabel={`version ${pair[0].n}`} toLabel={`version ${pair[1].n}`} />}
      <ul className="flex flex-col">
        {rows.map((r) => {
          const current = r.version.id === snap.base?.id
          const id = `pick-${r.version.id}`
          return (
            <li key={r.version.id} className={cx('flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2')}>
              <input id={id} type="checkbox" className="size-4" checked={picked.includes(r.version.id)} onChange={() => toggle(r.version.id)} />
              <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                <span className="text-row block">
                  Version {r.n} · {r.who}
                </span>
                <span className="text-caption block text-muted">
                  {whenSaved(r.version.createdAt)} · {r.version.wordCount} words · {changeWords(r)}
                </span>
              </label>
              {current ? (
                <Pill tone="good">Current</Pill>
              ) : (
                <Button
                  variant="text"
                  disabled={snap.save === 'conflict'}
                  onClick={async () => {
                    if (!(await confirm({ title: 'Restore this version', body: `Version ${r.n} becomes a new version. Every version stays in the history.`, action: 'Restore' }))) return
                    const answer = await session.restore(r.version.id)
                    if (answer && answer.kind !== 'saved') toast(answer.kind === 'conflict' ? 'Someone saved a newer version. Nothing was restored.' : 'Not restored. Try again.')
                  }}
                >
                  Restore
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
