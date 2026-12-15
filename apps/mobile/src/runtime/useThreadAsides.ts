import { useCallback, useEffect, useState } from 'react'
import type { Aside } from '@ramu/shared/types'
import { useStore } from './store'

/** A thread's asides, read from its host and again whenever the host says one changed. */
export function useThreadAsides(computerId: string | undefined, sessionId: string | undefined) {
  const store = useStore()
  const [asides, setAsides] = useState<Aside[]>([])
  const load = useCallback(async () => {
    if (!computerId || !sessionId) return []
    const read: Aside[] = await store.invoke(computerId, 'aside.list', sessionId)
    setAsides(read)
    return read
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [computerId, sessionId] by design; the store's invoke keeps one identity
  }, [computerId, sessionId])
  useEffect(() => {
    setAsides([])
    void load().catch(() => {})
    if (!computerId) return
    const unwatch = sessionId ? store.watch(computerId, ['aside:changed'], { 'aside:changed': [sessionId] }) : () => {}
    const off = store.subscribe(computerId, (channel, payload) => {
      if (channel === 'background:connection' || (channel === 'aside:changed' && payload.sessionId === sessionId))
        void load().catch(() => {})
    })
    return () => {
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, sessionId, load] by design; the store's watch and subscribe keep one identity
  }, [computerId, sessionId, load])
  return { asides, load }
}
