import type { NeedsYouModel } from './needsYou'
import type { MergedPullRequestRow } from './pullRequests'
import { pullRequestAttention, type AttentionContext } from './pullRequestAttention'

/*
 * Who counts what, on the desktop rail and the phone's tabs, so nothing is counted twice:
 * - Needs you counts every thread waiting on the person (a question, an approval, an unseen failure, a pull request
 *   whose next step is theirs) and every host low on memory, as its Brief lists them.
 * - Work counts the pull requests whose next step is the person's that no thread counted on Needs you holds: a review
 *   someone asked of them, or one of theirs that is ready to merge or blocked.
 * Both are red, since both wait on the person. Totals that wait on nobody get no badge.
 */

/** A badge's number, kept to three characters. */
export const badgeText = (count: number) => (count > 99 ? '99+' : String(count))

/** Each thread Needs you counts, by host and thread, so another count can leave it out. */
export function needsYouThreadKeys(model: Pick<NeedsYouModel, 'waiting' | 'failed' | 'pullRequests'>): Set<string> {
  return new Set(
    [...model.waiting, ...model.failed, ...model.pullRequests].map((chat) => `${chat.computerId}:${chat.taskId}`),
  )
}

/** Open pull requests: those whose next step is the person's, and the rest. */
export function pullRequestCounts(
  rows: readonly MergedPullRequestRow[],
  ctx: AttentionContext = {},
): { waiting: number; other: number } {
  const open = rows.filter((row) => row.pr.state === 'open')
  const waiting = open.filter((row) => pullRequestAttention(row, ctx).counted).length
  return { waiting, other: open.length - waiting }
}

/** Pull requests waiting on the person that no thread in `counted` (Needs you's threads) already holds. */
export function pullRequestsWaitingElsewhere(
  rows: readonly MergedPullRequestRow[],
  counted: ReadonlySet<string>,
  ctx: AttentionContext = {},
): number {
  return rows.filter(
    (row) =>
      pullRequestAttention(row, ctx).counted &&
      !row.sources.some((source) => source.threads.some((thread) => counted.has(`${source.host}:${thread.taskId}`))),
  ).length
}
