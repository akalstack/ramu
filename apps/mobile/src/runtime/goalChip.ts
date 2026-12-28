// The goal's chip above the message box: its state as the status glyph and its words. No React Native in here, so it is
// unit tested.
import { goalRowStatus } from '@ramu/shared/chat/goalHold'
import type { GoalActivityState } from '@ramu/shared/chat/threadActivity'
import type { ChatGoal } from '@ramu/shared/types'
import type { StatusKind } from '@ramu/shared/tokens'

/**
 * What the goal chip shows for the thread's goal, in the words of `goalRowStatus`: waiting, blocked, paused or stopped at
 * its turn limit, which waits on the person. A goal held by a usage limit waits by itself, and its tray says until when. A
 * running goal needs no word: the glyph says it.
 */
export function goalChipView(
  state: GoalActivityState,
  goal: ChatGoal,
): { status: StatusKind; word: string | null; values?: Record<string, string | number> } {
  if (state === 'active') return { status: 'running', word: null }
  if (state === 'provider') return { status: 'idle', word: 'Waiting' }
  const { label, values } = goalRowStatus(goal)
  return { status: state === 'turn-limit' ? 'needs-you' : 'idle', word: label, ...(values ? { values } : {}) }
}
