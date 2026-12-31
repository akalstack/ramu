import { useEffect, useState } from 'react'
import type { ChannelPeople } from '@ramu/shared/types'
import { useStoreFields } from './store'
import { useHostChanges } from './useHostChanges'

/** The people on a host's chat apps, read again when one changes; empty on a device that may not change them. */
export function usePeople(hostId: string) {
  const { invoke, isOnline } = useStoreFields((store) => ({ invoke: store.invoke, isOnline: store.isOnline }))
  const online = isOnline(hostId)
  const [people, setPeople] = useState<ChannelPeople | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changes, setChanges] = useState(0)
  useHostChanges(hostId, ['channels:changed'], () => setChanges((value) => value + 1))
  useEffect(() => {
    if (!online) return
    let current = true
    invoke(hostId, 'channels.people').then(
      (next) => {
        if (!current) return
        setPeople(next)
        setError(null)
      },
      (reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      current = false
    }
  }, [hostId, online, invoke, changes])
  return { people, error, online, put: setPeople }
}
