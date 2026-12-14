import type { QueuedMessage } from '../types/agent'
import { parseAnswerMessage } from './questions'

/** How long a row the queue let go of stays drawn while its message is on the way into the transcript. */
export const QUEUE_HANDOVER_MS = 400

/** One of the person's messages as the transcript shows it, oldest first. */
export interface SentText {
  text: string
  /** Taken into a running turn: several steers from one sender arrive as one message holding each of them. */
  steered?: boolean
  /** The messages it stands for; see `messageIds`. Absent from a host too old to name them. */
  ids?: readonly string[]
}

/** Whether `sent` is the message `id` sent with the words `text`. Only a row without ids is told by its words. */
export function sentAs(sent: SentText, id: string, text: string, show: (text: string) => string): boolean {
  if (sent.ids) return sent.ids.includes(id)
  const shown = show(sent.text)
  return shown === text || (!!sent.steered && !!text && shown.includes(text))
}

/**
 * The queue rows already drawn, kept between renders. The host reports its queue and the transcript separately, so
 * a delivered message left the queue a moment before it showed in the transcript; holding its row until then moves it
 * across in one step instead of the chat losing it and getting it back.
 */
export interface QueueHandover {
  /** Each queued row and how many sent messages the transcript held when it was first seen. */
  seen: Map<string, { message: QueuedMessage; since: number }>
  /** Rows the queue let go of, with when, still drawn until their message arrives. */
  leaving: Map<string, { message: QueuedMessage; since: number; at: number }>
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
 * removed one, or one the host sent under other words). `waiting` is true while any is held, so the caller looks again.
 */
export function queueRows(
  state: QueueHandover,
  queue: readonly QueuedMessage[],
  sent: readonly SentText[],
  now: number,
  show: (text: string) => string = (text) => text.trim(),
): { rows: QueuedMessage[]; waiting: boolean } {
  const queued = new Set(queue.map((message) => message.id))
  for (const message of queue) {
    const known = state.seen.get(message.id)
    state.seen.set(message.id, { message, since: Math.min(known?.since ?? sent.length, sent.length) })
    state.leaving.delete(message.id)
  }
  for (const [id, entry] of state.seen) {
    if (queued.has(id)) continue
    state.seen.delete(id)
    state.leaving.set(id, { ...entry, at: now })
  }
  for (const [id, entry] of state.leaving) {
    const text = show(entry.message.text)
    // By id a message is found wherever it sits, so history read again after a reconnect still counts.
    const arrived =
      sent.some((message) => message.ids?.includes(id)) ||
      sent.slice(entry.since).some((message) => !message.ids && sentAs(message, id, text, show))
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
