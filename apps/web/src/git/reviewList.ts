import type { RamuBridge } from '@ramu/shared/api'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import type { ChangeReview, ReviewListChanges } from '@ramu/shared/types'

/** How a thread's reviews are read, newest way first; an older host knows only the later ones, which send every thread's. */
const WAYS = ['reviews.threadChanges', 'reviews.changes', 'reviews.list'] as const

/**
 * Reads one thread's reviews once, then only what changed. `reset` is for a new connection, which may reach an updated
 * host.
 */
export function reviewListReader(read: RamuBridge['invoke'], taskId: string) {
  let known = new Map<string, ChangeReview>()
  let revision: string | undefined
  let way = 0
  const own = (reviews: readonly ChangeReview[]) => reviews.filter((review) => review.taskId === taskId)
  // A missing argument left in place reaches the host as null, which it refuses.
  const changes = (): Promise<ReviewListChanges> =>
    WAYS[way] === 'reviews.threadChanges'
      ? revision
        ? read('reviews.threadChanges', taskId, revision)
        : read('reviews.threadChanges', taskId)
      : revision
        ? read('reviews.changes', revision)
        : read('reviews.changes')
  const load = async (): Promise<ChangeReview[]> => {
    if (WAYS[way] === 'reviews.list') return own(await read('reviews.list'))
    let changed: ReviewListChanges
    try {
      changed = await changes()
    } catch (error) {
      if (!isUnknownMethodError(error)) throw error
      way += 1
      known = new Map()
      revision = undefined
      return load()
    }
    const next = changed.full ? new Map<string, ChangeReview>() : new Map(known)
    for (const id of changed.removed) next.delete(id)
    for (const review of own(changed.reviews)) next.set(review.id, review)
    known = next
    revision = changed.revision
    return [...next.values()].sort((a, b) => b.createdAt - a.createdAt)
  }
  return {
    reset: () => {
      if (way) revision = undefined
      way = 0
    },
    load,
  }
}

/** One thread's reviews, read once. */
export const threadReviews = (read: RamuBridge['invoke'], taskId: string) => reviewListReader(read, taskId).load()
