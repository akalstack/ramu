// Whether a pull request's review comments still need its author, in one rule for every surface on both apps and for
// the watch: an open conversation needs the author until the author has the last word in it, then it waits on the
// reviewer. What the author wrote does not matter, so the answer never depends on reading the words.
import type { PullRequestAnswers, PullRequestSummary, PullRequestThread } from './types'

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase()

/**
 * Whether an open conversation waits for the pull request's author: its newest comment is someone else's. A bot's
 * comment on no file is a report, not a question; its comments on a line count as anyone's do.
 */
export function threadNeedsAuthor(thread: PullRequestThread, author: string | null): boolean {
  const last = thread.comments.at(-1)
  if (thread.resolved || !last || same(last.author, author)) return false
  if (last.bot && !thread.path) return false
  return !(thread.answeredAt !== undefined && thread.answeredAt >= last.createdAt)
}

/** The conversations to hand to an agent: those that need the author, or every open one when asked for another round. */
export function threadsToAddress(threads: readonly PullRequestThread[], author: string | null): PullRequestThread[] {
  const open = threads.filter((thread) => !thread.resolved)
  const waiting = open.filter((thread) => threadNeedsAuthor(thread, author))
  return waiting.length ? waiting : open
}

/** Where the open conversations stand between the author and the reviewers. */
export function reviewAnswers(threads: readonly PullRequestThread[], author: string | null): PullRequestAnswers {
  const on = new Map<string, string>()
  let waiting = 0
  let repliedAt = 0
  for (const thread of threads) {
    const others = thread.comments.filter((comment) => !same(comment.author, author))
    // A note the author leaves on their own code answers nobody.
    if (others.length || !thread.path)
      for (const comment of thread.comments)
        if (same(comment.author, author)) repliedAt = Math.max(repliedAt, comment.createdAt)
    const last = thread.comments.at(-1)
    const answeredApart = !!last && thread.answeredAt !== undefined && thread.answeredAt > last.createdAt
    if (answeredApart) repliedAt = Math.max(repliedAt, thread.answeredAt!)
    if (thread.resolved) continue
    if (threadNeedsAuthor(thread, author)) waiting++
    else if (answeredApart || same(last?.author, author)) {
      // Nobody waits on a bot to come back.
      const person = others.findLast((comment) => !comment.bot && comment.author)?.author
      if (person) on.set(person.toLowerCase(), person)
    }
  }
  return { waiting, on: [...on.values()], ...(repliedAt ? { repliedAt } : {}) }
}

/** The list row with what its conversations, read after it, say. */
export function withThreadAnswers<T extends Pick<PullRequestSummary, 'author' | 'openThreads' | 'answers'>>(
  pr: T,
  threads: readonly PullRequestThread[],
): T {
  return {
    ...pr,
    openThreads: threads.filter((thread) => !thread.resolved).length,
    answers: reviewAnswers(threads, pr.author),
  }
}

/** Whose turn the review is. */
export interface ReviewTurn {
  /** Something in the review still needs the author. */
  needsAuthor: boolean
  /** Open conversations left for the author to answer. */
  left: number
  /** There are conversations to hand to an agent, so Address review comments has something to do. */
  canAddress: boolean
  /**
   * The reviewers the author has answered and now waits on; empty when the service names nobody. Null while something
   * needs the author, or when there was nothing to answer.
   */
  waitingOn: string[] | null
}

/**
 * Whose turn the review is, from a list row or what a thread keeps of one. Requested changes are answered once the
 * author has replied after them, even while the service still holds the merge for them. Where nothing has read the
 * conversations yet, every open one counts as needing the author.
 */
export function reviewTurn(
  pr: Pick<PullRequestSummary, 'reviewDecision' | 'openThreads'> &
    Partial<Pick<PullRequestSummary, 'answers' | 'changesRequestedAt' | 'changesRequestedBy'>>,
): ReviewTurn {
  const changes = pr.reviewDecision === 'changes-requested'
  const { answers } = pr
  if (!answers) {
    const left = pr.openThreads ?? 0
    const needsAuthor = left > 0 || changes
    // A list's count leaves out a review's own text, so requested changes may still have words to hand over.
    return { needsAuthor, left, canAddress: needsAuthor, waitingOn: null }
  }
  const answered = !!answers.repliedAt && answers.repliedAt >= (pr.changesRequestedAt ?? 0)
  const needsAuthor = answers.waiting > 0 || (changes && !answered)
  const on = new Map(
    [...(changes ? (pr.changesRequestedBy ?? []) : []), ...answers.on].map((name) => [name.toLowerCase(), name]),
  )
  return {
    needsAuthor,
    left: answers.waiting,
    canAddress: needsAuthor && (answers.waiting > 0 || !!pr.openThreads),
    waitingOn: !needsAuthor && (changes || on.size) ? [...on.values()] : null,
  }
}

const NAMES_SHOWN = 2

/** "Replied · waiting on ana", as a catalog key and its values. */
export function repliedText(waitingOn: readonly string[]): { label: string; values?: Record<string, string> } {
  if (!waitingOn.length) return { label: 'Replied · waiting on review' }
  const more = waitingOn.length - NAMES_SHOWN
  const names = waitingOn.slice(0, NAMES_SHOWN).join(', ')
  return { label: 'Replied · waiting on {0}', values: { 0: more > 0 ? `${names} +${more}` : names } }
}
