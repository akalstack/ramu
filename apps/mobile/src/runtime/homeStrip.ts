import { finishedSince, type NeedsYouChat, type NeedsYouModel } from '@ramu/shared/needsYou'

/**
 * The counts an empty home chat opens on: what needs the person, what runs besides Ramu's own chats and what finished
 * since the last visit. Zero counts are left for the caller to drop.
 */
export function homeTodayCounts(
  model: Pick<NeedsYouModel, 'running' | 'completed' | 'needsYou'>,
  visit: number,
  isRamuChat: (chat: NeedsYouChat) => boolean,
) {
  return {
    needsYou: model.needsYou,
    running: model.running.filter((chat) => !isRamuChat(chat)).length,
    finished: finishedSince(model, visit),
  }
}
