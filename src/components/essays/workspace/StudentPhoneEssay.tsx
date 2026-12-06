// Screen D: the student's essay on a phone (under 768px). "Essays" to go
// back, the essay's name and one caption line, then three tabs, `Next step`,
// `Essay` and `Chat`. What each tab holds is passed in; every tab stays mounted
// and is only hidden when it is not current, so a draft being typed survives
// a tab change. Controls are 44px here.

import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from '../../ui'
import type { StudentPhoneEssayProps } from './contract'

type PhoneTab = StudentPhoneEssayProps['tab']
const ORDER: PhoneTab[] = ['step', 'essay', 'chat']

export function StudentPhoneEssay({ name, caption, tab, onTab, chatNew, onBack, step, essay, chat }: StudentPhoneEssayProps) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  // As in the reference, "1 new" shows only while Chat is not open.
  const label: Record<PhoneTab, string> = { step: 'Next step', essay: 'Essay', chat: chatNew && tab !== 'chat' ? `Chat · ${chatNew} new` : 'Chat' }
  const body: Record<PhoneTab, ReactNode> = { step, essay, chat }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = ORDER.indexOf(tab)
    const next = e.key === 'ArrowRight' ? ORDER[(i + 1) % 3] : e.key === 'ArrowLeft' ? ORDER[(i + 2) % 3] : e.key === 'Home' ? ORDER[0] : e.key === 'End' ? ORDER[2] : undefined
    if (next === undefined) return
    e.preventDefault()
    onTab(next)
    list.current?.querySelector<HTMLElement>(`[data-key="${next}"]`)?.focus()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The reference's 20px top, 12px bottom and 4px gaps. "Essays" is drawn as its 18px caption line; the
          button is 44px tall for a finger, its extra 13px above and below taken back by negative margins. */}
      <header className="flex shrink-0 flex-col gap-1 px-5 pb-3 pt-5">
        <button type="button" className="text-caption -my-3.25 flex h-11 items-center self-start text-muted hover:text-heading" onClick={onBack}>
          Essays
        </button>
        <h1 className="text-section">{name}</h1>
        <p className="text-caption text-muted">{caption}</p>
      </header>
      <div ref={list} role="tablist" aria-label={name} className="flex shrink-0 gap-5 border-b border-line px-5" onKeyDown={onKeyDown}>
        {ORDER.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-tab-${key}`}
            data-key={key}
            aria-selected={tab === key}
            aria-controls={`${id}-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => onTab(key)}
            className={cx('text-label inline-flex h-11 items-center border-b-2', tab === key ? 'border-primary font-semibold text-heading' : 'border-transparent font-normal text-muted')}
          >
            {label[key]}
          </button>
        ))}
      </div>
      {ORDER.map((key) => (
        <div key={key} role="tabpanel" id={`${id}-panel-${key}`} aria-labelledby={`${id}-tab-${key}`} hidden={tab !== key} className="flex min-h-0 flex-1 flex-col">
          {body[key]}
        </div>
      ))}
    </div>
  )
}
