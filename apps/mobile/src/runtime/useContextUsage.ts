import { useEffect, useState } from 'react'
import type { ContextUsage } from '@ramu/shared/types'
import { useLatestStore, useStoreValue } from './store'

// Each thread's last reading per host, so its ring shows at once when the chat opens again instead of popping in.
const readings = new Map<string, ContextUsage>()
const slot = (computerId: string, sessionId: string | null) => `${computerId}\n${sessionId ?? ''}`

/** A thread's latest context reading, kept current while its host is online. */
export function useContextUsage(computerId: string, sessionId: string | null): ContextUsage | null {
  // Only whether the host is reachable redraws; the store itself is read when asking.
  const latest = useLatestStore()
  const [context, setReading] = useState<ContextUsage | null>(() => readings.get(slot(computerId, sessionId)) ?? null)
  const online = useStoreValue((store) => !!computerId && store.isOnline(computerId))
  useEffect(() => {
    const key = slot(computerId, sessionId)
    const setContext = (value: ContextUsage | null) => {
      if (value) readings.set(key, value)
      setReading(value)
    }
    setReading(readings.get(key) ?? null)
    if (!sessionId || !online) return
    let alive = true
    const store = latest()
    const read = () =>
      void store.invoke(computerId, 'agent.context', sessionId).then(
        (value) => {
          if (alive) setContext(value)
        },
        () => {},
      )
    read()
    const unwatch = store.watch(computerId, ['context:changed'], { 'context:changed': [sessionId] })
    const off = store.subscribe(computerId, (channel, payload) => {
      if (channel === 'context:changed' && payload.sessionId === sessionId) setContext(payload.context)
      if (channel === 'background:connection') read()
    })
    return () => {
      alive = false
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [computerId, sessionId, online] by design; the values it reads beyond these are current as of that run
  }, [computerId, sessionId, online])
  return context
}
