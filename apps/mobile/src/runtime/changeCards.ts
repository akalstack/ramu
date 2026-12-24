import { reviewsByTurn, turnChanges } from '@ramu/shared/review/reviewGroups'
import type { ChangeReview } from '@ramu/shared/types'
import { insertRows, turnPlaces } from './turnPlaces'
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
 * Places a session's finished reviews at the end of the work they recorded, by the rule the desktop uses
 * (`reviewsByTurn`). Reviews that end at the same place, such as a long turn that went on by itself, share one card. One
 * whose turn is not in the thread, because it was cleared away or is not read yet, has no card. While the thread is
 * still at work its last turn's changes wait until it is done, as on the desktop.
 */
export function withChangeCards(
  rows: TranscriptItem[],
  reviews: readonly ChangeReview[],
  sessionId: string | null | undefined,
  working: boolean,
  /** The thread's items the rows were folded from. */
  items: readonly TranscriptItem[],
): TranscriptItem[] {
  if (!sessionId || !reviews.some((review) => review.sessionId === sessionId && review.files.length > 0)) return rows
  const places = turnPlaces(items, rows)
  const slots = new Map<number | null, ChangeReview[]>()
  for (const [key, turn] of reviewsByTurn([...reviews], sessionId, places.turns))
    for (const review of turn) {
      const at = places.before(key, review.endSeq ?? Infinity)
      if (at === null && working) continue
      slots.set(at, [...(slots.get(at) ?? []), review])
    }
  if (!slots.size) return rows
  return insertRows(rows, new Map([...slots].map(([at, turn]) => [at, [cardFor(turn)]])))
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
