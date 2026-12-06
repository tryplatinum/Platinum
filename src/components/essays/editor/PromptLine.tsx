// The prompt, always in view: one muted line above the first paragraph with
// the question being answered, cut to one line. A press opens it to the whole
// prompt and a second press cuts it again.

import { useState } from 'react'
import { cx } from '../../ui'

export function PromptLine({ prompt, className }: { prompt: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const text = prompt.trim()
  if (!text) return null
  return (
    <button
      type="button"
      data-prompt-line
      aria-expanded={open}
      onClick={() => setOpen((was) => !was)}
      className={cx('text-caption mb-5 block w-full border-b border-line pb-3 text-left text-muted hover:text-ink', open ? 'whitespace-normal' : 'truncate', className)}
    >
      <span className="font-medium text-heading">Prompt</span> · {text}
    </button>
  )
}
