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

/** Closed when its thread was marked done: it is history until the thread is reopened, whatever its status. */
export const goalClosed = (goal: (Pick<ChatGoal, 'status'> & Partial<Pick<ChatGoal, 'closed'>>) | null | undefined) =>
  !!goal?.closed

/**
 * Whether a goal passed the checks Ramu ran, so closing it may record it completed: the person's verification command
 * when the goal has one, otherwise the project's quick check after the last turn that changed files.
 */
export const goalChecksPassed = (goal: Pick<ChatGoal, 'verify' | 'check' | 'quick' | 'claim'>): boolean => {
  if (goal.claim) return false
  if (goal.verify) return goal.check?.ok === true
  return goal.quick?.ok === true && !goal.quick.skipped
}

/** Ramu keeps working this goal: it is active, or waiting out a usage limit. */
export const goalContinues = (goal: Pick<ChatGoal, 'status' | 'pausedBy'> | null | undefined) =>
  goal?.status === 'active' || isLimitHold(goal)

/** Active, but waiting for new input after a continuation that made no tool calls: no turn starts by itself. */
export const goalIdle = (goal: Pick<ChatGoal, 'status' | 'stall'> | null | undefined) =>
  goal?.status === 'active' && !!goal.stall?.idle

/** What the goal is doing, as one value: a limit hold and a user pause are different states with the same status. */
export type GoalState = ChatGoal['status'] | 'limit'

export const goalState = (goal: Pick<ChatGoal, 'status' | 'pausedBy'>): GoalState =>
  isLimitHold(goal) ? 'limit' : (goal.status as GoalState)

/** What a thread's goal chip shows: its state, never how many turns it has taken. */
export interface GoalRowView {
  tone: 'run' | 'need' | 'ok' | 'idle'
  label: string
}

/**
 * A goal's chip on desktop and phone: running, waiting for new input, paused, done or waiting on the person. A goal stopped at its turn limit
 * waits on the person like a blocked one, since Resume or a higher limit is theirs to choose.
 */
export function goalRowStatus(goal: Pick<ChatGoal, 'status' | 'pausedBy' | 'stall'>): GoalRowView {
  if (goalIdle(goal)) return { tone: 'idle', label: 'Waiting' }
  switch (goalState(goal)) {
    case 'completed':
      return { tone: 'ok', label: 'Done' }
    case 'blocked':
    case 'turn-limit':
      return { tone: 'need', label: 'Needs you' }
    case 'limit':
      return { tone: 'need', label: 'Limit reached' }
    case 'paused':
      return { tone: 'idle', label: 'Paused' }
    default:
      return { tone: 'run', label: 'Running' }
  }
}
