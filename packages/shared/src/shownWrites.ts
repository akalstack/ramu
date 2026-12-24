// Small actions on a pull request show at once, laid over what was last read. A read that ends meanwhile then never
// hides them, and one the service refuses disappears without touching the others.
import { withPullRequestWrite, withThreadWrite } from './pullRequestThreadWrites'
import type {
  PullRequestConversationComment,
  PullRequestSummary,
  PullRequestThread,
  PullRequestWrite,
  RepositoryPullRequests,
} from './types'

export interface ShownWrite {
  id: number
  /** The host and pull request it was made on (`writePlace`). */
  place: string
  write: PullRequestWrite
  at: number
}

export const writePlace = (host: string, url: string) => `${host}\n${url}`

/** The writes this window or phone shows before a read has them. */
export function shownWriteStore() {
  let shown: readonly ShownWrite[] = []
  let last = 0
  const listeners = new Set<() => void>()
  const set = (next: readonly ShownWrite[]) => {
    shown = next
    for (const listener of listeners) listener()
  }
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    all: () => shown,
    /** Shows a write; gives back how to take it away, once it was refused or a read has it. */
    show(place: string, write: PullRequestWrite): () => void {
      const entry: ShownWrite = { id: ++last, place, write, at: Date.now() }
      set([...shown, entry])
      return () => set(shown.filter((other) => other !== entry))
    },
  }
}

const SENDING = 'sending:'
/** Whether this comment is only on this device so far, on its way to the service. */
export const isSendingComment = (comment: { id: string }) => comment.id.startsWith(SENDING)

/** How far apart this device's clock and the service's may be when telling a sent comment in what was read. */
const CLOCK_SLACK = 2 * 60_000

const comment = (body: string, { id, at }: ShownWrite, author: string | null): PullRequestConversationComment => ({
  id: `${SENDING}${id}`,
  author,
  bot: false,
  trusted: true,
  body,
  createdAt: at,
  source: 'you',
  own: false,
})
/** Whether a read already has the comment a write sent, so it never shows twice. */
const arrived = (comments: readonly { body: string; createdAt: number }[], body: string, at: number) =>
  comments.some((entry) => entry.body.trim() === body.trim() && entry.createdAt >= at - CLOCK_SLACK)

/** The review threads with the writes at `place` on them. */
export function threadsWithWrites(
  threads: readonly PullRequestThread[],
  shown: readonly ShownWrite[],
  place: string,
  author: string | null,
): PullRequestThread[] {
  return shown.reduce<PullRequestThread[]>(
    (now, entry) => {
      if (entry.place !== place) return now
      const { write } = entry
      const replies = write.kind === 'reply' ? [write] : write.kind === 'replies' ? write.replies : null
      if (replies)
        return now.map((thread) => {
          const reply = replies.find((each) => each.threadId === thread.id)
          return reply && !arrived(thread.comments, reply.body, entry.at)
            ? { ...thread, comments: [...thread.comments, comment(reply.body, entry, author)] }
            : thread
        })
      if (write.kind !== 'line-comment') return withThreadWrite(now, write)
      const { path, line, body } = write.comment
      return now.some((thread) => thread.path === path && arrived(thread.comments, body, entry.at))
        ? now
        : [
            ...now,
            {
              id: `${SENDING}${entry.id}`,
              path,
              line,
              outdated: false,
              resolved: false,
              resolvable: false,
              comments: [comment(body, entry, author)],
            },
          ]
    },
    [...threads],
  )
}

/** The comments on the pull request itself with the writes at `place` on them. */
export function conversationWithWrites(
  comments: readonly PullRequestConversationComment[],
  shown: readonly ShownWrite[],
  place: string,
  author: string | null,
): PullRequestConversationComment[] {
  return shown.reduce<PullRequestConversationComment[]>(
    (now, entry) => {
      const { write } = entry
      if (entry.place !== place) return now
      if (write.kind === 'comment' || (write.kind === 'reply' && now.some((each) => each.threadId === write.threadId)))
        return arrived(now, write.body, entry.at) ? now : [...now, comment(write.body, entry, author)]
      if (write.kind === 'edit-comment')
        return now.map((each) => (each.id === write.commentId ? { ...each, body: write.body } : each))
      if (write.kind === 'delete-comment') return now.filter((each) => each.id !== write.commentId)
      return now
    },
    [...comments],
  )
}

/** A pull request with the writes at `place` on it. */
export const pullRequestWithWrites = (
  pr: PullRequestSummary,
  shown: readonly ShownWrite[],
  place: string,
): PullRequestSummary =>
  shown.reduce((now, entry) => (entry.place === place ? withPullRequestWrite(now, entry.write) : now), pr)

/** One host's lists with the writes made there on them; the same lists when there are none. */
export function listsWithWrites(
  lists: RepositoryPullRequests[],
  shown: readonly ShownWrite[],
  host: string,
): RepositoryPullRequests[] {
  const places = new Set(shown.map((entry) => entry.place))
  const written = (pr: PullRequestSummary) => places.has(writePlace(host, pr.url))
  if (!places.size) return lists
  return lists.map((list) =>
    list.pullRequests.some(written)
      ? {
          ...list,
          pullRequests: list.pullRequests.map((pr) =>
            written(pr) ? pullRequestWithWrites(pr, shown, writePlace(host, pr.url)) : pr,
          ),
        }
      : list,
  )
}

const without = (list: readonly string[], change: { add: string[]; remove: string[] }) =>
  change.add.every((entry) => list.includes(entry)) && !change.remove.some((entry) => list.includes(entry))

/**
 * Whether a list read from the service has a write. Its search can answer with the state from before for some seconds
 * after it took the change; `pr` is undefined when the open pull requests no longer list it.
 */
export function readHasWrite(pr: PullRequestSummary | undefined, write: PullRequestWrite): boolean {
  if (!pr) return !(write.kind === 'action' && write.action.kind === 'reopen')
  switch (write.kind) {
    case 'action':
      switch (write.action.kind) {
        case 'ready':
          return !pr.draft
        case 'draft':
          return pr.draft
        case 'close':
          return pr.state !== 'open'
        case 'reopen':
          return pr.state === 'open'
        default:
          return true
      }
    case 'update': {
      const { title, base, labels } = write.update
      return (
        (title === undefined || pr.title === title) &&
        (base === undefined || pr.baseBranch === base) &&
        (!labels || without(pr.labels ?? [], labels))
      )
    }
    case 'review':
      return pr.viewerReview?.verdict === write.verdict
    default:
      return true
  }
}

/** Waits between looks for a write the service took but does not list yet. */
const LOOKS = [0, 3_000, 10_000]

/** Reads until the list has a write that is shown over it, a few times at most; then what was read stands. */
export async function untilListed(
  read: (again: boolean) => Promise<boolean>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<void> {
  for (const ms of LOOKS) {
    if (ms) await wait(ms)
    if (await read(ms > 0).catch(() => false)) return
  }
}
