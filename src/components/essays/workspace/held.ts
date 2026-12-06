// The comments a counselor has made and not sent yet. Platinum holds them:
// nothing is in the Google Doc, and nothing reaches the student, until the
// counselor sends the review. A held suggested edit lives in the editor's
// document itself (a held mark); a held comment is its anchor there and its
// words here.
//
// Until reviews are sent from the server (essay_review_items), the words are
// kept on this device beside the essay's unsent changes.

import { cleanText, essayDoc, type EssayDoc } from '../../../../shared/essayWorkspace'
import { holdsInBlock } from '../../../../shared/essayHeld'

export interface HeldComment {
  id: string
  quote: string
  before: string
  body: string
  at: string
}

export interface HeldStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const browser = (): HeldStorage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

const isHeld = (v: unknown): v is HeldComment => {
  const c = v as HeldComment | null
  return !!c && typeof c.id === 'string' && typeof c.quote === 'string' && typeof c.before === 'string' && typeof c.body === 'string' && typeof c.at === 'string'
}

export class HeldComments {
  private list: HeldComment[] = []
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly key: string,
    private readonly storage: HeldStorage | undefined = browser(),
  ) {
    try {
      const raw: unknown = JSON.parse(this.storage?.getItem(key) ?? '[]')
      if (Array.isArray(raw)) this.list = raw.filter(isHeld).slice(0, 200)
    } catch {
      this.list = []
    }
  }

  get all(): readonly HeldComment[] {
    return this.list
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  add(comment: HeldComment): void {
    this.set([...this.list, comment])
  }

  remove(id: string): void {
    this.set(this.list.filter((c) => c.id !== id))
  }

  private set(next: HeldComment[]): void {
    this.list = next
    try {
      if (next.length === 0) this.storage?.removeItem(this.key)
      else this.storage?.setItem(this.key, JSON.stringify(next))
    } catch {
      // A full or closed store: the comments stay for as long as the page is open.
    }
    for (const l of this.listeners) l()
  }
}

/** "1 comment and 2 suggested edits not sent yet", or nothing when there is neither. */
export function unsentLine(comments: number, edits: number): string | undefined {
  const c = comments > 0 ? `${comments} ${comments === 1 ? 'comment' : 'comments'}` : ''
  const e = edits > 0 ? `${edits} suggested ${edits === 1 ? 'edit' : 'edits'}` : ''
  return c || e ? `${[c, e].filter(Boolean).join(' and ')} not sent yet` : undefined
}

// An essay kept in Platinum saves its clean text as versions. A suggested edit or a comment the
// person holds there is not in that text, so the document that carries it is kept on this device
// (under the same key as the other unsent work, which signing out clears) and put back on the next
// load, for as long as the essay still says what it said.
export function keepHeld(key: string, doc: EssayDoc): void {
  try {
    if (doc.blocks.some(holdsInBlock)) localStorage.setItem(key, JSON.stringify(doc))
    else localStorage.removeItem(key)
  } catch {
    // No storage: what is held lasts as long as the page.
  }
}
export function heldFor(key: string, loaded: EssayDoc): EssayDoc | undefined {
  try {
    const raw = localStorage.getItem(key)
    const kept = raw ? essayDoc.safeParse(JSON.parse(raw)) : undefined
    if (kept?.success && cleanText(kept.data) === cleanText(loaded)) return { ...kept.data, defaults: loaded.defaults }
    if (raw) localStorage.removeItem(key)
  } catch {
    // Nothing kept.
  }
  return undefined
}
