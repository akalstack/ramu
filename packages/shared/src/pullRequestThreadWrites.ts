import type { PullRequestComment, PullRequestSummary, PullRequestThread, PullRequestWrite } from './types'

const THREAD_WRITES = new Set<PullRequestWrite['kind']>([
  'reply',
  'replies',
  'thread-status',
  'edit-comment',
  'delete-comment',
  'react',
  'line-comment',
])

/**
 * A write that changes only comments and review threads. The service has it once the call returns, so the screen
 * reads the threads again instead of the whole pull request list, which waits on many more of the service's calls.
 */
export function threadWrite(write: PullRequestWrite): boolean {
  return THREAD_WRITES.has(write.kind)
}

/** Written by the account in use, by hand or by Ramu as the person, so it may edit or delete it. */
export function ownComment(comment: Pick<PullRequestComment, 'source'>): boolean {
  return comment.source === 'you' || comment.source === 'ramu'
}

/**
 * The threads as they stand once the write went through, shown at once while they are read again: a resolved or
 * reopened thread, an edited comment's text, a deleted comment gone (and its thread, when it was the only one).
 */
export function withThreadWrite(threads: readonly PullRequestThread[], write: PullRequestWrite): PullRequestThread[] {
  switch (write.kind) {
    case 'thread-status':
      return threads.map((thread) =>
        thread.id === write.threadId ? { ...thread, resolved: write.status !== 'active' } : thread,
      )
    case 'edit-comment':
      return threads.map((thread) =>
        thread.comments.some((comment) => comment.id === write.commentId)
          ? {
              ...thread,
              comments: thread.comments.map((comment) =>
                comment.id === write.commentId ? { ...comment, body: write.body } : comment,
              ),
            }
          : thread,
      )
    case 'delete-comment':
      return threads
        .map((thread) =>
          thread.comments.some((comment) => comment.id === write.commentId)
            ? { ...thread, comments: thread.comments.filter((comment) => comment.id !== write.commentId) }
            : thread,
        )
        .filter((thread) => thread.comments.length > 0)
    default:
      return [...threads]
  }
}

const added = (list: readonly string[], change: { add: string[]; remove: string[] }) => [
  ...list.filter((entry) => !change.remove.includes(entry) && !change.add.includes(entry)),
  ...change.add,
]

/**
 * The pull request as it stands once the write went through, shown at once while the list is read again behind it:
 * its state, draft, title, base, labels, requested reviewers and the person's own review. Anything the service works
 * out itself (checks, mergeability, what it waits on) stays as it was until that read.
 */
export function withPullRequestWrite(pr: PullRequestSummary, write: PullRequestWrite): PullRequestSummary {
  switch (write.kind) {
    case 'action':
      switch (write.action.kind) {
        case 'ready':
          return { ...pr, draft: false }
        case 'draft':
          return { ...pr, draft: true }
        case 'close':
          return { ...pr, state: 'closed' }
        case 'reopen':
          return { ...pr, state: 'open' }
        // A merge cannot be taken back, so it shows only once the service says it happened.
        default:
          return pr
      }
    case 'update': {
      const { title, base, labels } = write.update
      return {
        ...pr,
        ...(title !== undefined ? { title } : {}),
        ...(base !== undefined ? { baseBranch: base } : {}),
        ...(labels ? { labels: added(pr.labels ?? [], labels) } : {}),
      }
    }
    case 'reviewers':
      return { ...pr, requestedReviewers: added(pr.requestedReviewers, write) }
    case 'review':
      return { ...pr, viewerReview: { verdict: write.verdict, current: true, reviewedAt: Date.now() } }
    case 'withdraw-review': {
      const { viewerReview: _withdrawn, ...rest } = pr
      return rest
    }
    default:
      return pr
  }
}
