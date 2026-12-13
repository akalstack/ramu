import type { QueuedMessage } from '../types/agent'
import { parseAnswerMessage } from './questions'

/** How long a row the queue let go of stays drawn while its message is on the way into the transcript. */
export const QUEUE_HANDOVER_MS = 400

/** One of the person's messages as the transcript shows it, oldest first. */
export interface SentText {
  /** The messages it stands for; see `messageIds`. */
  ids?: readonly string[]
}

/**
 * The queue rows already drawn, kept between renders. The host reports its queue and the transcript separately, so
 * a delivered message left the queue a moment before it showed in the transcript; holding its row until then moves it
 * across in one step instead of the chat losing it and getting it back.
 */
export interface QueueHandover {
  /** Each queued row seen. */
  seen: Map<string, QueuedMessage>
  /** Rows the queue let go of, with when, still drawn until their message arrives. */
  leaving: Map<string, { message: QueuedMessage; at: number }>
}

export function queueHandover(): QueueHandover {
  return { seen: new Map(), leaving: new Map() }
}

/**
 * Whether a queued message waits in the tray above the message box. Answers to the agent's questions do not: their
 * question's card already reads as answered, and the line they become shows in the transcript once the turn takes them.
 */
export function inQueueTray(message: QueuedMessage): boolean {
  return parseAnswerMessage(message.text) === null
}

/**
 * The rows to draw for `queue`, given the person's messages in the transcript (`sent`). Updates `state`. Rows the queue
 * let go of stay first, as they were sent first, until their message is in `sent` or `QUEUE_HANDOVER_MS` has passed (a
 * removed one, or one the host sent under another id). `waiting` is true while any is held, so the caller looks again.
 */
export function queueRows(
  state: QueueHandover,
  queue: readonly QueuedMessage[],
  sent: readonly SentText[],
  now: number,
): { rows: QueuedMessage[]; waiting: boolean } {
  const queued = new Set(queue.map((message) => message.id))
  for (const message of queue) {
    state.seen.set(message.id, message)
    state.leaving.delete(message.id)
  }
  for (const [id, message] of state.seen) {
    if (queued.has(id)) continue
    state.seen.delete(id)
    state.leaving.set(id, { message, at: now })
  }
  for (const [id, entry] of state.leaving) {
    // By id a message is found wherever it sits, so history read again after a reconnect still counts.
    const arrived = sent.some((message) => message.ids?.includes(id))
    if (arrived || now - entry.at >= QUEUE_HANDOVER_MS) state.leaving.delete(id)
  }
  return {
    rows: [...[...state.leaving.values()].map((entry) => entry.message), ...queue],
    waiting: state.leaving.size > 0,
  }
}

/** Drops a row the person removed themselves, so it leaves at once instead of waiting for a message that never comes. */
export function forgetQueued(state: QueueHandover, id: string): void {
  state.seen.delete(id)
  state.leaving.delete(id)
}
