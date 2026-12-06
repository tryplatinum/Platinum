// The students' in-app conversations ("Platinum" in Messages), as the signed-in
// member reads them under row level security. A counselor's reply is a row in
// student_messages and nothing else: it is read by the student inside
// Platinum and never leaves through a transport, so it needs no outbox and no
// approval. The assistant never writes here.
//
// Held outside the store: the store saves AppData whole, and these rows are
// written one at a time by the database's own rules.

import { useSyncExternalStore } from 'react'
import { postReply, type ReplyDb } from '../lib/inAppReply'
import { supabase } from '../lib/supabase'
import { provideInAppReply, useStore } from '../store/store'
import type { InAppMessage } from '../lib/conversations'

/** The most rows read at once, newest first. */
const ROWS = 2000
const EVERY_MS = 60_000
const COLUMNS = 'id, student_id, author_kind, body, created_at, read_by_student_at, read_by_firm_at'
/** As the database allows (student_messages.body). */
export const IN_APP_BODY_MAX = 4000

let messages: readonly InAppMessage[] = []
const listeners = new Set<() => void>()
const set = (next: readonly InAppMessage[]) => {
  messages = next
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const inAppNow = () => messages
export const useInAppMessages = () => useSyncExternalStore(subscribe, inAppNow, inAppNow)

/** Student messages nobody in the firm has read. */
export const unreadInApp = (list: readonly InAppMessage[]) => list.filter((m) => m.authorKind === 'student' && !m.readByFirmAt).length
export const useUnreadInApp = () => unreadInApp(useInAppMessages())

type Row = { id: string; student_id: string; author_kind: string; body: string; created_at: string; read_by_student_at: string | null; read_by_firm_at: string | null }
const fromRow = (r: Row): InAppMessage => ({
  id: r.id,
  studentId: r.student_id,
  authorKind: r.author_kind === 'counselor' ? 'counselor' : 'student',
  body: r.body,
  createdAt: r.created_at,
  readByStudentAt: r.read_by_student_at ?? undefined,
  readByFirmAt: r.read_by_firm_at ?? undefined,
})

const firmOf = () => {
  const { account } = useStore.getState()
  return account.status === 'ready' ? account.firmId : undefined
}

let loading: Promise<void> | undefined
/** Reads the firm's in-app messages again. Quiet: a read that fails keeps what was there. */
export function loadInApp(): Promise<void> {
  loading ??= (async () => {
    try {
      const firmId = firmOf()
      if (!firmId) return
      const { data, error } = await supabase.from('student_messages').select(COLUMNS).eq('firm_id', firmId).order('created_at', { ascending: false }).limit(ROWS)
      if (error || !Array.isArray(data)) return
      set((data as Row[]).map(fromRow).reverse())
    } catch {
      // Offline, or the table is not on the database yet.
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/** Reads now, then every minute while this tab is the one being looked at. Returns how to stop. */
export function watchInApp(): () => void {
  void loadInApp()
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') void loadInApp()
  }, EVERY_MS)
  return () => clearInterval(timer)
}

/**
 * A counselor's reply, posted inside Platinum at once. Throws words for a
 * person. From an approved card, `proposalId` names it: a second post for the
 * same card is refused by the database and taken as already sent.
 */
export async function replyInApp(studentId: string, body: string, proposalId?: string): Promise<void> {
  const text = body.trim()
  if (!text) throw new Error('Write something first.')
  if (text.length > IN_APP_BODY_MAX) throw new Error(`Keep it under ${IN_APP_BODY_MAX.toLocaleString()} characters.`)
  const { account } = useStore.getState()
  if (account.status !== 'ready') throw new Error('Sign in again, then try.')
  const row = { firm_id: account.firmId, student_id: studentId, author_kind: 'counselor' as const, author_user: account.userId, body: text, ...(proposalId ? { proposal_id: proposalId } : {}) }
  const posted = await postReply<Row>(supabase as unknown as ReplyDb, row, COLUMNS)
  if (posted.kind === 'already_sent') {
    // Posted on an earlier press: read the conversation again so it shows.
    void loadInApp()
    return
  }
  set([...messages, fromRow(posted.row)])
}

/** Opening the thread is reading it: the student's messages stop counting as new. Quiet. */
export async function markInAppRead(studentId: string): Promise<void> {
  if (!messages.some((m) => m.studentId === studentId && m.authorKind === 'student' && !m.readByFirmAt)) return
  const at = new Date().toISOString()
  set(messages.map((m) => (m.studentId === studentId && m.authorKind === 'student' && !m.readByFirmAt ? { ...m, readByFirmAt: at } : m)))
  try {
    await supabase.rpc('mark_student_messages_read', { p_student: studentId })
  } catch {
    // The next read puts back what the database holds.
  }
}

// The store posts an approved "Reply in Platinum" through this (see provideInAppReply).
provideInAppReply(replyInApp)
