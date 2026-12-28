import { createContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { readWork, workKey, type Row } from '@ramu/shared/chat/earlierWork'
import { useLatestStore } from './store'
import { transcript } from './transcript'
import type { Chat, TranscriptItem } from './types'

/** The steps each row of earlier work stands for, by `workKey`. */
export type FoundWork = ReadonlyMap<string, readonly TranscriptItem[]>

const NOTHING: FoundWork = new Map()

/** The earlier work Find has read, for the row that shows a match in it. */
export const FindWork = createContext<FoundWork>(NOTHING)

export const workSteps = (rows: readonly Row[]): TranscriptItem[] =>
  transcript(
    rows.map((row) => row.event),
    rows.map((row) => row.seq),
  )

/**
 * The work a long thread leaves on its host, read for Find while there are words to look for. It is kept beside the
 * thread, never in its rows, and let go when the search ends, so finding leaves nothing behind.
 */
export function useFindWork(chat: Chat | undefined, searching: boolean, onFailed: () => void): FoundWork {
  const store = useLatestStore()
  const [work, setWork] = useState(NOTHING)
  const [round, setRound] = useState(0)
  const { computerId, sessionId, items } = chat ?? {}
  const missing = useMemo(
    () =>
      searching
        ? (items ?? []).flatMap((item) => (item.kind === 'earlier-work' && !work.has(workKey(item)) ? [item] : []))
        : [],
    [searching, items, work],
  )
  useEffect(() => {
    if (!searching) setWork(NOTHING)
  }, [searching, sessionId])
  const wanted = missing.length > 0
  const latest = useRef({ missing, onFailed })
  useLayoutEffect(() => {
    latest.current = { missing, onFailed }
  })
  useEffect(() => {
    if (!wanted || !computerId || !sessionId) return
    let stopped = false
    void readWork(
      latest.current.missing,
      (from, to) => store().invoke(computerId, 'agent.work', sessionId, from, to),
      (part) => {
        if (!stopped)
          setWork(
            (current) => new Map([...current, ...[...part].map(([key, rows]) => [key, workSteps(rows)] as const)]),
          )
        return !stopped
      },
    ).then(
      // Work can be left out while this read ran, as when the thread is read again.
      () => {
        if (!stopped) setRound((count) => count + 1)
      },
      () => {
        if (!stopped) latest.current.onFailed()
      },
    )
    return () => {
      stopped = true
    }
    // One read at a time, of what was missing as it started.
  }, [wanted, round, computerId, sessionId, store])
  return work
}
