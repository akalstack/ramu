import type { RamuTopic, TopicFolder, TopicLayout } from './types'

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

/**
 * The host's arrangement with one topic moved to the end of `folderId`, or of the top level when null; everything else
 * keeps its place. A Topic details sheet's Folder choice sends it as `ramuChat.topicArrange` takes it.
 */
export function topicMovedTo(layout: ListLayout, topicId: string, folderId: string | null): TopicLayout {
  const without = (ids: string[]) => ids.filter((id) => id !== topicId)
  const top = without(layout.top)
  const folders = layout.folders.map((folder) => ({
    id: folder.id,
    topicIds: folder.id === folderId ? [...without(folder.topicIds), topicId] : without(folder.topicIds),
  }))
  if (!folderId || !folders.some((folder) => folder.id === folderId)) top.push(topicId)
  return {
    folderIds: folders.map((folder) => folder.id),
    topics: [
      ...top.map((id) => ({ id, folderId: null })),
      ...folders.flatMap((folder) => folder.topicIds.map((id) => ({ id, folderId: folder.id }))),
      ...without(layout.channels).map((id) => ({ id, folderId: null })),
    ],
  }
}
