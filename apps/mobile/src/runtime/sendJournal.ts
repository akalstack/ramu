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
 * sending may have reached the host, so it needs the same check as an interrupted send.
 */
export function restoreOutbox(outbox: OutboxItem[], journal: readonly string[]): OutboxItem[] {
  const sent = new Set(journal)
  return outbox.map((item) =>
    item.state === 'sending' || (sent.has(item.id) && item.state === 'waiting')
      ? { ...item, state: 'uncertain', error: INTERRUPTED_SEND, failedAt: Date.now() }
      : item,
  )
}

/** The journal entries still needed once `saved` is on disk: only a message the profile still shows as waiting. */
export function remainingJournal(journal: readonly string[], saved: readonly OutboxItem[]): string[] {
  return journal.filter((id) => saved.some((item) => item.id === id && item.state === 'waiting'))
}
