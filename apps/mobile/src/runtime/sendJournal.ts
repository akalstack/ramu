import type { ProblemOutboxEntry } from '@ramu/shared/problems'
import type { OutboxItem } from './store'

export const INTERRUPTED_SEND = 'App closed during delivery. Check the host before retrying.'
export const UNANSWERED_SEND = 'The host did not answer in time. Check the host before retrying.'

/**
 * How long one message may take to be delivered, every step together, before it is called in doubt. Each call to the
 * host has its own limit, but a send that never settles (a connection that stalls without closing) held its thread's
 * queue for good, showing "Sending…" for hours.
 */
export const DELIVERY_DEADLINE_MS = 120_000

/** `work`, or a rejection with `error()` once `ms` pass without it settling. */
export function withDeadline<T>(work: Promise<T>, ms: number, error: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(error()), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * Messages handed to the network are recorded in a tiny journal instead of rewriting the whole profile (every
 * transcript) before each send. After a crash, any journalled message the saved profile still shows as waiting or
 * sending may have reached the host, so it needs the same check as an interrupted send. One sent under its own request
 * id (`once`) needs none: the host takes that id once, so it simply goes again, at once, like one in doubt that is due.
 */
export function restoreOutbox(outbox: OutboxItem[], journal: readonly string[], now = Date.now()): OutboxItem[] {
  const sent = new Set(journal)
  return outbox.map((item) => {
    if (item.once && item.kind === 'message' && (item.state === 'sending' || item.state === 'uncertain')) {
      const { error: _error, ...rest } = item
      return { ...rest, state: 'waiting', failedAt: item.failedAt ?? now }
    }
    return item.state === 'sending' || (sent.has(item.id) && item.state === 'waiting')
      ? { ...item, state: 'uncertain', error: INTERRUPTED_SEND, failedAt: now }
      : item
  })
}

/** The journal entries still needed once `saved` is on disk: only a message the profile still shows as waiting. */
export function remainingJournal(journal: readonly string[], saved: readonly OutboxItem[]): string[] {
  return journal.filter((id) => saved.some((item) => item.id === id && item.state === 'waiting'))
}

/**
 * This phone's messages for one host as a problem report carries them: each one's state and timing, and whether its
 * thread already shows it, never its words. Enough to tell from the host why one did not go out.
 */
export function outboxReport(
  outbox: readonly OutboxItem[],
  /** Whether the item's thread already shows it (`deliveryVisible`). */
  visible: (item: OutboxItem) => boolean,
  computerId: string,
  /** The most a report takes (`PROBLEM_OUTBOX_MAX`); the newest are kept. */
  limit: number,
): ProblemOutboxEntry[] {
  return outbox
    .filter((item) => item.computerId === computerId)
    .slice(-limit)
    .map((item) => ({
      id: item.id.slice(0, 100),
      chatId: item.chatId.slice(0, 100),
      kind: item.kind,
      state: item.state ?? 'waiting',
      mode: item.mode,
      ...(item.held ? { held: true } : {}),
      ...(item.once ? { once: true } : {}),
      ...(item.resent ? { resent: item.resent } : {}),
      createdAt: item.createdAt,
      ...(item.failedAt !== undefined ? { failedAt: item.failedAt } : {}),
      ...(item.acceptedAt !== undefined ? { acceptedAt: item.acceptedAt } : {}),
      ...(item.error ? { error: item.error.slice(0, 500) } : {}),
      visible: visible(item),
    }))
}
