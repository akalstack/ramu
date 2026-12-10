import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import type { ChannelService } from './service'

/**
 * The chat ids a server or skill may be kept to: each linked chat app's, and the chats inside the app, whether or not
 * Chat in Ramu is on now. Undefined on a host without chat apps, which checks nothing.
 */
export function chatPlaces(channels: Pick<ChannelService, 'list'> | undefined): string[] | undefined {
  return channels && [...channels.list().map((channel) => channel.id), IN_APP_CHAT_ID]
}
