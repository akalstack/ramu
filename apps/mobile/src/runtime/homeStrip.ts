import { finishedSince, type NeedsYouChat, type NeedsYouModel } from '@ramu/shared/needsYou'

/** Ramu's home names the newest few running threads; the rest are one tap away on Work. */
export const HOME_RUNNING = 3

/**
 * What the strip above Ramu's chat shows, as on the desktop's home: the newest running threads, how many more run, and
 * how many finished since the last visit. What needs the person is counted on Needs you alone. `isRamuChat` leaves out
 * Ramu's own chats, which are on screen already. Null when nothing is going on, so a quiet day leaves the chat alone.
 */
export function homeStrip(
  model: Pick<NeedsYouModel, 'running' | 'completed'>,
  visit: number,
  isRamuChat: (chat: NeedsYouChat) => boolean,
) {
  const running = model.running.filter((chat) => !isRamuChat(chat))
  const finished = finishedSince(model, visit)
  if (!running.length && !finished) return null
  return {
    running: running.slice(0, HOME_RUNNING),
    more: Math.max(0, running.length - HOME_RUNNING),
    finished,
  }
}
