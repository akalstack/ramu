// The goal's chip above the message box: its state as the status glyph and one short word. No React Native in here,
// so it is unit tested.
import type { GoalActivityState } from '@ramu/shared/chat/threadActivity'
import type { StatusKind } from '@ramu/shared/tokens'

/**
 * What the goal chip shows for the thread's goal: running, paused, blocked, or waiting on the person (stopped at its turn
 * limit, which Resume starts again). A goal held by a usage limit waits by itself. A running goal needs no word:
 * the glyph says it. The goal's sheet counts its turns.
 */
export function goalChipView(state: GoalActivityState): { status: StatusKind; word: string | null } {
  switch (state) {
    case 'active':
      return { status: 'running', word: null }
    case 'paused':
      return { status: 'idle', word: 'Paused' }
    case 'provider':
      return { status: 'idle', word: 'Waiting' }
    case 'blocked':
      return { status: 'idle', word: 'Blocked' }
    case 'turn-limit':
      return { status: 'needs-you', word: 'Needs you' }
  }
}
