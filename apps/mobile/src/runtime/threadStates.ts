// What the strip above a thread's message box is read from on the phone: the thread as the phone has it, and the items
// Needs you lists. The states and their order are shared with the desktop. No React Native in here, so it is unit tested.
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { threadStates, type ThreadState } from '@ramu/shared/chat/threadStates'
import type { PullRequestCreation } from '@ramu/shared/types'
import type { TriageItem } from './needsYouItems'
import { lineReasons } from './lineReasons'
import type { Chat } from './types'

export function chatStates(
  chat: Chat,
  facts: {
    items: readonly TriageItem[]
    /** Its open requests have their chip in the row under the strip, or are still being read. */
    asked: boolean
    creation: PullRequestCreation | null
    /** A message sent here is on its way, so what is said gives way in the frame it leaves. */
    sending: boolean
    atLimit: boolean
    threadsAtLimit: boolean
    viewer: boolean
  },
  seen: (key: string) => boolean,
): ThreadState[] {
  // Until its host has it, the thread's own row in the outbox says how that goes.
  if (chat.pending) return []
  const failed = chat.status === 'failed' && !chat.doneAt && !facts.sending
  const queued = chat.queue.filter((message) => message.mode !== 'steer').length
  return threadStates(
    {
      task: chat,
      goal: chat.goal,
      reasons: lineReasons({
        items: facts.items,
        host: chat.computerId,
        taskId: chat.taskId,
        asked: facts.asked,
        failed: failed ? chat : null,
      }),
      creation: facts.creation,
      atLimit: facts.atLimit,
      threadsAtLimit: facts.threadsAtLimit,
      pausedQueue: chat.queuePaused ? { count: queued, stopped: !!chat.queueStopped } : null,
      queued,
      busy: facts.sending || chat.status === 'running' || chat.status === 'needs-input',
      goalWaitsOnThreads: !!chat.waitingOn?.some(({ state }) => state !== 'finished' && state !== 'stopped'),
      readOnly: facts.viewer,
    },
    seen,
  )
}

/**
 * Whether the strip already says how the goal stands, so the row of chips under it leaves the goal out. A goal that only
 * waits keeps its chip when another state is the one in sight.
 */
export const saysGoal = (states: readonly ThreadState[]): boolean =>
  states.some(
    (state, index) =>
      (state.kind === 'goal' && (index === 0 || !goalContinues(state.goal))) ||
      (state.kind === 'reason' && state.reason.kind === 'turn-limit'),
  )
