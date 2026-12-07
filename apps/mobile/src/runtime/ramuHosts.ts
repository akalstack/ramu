// Ramu's list across every paired host. No React Native in here, so it is unit tested.
import { placeThread } from '@ramu/shared/navigation'
import type { Chat, Computer } from './types'

/** The device setting (kept in drafts) that remembers which hosts' groups the person opened or closed in Ramu's list. */
export const RAMU_HOSTS_OPEN_KEY = 'ramu-hosts-open'

/** One host's part of Ramu's list. */
export interface RamuHostGroup {
  id: string
  name: string
  online: boolean
  /** Chats there with something waiting on the person; a closed group shows the count on its heading. */
  needs: number
  open: boolean
}

/**
 * The hosts Ramu's list shows, in order: the selected host first, then the others that are online, then those that are
 * not, each in pairing order. A revoked pairing is left out, since nothing there can be read any more.
 *
 * With a single host its list is always open and drawn without a heading. Otherwise the person's own choice for a host
 * wins; without one the selected host is open and another opens only when something there needs the person, so the
 * list stays short. A host that is not online, other than the first, stays closed: there is nothing to read.
 */
export function ramuHostGroups(input: {
  computers: readonly Pick<Computer, 'id' | 'name' | 'status'>[]
  selected: string
  needs: (computerId: string) => number
  saved: Readonly<Record<string, boolean>>
}): RamuHostGroup[] {
  const rank = (pc: Pick<Computer, 'id' | 'status'>) => (pc.id === input.selected ? 0 : pc.status === 'online' ? 1 : 2)
  const hosts = input.computers.filter((pc) => pc.status !== 'revoked').sort((a, b) => rank(a) - rank(b))
  // The first host leads even when the selected one was revoked, so the list never opens with every group closed.
  const lead = hosts[0]?.id
  return hosts.map((pc) => {
    const online = pc.status === 'online'
    const needs = input.needs(pc.id)
    const leads = pc.id === lead
    const open = hosts.length === 1 || (!online && !leads ? false : (input.saved[pc.id] ?? (leads || needs > 0)))
    return { id: pc.id, name: pc.name, online, needs, open }
  })
}

/** The person's open-or-closed choices as kept in drafts; anything unreadable counts as no choice. */
export function savedHostsOpen(raw: string | undefined): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
    )
  } catch {
    return {}
  }
}

/** The kept choices with one host's group opened or closed, ready to save back to drafts. */
export const withHostOpen = (raw: string | undefined, computerId: string, open: boolean): string =>
  JSON.stringify({ ...savedHostsOpen(raw), [computerId]: open })

/**
 * The route to one of Ramu's chats (`key` is a topic id, or the main chat's), on the host it belongs to. The host goes
 * with it so a chat from another host's group reads and sends there, whichever host is selected.
 */
export const ramuChatRoute = (key: string, computerId: string) => ({
  pathname: '/topic/[key]' as const,
  params: { key, host: computerId },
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
