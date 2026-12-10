import type {
  CommentSource,
  ForgeService,
  PullRequestComment,
  PullRequestDraftBatch,
  PullRequestRole,
  PullRequestThread,
  PullRequestWrite,
  ReviewReplyDraft,
  ReviewReplyOutcome,
} from './types'

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase()

/**
 * `author` when the account in use opened the pull request, `reviewer` for anyone else's. An unknown author counts as
 * someone else's, so nothing meant only for one's own pull request is assumed.
 */
export function pullRequestRole(author: string | null | undefined, viewer: string | null | undefined): PullRequestRole {
  return same(author, viewer) ? 'author' : 'reviewer'
}

/**
 * `you` for the person's account by hand, `ramu` for the same account when Ramu posted it for them, `other` for anyone
 * else. `ramuIds` are the comment ids Ramu posted, from its own write cards and reply rounds.
 */
export function commentSource(
  comment: Pick<PullRequestComment, 'id' | 'author'>,
  viewer: string | null | undefined,
  ramuIds: ReadonlySet<string>,
): CommentSource {
  if (ramuIds.has(comment.id)) return 'ramu'
  return same(comment.author, viewer) ? 'you' : 'other'
}

/** Who opened a thread: its first comment's writer. */
export function threadStarter(
  thread: Pick<PullRequestThread, 'comments'>,
  viewer: string | null | undefined,
  ramuIds: ReadonlySet<string>,
): CommentSource {
  const first = thread.comments[0]
  return first ? commentSource(first, viewer, ramuIds) : 'other'
}

/** The latest word in a thread came from someone else, so it may want an answer. */
export function awaitsAnswer(
  thread: Pick<PullRequestThread, 'comments'>,
  viewer: string | null | undefined,
  ramuIds: ReadonlySet<string>,
): boolean {
  const last = thread.comments.at(-1)
  return !!last && commentSource(last, viewer, ramuIds) === 'other'
}

/** Replies to review threads drafted and not sent yet: a round's, or those a drafted review answers threads with. */
export function unsentReplies(batch: PullRequestDraftBatch | null | undefined): ReviewReplyDraft[] {
  const drafts = batch?.kind === 'replies' ? batch.drafts : (batch?.replies ?? [])
  return drafts.filter((draft) => draft.outcome !== 'skipped' && draft.postedId == null)
}

/** Something drafted is ready to check and send. */
export function draftsReady(batch: PullRequestDraftBatch | null | undefined): boolean {
  if (!batch) return false
  return (batch.kind === 'review' && (!!batch.body || batch.comments.length > 0)) || unsentReplies(batch).length > 0
}

/** The role's refusal for a write that makes no sense from that side, in words the agent repeats; null when it can. */
export function roleRefusal(role: PullRequestRole, write: PullRequestWrite): string | null {
  if (role === 'author' && write.kind === 'review' && write.verdict !== 'comment')
    return write.verdict === 'approve' || write.verdict === 'approve-with-suggestions'
      ? 'You cannot approve your own pull request. Ask a reviewer instead, with pull_request_reviewers.'
      : 'You cannot request changes on your own pull request. Reply in its threads or push the fix instead.'
  if (role === 'author' && write.kind === 'withdraw-review')
    return 'There is no review of yours to withdraw on your own pull request.'
  return null
}

/** What an agent may record for one thread, by side: the author fixes or explains, the reviewer checks and settles. */
export const REPLY_OUTCOMES: Record<PullRequestRole, readonly ReviewReplyOutcome[]> = {
  author: ['fixed', 'no-change', 'question', 'skipped'],
  reviewer: ['resolved', 'follow-up', 'question', 'skipped'],
}

/** The refusal for an outcome from the wrong side, naming the right ones; null when it fits. */
export function outcomeRefusal(role: PullRequestRole, outcome: ReviewReplyOutcome): string | null {
  if (REPLY_OUTCOMES[role].includes(outcome)) return null
  return role === 'reviewer'
    ? `This is someone else’s pull request: you review it and do not push fixes to it. Use one of: ${REPLY_OUTCOMES.reviewer.join(', ')}.`
    : `This is your own pull request: you answer its reviewers. Use one of: ${REPLY_OUTCOMES.author.join(', ')}.`
}

/**
 * A reply carrying a suggested change for the thread's own line, in the service's fenced form. Bitbucket has no
 * suggested changes; the caller refuses it there first.
 */
export function withReplySuggestion(service: ForgeService, body: string, suggestion: string | undefined): string {
  if (suggestion === undefined) return body
  const fence = service === 'gitlab' ? '```suggestion:-0+0' : '```suggestion'
  return `${body}\n\n${fence}\n${suggestion}\n\`\`\``
}

/**
 * Where an outdated thread's line sits in the current version of the file: the line the thread was on, found again by
 * its text and the lines around it, nearest to where it was. Null when it is gone or the match is ambiguous.
 */
export function mapOutdatedLine(before: string, after: string, line: number, context = 2): number | null {
  const old = before.split('\n')
  const now = after.split('\n')
  const target = old[line - 1]
  if (target === undefined || !target.trim()) return null
  const window = (lines: string[], at: number) =>
    Array.from({ length: context * 2 + 1 }, (_, offset) => lines[at - context + offset] ?? null)
  const wanted = window(old, line - 1)
  let best: { at: number; score: number; distance: number } | null = null
  let tie = false
  for (let at = 0; at < now.length; at++) {
    if (now[at] !== target) continue
    const around = window(now, at)
    const score = around.filter((text, index) => text !== null && text === wanted[index]).length
    const distance = Math.abs(at - (line - 1))
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      tie = !!best && score === best.score && distance === best.distance
      best = { at, score, distance }
    } else if (score === best.score && distance === best.distance) tie = true
  }
  return best && !tie ? best.at + 1 : null
}
