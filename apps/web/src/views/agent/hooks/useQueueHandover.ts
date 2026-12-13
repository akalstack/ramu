import { useEffect, useReducer, useRef } from 'react'
import type { AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { messageIds } from '@ramu/shared/chat/messageIds'
import { QUEUE_HANDOVER_MS, forgetQueued, queueHandover, queueRows } from '@ramu/shared/chat/queueHandover'
import { visibleText } from '../lib/messages'

/**
 * The queue tray's rows: the host's queue, plus one it just let go of until its message shows in the transcript, so the
 * message moves from the tray into the conversation in one step. `forget` drops one the person removed themselves.
 */
export function useQueueHandover(
  queue: QueuedMessage[],
  events: readonly AgentEvent[],
): { rows: QueuedMessage[]; leaving: ReadonlySet<string>; forget(id: string): void } {
  const state = useRef(queueHandover())
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const sent = events.flatMap((event) =>
    event.kind === 'user' && !event.agentId
      ? [{ text: event.text, ...(event.steered ? { steered: true } : {}), ids: messageIds(event) }]
      : [],
  )
  const { rows, waiting } = queueRows(state.current, queue, sent, performance.now(), visibleText)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(redraw, QUEUE_HANDOVER_MS)
    return () => clearTimeout(timer)
  }, [waiting, queue, events])
  return {
    rows,
    leaving: new Set(waiting ? state.current.leaving.keys() : []),
    forget: (id) => forgetQueued(state.current, id),
  }
}
