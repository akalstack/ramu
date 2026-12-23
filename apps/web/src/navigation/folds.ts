import { useEffect, useSyncExternalStore } from 'react'

let arrival: string | null = null
const listeners = new Set<() => void>()
const change = (next: string | null) => {
  if (arrival === next) return
  arrival = next
  for (const listener of listeners) listener()
}

/**
 * The person went to a thread: a link, search, a shortcut, a notification or its own row. The closed groups that hold
 * it open once, until its row is drawn. A thread restored after a restart, or one that moves into a closed group while
 * it is on screen, is no arrival.
 */
export const arriveAt = (taskId: string) => change(taskId)

const useArrival = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => arrival,
    () => null,
  )

/** Opens a closed group that `holds` the thread on screen (`selected`) when the person went to that thread. */
export function useRevealOnArrival(selected: string | null, holds: boolean, open: () => void) {
  const arrived = useArrival()
  useEffect(() => {
    if (holds && selected !== null && arrived === selected) open()
  })
}

/** Drawn with the row of the thread on screen: the person has arrived, so nothing opens for it again. */
export function Arrived({ taskId }: { taskId: string }) {
  const arrived = useArrival()
  useEffect(() => {
    if (arrived === taskId) change(null)
  }, [arrived, taskId])
  return null
}
