// Ramu's list across every paired host. No React Native in here, so it is unit tested.
import { placeThread } from '@ramu/shared/navigation'
import { listLayout } from '@ramu/shared/topicList'
import type { RamuTopic, TopicFolder } from '@ramu/shared/types'
import type { Chat, Computer } from './types'

/** One host in Ramu's list. */
export interface RamuHost {
  id: string
  name: string
  online: boolean
  /** Chats there with something waiting on the person, shown on the host's heading. */
  needs: number
}

/**
 * The hosts Ramu's list covers, in order: the selected host first, then the others that are online, then those that are
 * not, each in pairing order. A revoked pairing is left out, since nothing there can be read any more.
 */
export function ramuHosts(input: {
  computers: readonly Pick<Computer, 'id' | 'name' | 'status'>[]
  selected: string
  needs: (computerId: string) => number
}): RamuHost[] {
  const rank = (pc: Pick<Computer, 'id' | 'status'>) => (pc.id === input.selected ? 0 : pc.status === 'online' ? 1 : 2)
  return input.computers
    .filter((pc) => pc.status !== 'revoked')
    .sort((a, b) => rank(a) - rank(b))
    .map((pc) => ({ id: pc.id, name: pc.name, online: pc.status === 'online', needs: input.needs(pc.id) }))
}

/**
 * The route to one of Ramu's chats (`key` is a topic id, or the main chat's), on the host it belongs to. The host goes
 * with it so a chat from another host's group reads and sends there, whichever host is selected.
 */
export const ramuChatRoute = (key: string, computerId: string, details = false) => ({
  pathname: '/topic/[key]' as const,
  params: { key, host: computerId, ...(details ? { details: '1' } : {}) },
})

/**
 * Where a thread with no place of its own opens (a notification, a banner, search): over the tab on screen, so Back
 * returns there. A Ramu conversation is never a thread screen; it opens as its chat in Ramu, where `mainChat` is the
 * main chat's key.
 */
export function homeRoute(chat: Pick<Chat, 'id' | 'kind' | 'topic' | 'computerId'>, mainChat: string) {
  const conversation = chat.kind === 'ramu-chat' ? { topicId: chat.topic?.id ?? null } : undefined
  const placement = placeThread({
    thread: { taskId: chat.id, ...(conversation ? { conversation } : {}) },
    origin: { kind: 'none' },
  })
  if (placement.center === 'ramu-chat') return ramuChatRoute(placement.topicId ?? mainChat, chat.computerId)
  return { pathname: '/chat/[id]' as const, params: { id: chat.id } }
}

/** The host a Ramu chat route opens on: the one it names, else the selected one; null once neither is paired. */
export function ramuChatHost(
  param: string | undefined,
  computers: readonly Pick<Computer, 'id'>[],
  selected: string,
): string | null {
  const id = param || selected
  return computers.some((pc) => pc.id === id) ? id : null
}

/** What Ramu's list last read of one host: its topics and folders. */
export interface HostTopics {
  host: string
  topics: readonly Pick<RamuTopic, 'id' | 'folderId' | 'channels'>[]
  folders: readonly Pick<TopicFolder, 'id' | 'title'>[]
}

/** One row of Ramu's merged list: a host's main chat, one of its topics, or New topic (on the lead host only). */
export type RamuListRow =
  { kind: 'main'; host: string } | { kind: 'topic'; host: string; id: string } | { kind: 'new'; host: string }

/**
 * Ramu's chats on every paired host in one list, with no host to switch: the lead host's main chat, its own topics and
 * New topic (when `canCreate`), then each other host's main chat and own topics, in `ramuHosts` order. Folders follow,
 * each host's in its order, then one Channels section holding every host's chat-app topics. Empty folders are left out.
 */
export function ramuListSections(
  hosts: readonly HostTopics[],
  canCreate: boolean,
): {
  top: RamuListRow[]
  folders: { host: string; id: string; title: string; rows: RamuListRow[] }[]
  channels: RamuListRow[]
} {
  const top: RamuListRow[] = []
  const folders: { host: string; id: string; title: string; rows: RamuListRow[] }[] = []
  const channels: RamuListRow[] = []
  hosts.forEach((entry, index) => {
    const layout = listLayout(entry.topics, entry.folders)
    const topic = (id: string): RamuListRow => ({ kind: 'topic', host: entry.host, id })
    top.push({ kind: 'main', host: entry.host }, ...layout.top.map(topic))
    if (index === 0 && canCreate) top.push({ kind: 'new', host: entry.host })
    for (const folder of layout.folders)
      if (folder.topicIds.length)
        folders.push({
          host: entry.host,
          id: folder.id,
          title: entry.folders.find((known) => known.id === folder.id)?.title ?? '',
          rows: folder.topicIds.map(topic),
        })
    channels.push(...layout.channels.map(topic))
  })
  return { top, folders, channels }
}
