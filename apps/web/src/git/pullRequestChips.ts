import type { PullRequestBadge, PullRequestState } from '@ramu/shared/pullRequestState'

/** What a list row draws of a pull request's state: at most two chips and one checks mark, the rest in a tooltip. */
export interface ListChips {
  /** Where it is in its life, always first. */
  lifecycle: PullRequestBadge
  /** The most urgent non-checks badge (review decision, replies, conflicts), when there is one. */
  headline: PullRequestBadge | null
  /** Checks are a small mark, not a chip: its words are in the tooltip. */
  checks: PullRequestBadge | null
}

/**
 * Picks what a list row shows: the lifecycle chip, one headline chip (the most urgent badge that is not about checks)
 * and checks as a lone mark. `PullRequestState.urgent` is already the most urgent of all, so it is used unless it is the
 * checks badge, in which case the best of the others stands in.
 */
export function listChips(state: PullRequestState): ListChips {
  const checks = state.badges.find((badge) => badge.dimension === 'checks') ?? null
  const rest = [state.urgent, ...state.more].filter((badge): badge is PullRequestBadge => !!badge && badge !== checks)
  return { lifecycle: state.lifecycle, headline: rest[0] ?? null, checks }
}

/** The glyph a reviewer's avatar wears. */
export type ReviewerStatus = 'changes' | 'approved' | 'pending'

export interface ReviewerRow {
  value: string
  status: ReviewerStatus
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const has = (list: readonly string[], name: string) => list.some((entry) => same(entry, name))

const STATUS_RANK: Record<ReviewerStatus, number> = { changes: 0, approved: 1, pending: 2 }

/** How many reviewers a row names before it counts the rest. */
export const REVIEWERS_SHOWN = 3

/**
 * Everyone asked to review plus anyone who already answered (a reviewer who is no longer requested still counts), each
 * with how they stand, changes requested first, then approved, then still pending. A login who both approved and
 * requested changes counts as the latter, since that blocks the merge.
 */
export function reviewerRows(
  requested: readonly string[],
  approved: readonly string[],
  changes: readonly string[],
): ReviewerRow[] {
  const names: string[] = []
  for (const name of [...requested, ...changes, ...approved]) if (!has(names, name)) names.push(name)
  return names
    .map((value, index) => ({
      value,
      index,
      status: (has(changes, value) ? 'changes' : has(approved, value) ? 'approved' : 'pending') as ReviewerStatus,
    }))
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.index - b.index)
    .map(({ value, status }) => ({ value, status }))
}

/** The rows a section names and how many it folds into "+N". */
export function capReviewers(rows: readonly ReviewerRow[], max = REVIEWERS_SHOWN) {
  return { shown: rows.slice(0, max), hidden: rows.slice(max) }
}
