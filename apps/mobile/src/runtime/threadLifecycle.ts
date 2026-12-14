// The thread's state and next action in its details sheet, read from the phone's copy of the thread. No React Native
// in here, so it is unit tested.
import { threadLifecycle, type ThreadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import type { Chat } from './types'

type LifecycleChat = Pick<
  Chat,
  | 'status'
  | 'waitingUntil'
  | 'inputSummary'
  | 'executionState'
  | 'helperSummary'
  | 'hold'
  | 'pullRequest'
  | 'followUps'
  | 'delivery'
  | 'waitsOn'
  | 'doneAt'
  | 'deliveryReturn'
  | 'lifecycle'
  | 'goal'
  | 'goalState'
>

/** The thread's state, from its live goal when it is open and the list's summary otherwise, as its chip reads it. */
export const chatLifecycle = (chat: LifecycleChat): ThreadLifecycle =>
  threadLifecycle(chat, chat.goal ? { ...chat.goal, verifying: !!chat.goal.claim } : chat.goalState, chat.lifecycle)

/** Whether it has work of its own to deliver, as the desktop's `hasOwnWork` asks. */
export const chatHasChanges = (chat: Pick<Chat, 'branch' | 'lifecycle' | 'pullRequest'>): boolean =>
  !!chat.branch || !!chat.lifecycle?.verified || !!chat.pullRequest
