import { useSyncExternalStore } from 'react'
import { awayHosts } from '@ramu/shared/offlineHosts'
import type { Computer } from './types'

const tracker = awayHosts()

type Host = Pick<Computer, 'id' | 'status'>
// A status here is Offline only once a dropped host has had its time to come back (`failureStatus`).
const read = (hosts: readonly Host[]) =>
  tracker.read(
    hosts.map(({ id, status }) => ({
      id,
      link: status === 'online' ? 'up' : status === 'connecting' ? 'connecting' : 'closed',
    })),
  )

/** Which of these hosts count as offline: one stays so while Try again connects, until it answers. */
export function useAwayHosts(hosts: readonly Host[]): ReadonlySet<string> {
  const ids = useSyncExternalStore(
    tracker.subscribe,
    () => read(hosts),
    () => read(hosts),
  )
  return new Set(ids ? ids.split('\n') : [])
}
