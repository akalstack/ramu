import { pullRequestStatusOf, type PullRequestBadge, type PullRequestStatusRow } from './pullRequestState'
import {
  pullRequestRepoDisplay,
  pullRequestRepoKey,
  type PullRequestFilter,
  type PullRequestGrouping,
  type PullRequestRow,
} from './pullRequests'

/**
 * The sections of the Pull requests list, in the order they are drawn: what the person does next first. Each open
 * pull request is in exactly one, and its row says only what the section does not.
 */
export const PULL_REQUEST_CATEGORIES = ['review', 'yours', 'ready', 'waiting', 'draft'] as const
export type PullRequestCategory = (typeof PULL_REQUEST_CATEGORIES)[number]

/** English source strings for `t()`. */
export const PULL_REQUEST_CATEGORY_LABEL: Record<PullRequestCategory, string> = {
  review: 'Needs your review',
  yours: 'Yours to fix',
  ready: 'Ready to merge',
  waiting: 'Waiting on others',
  draft: 'Drafts',
}

/**
 * The one section an open pull request lists under, read from its status so the two always agree: a review or drafted
 * replies on someone else's are yours to answer, what is broken or asked for on your own is yours to fix, and the same
 * trouble on someone else's waits on them.
 */
export function pullRequestCategoryOf(row: PullRequestStatusRow): PullRequestCategory {
  const mine = row.pr.group === 'mine'
  const { key } = pullRequestStatusOf(row)
  switch (key) {
    case 'needs-review':
      return 'review'
    case 'replies-ready':
      return mine ? 'yours' : 'review'
    case 'conflicts':
    case 'checks-failed':
    case 'needs-changes':
      return mine ? 'yours' : 'waiting'
    case 'ready':
    case 'draft':
      return key
    default:
      return 'waiting'
  }
}

/**
 * The badge a list row still needs: none where the section it lists under already says its status. Pass the section's
 * kind; outside the `needs` grouping every row shows its status.
 */
export function pullRequestRowBadge(
  row: PullRequestStatusRow,
  section: PullRequestRowGroup<unknown>['kind'],
): PullRequestBadge | null {
  const { badge } = pullRequestStatusOf(row)
  const said: Partial<Record<typeof section, PullRequestBadge['key']>> = {
    review: 'review-requested',
    ready: 'ready',
    draft: 'draft',
  }
  return said[section] === badge.key ? null : badge
}

/**
 * Whether the next step on an open pull request is the person's: anything under Needs your review or Yours to fix, or
 * one of their own that is ready to merge.
 */
export function pullRequestNeedsYou(row: PullRequestStatusRow): boolean {
  if (row.pr.state !== 'open') return false
  const category = pullRequestCategoryOf(row)
  return category === 'review' || category === 'yours' || (category === 'ready' && row.pr.group === 'mine')
}

export function inPullRequestFilter(row: PullRequestStatusRow, filter: PullRequestFilter): boolean {
  if (filter === 'closed') return row.pr.state !== 'open'
  if (row.pr.state !== 'open') return false
  if (filter === 'needs-you') return pullRequestNeedsYou(row)
  if (filter === 'mine') return row.pr.group === 'mine'
  if (filter === 'review') return row.pr.group === 'review'
  return true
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
  T extends Pick<PullRequestRow, 'pr' | 'stage' | 'stacked' | 'projectName' | 'repoName' | 'service'>,
>(rows: readonly T[], grouping: PullRequestGrouping, closed = false): PullRequestRowGroup<T>[] {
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
  const categories = rows.map((row) => pullRequestCategoryOf(row))
  return PULL_REQUEST_CATEGORIES.map((category) => ({
    key: category,
    kind: category,
    label: PULL_REQUEST_CATEGORY_LABEL[category],
    rows: rows.filter((_, index) => categories[index] === category),
  })).filter((entry) => entry.rows.length > 0)
}
