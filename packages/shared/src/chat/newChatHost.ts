import { chatHostBlock, chatHostOf } from './conversations'

/** Where a new chat opens, and what that says about the hosts it would rather have used. */
export interface NewChatHost {
  host: string
  /** The host wanted first that cannot take a chat now, so the screen can say why another is used; null when none. */
  missed: string | null
  /** Used only while the remembered host cannot take a chat: sending here leaves the memory as it is. */
  standIn: boolean
}

/**
 * The host a new chat opens on: the first that is online with chats on, among the one asked for in that action, the one
 * whose New chat already holds unsent words, the one last used for a new chat on this device, the one the person is at,
 * then the rest in their order. Hosts merely looked at never count. When none can take a chat now, one that keeps chats
 * is still offered, the one asked for or at hand first; null while no host is known to keep them.
 */
export function newChatHost({
  hosts,
  online,
  inAppOn,
  asked = null,
  begun = null,
  remembered,
  here,
}: {
  /** Every paired host; one that is no longer paired is never used, whoever names it. */
  hosts: readonly string[]
  online: (host: string) => boolean
  /** Whether a host keeps chats in the app; undefined while unknown. */
  inAppOn: (host: string) => boolean | undefined
  /** The host named by the action itself: a list or window narrowed to it, or a link. */
  asked?: string | null
  begun?: string | null
  remembered: string | null
  /** The computer the person is on, or the phone's selected host. */
  here: string
}): NewChatHost | null {
  const blocked = (host: string) => chatHostBlock(online(host), inAppOn(host)) !== null
  // A host used for new chats before is trusted while its settings are still being read; any other must say it can.
  const known = (host: string) => host === remembered || host === begun || inAppOn(host) === true
  const order = [asked, begun, remembered, here, ...hosts].filter(
    (host): host is string => host !== null && hosts.includes(host),
  )
  const host = order.find((entry) => !blocked(entry) && known(entry)) ?? chatHostOf(hosts, inAppOn, asked ?? here)
  if (!host) return null
  const passed = order.slice(0, order.indexOf(host))
  return {
    host,
    missed: passed.find((entry) => (entry === asked || entry === remembered) && blocked(entry)) ?? null,
    standIn: passed.some((entry) => entry === remembered && blocked(entry)),
  }
}
