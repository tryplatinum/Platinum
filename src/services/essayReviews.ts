// Reviews as the counselor's browser reaches them: what was sent, sending the
// held comments and suggested edits, and settling one item. Everything goes
// through POST /api/documents; the preview replaces the backend with a stand-in.

import type { Review, ReviewItem } from '../../shared/essayWorkspace'
import { callDocuments } from './files'

export type HeldToSend = { kind: 'comment' | 'suggestion'; quote: string; before: string; comment?: string; replacement?: string }
export type SettleAct = 'accept' | 'reject' | 'reply' | 'resolve' | 'reopen' | 'drop'

export interface ReviewsBackend {
  list(essayId: string): Promise<{ reviews: Review[]; loose: ReviewItem[] }>
  send(essayId: string, items: HeldToSend[], line?: string): Promise<Review>
  /** The item as it is afterwards; undefined once dropped. */
  settle(itemId: string, act: SettleAct, body?: string): Promise<ReviewItem | undefined>
}

const server: ReviewsBackend = {
  list: (essayId) => callDocuments('reviews_get', { documentId: essayId }),
  send: (essayId, items, line) => callDocuments('review_send', { documentId: essayId, items, ...(line ? { line } : {}) }),
  settle: (itemId, act, body) => callDocuments('review_settle', { itemId, act, ...(body ? { body } : {}) }),
}

let backend: ReviewsBackend = server
export const reviewsBackend = (): ReviewsBackend => backend
export function setReviewsBackend(next: ReviewsBackend): void {
  backend = next
}
