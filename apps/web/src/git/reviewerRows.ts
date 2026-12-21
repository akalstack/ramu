/** The glyph a reviewer's avatar wears. */
export type ReviewerStatus = 'changes' | 'approved' | 'pending'

export interface ReviewerRow {
  value: string
  status: ReviewerStatus
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const has = (list: readonly string[], name: string) => list.some((entry) => same(entry, name))

const STATUS_RANK: Record<ReviewerStatus, number> = { changes: 0, approved: 1, pending: 2 }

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

/** The entries a row names and those it folds into "+N". */
export function capped<T>(entries: readonly T[], max: number): { shown: T[]; hidden: T[] } {
  return { shown: entries.slice(0, max), hidden: entries.slice(max) }
}
