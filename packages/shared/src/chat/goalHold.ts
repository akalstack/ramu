import type { ChatGoal, GoalPausedBy } from '../types'

/**
 * A goal held back from continuing, and by whom. `paused` with `pausedBy: 'provider-limit'` is a provider's usage limit
 * (it resumes by itself at the reset, and is never a stall or a failure); any other paused goal is the user's, and never
 * resumes by itself.
 */
export function goalHold(goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined): GoalPausedBy | null {
  if (!goal) return null
  if (goal.status !== 'paused') return null
  return goal.pausedBy === 'provider-limit' ? 'provider-limit' : 'user'
}

/**
 * What older versions wrote over a goal's progress at a usage limit, and left there after the goal continued or was
 * paused. A hold is told from `pausedBy`, so this text is never a goal's reason.
 */
const LEFT_BY_LIMIT: readonly string[] = [
  'Waiting for provider availability after a usage limit. Ramu will resume automatically.',
  'Usage limit reached. Auto-resume is off, so resume the goal when you are ready.',
]
/** A goal's reason as the person and the agent read it. */
export const goalReason = (reason: string | undefined): string =>
  reason && !LEFT_BY_LIMIT.includes(reason) ? reason : ''

/** Held at a provider's usage limit; Ramu continues it when the limit resets. */
export const isLimitHold = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goalHold(goal) === 'provider-limit'

/** Paused by the user: it stays paused until they resume it. */
export const isUserPaused = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goalHold(goal) === 'user'

/** Ramu keeps working this goal: it is active, or waiting out a usage limit. */
export const goalContinues = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goal?.status === 'active' || isLimitHold(goal)

/** What the goal is doing, as one value: a limit hold and a user pause are different states with the same status. */
export type GoalState = ChatGoal['status'] | 'limit'

export const goalState = (goal: Pick<ChatGoal, 'status' | 'pausedBy'>): GoalState =>
  isLimitHold(goal) ? 'limit' : (goal.status as GoalState)

/** Visual summary of a thread's pinned goal row: tone, progress hairline, and status or turn label. */
export interface GoalRowView {
  tone: 'run' | 'need' | 'ok' | 'idle'
  /** 0..1 once continuation turns run against a limit (or 1 when done); null before progress starts. */
  progress: number | null
  label: string
  values?: Record<string, number>
  /** Turn count suffix shown after non-active states once continuation turns have run. */
  turns?: { label: string; values: Record<string, number> }
}

/**
 * What a pinned goal row shows on desktop and phone: state-tinted target, no "turn 0" on the initial turn, and a
 * continuous hairline once continuation turns run against a limit.
 */
export function goalRowStatus(
  goal: Pick<ChatGoal, 'status' | 'pausedBy' | 'turns'>,
  limit: number | null,
): GoalRowView {
  const state = goalState(goal)
  const tone: GoalRowView['tone'] =
    state === 'completed'
      ? 'ok'
      : state === 'blocked' || state === 'turn-limit' || state === 'limit'
        ? 'need'
        : state === 'paused'
          ? 'idle'
          : 'run'
  const progress =
    state === 'completed' ? 1 : limit && limit > 0 && goal.turns > 0 ? Math.min(1, goal.turns / limit) : null
  const turns: GoalRowView['turns'] =
    goal.turns > 0
      ? limit
        ? { label: 'turn {0} of {1}', values: { 0: goal.turns, 1: limit } }
        : { label: 'turn {0}', values: { 0: goal.turns } }
      : undefined

  switch (state) {
    case 'completed':
      return { tone, progress, label: 'Done', turns }
    case 'blocked':
      return { tone, progress, label: 'Needs input', turns }
    case 'turn-limit':
      return { tone, progress, label: 'Turn limit', turns }
    case 'limit':
      return { tone, progress, label: 'Limit reached', turns }
    case 'paused':
      return { tone, progress, label: 'Paused', turns }
    default:
      if (turns) return { tone, progress, label: turns.label, values: turns.values }
      return limit ? { tone, progress, label: 'Limit {0}', values: { 0: limit } } : { tone, progress, label: 'Active' }
  }
}
