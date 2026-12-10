import type { PullRequestComment, PullRequestThread, PullRequestWrite } from './types'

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
