import { useEffect, useState } from 'react'
import type { NextMessageRoute } from '@ramu/shared/types'
import { useHost } from '../workspace/HostProvider'
import { onHostChanges } from '../workspace/hostChanges'
import { useHostRuntime } from '../workspace/workspace'

export type LimitRoute = Pick<NextMessageRoute, 'choice' | 'noFallback'>

/**
 * What the host says of a chat a usage limit holds: where one press can take it, and why no fallback does. Asked again
 * when `key` changes and when usage, logins or settings do. `sessionId` is null while no limit holds it.
 */
export function useLimitRoute(sessionId: string | null, key: string): LimitRoute | null {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [route, setRoute] = useState<LimitRoute | null>(null)
  useEffect(() => {
    if (!sessionId) return
    let current = true
    const load = () =>
      void invoke('agent.nextRoute', sessionId).then(
        (next) => current && setRoute(next),
        () => current && setRoute(null),
      )
    load()
    const off = onHostChanges(on, ['usage:changed', 'logins:changed', 'settings:changed'], load)
    return () => {
      current = false
      off()
      setRoute(null)
    }
  }, [sessionId, key, invoke, on])
  return route
}
