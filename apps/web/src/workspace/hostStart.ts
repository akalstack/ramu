import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PendingThreadStart } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../dataQueries'
import { useHost } from './HostProvider'

/** How often a thread the host is still starting asks again, until its agent runs or the start fails. */
const PENDING_POLL_MS = 1500

/**
 * Whether to ask the host if it is still starting a thread: when the thread has no conversation, and also while its
 * conversations are being read with none open here, so a thread that just began on a busy host shows its first message
 * instead of a load until that read ends.
 */
export const asksForHostStart = ({ read, sessions, opened }: { read: boolean; sessions: number; opened: number }) =>
  sessions === 0 && (read || opened === 0)

/**
 * The start of a thread the host began on its own (`thread.begin`) and has not finished: its first message and how far
 * it got. Asked only while the thread has no conversation; `onStarted` runs once the host's agent is running.
 */
export function useHostStart(taskId: string, enabled: boolean, onStarted: () => void): PendingThreadStart | null {
  const host = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'thread.pendingStart', taskId),
    queryFn: () => host.invoke('thread.pendingStart', taskId),
    enabled,
    refetchInterval: (state) => (state.state.data && state.state.data.state !== 'failed' ? PENDING_POLL_MS : false),
  })
  const data = enabled ? (query.data ?? null) : null
  const had = useRef(false)
  const started = useRef(onStarted)
  started.current = onStarted
  useEffect(() => {
    if (data) had.current = true
    else if (had.current) {
      had.current = false
      started.current()
    }
  }, [data])
  return data
}
