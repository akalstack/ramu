// Which messages still wait to reach their host. No React Native in here, so it is unit tested.
import type { ComputerStatus } from './types'
import type { OutboxItem } from './store'

/**
 * A message being delivered to a connected host is in the outbox for a moment; only stuck ones (its host away, in
 * doubt or refused) are worth a mark.
 */
export const waitingOutbox = (
  outbox: readonly OutboxItem[],
  hosts: readonly { id: string; status: ComputerStatus }[],
): OutboxItem[] =>
  outbox.filter(
    (item) =>
      item.state !== 'accepted' &&
      (item.state === 'uncertain' ||
        item.state === 'refused' ||
        hosts.find((host) => host.id === item.computerId)?.status !== 'online'),
  )

/**
 * How many wait on each thread, for its row, which opens the thread where each can be edited or cancelled; `attention`
 * when one was refused or may not have arrived. A thread not created yet is its own row, saying it waits to send.
 */
export function queuedByThread(
  waiting: readonly OutboxItem[],
): ReadonlyMap<string, { count: number; attention: boolean }> {
  const queued = new Map<string, { count: number; attention: boolean }>()
  for (const item of waiting) {
    if (item.kind === 'chat') continue
    const known = queued.get(item.chatId) ?? { count: 0, attention: false }
    queued.set(item.chatId, {
      count: known.count + 1,
      attention: known.attention || item.state === 'uncertain' || item.state === 'refused',
    })
  }
  return queued
}
