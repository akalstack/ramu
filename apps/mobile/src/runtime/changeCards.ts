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
  // The messages with a sequence number, each with the highest number up to it: the first message numbered after a
  // review is the first whose running highest is, which a binary search finds, so a long thread with many reviews is
  // not read once per review.
  const places: number[] = []
  const highest: number[] = []
  items.forEach((item, index) => {
    if (item.kind !== 'user' || item.seq === undefined) return
    places.push(index)
    highest.push(Math.max(item.seq, highest.at(-1) ?? -Infinity))
  })
  const slots = new Map<number, ChangeReview[]>()
  for (const review of ready) {
    const end = review.endSeq ?? Infinity
    let low = 0
    let high = highest.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (highest[middle]! > end) high = middle
      else low = middle + 1
    }
    const next = low < places.length ? places[low]! : -1
    if (next < 0 && working) continue
    const at = next < 0 ? items.length : next
    slots.set(at, [...(slots.get(at) ?? []), review])
  }
  const out: TranscriptItem[] = []
  items.forEach((item, index) => {
    const turn = slots.get(index)
    if (turn) out.push(cardFor(turn))
    out.push(item)
  })
  const last = slots.get(items.length)
  if (last) out.push(cardFor(last))
  return out
}

/**
 * One card object for the same reviews each time the rows are folded, so the turns before the one at work keep the
 * objects they had and the screen compares only the rows after them.
 */
const cards = new WeakMap<ChangeReview, { turn: readonly ChangeReview[]; card: ChangesItem }>()
function cardFor(turn: readonly ChangeReview[]): ChangesItem {
  const known = cards.get(turn[0]!)
  if (known && known.turn.length === turn.length && known.turn.every((review, at) => review === turn[at]))
    return known.card
  const card = changesItem(turn)
  cards.set(turn[0]!, { turn, card })
  return card
}
