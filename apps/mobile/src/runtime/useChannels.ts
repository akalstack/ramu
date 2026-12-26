import { useCallback, useEffect, useState } from 'react'
import type { ChannelInfo, ChannelsSummary } from '@ramu/shared/types'
import { useStoreFields } from './store'
import { useHostChanges } from './useHostChanges'

/** A host's chat apps, read again when one changes there; null while loading, offline or refused. */
export function useChannels(hostId: string) {
  const { invoke, isOnline } = useStoreFields((store) => ({ invoke: store.invoke, isOnline: store.isOnline }))
  const online = isOnline(hostId)
  const [summary, setSummary] = useState<ChannelsSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changes, setChanges] = useState(0)
  useHostChanges(hostId, ['channels:changed'], () => setChanges((value) => value + 1))
  useEffect(() => {
    if (!online) return
    let current = true
    invoke(hostId, 'channels.list').then(
      (next) => {
        if (!current) return
        setSummary(next)
        setError(null)
      },
      (reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      current = false
    }
  }, [hostId, online, invoke, changes])
  /** Shows an app as the host just answered, before the next read. */
  const put = useCallback(
    (next: ChannelInfo) =>
      setSummary(
        (list) =>
          list && {
            ...list,
            channels: list.channels.some((entry) => entry.id === next.id)
              ? list.channels.map((entry) => (entry.id === next.id ? next : entry))
              : [...list.channels, next],
          },
      ),
    [],
  )
  return { summary, error, online, put }
}
