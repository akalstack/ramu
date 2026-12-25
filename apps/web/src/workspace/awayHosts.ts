import { useSyncExternalStore } from 'react'
import { awayHosts, type HostLinkKind } from '@ramu/shared/offlineHosts'
import type { ComputerStatus } from '@ramu/shared/types'

const tracker = awayHosts()

const LINK: Partial<Record<ComputerStatus, HostLinkKind>> = {
  connected: 'up',
  connecting: 'connecting',
  offline: 'down',
}

type Host = { id: string; status: ComputerStatus }
const read = (hosts: readonly Host[]) =>
  tracker.read(hosts.map(({ id, status }) => ({ id, link: LINK[status] ?? 'closed' })))

/** Notes where every host stands as it changes, so a page opened just after a drop still gives the host its time. */
export const noteHostLinks = (hosts: readonly Host[]) => void read(hosts)

/** Which of these hosts count as offline: not one that just dropped, nor one coming and going while it is retried. */
export function useAwayHosts(hosts: readonly Host[]): ReadonlySet<string> {
  const ids = useSyncExternalStore(
    tracker.subscribe,
    () => read(hosts),
    () => read(hosts),
  )
  return new Set(ids ? ids.split('\n') : [])
}
