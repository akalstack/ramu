import { useQuery } from '@tanstack/react-query'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'

export const channelsKey = (host: string) => ipcQueryKeyOn(host, 'channels.list')

/** A linked chat app's kind on a host, so its conversations show that app's mark. */
export function useChannelKind(host: string, id: string, enabled: boolean): ChannelKind | undefined {
  const channels = useQuery({
    queryKey: channelsKey(host),
    queryFn: () => queryInvokerFor(host)('channels.list'),
    enabled,
    staleTime: 5 * 60_000,
  })
  return channels.data?.channels.find((channel) => channel.id === id)?.kind
}
