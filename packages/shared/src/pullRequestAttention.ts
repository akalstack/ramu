import type { PullRequestSummary } from './types'
import { pullRequestNeedsYou, type MergedPullRequestRow, type PullRequestRow, pullRequestRepoKey } from './pullRequests'

/*
 * Which pull requests the Pull requests count holds, for the desktop rail, the phone's tab and the host's alerts alike.
 * Only "Needs your review" and "Needs your attention" can count, and a pull request leaves the count by itself when:
 *   closed  it is merged, closed or no longer open;
 *   seen    the person opened it after its last change (see `pullRequestSignature`), until something new happens;
 *   stale   it had no activity for `STALE_DAYS`, so it waits under "Waiting on others";
 *   outside it is a fork's pull request on a repository that is no project here, and none of the person's: not the
 *           author, an assignee or a requested reviewer, so it waits under "Waiting on others";
 *   ready   it is the person's own and ready to merge, which lists under "Ready to merge";
 *   muted   its repository is muted.
 * A hand-built row or an older host with no seen or muted data simply never hits `seen` or `muted`.
 */

/** Days without activity after which a pull request stops asking for the person. */
export const STALE_DAYS = 14

export type AttentionExit = 'closed' | 'seen' | 'stale' | 'outside' | 'ready' | 'muted'

/** What the host remembers about one pull request the person opened: when, and what it looked like then. */
export interface SeenPullRequest {
  at: number
  signature: string
}

/** The host's attention store: pull requests opened (by URL) and repositories muted (by `pullRequestRepoKey`). */
export interface PullRequestAttention {
  seen: Record<string, SeenPullRequest>
  /** Repository key to the host's own repository ids, so the host's alerts can tell a muted one. */
  muted: Record<string, string[]>
}

export const EMPTY_PULL_REQUEST_ATTENTION: PullRequestAttention = { seen: {}, muted: {} }

export interface AttentionContext {
  now?: number
  staleDays?: number
  seen?: Readonly<Record<string, SeenPullRequest>>
  /** `pullRequestRepoKey`s the person muted. */
  mutedRepos?: ReadonlySet<string>
  /** The person's logins on the service, to tell their own and assigned pull requests from outside ones. */
  viewers?: readonly string[]
}

/** What changes when something new happens on a pull request: a commit, a review, a comment, checks, conflicts. */
export function pullRequestSignature(
  pr: Pick<PullRequestSummary, 'updatedAt' | 'headCommit' | 'checks' | 'mergeable' | 'reviewDecision' | 'openThreads'>,
): string {
  return [
    pr.updatedAt,
    pr.headCommit ?? '',
    pr.checks ?? '',
    pr.mergeable ?? '',
    pr.reviewDecision ?? '',
    pr.openThreads ?? '',
  ].join('|')
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The exits that need only the pull request and where it is, which the host's alerts can check as well. */
export function pullRequestSilencedBy(
  pr: PullRequestSummary,
  where: { outside: boolean; muted: boolean },
  ctx: AttentionContext = {},
): AttentionExit | null {
  if (pr.state !== 'open') return 'closed'
  if (where.muted) return 'muted'
  const seen = ctx.seen?.[pr.url]
  if (seen && seen.signature === pullRequestSignature(pr)) return 'seen'
  const now = ctx.now ?? Date.now()
  // An unknown time (0) is not a stale one.
  if (pr.updatedAt > 0 && now - pr.updatedAt > (ctx.staleDays ?? STALE_DAYS) * 86_400_000) return 'stale'
  if (pr.fork && where.outside) {
    const mine = (ctx.viewers ?? []).some(
      (login) =>
        (pr.author && same(pr.author, login)) ||
        pr.assignees?.some((entry) => same(entry.login, login)) ||
        pr.requestedReviewers.some((name) => same(name, login)),
    )
    // With no known login, a review asked of the person is the one sign they are involved.
    const asked = !ctx.viewers?.length && pr.group === 'review'
    if (!mine && !asked) return 'outside'
  }
  return null
}

export interface PullRequestAttentionResult {
  /** Whether it is in the Pull requests count. */
  counted: boolean
  /** Which section it lists under; `waiting` once it is stale or outside. */
  category: 'review' | 'yours' | 'ready' | 'waiting' | 'draft'
  exit: AttentionExit | null
  /** English source for a tooltip: "Needs your attention: has conflicts". */
  reason: string
}

const WHY: Partial<Record<PullRequestRow['stage'], string>> = {
  conflicts: 'has conflicts',
  'checks-failing': 'checks failed',
  'changes-requested': 'changes requested',
  'replies-ready': 'replies are ready to send',
}

const EXIT_TEXT: Record<AttentionExit, string> = {
  closed: 'Not open',
  seen: 'Seen since its last change',
  stale: 'Stale: no activity for two weeks',
  outside: 'From outside your projects',
  ready: 'Ready to merge',
  muted: 'Repository muted',
}

type AttentionRow = Pick<PullRequestRow, 'pr' | 'stage' | 'repoId' | 'outside'> &
  Partial<Pick<PullRequestRow, 'projectName' | 'repoName' | 'service'>>

/**
 * Where a pull request lists and whether it counts, with the reason, from one place for both apps. `blockedByParent`
 * and the drafts rule are the category's; this adds the exits above on top of `pullRequestNeedsYou`.
 */
export function pullRequestAttention(row: AttentionRow, ctx: AttentionContext = {}): PullRequestAttentionResult {
  const { pr } = row
  const base = !pullRequestNeedsYou(row)
    ? null
    : pr.group === 'review'
      ? ('review' as const)
      : row.stage === 'ready'
        ? null
        : ('yours' as const)
  const muted =
    !!row.projectName && !!row.repoName && !!ctx.mutedRepos?.has(pullRequestRepoKey(row as Required<AttentionRow>))
  const exit = base ? pullRequestSilencedBy(pr, { outside: row.outside, muted }, ctx) : null
  if (!base) {
    const closed = pr.state !== 'open'
    const ownReady = pr.state === 'open' && pr.group === 'mine' && row.stage === 'ready'
    return {
      counted: false,
      category: pr.draft ? 'draft' : 'waiting',
      exit: closed ? 'closed' : ownReady ? 'ready' : null,
      reason: closed ? EXIT_TEXT.closed : ownReady ? EXIT_TEXT.ready : 'Waiting on others',
    }
  }
  const head = base === 'review' ? 'Needs your review' : 'Needs your attention'
  const why = base === 'review' ? 'review requested' : (WHY[row.stage] ?? 'next step is yours')
  if (exit === 'stale' || exit === 'outside')
    return { counted: false, category: 'waiting', exit, reason: `Waiting on others: ${EXIT_TEXT[exit].toLowerCase()}` }
  if (exit)
    return { counted: false, category: base, exit, reason: `${head}, not counted: ${EXIT_TEXT[exit].toLowerCase()}` }
  return { counted: true, category: base, exit: null, reason: `${head}: ${why}` }
}

/** The pull requests that count, for the rail and the tab bar. */
export function countedPullRequests(rows: readonly MergedPullRequestRow[], ctx: AttentionContext = {}) {
  return rows.filter((row) => pullRequestAttention(row, ctx).counted)
}
