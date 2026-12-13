// Small pieces every scene shares. No DOM is touched at import time.

import type { CSSProperties } from 'react'

export const clamp = (value: number) => Math.min(1, Math.max(0, value))

const matches = (query: string) => typeof window !== 'undefined' && window.matchMedia(query).matches

/** Reduced motion: no pinning, scramble, sparks, drift, dodge or tilt. Read when needed, so a change in settings applies on the next action. */
export const still = () => matches('(prefers-reduced-motion: reduce)')

/** A mouse or trackpad: the tilt and the following spark are for these only. */
export const finePointer = () => matches('(hover: hover) and (pointer: fine)')

/** Custom properties as a style object. */
export const vars = (values: Record<string, string | number>) => values as CSSProperties

/** A repeatable stand-in for Math.random, so what is drawn does not change between renders. */
export function seeded(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}
