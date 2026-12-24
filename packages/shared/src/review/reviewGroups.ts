import type { ChangeReview } from '../types'
import { lineChanges } from '@ramu/shared/chat/fileTools'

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

/** The newest review of a thread that changed files, which Review changes opens. `reviews` are newest first. */
export const latestReview = (reviews: readonly ChangeReview[], taskId: string) =>
  reviews.find((review) => review.taskId === taskId && review.files.length > 0)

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

/**
 * The turn each review belongs to, by turn key: the last one with an event of its run, since steering can create several
 * transcript turns within one captured run. A review whose events are gone (the conversation was cleared) or not read
 * yet belongs to none.
 */
export function reviewsByTurn(
  reviews: ChangeReview[],
  sessionId: string,
  turns: { key: number; sequences: number[] }[],
): Map<number, ChangeReview[]> {
  const assigned = new Map<number, ChangeReview[]>()
  const ready = reviews.filter((r) => r.sessionId === sessionId && r.files.length > 0 && r.state === 'ready')
  if (!ready.length) return assigned
  // Each turn's reach, so a long thread's events are read once rather than once per review.
  const reach = turns.map(({ key, sequences }) => ({
    key,
    sequences,
    first: sequences.reduce((a, b) => Math.min(a, b), Infinity),
    last: sequences.reduce((a, b) => Math.max(a, b), 0),
  }))
  for (const review of distinctReviews(ready)) {
    const start = review.startSeq ?? 0
    const end = review.endSeq ?? 0
    const target = reach.findLast(
      (turn) => turn.last > start && turn.first <= end && turn.sequences.some((seq) => seq > start && seq <= end),
    )
    if (target) assigned.set(target.key, [...(assigned.get(target.key) ?? []), review])
  }
  return assigned
}

/** A file a turn changed, once however many of the turn's reviews touched it, opening in the newest one that did. */
export interface TurnChangeFile {
  key: string
  path: string
  repoId: string
  repoName: string
  binary: boolean
  /** Line totals summed over the reviews that changed the file. */
  added: number
  removed: number
  reviewId: string
  fileId: string
  /** Every review's copy of this file, so counts such as open discussions can add up across them. */
  copies: { reviewId: string; fileId: string }[]
}

/**
 * The reviews one turn recorded as one set of changes, so a turn shown as one card never stacks a card per review: each
 * file once, in the order first changed, with summed line totals. `latest` is what View opens; `undoNext` is the newest
 * review not yet wholly undone, so Undo walks back from the newest edits.
 */
export function turnChanges(reviews: readonly ChangeReview[]) {
  const ordered = [...reviews].sort((a, b) => (a.endSeq ?? 0) - (b.endSeq ?? 0) || a.createdAt - b.createdAt)
  const files = new Map<string, TurnChangeFile>()
  for (const review of ordered)
    for (const file of review.files) {
      const key = `${file.repoId}\0${file.path}`
      const counted =
        file.addedLines !== undefined && file.removedLines !== undefined
          ? { added: file.addedLines, removed: file.removedLines }
          : file.binary
            ? { added: 0, removed: 0 }
            : lineChanges(file.oldContent, file.newContent)
      const copy = { reviewId: review.id, fileId: file.id }
      const known = files.get(key)
      files.set(
        key,
        known
          ? {
              ...known,
              binary: known.binary || file.binary,
              added: known.added + counted.added,
              removed: known.removed + counted.removed,
              ...copy,
              copies: [...known.copies, copy],
            }
          : {
              key,
              path: file.path,
              repoId: file.repoId,
              repoName: file.repoName,
              binary: file.binary,
              ...counted,
              ...copy,
              copies: [copy],
            },
      )
    }
  const undone = (review: ChangeReview) => review.files.every((file) => review.undoFileIds?.includes(file.id))
  return {
    files: [...files.values()],
    latest: ordered.at(-1),
    undoNext: ordered.findLast((review) => !undone(review)),
    undone: ordered.every(undone),
  }
}
