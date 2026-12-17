import {
  pullRequestNeedsYou,
  pullRequestRepoDisplay,
  pullRequestRepoKey,
  type PullRequestGrouping,
  type PullRequestRow,
} from './pullRequests'

/**
 * The sections of the Pull requests list, in the order they are drawn. Each pull request is in exactly one; `others` is
 * only the fallback for a state no rule names, so a pull request whose checks passed is never filed there.
 */
export const PULL_REQUEST_CATEGORIES = [
  'review',
  'attention',
  'failing',
  'ready',
  'running',
  'waiting',
  'draft',
  'merged',
  'closed',
  'others',
] as const
export type PullRequestCategory = (typeof PULL_REQUEST_CATEGORIES)[number]

/** English source strings for `t()`. */
export const PULL_REQUEST_CATEGORY_LABEL: Record<PullRequestCategory, string> = {
  review: 'Needs your review',
  attention: 'Needs your attention',
  failing: 'Failing checks',
  ready: 'Ready to merge',
  running: 'Checks running',
  waiting: 'Waiting on review',
  draft: 'Draft',
  merged: 'Merged',
  closed: 'Closed',
  others: 'Others',
}

type CategoryRow = Pick<PullRequestRow, 'pr' | 'stage'>

/**
 * The one section a pull request lists under, first match wins:
 * 1. a review asked of you that still needs you (unreviewed, or active since your review);
 * 2. your own pull request with drafted replies, conflicts or requested changes;
 * 3. failing checks, on anyone's pull request;
 * 4. a draft, whatever its checks say, since it is not up for merging;
 * 5. checks still running;
 * 6. ready to merge: approved or needing no review, checks passed or none configured, no conflicts, nothing left to
 *    resolve and nobody still to answer, and not stacked on a parent that has yet to merge;
 * 7. everything else that is open waits on someone: its reviewers, its author, its parent or an agent.
 * `blockedByParent` marks a pull request stacked on another open one, which cannot merge before its parent does.
 */
export function pullRequestCategoryOf(row: CategoryRow, blockedByParent = false): PullRequestCategory {
  const { pr, stage } = row
  if (pr.state === 'merged') return 'merged'
  if (pr.state === 'closed') return 'closed'
  if (pr.state !== 'open') return 'others'
  if (pullRequestNeedsYou(row) && pr.group === 'review') return 'review'
  if (pr.group === 'mine' && (stage === 'replies-ready' || pr.mergeable === 'conflicts')) return 'attention'
  if (pr.group === 'mine' && pr.reviewDecision === 'changes-requested') return 'attention'
  if (pr.checks === 'failure') return 'failing'
  if (pr.draft) return 'draft'
  if (stage === 'agent-working') return 'waiting'
  if (pr.checks === 'pending') return 'running'
  const reviewed = pr.reviewDecision === 'approved' || pr.reviewDecision === null
  const clean = pr.mergeable !== 'conflicts' && pr.mergeable !== 'blocked'
  const nothingOpen = !pr.openThreads && !pr.waiting
  return reviewed && clean && nothingOpen && !blockedByParent ? 'ready' : 'waiting'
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
 * alphabetically, or ungrouped.
 */
export function groupPullRequestRows<
  T extends Pick<PullRequestRow, 'pr' | 'stage' | 'repoId' | 'projectName' | 'repoName' | 'service'>,
>(rows: readonly T[], grouping: PullRequestGrouping): PullRequestRowGroup<T>[] {
  if (!rows.length) return []
  if (grouping === 'none') return [{ key: 'all', kind: 'all', label: '', rows: [...rows] }]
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
  const categories = rows.map((row) => pullRequestCategoryOf(row, stacked.has(row.pr.url)))
  return PULL_REQUEST_CATEGORIES.map((category) => ({
    key: category,
    kind: category,
    label: PULL_REQUEST_CATEGORY_LABEL[category],
    rows: rows.filter((_, index) => categories[index] === category),
  })).filter((entry) => entry.rows.length > 0)
}
