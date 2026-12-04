// A message to a parent, with a control to read it in the parent's language,
// in English, or side by side. Used for parent reports, parent updates from a
// meeting, and reminders.

import { useRef, useState } from 'react'
import { CHANNEL_LABEL, LANGUAGE_LABEL, LANGUAGE_NATIVE, staleSide } from '../lib/language'
import type { Language, Parent } from '../types'
import { SectionLabel, TypedTextarea, SegmentedControl, cx, paperEditClass } from './ui'

/** "To Zhang Wei · WeChat · Simplified Chinese" */
export const recipientLine = (parent: Parent) => `To ${parent.name} · ${CHANNEL_LABEL[parent.channel]} · ${LANGUAGE_LABEL[parent.language]}`

type View = 'local' | 'en' | 'both'

/**
 * Under a message that is being edited in two languages. Nothing translates
 * here, so when only one side has been changed since the editor opened it
 * says which side was left behind. The parent's own language is what is sent:
 * English changed alone is the case that matters, and it is said as a warning.
 */
export function SidesNote({ language, local, en, recipient = 'The parent' }: { language: Language; local: string; en: string; /** Who receives the message, to start a sentence. */ recipient?: string }) {
  // The two sides as they were when the editor opened.
  const start = useRef({ local, en }).current
  const stale = staleSide(start, { local, en })
  const name = LANGUAGE_LABEL[language]
  if (stale === 'local')
    return (
      <p role="status" data-stale="local" className="text-caption text-warn">
        You changed the English only. {recipient} receives the {name}, which still says what it said before. Change it to match.
      </p>
    )
  if (stale === 'en')
    return (
      <p role="status" data-stale="en" className="text-caption text-warn">
        You changed the {name} only. The English no longer matches it. Change it to match, so your records say what was sent.
      </p>
    )
  return (
    <p role="status" className="text-caption text-muted">
      {recipient} receives the {name}. The English is for your records. Change both sides to match.
    </p>
  )
}

export function Bilingual({
  language,
  en,
  local,
  editable = false,
  onChangeEn,
  onChangeLocal,
  recipient = 'the parent',
  start = 'both',
}: {
  language: Language
  en: string
  local?: string
  editable?: boolean
  onChangeEn?: (value: string) => void
  onChangeLocal?: (value: string) => void
  /** First name or short label, for "What Zhang Wei will receive". */
  recipient?: string
  /** The side shown first. "Both" stays a choice whatever this is. */
  start?: 'local' | 'en' | 'both'
}) {
  const hasLocal = language !== 'en' && local !== undefined
  const [view, setView] = useState<View>(start)
  const rows = Math.max(5, Math.ceil(en.length / 70) + en.split('\n').length)

  const pane = (label: string, value: string, onChange: ((v: string) => void) | undefined, lang: string, received: boolean) => (
    <div className="min-w-0">
      <SectionLabel className="mb-1.5">{label}</SectionLabel>
      {editable ? (
        <TypedTextarea lang={lang} aria-label={label} className={paperEditClass} rows={rows} value={value} onChange={(e) => onChange?.(e.target.value)} />
      ) : (
        <p lang={lang} data-received={received} className="text-letter whitespace-pre-wrap text-ink">
          {value}
        </p>
      )}
    </div>
  )

  if (!hasLocal) return <div className="paper max-w-[680px]">{pane(`To ${recipient}`, en, onChangeEn, 'en', true)}</div>

  return (
    <div className="flex flex-col gap-3">
      <div>
        <SegmentedControl
          label="Language"
        value={view}
        onChange={setView}
        options={[
          { value: 'both', label: 'Both' },
          { value: 'local', label: LANGUAGE_NATIVE[language] },
          { value: 'en', label: 'English' },
        ]}
        />
      </div>
      {/* Both languages on one Paper, a hairline between them. */}
      <div data-paper className={cx('paper grid gap-6', view === 'both' && 'lg:grid-cols-2')}>
        {view !== 'en' && pane(LANGUAGE_NATIVE[language], local!, onChangeLocal, language, true)}
        {view !== 'local' && <div className={cx('min-w-0', view === 'both' && 'border-t border-paper-edge pt-6 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0')}>{pane('English', en, onChangeEn, 'en', false)}</div>}
      </div>
      {editable && <SidesNote language={language} local={local!} en={en} recipient={recipient === 'the parent' ? 'The parent' : recipient} />}
    </div>
  )
}
