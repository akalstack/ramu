import { useEffect } from 'react'
import { ipcQueryKeyOn, queryClient } from '../../../dataQueries'
import { ownHostId } from '../../../hosts'
import { ramu } from '../../../ipc'
import { hotState } from '../../../lib/hotState'
import type { HostRuntime } from '../../../workspace/hostRuntime'
import { positionSent, type TranscriptPage } from '@ramu/shared/transcriptPage'
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'
import { heldTranscript } from './heldTranscripts'
import { keptThreads } from './keptThreads'
import { createReadAhead } from './readAhead'

/** Hosts whose version gives no pages: their threads are read whole. */
export const unpaged = new Set<string>()

const newest = new Map<string, Promise<TranscriptPage>>()
/** Another host's newest page of a thread, read once when it is opened while it is being read ahead. */
export function newestPage(host: string, sessionId: string, read: () => Promise<TranscriptPage>) {
  if (host === ownHostId()) return read()
  const key = JSON.stringify([host, sessionId])
  const going = newest.get(key)
  if (going) return going
  const page = read().finally(() => newest.delete(key))
  newest.set(key, page)
  return page
}

/** The conversations of the threads listed in this window, read before they are opened. */
export const transcriptsAhead = hotState('transcriptsAhead', () =>
  createReadAhead({
    holds: (host, sessionId) => !!heldTranscript(host, sessionId),
    saved: (host, sessionId) => {
      const saved = keptThreads.read(host, sessionId)
      return saved?.position && { rows: saved.rows, cursor: saved.position.cursor, position: saved.position }
    },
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
      page: async (sessionId, held) => {
        if (!unpaged.has(host))
          try {
            return held
              ? await invoke('agent.page', sessionId, { held: positionSent(held) })
              : await newestPage(host, sessionId, () => invoke('agent.page', sessionId, {}))
          } catch (error) {
            if (!isUnknownMethodError(error)) throw error
            unpaged.add(host)
          }
        return invoke('agent.tail', sessionId, 'later')
      },
      on,
    })
  }, [host, on])
}
