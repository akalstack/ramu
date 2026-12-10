import type { GitStatus } from './types'

/** One step that moves commits between a branch and its upstream, on the desktop's tracking line and the phone. */
export interface TrackingMove {
  kind: 'pull' | 'push'
  count: number
  /** English copy for the caller to translate, with `{0}` for the count. */
  label: string
}

/**
 * Pull for the incoming commits, then push for the outgoing ones, in the order a sync runs them. A branch with no
 * upstream, or a count of zero, has no step.
 */
export function trackingMoves(status: Pick<GitStatus, 'upstream' | 'ahead' | 'behind'>): TrackingMove[] {
  if (!status.upstream) return []
  const moves: TrackingMove[] = []
  if (status.behind > 0)
    moves.push({
      kind: 'pull',
      count: status.behind,
      label: status.behind === 1 ? 'Pull 1 commit' : 'Pull {0} commits',
    })
  if (status.ahead > 0)
    moves.push({ kind: 'push', count: status.ahead, label: status.ahead === 1 ? 'Push 1 commit' : 'Push {0} commits' })
  return moves
}
