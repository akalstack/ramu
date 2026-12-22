import type { RamuBridge } from '@ramu/shared/api'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import type { ChangeReview, ReviewListChanges } from '@ramu/shared/types'

/**
 * Reads one host's whole review list once, then only what changed. A host that predates `reviews.changes` sends the
 * whole list each time. `reset` is for a new connection, which may reach an updated host.
 */
export function reviewListReader(read: RamuBridge['invoke']) {
  let known = new Map<string, ChangeReview>()
  let revision: string | undefined
  let whole = false
  return {
    reset: () => {
      whole = false
    },
    load: async (): Promise<ChangeReview[]> => {
      if (whole) return read('reviews.list')
      let changes: ReviewListChanges
      try {
        // A missing argument left in place reaches the host as null, which it refuses.
        changes = await (revision ? read('reviews.changes', revision) : read('reviews.changes'))
      } catch (error) {
        if (!isUnknownMethodError(error)) throw error
        whole = true
        known = new Map()
        revision = undefined
        return read('reviews.list')
      }
      const next = changes.full ? new Map<string, ChangeReview>() : new Map(known)
      for (const id of changes.removed) next.delete(id)
      for (const review of changes.reviews) next.set(review.id, review)
      known = next
      revision = changes.revision
      return [...next.values()].sort((a, b) => b.createdAt - a.createdAt)
    },
  }
}
