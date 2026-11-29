import type { QueuedMessage } from '../types'

/** What the person just did with a queued message: steer it into the turn, or send it now. */
export type QueueAction = 'steer' | 'send'

/**
 * The queue with the person's taps applied before the host answers: each such message is already in the conversation
 * rather than waiting in the queue. Once the host refuses, its action is dropped and it is back where it was.
 */
export function withQueueActions(
  queue: QueuedMessage[],
  actions: Readonly<Record<string, QueueAction>>,
): QueuedMessage[] {
  if (!queue.some((message) => actions[message.id])) return queue
  return queue.map((message) => {
    const action = actions[message.id]
    if (!action) return message
    const { held: _held, ...rest } = message
    return { ...rest, mode: 'steer', ...(action === 'send' ? { sending: true as const } : {}) }
  })
}
