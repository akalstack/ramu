import type { ChatGoal } from '@ramu/shared/types'
import { goalState, type GoalState } from '@ramu/shared/chat/goalHold'

/**
 * The goal bar's status names, as English translation keys. A provider's usage limit is "Limit reached" and a goal the
 * user paused is "Goal paused": the two read differently because one resumes by itself and the other never does.
 */
export const GOAL_LABELS: Record<GoalState, string> = {
  active: 'Working toward goal',
  completed: 'Goal completed',
  blocked: 'Goal needs input',
  paused: 'Goal paused',
  'turn-limit': 'Goal turn limit reached',
  limit: 'Limit reached',
}

/** The status name for a goal: a limit hold and a user pause share the paused status but read differently. */
export const goalLabel = (goal: Pick<ChatGoal, 'status' | 'pausedBy'>) => GOAL_LABELS[goalState(goal)]

export { GOAL_NOTE_LABELS } from '@ramu/shared/chat/goalHistory'
