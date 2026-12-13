import { useCallback, useEffect, useState } from 'react'
import { UNDO_SECONDS } from '../story'

export interface Hold {
  state: 'draft' | 'holding' | 'sent'
  /** Whole seconds left. */
  left: number
  approve: () => void
  undo: () => void
}

/** Send, ten seconds with Undo, then sent. Pressing again after sent starts over. */
export function useHold(): Hold {
  const [state, setState] = useState<Hold['state']>('draft')
  const [left, setLeft] = useState(UNDO_SECONDS)
  useEffect(() => {
    if (state !== 'holding') return
    const ends = Date.now() + UNDO_SECONDS * 1000
    const timer = setInterval(() => {
      const seconds = Math.ceil((ends - Date.now()) / 1000)
      if (seconds <= 0) setState('sent')
      else setLeft(seconds)
    }, 100)
    return () => clearInterval(timer)
  }, [state])
  const approve = useCallback(() => {
    setLeft(UNDO_SECONDS)
    setState('holding')
  }, [])
  const undo = useCallback(() => setState('draft'), [])
  return { state, left, approve, undo }
}
