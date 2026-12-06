import type { RamuTopic, TopicFolder, TopicLayout } from '@ramu/shared/types'
import { isChannelTopic } from './channelTopics'

/**
 * Ramu's list as the person sees it: their own topics at the top level, each folder's topics, and Channels, the
 * chat-app groups' topics no folder holds. Each list keeps the host's order.
 */
export interface ListLayout {
  top: string[]
  folders: { id: string; topicIds: string[] }[]
  channels: string[]
}

/** Where a dragged topic was let go: on another topic, on a folder, or on the top level's empty space. */
export type TopicDrop = { kind: 'topic'; id: string } | { kind: 'folder'; id: string } | { kind: 'top' }

export function listLayout(topics: RamuTopic[], folders: TopicFolder[]): ListLayout {
  const known = new Set(folders.map((folder) => folder.id))
  const inFolder = (topic: RamuTopic) => (topic.folderId && known.has(topic.folderId) ? topic.folderId : null)
  return {
    top: topics.filter((topic) => !inFolder(topic) && !isChannelTopic(topic)).map((topic) => topic.id),
    folders: folders.map((folder) => ({
      id: folder.id,
      topicIds: topics.filter((topic) => inFolder(topic) === folder.id).map((topic) => topic.id),
    })),
    channels: topics.filter((topic) => !inFolder(topic) && isChannelTopic(topic)).map((topic) => topic.id),
  }
}

/** The order and folders the host keeps for a layout: every topic, in the order the list shows them. */
export function arrangement(layout: ListLayout): TopicLayout {
  return {
    folderIds: layout.folders.map((folder) => folder.id),
    topics: [
      ...layout.top.map((id) => ({ id, folderId: null })),
      ...layout.folders.flatMap((folder) => folder.topicIds.map((id) => ({ id, folderId: folder.id }))),
      ...layout.channels.map((id) => ({ id, folderId: null })),
    ],
  }
}

type Place = { folder: string } | 'top' | 'channels'

function placeOf(layout: ListLayout, topicId: string): Place | null {
  if (layout.top.includes(topicId)) return 'top'
  if (layout.channels.includes(topicId)) return 'channels'
  const folder = layout.folders.find((entry) => entry.topicIds.includes(topicId))
  return folder ? { folder: folder.id } : null
}

function listAt(layout: ListLayout, place: Place): string[] {
  if (place === 'top') return layout.top
  if (place === 'channels') return layout.channels
  return layout.folders.find((folder) => folder.id === place.folder)?.topicIds ?? []
}

function withList(layout: ListLayout, place: Place, list: string[]): ListLayout {
  if (place === 'top') return { ...layout, top: list }
  if (place === 'channels') return { ...layout, channels: list }
  return {
    ...layout,
    folders: layout.folders.map((folder) => (folder.id === place.folder ? { ...folder, topicIds: list } : folder)),
  }
}

const samePlace = (a: Place, b: Place) =>
  typeof a === 'string' || typeof b === 'string' ? a === b : a.folder === b.folder

/**
 * The layout after a topic is dropped, or null when nothing changes. A topic dropped on another takes its place in
 * that list; on a folder it goes last in it. Outside a folder, a chat-app group's topic always returns to Channels and
 * the person's own topics never go there.
 */
export function dropTopic(
  layout: ListLayout,
  topicId: string,
  drop: TopicDrop,
  channel: (topicId: string) => boolean,
): ListLayout | null {
  const from = placeOf(layout, topicId)
  if (!from || (drop.kind === 'topic' && drop.id === topicId)) return null
  const loose: Place = channel(topicId) ? 'channels' : 'top'
  let to: Place
  if (drop.kind === 'folder') to = { folder: drop.id }
  else if (drop.kind === 'top') to = loose
  else {
    const over = placeOf(layout, drop.id)
    if (!over) return null
    to = over === 'top' || over === 'channels' ? loose : over
  }
  if (typeof to !== 'string' && !layout.folders.some((folder) => folder.id === to.folder)) return null
  const source = listAt(layout, from)
  const rest = source.filter((id) => id !== topicId)
  if (samePlace(from, to)) {
    // Dropped on a topic in its own list, it takes that topic's place, as a list reorder does.
    if (drop.kind !== 'topic' || !rest.includes(drop.id)) return null
    const next = [...rest]
    next.splice(source.indexOf(drop.id), 0, topicId)
    return next.every((id, index) => id === source[index]) ? null : withList(layout, from, next)
  }
  const target = [...listAt(layout, to)]
  const at = drop.kind === 'topic' ? target.indexOf(drop.id) : -1
  target.splice(at < 0 ? target.length : at, 0, topicId)
  return withList(withList(layout, from, rest), to, target)
}

/** The layout after a folder is dropped on another folder, taking its place, or null when nothing changes. */
export function dropFolder(layout: ListLayout, folderId: string, overId: string): ListLayout | null {
  const ids = layout.folders.map((folder) => folder.id)
  const from = ids.indexOf(folderId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return null
  const folders = [...layout.folders]
  const [moved] = folders.splice(from, 1)
  folders.splice(to, 0, moved!)
  return { ...layout, folders }
}

/** Topics in the order and folders of a layout, for showing a drop before the host answers. */
export function arrangedTopics(topics: RamuTopic[], layout: ListLayout): RamuTopic[] {
  const byId = new Map(topics.map((topic) => [topic.id, topic]))
  return arrangement(layout).topics.flatMap(({ id, folderId }) => {
    const topic = byId.get(id)
    if (!topic) return []
    const { folderId: _previous, ...rest } = topic
    return [folderId ? { ...rest, folderId } : rest]
  })
}
