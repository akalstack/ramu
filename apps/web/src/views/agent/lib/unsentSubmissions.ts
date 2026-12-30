import { CUT_OFF_SEND } from '../../../composer/outbox'
import { waitingSends, type WaitingSends } from '@ramu/shared/chat/waitingSend'
import { isUploading } from '@ramu/shared/outbox'
import { useSyncExternalStore } from 'react'
import { storeForHost } from '../../../hostStorage'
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
    typeof item.sentAt === 'number' &&
    !!item.payload &&
    typeof item.payload.outgoing === 'string'
  )
}

/** Sends this window is still making, by id, each with how it ends. They outlive the thread view that started them. */
const underway = new Map<string, Promise<SendResult>>()
/** Sends this window has kept and is about to make or is making: a message is kept before its send starts. */
const begun = new Set<string>()
export type SendResult = Pick<PendingSubmission, 'state' | 'error'>

/** Remembers a send until it ends, so a reopened thread follows it instead of calling it failed. */
export function trackSend(id: string, result: Promise<SendResult>): Promise<SendResult> {
  const done = result.finally(() => {
    underway.delete(id)
    begun.delete(id)
  })
  underway.set(id, done)
  return done
}
export const sendUnderway = (id: string) => underway.get(id)
/** Whether this window is making a send or about to. */
const goingOut = (id: string) => underway.has(id) || begun.has(id)

/**
 * The unfinished sends kept for a thread, oldest first. One cut off by closing the app may have reached the host, so
 * a person decides; one this window is still making stays as it is, and one that waited for its files had not gone
 * yet, nor any after it, so they go on. Anything unreadable is dropped rather than shown
 * half-restored.
 */
export function loadUnsentSubmissions(
  store: Store | null,
  sessionId: string,
  going: (id: string) => boolean = (id) => underway.has(id),
): PendingSubmission[] {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(PREFIX + sessionId) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.filter(isSubmission).map((item, index, all) => {
          if (item.state !== 'sending') return { ...item, state: 'failed' as const }
          const held = all
            .slice(0, index + 1)
            .some((other) => other.state === 'sending' && other.attachments.some(isUploading))
          return going(item.id) || held ? item : { ...item, state: 'failed' as const, error: CUT_OFF_SEND }
        })
      : []
  } catch {
    return []
  }
}

const listeners = new Set<() => void>()
let version = 0
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const counts = new Map<string, { version: number; items: PendingSubmission[] }>()

/** Every unsent message kept for a host's threads, read again only once one changed. */
function unsentOn(host: string): PendingSubmission[] {
  const known = counts.get(host)
  if (known?.version === version) return known.items
  const store = storeForHost(host)
  const sessions = Array.from({ length: store?.length ?? 0 }, (_, index) => store!.key(index)).flatMap((key) =>
    key?.startsWith(PREFIX) ? [key.slice(PREFIX.length)] : [],
  )
  const items = sessions.flatMap((sessionId) => loadUnsentSubmissions(store, sessionId, goingOut))
  counts.set(host, { version, items })
  return items
}

/**
 * A thread's messages still on this device after being sent, for its row; null when there are none. One that failed
 * needs the person: a send from the message box never goes again by itself.
 */
export function useUnsentMessages(taskId: string, host: string): WaitingSends | null {
  const read = () => unsentOn(host)
  const items = useSyncExternalStore(subscribe, read, read)
  return waitingSends(
    items
      .filter((item) => item.taskId === taskId)
      .map((item) => ({ sentAt: item.sentAt, attention: item.state === 'failed' })),
  )
}

/** Keeps the thread's sends the host has not taken, and forgets the entry once none is left. */
export function saveUnsentSubmissions(
  store: Store | null,
  sessionId: string,
  submissions: readonly PendingSubmission[],
): void {
  const unsent = submissions.filter((item) => item.state !== 'sent').slice(-MAX_ITEMS)
  for (const item of unsent) if (item.state === 'sending') begun.add(item.id)
  try {
    const before = store?.getItem(PREFIX + sessionId) ?? null
    const text = unsent.length ? JSON.stringify(unsent) : null
    if (text === before || (text && text.length > MAX_LENGTH)) return
    if (text) store?.setItem(PREFIX + sessionId, text)
    else store?.removeItem(PREFIX + sessionId)
    version++
    listeners.forEach((listener) => listener())
  } catch {
    // Storage that is full or unavailable leaves the message where it already is: in the open thread.
  }
}

/** Records how a send ended or changed, also when its thread is closed by then, so it never comes back as it was. */
export function settleUnsent(
  store: Store | null,
  sessionId: string,
  id: string,
  end: Partial<PendingSubmission>,
): void {
  saveUnsentSubmissions(
    store,
    sessionId,
    // Another message kept but not started yet was not cut off: saving it as failed would mark its row.
    loadUnsentSubmissions(store, sessionId, goingOut).map((item) => (item.id === id ? { ...item, ...end } : item)),
  )
}
