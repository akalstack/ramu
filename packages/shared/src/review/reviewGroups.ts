import type { ChangeReview } from '../types'

const worked = (review: ChangeReview) => review.comments.length > 0 || !!review.undoFileIds?.length

/**
 * Reviews without the copies older versions recorded when two messages started one turn: same thread, same end and the
 * same changes to the same files. The copy a person commented on or undid is the one kept.
 */
export function distinctReviews(reviews: readonly ChangeReview[]): ChangeReview[] {
  const kept = new Map<string, ChangeReview>()
  for (const review of reviews) {
    const run =
      review.state === 'ready' && review.endSeq !== undefined && review.files.length
        ? JSON.stringify([
            review.sessionId,
            review.endSeq,
            review.files
              .map((file) => [file.repoId, file.path, file.status, file.oldHash ?? '', file.newHash ?? ''].join('\0'))
              .sort(),
          ])
        : review.id
    const copy = kept.get(run)
    if (!copy || (worked(review) && !worked(copy))) kept.set(run, review)
  }
  return [...kept.values()]
}

/** One navigation entry per chat, with immutable changed-run revisions inside. */
export function reviewGroups(reviews: ChangeReview[]): { taskId: string; revisions: ChangeReview[] }[] {
  const groups = new Map<string, ChangeReview[]>()
  for (const review of distinctReviews(reviews).sort((a, b) => b.createdAt - a.createdAt)) {
    if (!review.files.length) continue
    const revisions = groups.get(review.taskId) ?? []
    revisions.push(review)
    groups.set(review.taskId, revisions)
  }
  return [...groups].map(([taskId, revisions]) => ({ taskId, revisions }))
}

/** Steering can create several transcript turns within one captured run. */
export function reviewsByTurn(
  reviews: ChangeReview[],
  sessionId: string,
  turns: { key: number; sequences: number[] }[],
): Map<number, ChangeReview[]> {
  const assigned = new Map<number, ChangeReview[]>()
  const ready = reviews.filter((r) => r.sessionId === sessionId && r.files.length > 0 && r.state === 'ready')
  for (const review of distinctReviews(ready)) {
    const target = turns.findLast((turn) =>
      turn.sequences.some((seq) => seq > (review.startSeq ?? 0) && seq <= (review.endSeq ?? 0)),
    )
    if (target) assigned.set(target.key, [...(assigned.get(target.key) ?? []), review])
  }
  return assigned
}
