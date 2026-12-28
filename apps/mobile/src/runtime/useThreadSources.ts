import { useEffect, useState } from 'react'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { useLatestStore, useStoreValue } from './store'
import type { Chat } from './types'

/** One connector or skill the thread's agents used. */
export interface ThreadSource {
  kind: 'connector' | 'skill'
  name: string
}

/** The connectors and then the skills a thread's agents used; null until read and on an older host. */
export function useThreadSources(chat: Chat | undefined): ThreadSource[] | null {
  const latest = useLatestStore()
  const [sources, setSources] = useState<ThreadSources | null>(null)
  const computerId = chat?.computerId
  const taskId = chat?.taskId
  const online = useStoreValue((store) => !!computerId && store.isOnline(computerId))
  useEffect(() => {
    if (!online || !computerId || !taskId) return
    let current = true
    latest()
      .invoke(computerId, 'agent.sources', taskId)
      .then(
        (value) => current && setSources(value),
        () => undefined,
      )
    return () => {
      current = false
    }
  }, [online, computerId, taskId, latest])
  return (
    sources && [
      ...sources.connectors.map((name) => ({ kind: 'connector' as const, name })),
      ...sources.skills.map((name) => ({ kind: 'skill' as const, name })),
    ]
  )
}
