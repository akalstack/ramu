import type { PullRequestBadge, PullRequestState } from '@ramu/shared/pullRequestState'

/** What a list row draws of a pull request's state: at most `LIST_CHIPS_SHOWN` chips, the rest behind a "+N" chip. */
export interface ListChips {
  /** The chips drawn, most urgent first. */
  shown: PullRequestBadge[]
  /** The others, named in the "+N" chip's tooltip. */
  extra: PullRequestBadge[]
}

export const LIST_CHIPS_SHOWN = 2

/** Conflicts and failed checks first, then review state, then everything else, ready to merge last. */
function listRank(badge: PullRequestBadge): number {
  if (badge.key === 'checks-passed') return 9
  // By key, not tone: a pull request that is someone else's draws its badges muted.
  if (badge.key === 'conflicts' || badge.key === 'checks-failed') return 0
  if (badge.dimension === 'review' || badge.dimension === 'ramu') return 1
  if (badge.key === 'ready') return 3
  return 2
}

/**
 * Picks what a list row shows. "Open" is dropped (the row's own mark and the tab say it); a lifecycle that differs
 * (Draft, Merged, Closed) leads. The rest are ordered by `listRank`, two at most, and passed checks never take a slot.
 */
export function listChips(state: PullRequestState): ListChips {
  const others = state.badges
    .filter((badge) => badge.dimension !== 'lifecycle')
    .map((badge, index) => ({ badge, index }))
    .sort((a, b) => listRank(a.badge) - listRank(b.badge) || a.index - b.index)
    .map(({ badge }) => badge)
  const ordered = [...(state.lifecycle.key === 'open' ? [] : [state.lifecycle]), ...others]
  const room = ordered.filter((badge) => badge.key !== 'checks-passed')
  const shown = room.slice(0, LIST_CHIPS_SHOWN)
  return { shown, extra: ordered.filter((badge) => !shown.includes(badge)) }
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
