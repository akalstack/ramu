// Ramu's list across every paired host. No React Native in here, so it is unit tested.
import { placeThread } from '@ramu/shared/navigation'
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
