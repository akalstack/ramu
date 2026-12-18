import { pullRequestSilencedBy, type AttentionContext } from './pullRequestAttention'
import {
  pullRequestNeedsYou,
  pullRequestRepoDisplay,
  pullRequestRepoKey,
  type PullRequestGrouping,
  type PullRequestRow,
} from './pullRequests'

/**
 * The sections of the Pull requests list, in the order they are drawn: whose move it is, then what is ready. Each open
 * pull request is in exactly one; what exactly it waits on is said by its row.
 */
export const PULL_REQUEST_CATEGORIES = ['review', 'yours', 'ready', 'waiting', 'draft'] as const
export type PullRequestCategory = (typeof PULL_REQUEST_CATEGORIES)[number]

/** English source strings for `t()`. */
export const PULL_REQUEST_CATEGORY_LABEL: Record<PullRequestCategory, string> = {
  review: 'Needs your review',
  yours: 'Needs your attention',
  ready: 'Ready to merge',
  waiting: 'Waiting on others',
  draft: 'Draft',
}

/**
 * The one section an open pull request lists under, first match wins:
 * 1. a review asked of you that still needs you (unreviewed, or active since your review);
 * 2. your own with drafted replies, conflicts, failing checks or requested changes;
 * 3. a draft, whatever its checks say, since it is not up for merging;
 * 4. ready to merge: approved or needing no review, checks passed or none configured, no conflicts, nothing left to
 *    resolve and nobody still to answer, and not stacked on a parent that has yet to merge;
 * 5. everything else waits on someone: checks, reviewers, its author, its parent or an agent.
 * The first two are what `pullRequestNeedsYou` counts, less your own ready ones, which list as ready.
 * `blockedByParent` marks a pull request stacked on another open one, which cannot merge before its parent does.
 */
export function pullRequestCategoryOf(
  row: Pick<PullRequestRow, 'pr' | 'stage'> & Partial<Pick<PullRequestRow, 'repoId' | 'outside'>>,
  blockedByParent = false,
  ctx?: AttentionContext,
): PullRequestCategory {
  const { pr, stage } = row
  if (pullRequestNeedsYou(row)) {
    // A stale pull request, or a fork's on a repository that is none of the person's, waits on others.
    const exit = pullRequestSilencedBy(pr, { outside: !!row.outside, muted: false }, ctx)
    if (exit === 'stale' || exit === 'outside') return 'waiting'
    if (pr.group === 'review') return 'review'
    if (stage !== 'ready') return 'yours'
  }
  if (pr.draft) return 'draft'
  const ready =
    stage !== 'agent-working' &&
    (pr.checks === 'success' || pr.checks === null) &&
    (pr.reviewDecision === 'approved' || pr.reviewDecision === null) &&
    pr.mergeable !== 'conflicts' &&
    pr.mergeable !== 'blocked' &&
    !pr.openThreads &&
    !pr.waiting &&
    !blockedByParent
  return ready ? 'ready' : 'waiting'
}

/** The pull requests stacked on another open one in the same repository: their base is that one's branch. */
function stackedOnOpenParent(rows: readonly Pick<PullRequestRow, 'pr' | 'repoId'>[]): Set<string> {
  const heads = new Set(
    rows.filter((row) => row.pr.state === 'open').map((row) => `${row.repoId}\n${row.pr.headBranch}`),
  )
  return new Set(
    rows.flatMap((row) =>
      row.pr.state === 'open' && heads.has(`${row.repoId}\n${row.pr.baseBranch}`) ? [row.pr.url] : [],
    ),
  )
}

/** One section of a grouped Pull requests list. */
export interface PullRequestRowGroup<T> {
  key: string
  kind: PullRequestCategory | 'repo' | 'all'
  /** English copy key for `needs` groups, repository display name for `repo`, empty for ungrouped. */
  label: string
  rows: T[]
}

/**
 * Splits already-sorted pull request rows according to the chosen grouping: by what each needs (the fixed order of
 * `PULL_REQUEST_CATEGORIES`, empty sections left out, rows keeping their incoming order), by repository
 * alphabetically, or ungrouped. Merged and closed lists stay flat under `needs`.
 */
export function groupPullRequestRows<
  T extends Pick<PullRequestRow, 'pr' | 'stage' | 'repoId' | 'projectName' | 'repoName' | 'service'> &
    Partial<Pick<PullRequestRow, 'outside'>>,
>(rows: readonly T[], grouping: PullRequestGrouping, closed = false, ctx?: AttentionContext): PullRequestRowGroup<T>[] {
  if (!rows.length) return []
  if (grouping === 'none' || (closed && grouping === 'needs')) {
    return [{ key: 'all', kind: 'all', label: '', rows: [...rows] }]
  }
  if (grouping === 'repo') {
    const byRepo = new Map<string, { label: string; rows: T[] }>()
    for (const row of rows) {
      const key = pullRequestRepoKey(row)
      const entry = byRepo.get(key)
      if (entry) entry.rows.push(row)
      else byRepo.set(key, { label: pullRequestRepoDisplay(row), rows: [row] })
    }
    return [...byRepo.entries()]
      .sort((a, b) => a[1].label.localeCompare(b[1].label))
      .map(([key, entry]) => ({ key, kind: 'repo' as const, label: entry.label, rows: entry.rows }))
  }
  const stacked = stackedOnOpenParent(rows)
  const categories = rows.map((row) => pullRequestCategoryOf(row, stacked.has(row.pr.url), ctx))
  return PULL_REQUEST_CATEGORIES.map((category) => ({
    key: category,
    kind: category,
    label: PULL_REQUEST_CATEGORY_LABEL[category],
    rows: rows.filter((_, index) => categories[index] === category),
  })).filter((entry) => entry.rows.length > 0)
}
