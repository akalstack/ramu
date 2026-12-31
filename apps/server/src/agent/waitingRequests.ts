import type { QueuedMessage } from '@ramu/shared/types'

/**
 * How many requests still go to the agent by themselves after the one it has now. One the person is editing holds up
 * everything behind it, an update joins another message, and one waiting for its branch may not go at all.
 */
export function requestsToCome(queued: readonly QueuedMessage[], sending: ReadonlySet<string>): number {
  const heldAt = queued.findIndex((message) => message.held)
  return (heldAt < 0 ? queued : queued.slice(0, heldAt)).filter(
    (message) => !message.joins && !message.waits && !message.whileWorking && !sending.has(message.id),
  ).length
}

/**
 * What the agent reads with a message about those that wait behind it: only how many, since they can still be edited or
 * taken back. `told` is what it was told last, so it hears of none only when it may have put checks off.
 */
export function waitingNote(count: number, told: number): string | null {
  if (!count && !told) return null
  return `<ramu-context>\nFrom Ramu, not from the person. ${
    count
      ? `Requests waiting in this thread after this one: ${count}. Put your checks off until the last one is done.`
      : 'No more requests are waiting in this thread. Any checks you put off are due now.'
  }\n</ramu-context>`
}
