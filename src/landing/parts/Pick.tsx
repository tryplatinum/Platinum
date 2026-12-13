import type { ReactNode } from 'react'

/** A row of choices where one is pressed: language, channel, voice, chore. */
export function Pick<T extends string | number>({ label, options, value, onPick, className }: { label: string; options: { id: T; label: ReactNode; lang?: string }[]; value: T | null; onPick: (id: T) => void; className?: string }) {
  return (
    <div className={className ? `pick ${className}` : 'pick'} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" className="btn sm" lang={o.lang} aria-pressed={o.id === value} onClick={() => onPick(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
