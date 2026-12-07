import type { RamuTopic, TopicFolder } from './types'

/** A topic a chat-app conversation talks to; Ramu's list keeps these under Channels, apart from the person's own topics. */
export function isChannelTopic(topic: Pick<RamuTopic, 'channels'>): boolean {
  return topic.channels.length > 0
}

/**
 * Ramu's list as the person sees it on the desktop and the phone: their own topics at the top level, each folder's
 * topics, and Channels, the chat-app groups' topics no folder holds. Each list keeps the host's order.
 */
export interface ListLayout {
  top: string[]
  folders: { id: string; topicIds: string[] }[]
  channels: string[]
}

export function listLayout(
  topics: readonly Pick<RamuTopic, 'id' | 'folderId' | 'channels'>[],
  folders: readonly Pick<TopicFolder, 'id'>[],
): ListLayout {
  const known = new Set(folders.map((folder) => folder.id))
  const inFolder = (topic: Pick<RamuTopic, 'folderId'>) =>
    topic.folderId && known.has(topic.folderId) ? topic.folderId : null
  return {
    top: topics.filter((topic) => !inFolder(topic) && !isChannelTopic(topic)).map((topic) => topic.id),
    folders: folders.map((folder) => ({
      id: folder.id,
      topicIds: topics.filter((topic) => inFolder(topic) === folder.id).map((topic) => topic.id),
    })),
    channels: topics.filter((topic) => !inFolder(topic) && isChannelTopic(topic)).map((topic) => topic.id),
  }
}
