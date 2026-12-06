// "Share with student": set_document_shared, as the signed-in member. The
// database refuses a document the member cannot read and any document in a
// folder that is not open to every member. The store's copy of the document
// is changed only after the database said yes; the store never saves it back
// (repo.ts leaves the column out).

import { sawSaved } from '../data/versions'
import { supabase } from '../lib/supabase'
import { useStore } from '../store/store'
import { OWNER_ONLY_REASON } from '../lib/sharing'

export async function setSharedWithStudent(documentId: string, shared: boolean): Promise<void> {
  const { data, error } = await supabase.rpc('set_document_shared', { p_document: documentId, p_shared: shared })
  if (error) {
    if (/owner-only folder/i.test(error.message ?? '')) throw new Error(OWNER_ONLY_REASON)
    throw new Error(error.code === 'PGRST202' || error.code === '42883' ? 'Sharing with students is not on the database yet.' : 'That did not work. Try again.')
  }
  const now = Boolean(data)
  // The row moved: the page's next save of it expects the new time.
  const row = await supabase.from('documents').select('updated_at').eq('id', documentId).maybeSingle()
  if (row.data?.updated_at) sawSaved({ documents: { [documentId]: row.data.updated_at } })
  useStore.setState((s) => ({ data: { ...s.data, documents: s.data.documents.map((d) => (d.id === documentId ? { ...d, sharedWithStudent: now || undefined } : d)) } }))
}
