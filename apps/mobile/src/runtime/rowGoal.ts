// The goal a thread's row reads its state from, the same as the desktop's rows. No React Native in here, so it is unit
// tested.
import type { LifecycleGoal } from '@ramu/shared/chat/threadLifecycle'
import type { ChatGoal, TaskGoalSummary } from '@ramu/shared/types'

/**
 * The host's goal summary, as the desktop's rows read it, so a thread between a goal's turns reads Running on both
 * apps; the thread's own goal only when the host sent no summary (a goal it completed).
 */
export function rowGoal(chat: { goalState?: TaskGoalSummary | null; goal?: ChatGoal | null }): LifecycleGoal | null {
  if (chat.goalState) return chat.goalState
  return chat.goal ? { ...chat.goal, verifying: !!chat.goal.claim } : null
}
