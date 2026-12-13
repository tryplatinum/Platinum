// 7. The firm: "Grow the firm. Keep the standard." A paper ledger for the
// owner, three rows that build with the scene's steps (data-step 1, 2, 3):
// the counselors, one meeting followed into hours, an invoice and the record,
// and the owner's switches. The rows and the flow are CSS on data-step; there
// is no onScroll. Each press is said once, in one polite status line; a
// button that goes away hands focus to its row's heading.

import { useId, useRef, useState } from 'react'
import type { FirmSceneProps } from '../../contract'
import { Scene } from '../../engine/Theater'
import { vars } from '../../parts/motion'
import { FIRM, SCENES } from '../../story'
import './firm.css'

const { team, flow, switches } = FIRM

/** A person as a chip: the initial in a disc, the name, an optional note. */
function Who({ initial, name, note, className, i }: { initial: string; name: string; note?: string; className?: string; i?: number }) {
  return (
    <li className={className ? `who ${className}` : 'who'} style={i === undefined ? undefined : vars({ '--i': i })}>
      <span className="ini" aria-hidden="true">
        {initial}
      </span>
      {name}
      {note ? <i> {note}</i> : null}
    </li>
  )
}

export default function Firm({ sent, channel }: FirmSceneProps) {
  const [invited, setInvited] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [auto, setAuto] = useState(false)
  // The switches row's sentence follows the last thing pressed there.
  const [last, setLast] = useState<'auto' | 'import' | null>(null)
  const [idle, setIdle] = useState<number>(switches.idleStart)
  const [imported, setImported] = useState(false)
  // What the last press did, said once to a screen reader.
  const [said, setSaid] = useState('')
  const teamHead = useRef<HTMLHeadingElement>(null)
  const flowHead = useRef<HTMLHeadingElement>(null)
  const swHead = useRef<HTMLHeadingElement>(null)
  const id = useId()

  const invite = () => {
    teamHead.current?.focus()
    setInvited(true)
    setSaid(`${team.invited.name}, ${team.invited.note}. ${team.after}`)
  }
  const confirm = () => {
    flowHead.current?.focus()
    setConfirmed(true)
    setSaid(`${flow.hours.head} ${flow.hours.value}: ${flow.hours.confirmed}. ${flow.invoice.head}: ${flow.invoice.after}`)
  }
  const toggle = () => {
    const on = !auto
    setAuto(on)
    setLast('auto')
    setSaid(on ? switches.autoOn : switches.autoOff)
  }
  const nextIdle = () => {
    const next = (idle + 1) % switches.idleChoices.length
    setIdle(next)
    setSaid(`${switches.idle}: ${switches.idleChoices[next]}`)
  }
  const bring = () => {
    swHead.current?.focus()
    setImported(true)
    setLast('import')
    setSaid(`${switches.imported.join(', ')}. ${switches.importAfter}`)
  }

  const record = sent ? flow.record.sent[channel] : flow.record.waiting
  const swSay = last === 'auto' ? (auto ? switches.autoOn : switches.autoOff) : last === 'import' ? switches.importAfter : switches.importBefore
  const idleLength = switches.idleChoices[idle]

  return (
    <Scene {...SCENES.firm} className="firm dark" label={FIRM.label}>
      <div className="fw">
        <p className="kicker">{FIRM.kicker}</p>
        <h2>
          {FIRM.head} <em>{FIRM.tail}</em>
        </h2>
        <div className="paper ledger">
          <div className="lrow r1" data-beat-from="1" role="group" aria-labelledby={`${id}-team`}>
            <h3 className="lab" id={`${id}-team`} ref={teamHead} tabIndex={-1}>
              {team.label}
            </h3>
            <ul className="team">
              {team.people.map((p) => (
                <Who key={p.name} {...p} />
              ))}
              {invited ? <Who {...team.invited} className="new" /> : null}
            </ul>
            {invited ? null : (
              <button type="button" className="btn sm" onClick={invite}>
                {team.invite}
              </button>
            )}
            <p className="say">{invited ? team.after : team.before}</p>
          </div>

          <div className="lrow r2" data-beat-from="2" role="group" aria-labelledby={`${id}-flow`}>
            <h3 className="lab" id={`${id}-flow`} ref={flowHead} tabIndex={-1}>
              {flow.label}
            </h3>
            <ol className="flow">
              <li className="node n1">
                <b>{flow.meeting.head}</b>
                <span>{flow.meeting.text}</span>
              </li>
              <li className={confirmed ? 'node n2 on' : 'node n2'}>
                <b>{flow.hours.head}</b>
                <strong>{flow.hours.value}</strong>
                {confirmed ? (
                  <span className="ok">{flow.hours.confirmed}</span>
                ) : (
                  <button type="button" className="btn sm" onClick={confirm}>
                    {flow.hours.confirm}
                  </button>
                )}
              </li>
              <li className={confirmed ? 'node n3 hit' : 'node n3'}>
                <b>{flow.invoice.head}</b>
                <strong>{confirmed ? flow.invoice.after : flow.invoice.before}</strong>
                <span>{flow.invoice.text}</span>
              </li>
              <li className={sent ? 'node n4 on' : 'node n4'}>
                <b>{flow.record.head}</b>
                <span>{record}</span>
              </li>
            </ol>
          </div>

          <div className="lrow r3" data-beat-from="3" role="group" aria-labelledby={`${id}-sw`}>
            <h3 className="lab" id={`${id}-sw`} ref={swHead} tabIndex={-1}>
              {switches.label}
            </h3>
            <div className="sws">
              <button type="button" className="sw" role="switch" aria-checked={auto} onClick={toggle}>
                <i aria-hidden="true" />
                <span>{switches.auto}</span>
              </button>
              <button type="button" className="sw idle" onClick={nextIdle} aria-label={`${switches.idle}: ${idleLength}`}>
                <i aria-hidden="true">
                  <span className="len">{idleLength}</span>
                  <span className="dots">
                    {switches.idleChoices.map((c, k) => (
                      <span key={c} className={k === idle ? 'on' : undefined} />
                    ))}
                  </span>
                </i>
                <span>{switches.idle}</span>
              </button>
              {imported ? null : (
                <button type="button" className="btn sm line" onClick={bring}>
                  {switches.importLabel}
                </button>
              )}
            </div>
            <div className="say sheet">
              {imported ? (
                <ul className="team">
                  {switches.imported.map((n, i) => (
                    <Who key={n} initial={n[0]} name={n} className="in" i={i} />
                  ))}
                </ul>
              ) : null}
              <p>{swSay}</p>
            </div>
          </div>
        </div>
        <p className="under">{FIRM.under}</p>
        <p className="sr" role="status">
          {said}
        </p>
      </div>
    </Scene>
  )
}
