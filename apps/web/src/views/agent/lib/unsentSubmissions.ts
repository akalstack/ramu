import { CUT_OFF_SEND } from '../../../composer/outbox'
import type { PendingSubmission } from './pendingSubmission'

// A message being sent, or whose send failed, is the only copy of what the person wrote: the composer was cleared
// when it went out. It is kept in this client's storage for its host, so closing the thread or restarting the app does not lose it.
const PREFIX = 'ramu.failed-sends.'
/** More than a thread can sensibly hold unsent; past this the oldest go. */
const MAX_ITEMS = 20
const MAX_LENGTH = 400_000

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const isSubmission = (value: unknown): value is PendingSubmission => {
  const item = value as Partial<PendingSubmission> | null
  return (
    !!item &&
    typeof item.id === 'string' &&
    typeof item.text === 'string' &&
    Array.isArray(item.attachments) &&
    Array.isArray(item.queuedIds) &&
    typeof item.afterEvent === 'number' &&
    typeof item.sentAt === 'number' &&
    !!item.payload &&
    typeof item.payload.outgoing === 'string'
  )
}

/** Sends this window is still making, by id, each with how it ends. They outlive the thread view that started them. */
const underway = new Map<string, Promise<SendResult>>()
export type SendResult = Pick<PendingSubmission, 'state' | 'error'>

/** Remembers a send until it ends, so a reopened thread follows it instead of calling it failed. */
export function trackSend(id: string, result: Promise<SendResult>): Promise<SendResult> {
  const done = result.finally(() => underway.delete(id))
  underway.set(id, done)
  return done
}
export const sendUnderway = (id: string) => underway.get(id)

/**
 * The unfinished sends kept for a thread, oldest first. One cut off by closing the app may have reached the host, so
 * a person decides; one this window is still making stays as it is. Anything unreadable is dropped rather than shown
 * half-restored.
 */
export function loadUnsentSubmissions(store: Store | null, sessionId: string): PendingSubmission[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(PREFIX + sessionId) ?? '[]')
    return Array.isArray(parsed)
      ? parsed
          .filter(isSubmission)
          .map((item) =>
            item.state !== 'sending'
              ? { ...item, state: 'failed' as const }
              : underway.has(item.id)
                ? item
                : { ...item, state: 'failed' as const, error: CUT_OFF_SEND },
          )
      : []
  } catch {
    return []
  }
}

/** Keeps the thread's sends the host has not taken, and forgets the entry once none is left. */
export function saveUnsentSubmissions(
  store: Store | null,
  sessionId: string,
  submissions: readonly PendingSubmission[],
): void {
  const unsent = submissions.filter((item) => item.state !== 'sent').slice(-MAX_ITEMS)
  try {
    if (!unsent.length) return store?.removeItem(PREFIX + sessionId)
    const text = JSON.stringify(unsent)
    if (text.length <= MAX_LENGTH) store?.setItem(PREFIX + sessionId, text)
  } catch {
    // Storage that is full or unavailable leaves the message where it already is: in the open thread.
  }
}

/** Records how a send ended, also when its thread is closed by then, so it never comes back as cut off. */
export function settleUnsent(store: Store | null, sessionId: string, id: string, end: SendResult): void {
  saveUnsentSubmissions(
    store,
    sessionId,
    loadUnsentSubmissions(store, sessionId).map((item) => (item.id === id ? { ...item, ...end } : item)),
  )
}
