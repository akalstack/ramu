import { useEffect, useReducer, useRef } from 'react'
import type { AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { messageIds } from '@ramu/shared/chat/messageIds'
import { QUEUE_HANDOVER_MS } from '@ramu/shared/chat/queueHandover'
import { forgetSteer, releaseSteer, steerRows, steerTracker, type SteerRow } from '@ramu/shared/chat/steerRows'
import { visibleText } from '../lib/messages'

/**
 * The steers to draw at the end of the conversation (see steerRows), from this window's sends and the host's queue.
 * `keys` names the transcript message that took over each one, so it is drawn under the key it was sent with.
 */
export function usePendingSteers({
  local,
  elsewhere,
  host,
  events,
  sequences,
}: {
  local: readonly QueuedMessage[]
  /** Sends drawn somewhere else now, such as one that failed. */
  elsewhere: readonly string[]
  host: readonly QueuedMessage[]
  events: readonly AgentEvent[]
  sequences: ReadonlyMap<AgentEvent, number>
}): {
  rows: SteerRow<QueuedMessage>[]
  keys: ReadonlyMap<string, string>
  /** Cancelled: it leaves at once. */
  forget(key: string): void
  /** Moved to the queue: it leaves the conversation at once. */
  release(key: string): void
} {
  const state = useRef(steerTracker<QueuedMessage>())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  for (const id of elsewhere) releaseSteer(state.current, id)
  const tracked = local.length || host.length || state.current.waiting.size
  const { rows, waiting } = tracked
    ? steerRows(
        state.current,
        local,
        host,
        events.flatMap((event, index) =>
          event.kind === 'user' && !event.agentId
            ? [
                {
                  ref: String(sequences.get(event) ?? `at:${index}`),
                  text: event.text,
                  ...(event.steered ? { steered: true } : {}),
                  ids: messageIds(event),
                },
              ]
            : [],
        ),
        performance.now(),
        visibleText,
      )
    : { rows: [], waiting: false }
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(redraw, QUEUE_HANDOVER_MS)
    return () => clearTimeout(timer)
  }, [waiting, host, events])
  return {
    rows,
    keys: state.current.delivered,
    forget: (key) => {
      forgetSteer(state.current, key)
      redraw()
    },
    release: (key) => releaseSteer(state.current, key),
  }
}
