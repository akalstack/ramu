import type { QueuedMessage } from '../types/agent'
import { QUEUE_HANDOVER_MS, type SentText } from './queueHandover'
import { parseAnswerMessage } from './questions'

/** A message of the person's as the transcript shows it, named so the steer that became it can keep its key. */
export interface SentRow extends SentText {
  ref: string
}

/** A steer drawn at the end of the conversation until the agent takes it. */
export interface SteerRow<T> {
  /** The same from the send until the message is in the transcript. */
  key: string
  item: T
  /** Still on this device: the host has nothing to move or cancel yet. */
  local: boolean
}

export interface SteerTracker<T> {
  waiting: Map<string, { item: T; local: boolean; before: ReadonlySet<string>; hostId?: string; gone?: number }>
  /** Host queue ids that carry on the key of the send they came from. */
  alias: Map<string, string>
  /** Keys that are finished with: delivered, removed or moved to the queue. */
  done: Set<string>
  /** Transcript rows that took over a steer's key. */
  delivered: Map<string, string>
}

export function steerTracker<T>(): SteerTracker<T> {
  return { waiting: new Map(), alias: new Map(), done: new Set(), delivered: new Map() }
}

/**
 * Whether a queued message reads as part of the running turn, in the conversation, rather than waiting in the queue: a
 * steer while the turn runs, or one already on its way. One left behind by a stopped turn waits in the queue, where it
 * can be sent.
 */
export function inConversation(message: QueuedMessage, running: boolean): boolean {
  return (
    message.mode === 'steer' &&
    !message.joins &&
    (running || !!message.sending) &&
    parseAnswerMessage(message.text) === null
  )
}

/**
 * The steers to draw at the end of the conversation: sends still on this device (`local`) and the host's (`host`),
 * each under one key, until its message shows among `sent`. The host reports its queue and transcript separately, so
 * one that left both is held for a moment. Updates `state`; `waiting` asks the caller to look again.
 */
export function steerRows<T extends { id: string; text: string }>(
  state: SteerTracker<T>,
  local: readonly T[],
  host: readonly T[],
  sent: readonly SentRow[],
  now: number,
  show: (text: string) => string = (text) => text.trim(),
): { rows: SteerRow<T>[]; waiting: boolean } {
  const present = new Set<string>()
  const see = (key: string, item: T, isLocal: boolean, hostId?: string) => {
    if (state.done.has(key)) return
    present.add(key)
    const known = state.waiting.get(key)
    state.waiting.set(key, {
      item,
      local: isLocal,
      before: known?.before ?? new Set(sent.map((row) => row.ref)),
      ...(hostId ? { hostId } : known?.hostId ? { hostId: known.hostId } : {}),
    })
  }
  for (const item of local) see(state.alias.get(item.id) ?? item.id, item, true)
  for (const item of host) {
    let key = state.alias.get(item.id)
    if (!key) {
      const own = [...state.waiting].find(([, entry]) => !entry.hostId && show(entry.item.text) === show(item.text))
      key = own?.[0] ?? item.id
      state.alias.set(item.id, key)
    }
    see(key, item, false, item.id)
  }
  let waiting = false
  for (const [key, entry] of state.waiting) {
    const text = show(entry.item.text)
    const arrived = sent.find((row) => {
      if (entry.before.has(row.ref)) return false
      const shown = show(row.text)
      // Steers sent together arrive as one message holding each of them.
      if (row.steered && text && shown !== text) return shown.includes(text)
      return shown === text && !state.delivered.has(row.ref)
    })
    if (arrived) {
      if (!state.delivered.has(arrived.ref)) state.delivered.set(arrived.ref, key)
      forgetSteer(state, key)
    } else if (!present.has(key)) {
      entry.gone ??= now
      if (now - entry.gone >= QUEUE_HANDOVER_MS) state.waiting.delete(key)
      else waiting = true
    }
  }
  return {
    rows: [...state.waiting].map(([key, entry]) => ({ key, item: entry.item, local: entry.local })),
    waiting,
  }
}

/** Stops drawing a steer that is a steer no longer: moved to the queue, or a send that failed. It may come back. */
export function releaseSteer<T>(state: SteerTracker<T>, key: string): void {
  state.waiting.delete(key)
}

/** Drops a steer that is finished with, so it leaves at once: cancelled, or in the transcript. */
export function forgetSteer<T>(state: SteerTracker<T>, key: string): void {
  state.waiting.delete(key)
  state.done.add(key)
}
