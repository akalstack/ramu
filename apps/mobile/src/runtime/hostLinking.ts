import { useMemo } from 'react'
import type { LinkTransport } from '@ramu/shared/hostLinkFlow'
import type { KnownPeerHost } from '@ramu/shared/hostLinks'
import { useLatestStore } from './store'
import type { Computer } from './types'

type Call = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** A host of this phone's, as the shared link rules read it. */
export const peerHost = (host: Computer): KnownPeerHost => ({
  id: host.id,
  name: host.name,
  url: host.address,
  status: host.status,
  ...(host.hostId ? { hostId: host.hostId } : {}),
  ...(host.routes ? { routes: host.routes } : {}),
})

/** How the shared link flow reaches hosts from this phone. Each host checks what this phone may change. */
export function useLinkTransport(): LinkTransport {
  const latest = useLatestStore()
  return useMemo(
    () => ({
      call: ((hostId, method, ...args) =>
        (latest().invoke as unknown as Call)(hostId, method, ...args)) as LinkTransport['call'],
      onLinkCode: (hostId, listener) =>
        latest().subscribe(hostId, (channel, payload) => {
          if (channel !== 'network:linking') return
          const { listedId, code } = payload as { listedId: string; code: string }
          listener(listedId, code)
        }),
    }),
    [latest],
  )
}
