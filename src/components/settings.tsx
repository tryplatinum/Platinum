// The pieces a Settings section is made of. A setting is a row: its name, at
// most one caption line, and its control at the right. A toggle takes effect at
// once.

import type { ReactNode } from 'react'
import { cx } from './ui'

/** One setting. `state` sits after the label: a dot and a word. */
export function SettingRow({ label, state, caption, tone, children, className, compact }: { label: ReactNode; state?: ReactNode; caption?: ReactNode; /** The caption says something is wrong. */ tone?: 'warn' | 'bad'; children?: ReactNode; className?: string; /** A short label and small controls: they stay on one line on a phone. */ compact?: boolean }) {
  return (
    <div data-setting className={cx('flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-3', className)}>
      <div className={cx('min-w-0 flex-1', compact ? 'basis-24' : 'basis-56')}>
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-row min-w-0 break-words">{label}</span>
          {state}
        </div>
        {/* A div, not a p: a caption may hold a disclosure. */}
        {caption && <div className={cx('text-caption', tone === 'warn' ? 'text-warn' : tone === 'bad' ? 'text-bad' : 'text-muted')}>{caption}</div>}
      </div>
      {children && <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/** On or off, at once. A switch, named by `label`. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="control flex w-11 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-45"
    >
      <span aria-hidden className={cx('relative block h-5 w-9 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-line-strong')}>
        <span className={cx('absolute left-0.5 top-0.5 block h-4 w-4 rounded-full bg-surface transition-transform', checked && 'translate-x-4')} />
      </span>
    </button>
  )
}
