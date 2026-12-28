import { pullRequestStatusOf, type PullRequestStatusRow } from './pullRequestState'
import {
  PULL_REQUEST_FILTER_LABEL,
  pullRequestRepoDisplay,
  pullRequestRepoKey,
  type PullRequestFilter,
  type PullRequestGrouping,
  type PullRequestRow,
} from './pullRequests'
import type { PullRequestGroup } from './types'

/**
 * Whose each open pull request is, in the order the Pull requests list draws them after what needs the person. Its
 * row's status says where it stands.
 */
export const PULL_REQUEST_SECTIONS: readonly PullRequestGroup[] = ['mine', 'review', 'other']

/** English source strings for `t()`. */
export const PULL_REQUEST_SECTION_LABEL: Record<PullRequestGroup, string> = {
  mine: PULL_REQUEST_FILTER_LABEL.mine,
  review: PULL_REQUEST_FILTER_LABEL.review,
  other: 'Others',
}

/**
 * Whether the next step on an open pull request is the person's: a review or drafted replies to send, what is broken
 * or asked for on one of their own, or one of their own that is ready to merge. The same trouble on someone else's
 * waits on them, and conflicts or failed checks a thread is already at work on wait on that thread until it stops,
 * gives up or asks.
 */
export function pullRequestNeedsYou(row: PullRequestStatusRow): boolean {
  if (row.pr.state !== 'open') return false
  switch (pullRequestStatusOf(row).key) {
    case 'needs-review':
    case 'replies-ready':
      return true
    case 'conflicts':
    case 'checks-failed':
      return row.pr.group === 'mine' && !row.handled
    case 'needs-changes':
    case 'ready':
      return row.pr.group === 'mine'
    default:
      return false
  }
}

export function inPullRequestFilter(row: Pick<PullRequestRow, 'pr'>, filter: PullRequestFilter): boolean {
  if (filter === 'closed') return row.pr.state !== 'open'
  if (row.pr.state !== 'open') return false
  return filter === 'open' || row.pr.group === filter
}

/** One section of a grouped Pull requests list. */
export interface PullRequestRowGroup<T> {
  key: string
  kind: 'needs-you' | PullRequestGroup | 'repo' | 'all'
  /** English copy key for `needs` groups, repository display name for `repo`, empty for a list with no heading. */
  label: string
  rows: T[]
}

/** Drafts last, rows keeping their incoming order within those. */
const draftsLast = <T extends PullRequestStatusRow>(rows: readonly T[]): T[] => [
  ...rows.filter((row) => !row.pr.draft),
  ...rows.filter((row) => row.pr.draft),
]

/**
 * Splits already-sorted pull request rows according to the chosen grouping: what needs the person and then the rest by
 * whose each is (the fixed order of `PULL_REQUEST_SECTIONS`, empty sections left out), by repository alphabetically, or
 * ungrouped. Every row is in exactly one section, so their counts add up to the list's. Under `needs`, a tab whose rows
 * would all be in its own section leaves out the heading, which would only repeat the tab, and merged and closed lists
 * stay flat.
 */
export function groupPullRequestRows<
  T extends Pick<PullRequestRow, 'pr' | 'stage' | 'stacked' | 'handled' | 'projectName' | 'repoName' | 'service'>,
>(rows: readonly T[], grouping: PullRequestGrouping, filter: PullRequestFilter): PullRequestRowGroup<T>[] {
  if (!rows.length) return []
  const flat = (all: T[]) => [{ key: 'all', kind: 'all' as const, label: '', rows: all }]
  if (grouping === 'none') return flat([...rows])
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
  if (filter === 'closed') return flat([...rows])
  const waiting = rows.filter(pullRequestNeedsYou)
  const rest = draftsLast(rows.filter((row) => !pullRequestNeedsYou(row)))
  if (filter !== 'open' && !waiting.length) return flat(rest)
  return [
    { key: 'needs-you', kind: 'needs-you' as const, label: 'Needs you', rows: draftsLast(waiting) },
    ...PULL_REQUEST_SECTIONS.map((section) => ({
      key: section,
      kind: section,
      label: PULL_REQUEST_SECTION_LABEL[section],
      rows: rest.filter((row) => row.pr.group === section),
    })),
  ].filter((entry) => entry.rows.length > 0)
}
