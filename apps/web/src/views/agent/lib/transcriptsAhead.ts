import { useEffect } from 'react'
import { ipcQueryKeyOn, queryClient } from '../../../dataQueries'
import { ownHostId } from '../../../hosts'
import { ramu } from '../../../ipc'
import { hotState } from '../../../lib/hotState'
import type { HostRuntime } from '../../../workspace/hostRuntime'
import { heldTranscript } from './heldTranscripts'
import { createReadAhead } from './readAhead'

/** The conversations of the threads listed in this window, read before they are opened. */
export const transcriptsAhead = hotState('transcriptsAhead', () =>
  createReadAhead({
    holds: (host, sessionId) => !!heldTranscript(host, sessionId),
    whenIdle: (run) =>
      'requestIdleCallback' in globalThis ? requestIdleCallback(() => run(), { timeout: 3000 }) : setTimeout(run),
  }),
)

/** Reads ahead from one host while its store is mounted. */
export function useTranscriptsAhead({ id: host, on }: HostRuntime) {
  useEffect(() => {
    // Not through the cached `invoke`, which keeps every answer for minutes: a tail is held once, bounded, and the
    // small records stay for as long as the window runs, as an opened thread's do.
    const invoke = ((method, ...args) =>
      host === ownHostId() ? ramu.invoke(method, ...args) : ramu.invokeOn(host, method, ...args)) as typeof ramu.invoke
    const kept = <T>(method: 'agent.list' | 'agent.get', id: string, read: () => Promise<T>) =>
      queryClient.fetchQuery({ queryKey: ipcQueryKeyOn(host, method, id), queryFn: read, gcTime: Infinity })
    return transcriptsAhead.follow(host, {
      sessions: (taskId) => kept('agent.list', taskId, () => Promise.resolve(invoke('agent.list', taskId))),
      session: (sessionId) => kept('agent.get', sessionId, () => Promise.resolve(invoke('agent.get', sessionId))),
      tail: (sessionId) => Promise.resolve(invoke('agent.tail', sessionId, 'later')),
      on,
    })
  }, [host, on])
}
