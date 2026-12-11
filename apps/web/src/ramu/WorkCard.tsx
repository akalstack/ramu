import { useQuery } from '@tanstack/react-query'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHost } from '../workspace/HostProvider'

/** A thread's card read from the current host, again every few seconds while it works or waits. */
export function useThreadCard(threadId: string | null) {
  const host = useHost()
  return useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'threads.card', threadId),
    queryFn: () => queryInvokerFor(host.id)('threads.card', threadId!),
    enabled: !!threadId && host.status !== 'offline',
    // The host does not announce card changes, so a working thread is read again every few seconds.
    refetchInterval: (query) => {
      const data = query.state.data
      return data && 'card' in data && (data.card.working || data.card.state === 'needs-input' || data.card.hold)
        ? 4_000
        : 30_000
    },
  })
}
