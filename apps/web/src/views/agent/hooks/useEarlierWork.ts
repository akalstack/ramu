import {
  createContext,
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { readWork, workKey, type EarlierWork, type ReadWork } from '@ramu/shared/chat/earlierWork'
import type { AgentEvent } from '@ramu/shared/types'
import { FoundEvent } from '../../../chat/unfold'
import { useHost } from '../../../workspace/HostProvider'

const NOTHING: ReadWork = new Map()

/** The earlier work Find has read, for the one row that shows a match in it. */
export const FindWork = createContext<ReadWork>(NOTHING)

/** What Find tells the rows: which event holds its match, and the earlier work it read. */
export function FindScope({
  found,
  work,
  children,
}: {
  found: AgentEvent | null
  work: ReadWork
  children: ReactNode
}) {
  return createElement(
    FindWork.Provider,
    { value: work },
    createElement(FoundEvent.Provider, { value: found }, children),
  )
}

/**
 * The work a long thread leaves on its host, read for Find while there are words to look for. It is kept beside the
 * conversation, never in its rows, and let go when the search ends, so finding leaves nothing behind.
 */
export function useEarlierWork(
  sessionId: string,
  events: readonly AgentEvent[],
  searching: boolean,
  onFailed: () => void,
): { work: ReadWork; loading: boolean } {
  const { invoke } = useHost()
  const [work, setWork] = useState(NOTHING)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  const missing = useMemo(
    () =>
      searching
        ? events.filter((event): event is EarlierWork => event.kind === 'earlier-work' && !work.has(workKey(event)))
        : [],
    [searching, events, work],
  )
  useEffect(() => {
    if (searching) return
    setWork(NOTHING)
    setFailed(false)
  }, [searching, sessionId])
  const wanted = missing.length > 0
  const latest = useRef({ missing, onFailed })
  useLayoutEffect(() => {
    latest.current = { missing, onFailed }
  })
  useEffect(() => {
    if (!wanted) return
    let stopped = false
    void readWork(
      latest.current.missing,
      (from, to) => invoke('agent.work', sessionId, from, to),
      (part) => {
        if (!stopped) setWork((current) => new Map([...current, ...part]))
        return !stopped
      },
    ).then(
      // Work can be left out while this read ran, as when the thread is read again.
      () => {
        if (!stopped) setRound((count) => count + 1)
      },
      () => {
        if (stopped) return
        setFailed(true)
        latest.current.onFailed()
      },
    )
    return () => {
      stopped = true
    }
    // One read at a time, of what was missing as it started.
  }, [wanted, round, sessionId, invoke])
  return { work, loading: wanted && !failed }
}
