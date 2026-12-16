import { useQuery } from '@tanstack/react-query'
import { administerRefusal } from '@ramu/shared/devicePermissions'
import { invokeUncachedOn } from '../ipc'
import { useHost } from '../workspace/HostProvider'

/**
 * Whether this device may set up a host's accounts, keys and connections, and the words for why not: the reason the
 * host gives (view-only, an unencrypted connection, a missing permission), or the general rule from an older host. Every
 * screen that turns those changes off reads the same answer, so each one says the same thing.
 */
export function useAdminister(host?: string) {
  const own = useHost().id
  const hostId = host ?? own
  const status = useQuery({
    queryKey: ['ipc', hostId, 'mcpConnectors.status'],
    queryFn: () => invokeUncachedOn(hostId, 'mcpConnectors.status'),
  })
  return {
    hostId,
    /** Undefined until the host has answered. */
    canAdminister: status.data?.canAdminister,
    block: status.data?.administerBlock,
    note: administerRefusal(status.data?.administerBlock),
  }
}
