// Which messages still wait to reach their host, and how each reads meanwhile. No React Native in here, so it is unit
// tested.
import { WAIT_SHOW_DELAY_MS } from '@ramu/shared/chat/delayedStatus'
import { hostAway, sendNeedsPerson, waitingSends, type WaitingSends } from '@ramu/shared/chat/waitingSend'
import { uploadsLeft } from './messageUploads'
import type { OutboxItem } from './store'
import { goesAgain, holdsThread, outboxDelivered } from './transcript'
import type { Chat, ComputerStatus } from './types'

/** Whether a message waits for the person: refused, to be reviewed, or in doubt and not sent again by itself. */
export const outboxNeedsPerson = (item: OutboxItem): boolean =>
  item.state === 'refused' ||
  item.state === 'review' ||
  (item.state === 'uncertain' && sendNeedsPerson({ refused: false, goesAgain: goesAgain(item) }))

/**
 * What waits on each thread, for its row, which opens the thread where each can be edited or cancelled. One the host
 * has, or its thread already shows, is not counted. A thread not created yet is its own row, saying how it stands.
 */
export function queuedByThread(
  outbox: readonly OutboxItem[],
  chats: readonly Chat[],
): ReadonlyMap<string, WaitingSends> {
  const mine = new Map<string, { sentAt: number; attention: boolean }[]>()
  for (const item of outbox) {
    if (item.kind === 'chat' || item.state === 'accepted') continue
    const chat = chats.find((chat) => chat.id === item.chatId)
    if (chat && outboxDelivered(item, chat)) continue
    const sends = mine.get(item.chatId) ?? []
    sends.push({ sentAt: item.createdAt, attention: outboxNeedsPerson(item) })
    mine.set(item.chatId, sends)
  }
  return new Map([...mine].map(([id, sends]) => [id, waitingSends(sends)!]))
}

/** Whether a message has been on its way long enough to say so, counted from when it was sent as on its row. */
const lasted = (item: OutboxItem, now: number) => now - item.createdAt >= WAIT_SHOW_DELAY_MS

/**
 * Whether a message is being sent again by itself for long enough to say so. It keeps saying it from one try to the
 * next, so its line does not change with each.
 */
export const outboxTryingAgain = (item: OutboxItem, now = Date.now()): boolean =>
  lasted(item, now) &&
  (item.state === 'uncertain'
    ? goesAgain(item)
    : (item.state === 'sending' || item.state === 'waiting') && (item.resent ?? 0) > 0)

/**
 * Whether a message still on the phone reads as sent: the host has it, or it is on its way there. A short drop, with
 * the host reconnecting or the message sent again by itself, does not show until it has lasted. One open in the message
 * box waits in its place, and one held back by another in its thread (`blocked`, see `outboxBlocked`) waits for it, so
 * each reads as waiting even with the host there.
 */
export function outboxDelivering(
  item: OutboxItem,
  status: ComputerStatus | undefined,
  viewOnly: boolean,
  blocked = false,
  now = Date.now(),
): boolean {
  if (item.state === 'accepted') return true
  if (viewOnly || item.held || blocked || uploadsLeft(item).length || outboxTryingAgain(item, now)) return false
  if (status !== 'online' && (hostAway(status) || lasted(item, now))) return false
  return item.state === 'sending' || item.state === 'waiting' || (item.state === 'uncertain' && goesAgain(item))
}

/** Whether a message waits for one in front of it in its thread that does not read as on its way. */
export function outboxBlocked(
  outbox: readonly OutboxItem[],
  item: OutboxItem,
  status: ComputerStatus | undefined,
  now = Date.now(),
): boolean {
  const at = outbox.findIndex((other) => other.id === item.id)
  return outbox
    .slice(0, Math.max(0, at))
    .some(
      (other) =>
        other.chatId === item.chatId &&
        (holdsThread(other) || outboxTryingAgain(other, now)) &&
        !outboxDelivering(other, status, false, false, now),
    )
}
