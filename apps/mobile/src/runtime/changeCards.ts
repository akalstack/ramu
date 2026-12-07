import { distinctReviews, turnChanges } from '@ramu/shared/review/reviewGroups'
import type { ChangeReview } from '@ramu/shared/types'
import type { TranscriptItem } from './types'

type ChangesItem = Extract<TranscriptItem, { kind: 'changes' }>

/**
 * A turn's finished reviews as one card: each file once with its +/- lines (counted from its snapshots when the host
 * sent no totals), opening in the newest review that changed it. `reviews` is never empty.
 */
export function changesItem(reviews: readonly ChangeReview[]): ChangesItem {
  const turn = turnChanges(reviews)
  const files = turn.files.map((file) => ({
    id: file.fileId,
    reviewId: file.reviewId,
    path: file.path,
    additions: file.added,
    deletions: file.removed,
    binary: file.binary,
  }))
  return {
    kind: 'changes',
    id: `changes-${turn.latest!.id}`,
    reviewId: turn.latest!.id,
    files,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    undone: turn.undone,
  }
}

/**
 * Places a session's finished reviews at the end of the turn they recorded, like desktop `reviewsByTurn`: just before
 * the first message sent after a review's last event, or at the end of the transcript. Reviews that end at the same
 * place, such as a long turn that went on by itself, share one card. While the thread is still at work its last turn's
 * changes wait until it is done, as on the desktop.
 */
export function withChangeCards(
  items: TranscriptItem[],
  reviews: readonly ChangeReview[],
  sessionId: string | null | undefined,
  working = false,
): TranscriptItem[] {
  const ready = distinctReviews(
    reviews.filter((review) => review.sessionId === sessionId && review.state === 'ready' && review.files.length > 0),
  )
  if (!ready.length) return items
  const slots = new Map<number, ChangeReview[]>()
  for (const review of ready) {
    const next = items.findIndex(
      (item) => item.kind === 'user' && item.seq !== undefined && item.seq > (review.endSeq ?? Infinity),
    )
    if (next < 0 && working) continue
    const at = next < 0 ? items.length : next
    slots.set(at, [...(slots.get(at) ?? []), review])
  }
  const out = [...items]
  for (const [at, turn] of [...slots].sort((a, b) => b[0] - a[0])) out.splice(at, 0, changesItem(turn))
  return out
}
