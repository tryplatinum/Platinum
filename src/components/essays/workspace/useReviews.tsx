// A sent review in the Chat tab, for both sides: which chat rows are a
// review's card, and the review opened in the tab's place. The data comes
// from the caller (the counselor's route or the student's link); this file
// words it and keeps what is open. A review's card row in the chat carries
// the review's own id.

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { reviewHandled, type Review, type ReviewItem } from '../../../../shared/essayWorkspace'
import type { ReviewAct } from './contract'
import { ReviewCard, ReviewList } from './Review'

const HANDLED: readonly string[] = ['accepted', 'rejected', 'resolved']

/** "5 comments, 3 suggested edits". */
export function reviewCounts(items: readonly Pick<ReviewItem, 'kind'>[]): string {
  const c = items.filter((i) => i.kind === 'comment').length
  const e = items.length - c
  return [c ? `${c} ${c === 1 ? 'comment' : 'comments'}` : '', e ? `${e} suggested ${e === 1 ? 'edit' : 'edits'}` : ''].filter(Boolean).join(', ')
}

/** What a counselor may do to an item from Platinum. */
export function counselorActs(item: Pick<ReviewItem, 'kind' | 'state'>): ReviewAct[] {
  if (item.state === 'text_changed') return ['drop']
  if (HANDLED.includes(item.state)) return []
  return item.kind === 'suggestion' ? ['accept', 'reject'] : ['reply', 'resolve']
}

export interface ReviewsInChat {
  /** The card for a chat row that is a review's; undefined for an ordinary message. */
  card: (commentId: string, when?: string) => ReactNode | undefined
  /** The opened review, to show in the thread's place. */
  list: ReactNode | undefined
  /** Read again (the doc was read, or the chat has something new). */
  reload: () => void
  /** A review this person just sent. */
  add: (review: Review) => void
}

export function useReviews({ side, essayId, load, settle, acts, elsewhere, onShow, tick }: {
  side: 'counselor' | 'student'
  essayId: string
  /** Undefined when they cannot be read: the chat then shows the plain message. */
  load: () => Promise<Review[] | undefined>
  /** The item afterwards; undefined when it is gone. Absent: this person settles nothing from here. */
  settle?: (itemId: string, act: ReviewAct, body?: string) => Promise<ReviewItem | undefined>
  acts: (item: ReviewItem) => ReviewAct[]
  elsewhere?: string
  onShow?: (item: ReviewItem) => void
  /** Anything that changes when the chat does. */
  tick?: unknown
}): ReviewsInChat {
  const [reviews, setReviews] = useState<Review[]>([])
  const [open, setOpen] = useState<string>()
  const [busyId, setBusyId] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    void load()
      .then((got) => live && got && setReviews(got))
      .catch(() => undefined)
    return () => {
      live = false
    }
    // `load` is the caller's closure; the essay, the tick and a reload decide when to read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [essayId, tick, again])
  const reload = useCallback(() => setAgain((n) => n + 1), [])
  const add = useCallback((review: Review) => setReviews((list) => [...list.filter((r) => r.id !== review.id), review]), [])

  const shown = reviews.find((r) => r.id === open)
  const title = (r: Review) => `Review from ${r.sentBy}`
  const list = shown ? (
    <ReviewList
      side={side}
      title={title(shown)}
      line={shown.line}
      items={shown.items}
      acts={settle ? acts : () => []}
      elsewhere={elsewhere}
      busyId={busyId}
      problem={problem}
      onBack={() => (setOpen(undefined), setProblem(undefined))}
      onShow={onShow ? (id) => {
        const item = shown.items.find((i) => i.id === id)
        if (item) onShow(item)
      } : undefined}
      onAct={(itemId, act, body) => {
        if (!settle || busyId) return
        setBusyId(itemId)
        setProblem(undefined)
        settle(itemId, act, body)
          .then((item) => setReviews((all) => all.map((r) => (r.id !== shown.id ? r : { ...r, items: item ? r.items.map((i) => (i.id === itemId ? item : i)) : r.items.filter((i) => i.id !== itemId) }))))
          .catch((e: unknown) => setProblem(e instanceof Error && e.message ? e.message : 'That could not be saved. Try again in a moment.'))
          .finally(() => setBusyId(undefined))
      }}
    />
  ) : undefined

  const card = (commentId: string, when?: string): ReactNode | undefined => {
    const r = reviews.find((x) => x.id === commentId)
    if (!r) return undefined
    const sent = r.items.filter((i) => i.state !== 'text_changed')
    const lost = r.items.length - sent.length
    const { done, total } = reviewHandled(r.items)
    // The mock's caption: "Review · sent by you, 8:05 AM · …" for a counselor, "Review · Ms. Alvarez · …" for the student.
    const head = side === 'counselor' ? `Review · sent by ${r.sentBy.toLowerCase() === 'you' ? 'you' : r.sentBy}${when ? `, ${when}` : ''}` : `Review · ${r.sentBy}`
    return <ReviewCard title={head} counts={reviewCounts(sent)} line={r.line} done={done} total={total} quiet={side === 'counselor'} notSent={lost > 0 ? `${lost} ${lost === 1 ? 'was' : 'were'} not sent: the text changed` : undefined} openLabel={side === 'counselor' ? 'Open' : 'Go through them'} onOpen={() => setOpen(r.id)} />
  }
  return { card, list, reload, add }
}
