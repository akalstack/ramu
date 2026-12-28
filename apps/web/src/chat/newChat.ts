import { useEffect, useSyncExternalStore } from 'react'
import { newChatHost, type NewChatHost } from '@ramu/shared/chat/newChatHost'
import { deviceStorage } from '../deviceStorage'
import { ownHostId } from '../hosts'
import { ramuHosts } from '../navigation/hostGroups'
import { useInAppChatHosts } from '../navigation/SidebarChats'
import { useThreadFilters } from '../sidebar/threadFilters'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { NEW_CHAT } from '../workspace/workspaceModel'

/** The host last used for a new chat, on this device only: looking at other hosts' work never changes it. */
const HOST_KEY = 'ramu.new-chat-host'

/** The New chat opened last in this window, and whether it holds anything unsent. */
interface OpenedChat extends NewChatHost {
  begun: boolean
}
let opened: OpenedChat | null = null
const listeners = new Set<() => void>()
const setOpened = (next: OpenedChat | null) => {
  opened = next
  for (const listener of listeners) listener()
}

/** Notes that New chat opens on `host` because the person chose it or continues a chat there. */
export const openedChatOn = (host: string) => setOpened({ host, missed: null, standIn: false, begun: false })

/** Picked in New chat's host menu: new chats start there from now on. */
export function pickChatHost(host: string): void {
  deviceStorage.setItem(HOST_KEY, host)
  openedChatOn(host)
}

/** A new chat's first message went to `host`: remembered, unless it only stood in for the remembered one. */
export function chatSentOn(host: string): void {
  if (!(opened?.host === host && opened.standIn)) deviceStorage.setItem(HOST_KEY, host)
  setOpened(null)
}

/**
 * For New chat's screen on `host`: keeps whether it holds anything unsent, so New chat comes back to it, and returns the
 * host it was meant for when that one could not take it.
 */
export function useOpenedChat(host: string, begun: boolean): string | null {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => opened,
    () => opened,
  )
  useEffect(() => {
    // While another host's New chat is on its way, this screen is the one being left.
    if (!opened) setOpened({ host, missed: null, standIn: false, begun })
    else if (opened.host === host && opened.begun !== begun) setOpened({ ...opened, begun })
  }, [host, begun])
  return current?.host === host ? current.missed : null
}

/**
 * The host a project started from an issue opens on: where a new one opens, whatever another draft waits on, among the
 * hosts `takes` says can. Null while none can.
 */
export function useIssueProjectHost(takes: (host: string) => boolean | undefined): string | null {
  const computers = useComputers()
  const own = ownHostId()
  const paired = computers?.computers ?? []
  const filter = useThreadFilters().host
  const listed = ramuHosts(paired, own).map((computer) => computer.id)
  const hosts = listed.length ? listed : [own]
  const place = newChatHost({
    hosts,
    online: (host) => host === own || paired.find((computer) => computer.id === host)?.status === 'connected',
    inAppOn: takes,
    asked: computers?.scope ?? (filter && hosts.includes(filter) ? filter : null),
    remembered: deviceStorage.getItem(HOST_KEY),
    here: own,
  })
  return place && takes(place.host) !== false ? place.host : null
}

/** Opens New project on one of `hosts` the person picked, with what is unsent there still in its box; `takes` says which can. */
export function useStartProjectOn(hosts: readonly string[]): {
  takes(host: string): boolean
  start(host: string): void
} {
  const { select } = useHostSelection()
  const inAppOn = useInAppChatHosts(hosts)
  return {
    takes: (host) => inAppOn(host) === true,
    start: (host) => {
      openedChatOn(host)
      select(host, { kind: 'new', projectId: NEW_CHAT })
    },
  }
}

/** Opens New chat where a new chat starts (`newChatHost`); undefined while no host keeps chats in the app. */
export function useStartChat(): (() => void) | undefined {
  const computers = useComputers()
  const { select } = useHostSelection()
  const filter = useThreadFilters().host
  const own = ownHostId()
  const paired = computers?.computers ?? []
  const listed = ramuHosts(paired, own).map((computer) => computer.id)
  const hosts = listed.length ? listed : [own]
  const inAppOn = useInAppChatHosts(hosts)
  const where = () =>
    newChatHost({
      hosts,
      online: (host) => host === own || paired.find((computer) => computer.id === host)?.status === 'connected',
      inAppOn,
      asked: computers?.scope ?? (filter && hosts.includes(filter) ? filter : null),
      begun: opened?.begun ? opened.host : null,
      remembered: deviceStorage.getItem(HOST_KEY),
      here: own,
    })
  // A host that was removed is forgotten, so pairing it again later does not bring new chats back to it.
  const pairedIds = computers ? hosts.join('\n') : null
  useEffect(() => {
    const remembered = deviceStorage.getItem(HOST_KEY)
    if (pairedIds !== null && remembered && !pairedIds.split('\n').includes(remembered))
      deviceStorage.removeItem(HOST_KEY)
  }, [pairedIds])
  if (!where()) return undefined
  return () => {
    // Read when pressed: another window, or New chat itself, may have changed what counts since this was drawn.
    const next = where()
    if (!next) return
    if (!(opened?.begun && opened.host === next.host)) setOpened({ ...next, begun: false })
    select(next.host, { kind: 'new', projectId: NEW_CHAT })
  }
}
