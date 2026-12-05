// Essay text typed and not yet saved as a version, kept on this device, the
// same way as meeting notes (src/lib/unsaved.ts): one copy for each firm,
// person and essay, only in this browser's localStorage, never sent anywhere,
// never logged. It shares that file's prefix, so signing out (clearDrafts)
// clears it too. Cleared when the text is saved, and after 30 days.

import { clearDraft, type DraftStorage } from '../../lib/unsaved'

const PREFIX = 'platinum.unsaved.'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export interface EssayDraft {
  text: string
  /** The version the text was typed over. Undefined: the essay had none. */
  baseVersionId?: string
  savedAt: number
}

/** `scope` is `draftScope(firm, person)` from src/lib/unsaved.ts. */
export const essayDraftKey = (scope: string, documentId: string): string => `${PREFIX}${scope}.essay.${documentId}`

function storage(): DraftStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function readEssayDraft(key: string, now = Date.now(), store = storage()): EssayDraft | undefined {
  if (!store) return undefined
  try {
    const raw = store.getItem(key)
    if (!raw) return undefined
    const value = JSON.parse(raw) as Partial<EssayDraft> | null
    if (!value || typeof value.text !== 'string') return undefined
    const savedAt = typeof value.savedAt === 'number' ? value.savedAt : 0
    if (now - savedAt > MAX_AGE_MS) {
      store.removeItem(key)
      return undefined
    }
    return { text: value.text, baseVersionId: typeof value.baseVersionId === 'string' ? value.baseVersionId : undefined, savedAt }
  } catch {
    return undefined
  }
}

/** False when it could not be kept (storage full or off): the editor still works. */
export function writeEssayDraft(key: string, draft: Omit<EssayDraft, 'savedAt'>, now = Date.now(), store = storage()): boolean {
  if (!store) return false
  try {
    store.setItem(key, JSON.stringify({ ...draft, savedAt: now }))
    return true
  } catch {
    return false
  }
}

export const clearEssayDraft = (key: string, store = storage()): void => clearDraft(key, store)
