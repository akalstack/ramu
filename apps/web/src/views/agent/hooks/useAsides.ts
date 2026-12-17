import { useEffect, useState } from 'react'
import type { Aside } from '@ramu/shared/types'
import { useHost } from '../../../workspace/HostProvider'
import { useHostRuntime } from '../../../workspace/workspace'

/** The asides of a chat, kept current as the host answers them. */
export function useAsides(sessionId: string) {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [asides, setAsides] = useState<Aside[]>([])
  useEffect(() => {
    let cancelled = false
    setAsides([])
    void invoke('aside.list', sessionId).then(
      (list) => {
        if (!cancelled) setAsides(list)
      },
      () => {},
    )
    const off = on('aside:changed', ({ sessionId: changedSessionId, aside, asideId }) => {
      if (changedSessionId !== sessionId) return
      setAsides((current) =>
        aside
          ? [...current.filter((entry) => entry.id !== aside.id), aside].sort((a, b) => a.createdAt - b.createdAt)
          : current.filter((entry) => entry.id !== asideId),
      )
    })
    return () => {
      cancelled = true
      off()
    }
  }, [sessionId, invoke, on])
  return asides
}
