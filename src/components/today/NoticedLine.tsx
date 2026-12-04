// The one line under Today's greeting: something the records support and a
// colleague would bother to say, with its next step ready. At most one a load
// and three a day (services/noticing.ts keeps the count). When there is nothing
// to say there is nothing here at all: no placeholder and no space held.
//
// The sentence and the button come from lib/profile/notice.ts. Nothing is
// worded in this file.

import { MoreHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { sentenceFor } from '../../lib/profile/notice'
import type { Observation } from '../../lib/profile/types'
import { actOn, lineForToday, respond } from '../../services/noticing'
import { useObservations, useProfileKept } from '../../services/profile'
import { useData } from '../../store/store'
import { openAssistant } from '../agent/AgentPanel'
import { Menu, opensMenu, under } from '../files/browser/Menu'
import { useGo } from '../motion'
import { Button, IconButton, cx } from '../ui'

export function NoticedLine({ className }: { className?: string }) {
  const data = useData()
  const kept = useProfileKept()
  const observations = useObservations()
  const go = useGo()
  const [line, setLine] = useState<Observation>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [menu, setMenu] = useState<ReturnType<typeof under>>()

  // Chosen once a load; afterwards this only follows what became of that one.
  useEffect(() => {
    setLine(kept ? lineForToday(observations) : undefined)
  }, [kept, observations])

  const said = line && sentenceFor(line, data)
  if (!line || !said) return null

  const press = async () => {
    setBusy(true)
    setProblem('')
    const result = await actOn(line, { go: (to) => go(to), ask: (text) => openAssistant(text) })
    setBusy(false)
    if (!result.ok) setProblem(result.reason)
  }

  return (
    <section data-noticed-line aria-label="Noticed for you" className={cx('flex flex-wrap items-center gap-x-3 gap-y-2', className)}>
      <p className="text-body min-w-0 basis-full text-ink sm:flex-1 sm:basis-0">{said.text}</p>
      <div className="flex shrink-0 items-center gap-1">
        <Button onClick={() => void press()} busy={busy}>
          {said.action.label}
        </Button>
        <button type="button" onClick={() => respond(line, 'later')} className="tap-link text-label px-2 text-accent hover:underline">
          Later
        </button>
        <IconButton label="More about this line" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)}>
          <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden />
        </IconButton>
      </div>
      {problem && (
        <p role="status" className="text-caption basis-full text-bad">
          {problem}
        </p>
      )}
      {menu && (
        <Menu
          label="More about this line"
          at={menu}
          onClose={() => setMenu(undefined)}
          items={[
            { label: 'Not useful', hint: line.studentId ? 'Stops this for this student' : undefined, onChoose: () => respond(line, 'not_useful') },
            { label: 'Stop these', hint: 'Stops lines like this one', onChoose: () => respond(line, 'stop') },
          ]}
        />
      )}
    </section>
  )
}
