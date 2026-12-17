import { useEffect, useMemo, useState } from 'react'
import { groupSourceCalls, type SourceCall, type SourceGroup } from '@ramu/shared/chat/threadSources'
import { useHost } from './HostProvider'

/**
 * The calls a thread made to connectors' tools and to skills, grouped by connector; null while they are read. They are
 * read again when `refresh` changes (the thread's activity), so a call made while the list is open shows up.
 */
export function useSourceGroups(taskId: string, refresh?: unknown): SourceGroup[] | null {
  const { invoke } = useHost()
  const [calls, setCalls] = useState<SourceCall[] | null>(null)
  useEffect(() => {
    let disposed = false
    void invoke('agent.sourceCalls', taskId).then(
      (value) => !disposed && setCalls(value),
      () => !disposed && setCalls([]),
    )
    return () => {
      disposed = true
    }
  }, [invoke, taskId, refresh])
  return useMemo(() => (calls ? groupSourceCalls(calls) : null), [calls])
}
