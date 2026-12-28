import type { NeedsYouModel } from './needsYou'
import { pullRequestNeedsYou } from './pullRequestCategories'
import type { MergedPullRequestRow } from './pullRequests'

/*
 * Who counts what, on the desktop rail and the phone's tabs:
 * - Needs you counts every thread waiting on the person (a question, an approval, an unseen failure, a pull request
 *   whose next step is theirs) and every host low on memory, as its Brief lists them.
 * - Pull requests counts the ones whose next step is the person's, as its page's Needs you group lists them. One a
 *   thread on Needs you holds counts on both; the badge's words say how many are.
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
export function pullRequestCounts(rows: readonly MergedPullRequestRow[]): { waiting: number; other: number } {
  const open = rows.filter((row) => row.pr.state === 'open')
  const waiting = open.filter((row) => pullRequestNeedsYou(row)).length
  return { waiting, other: open.length - waiting }
}

/**
 * Pull requests waiting on the person, as many as the page's Needs you group has with no filter, and how many of them
 * a thread in `counted` (Needs you's threads) lists there too.
 */
export function pullRequestsWaiting(
  rows: readonly MergedPullRequestRow[],
  counted: ReadonlySet<string>,
): { count: number; alsoInNeedsYou: number } {
  const waiting = rows.filter((row) => pullRequestNeedsYou(row))
  return {
    count: waiting.length,
    alsoInNeedsYou: waiting.filter((row) =>
      row.sources.some((source) => source.threads.some((thread) => counted.has(`${source.host}:${thread.taskId}`))),
    ).length,
  }
}

/** What the badge's number is, in words; it says which ones Needs you lists too, so none looks asked for twice. */
export function pullRequestsWaitingText(
  { count, alsoInNeedsYou }: { count: number; alsoInNeedsYou: number },
  t: (text: string, values?: Record<string, string | number>) => string,
): string {
  if (!alsoInNeedsYou) return t('{0} need you', { 0: count })
  return t('{0} need you, {1} of them in Needs you', { 0: count, 1: alsoInNeedsYou })
}
