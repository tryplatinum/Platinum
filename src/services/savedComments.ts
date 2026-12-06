// A counselor's own saved comments: the chips under a comment box. Each
// counselor has their own list (the database lets a member read and write
// only their own rows). A counselor with none yet sees five plain ones, which
// become theirs the first time they save one of their own. The preview puts
// its own list in this file's place.

import { supabase } from '../lib/supabase'

export const STARTING_COMMENTS = ['Be specific: what did you actually do?', 'So what? Why does this matter to you?', 'Show this instead of telling it.', 'Say this in fewer words.', 'What happened next?'] as const
export const SAVED_COMMENT_MAX = 300

/**
 * The few words a saved comment's chip shows: what comes before its colon
 * ("Be specific"), else its opening question ("So what?"), else its first two
 * words ("Show this"). The whole sentence is what a press puts in the box.
 */
export function savedCommentLabel(text: string): string {
  const t = text.trim()
  const colon = t.indexOf(':')
  if (colon > 0 && colon <= 24) return t.slice(0, colon)
  const question = t.indexOf('?')
  if (question > 0 && question <= 24) return t.slice(0, question + 1)
  return t.split(/\s+/).slice(0, 2).join(' ').replace(/[.,;]+$/, '')
}

export interface SavedCommentsBackend {
  list(): Promise<string[]>
  add(firmId: string, userId: string, text: string): Promise<void>
}

const server: SavedCommentsBackend = {
  async list() {
    const { data, error } = await supabase.from('saved_comments').select('text, position, created_at').order('position').order('created_at')
    if (error) return [...STARTING_COMMENTS]
    const mine = (data ?? []).map((r) => r.text)
    return mine.length > 0 ? mine : [...STARTING_COMMENTS]
  },
  async add(firmId, userId, text) {
    const { count } = await supabase.from('saved_comments').select('id', { count: 'exact', head: true })
    // The first one saved: the five the counselor has been seeing become rows too, so the list does not shrink to one.
    const rows = [...(count === 0 ? STARTING_COMMENTS : []), text].map((t, i) => ({ firm_id: firmId, user_id: userId, text: t, position: (count ?? 0) + i }))
    const { error } = await supabase.from('saved_comments').insert(rows)
    if (error) throw new Error('The comment was not saved. Try again.')
  },
}

let backend: SavedCommentsBackend = server
export const savedCommentsBackend = (): SavedCommentsBackend => backend
export function setSavedCommentsBackend(next: SavedCommentsBackend): void {
  backend = next
}
