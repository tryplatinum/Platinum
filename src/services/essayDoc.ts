// The browser side of an essay's Google Doc: talks to /api/documents as the
// signed-in person. The server makes every call to Google, on that person's
// own connection; no token is ever here. The preview puts an invented Google
// in this file's place (preview.essayDocs.ts).

import type { DocsRequest, EssayDocAnswer } from '../../shared/essayWorkspace'
import { DocFailure, type DocBackend } from '../components/essays/docSync'
import { sawSaved } from '../data/versions'
import { FileFailure, callDocuments } from './files'

export interface EssayDocBackend extends DocBackend {
  /** Makes the essay's Google Doc in the signed-in counselor's Drive. */
  make(documentId: string): Promise<EssayDocAnswer>
  /** Shares the doc with one address, or stops. Google sends no email. */
  share(documentId: string, address: string, share: boolean): Promise<{ shared: boolean }>
  /** Today's check: the signed-in counselor's own docs, at most 20, copied when their text changed. */
  check(): Promise<{ checked: number; copied: number }>
}

/** The server's refusal, as the sync understands it. */
function failure(error: unknown): DocFailure {
  if (error instanceof DocFailure) return error
  if (error instanceof FileFailure) {
    if (error.status === 424) return new DocFailure('reconnect', 'Reconnect Google')
    if (error.status === 0) return new DocFailure('offline', error.message)
    if (error.status === 429 || error.status >= 500) return new DocFailure('busy', error.message)
    return new DocFailure('refused', error.message)
  }
  return new DocFailure('busy', 'The essay could not be reached. Trying again.')
}

async function call<T extends { row?: EssayDocAnswer['row'] }>(action: string, body: Record<string, unknown>): Promise<T> {
  try {
    const answer = await callDocuments<T>(action, body)
    // The essay's row moved when a dated copy was kept: the store's next save of it expects the new time.
    if (answer.row && typeof body.documentId === 'string') sawSaved({ documents: { [body.documentId]: answer.row.updatedAt } })
    return answer
  } catch (error) {
    throw failure(error)
  }
}

const server: EssayDocBackend = {
  read: (documentId, version) => call<EssayDocAnswer>('essay_doc_read', { documentId, ...(version ? { version } : {}) }),
  write: (documentId, revision, requests: DocsRequest[]) => call<EssayDocAnswer & { moved: boolean }>('essay_doc_write', { documentId, revision, requests }),
  make: (documentId) => call<EssayDocAnswer>('essay_doc_make', { documentId }),
  share: (documentId, address, share) => call<{ shared: boolean; row?: undefined }>('essay_doc_share', { documentId, address, share }),
  check: () => call<{ checked: number; copied: number; row?: undefined }>('essay_docs_check', {}),
}

let checkedThisLoad = false
/**
 * Today's check, once a page load, never awaited by the page: a doc the
 * student wrote in overnight gets its dated copy without anyone opening it.
 * A failure is silent; the essay's own page says when Google must be reconnected.
 */
export function checkEssayDocsOnce(): void {
  if (checkedThisLoad) return
  checkedThisLoad = true
  void backend.check().catch(() => {})
}

let backend: EssayDocBackend = server
export const essayDocBackend = (): EssayDocBackend => backend
/** The preview has no server: it puts the invented Google here. */
export function setEssayDocBackend(next: EssayDocBackend): void {
  backend = next
}
