// A message to a parent, with a control to read it in the parent's language,
// in English, or side by side. Used for parent reports, parent updates from a
// meeting, and reminders.

import { useState } from 'react'
import { CHANNEL_LABEL, LANGUAGE_LABEL, LANGUAGE_NATIVE } from '../lib/language'
import type { Language, Parent } from '../types'
import { SectionLabel, SegmentedControl, cx, paperEditClass } from './ui'

/** "To Zhang Wei · WeChat · Simplified Chinese" */
export const recipientLine = (parent: Parent) => `To ${parent.name} · ${CHANNEL_LABEL[parent.channel]} · ${LANGUAGE_LABEL[parent.language]}`

type View = 'local' | 'en' | 'both'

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
        <textarea lang={lang} aria-label={label} className={paperEditClass} rows={rows} value={value} onChange={(e) => onChange?.(e.target.value)} />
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
      {/* TODO: re-translate the other side when one side is edited. */}
      {editable && <p className="text-caption text-muted">Change both sides to match.</p>}
    </div>
  )
}
