import { useSyncExternalStore } from 'react'

// Hosts this window is reading again after a gap. Connected is not yet up to date: until the read ends, a host's rows
// may be from before the gap, and its status says so.
const reading = new Map<string, number>()
const listeners = new Set<() => void>()
let snapshot: ReadonlySet<string> = new Set()

const publish = () => {
  snapshot = new Set(reading.keys())
  for (const listener of listeners) listener()
}

/**
 * The longest a host shows as syncing. The read waits for every query on screen, and one slow query (a model call,
 * a hung forge request) would otherwise keep the label up for good; the read itself carries on past this.
 */
export const SYNC_LABEL_LIMIT_MS = 10_000

/** Marks `host` as synchronizing until `read` settles; overlapping reads keep it marked until the last one ends. */
export function hostSyncing(host: string, read: Promise<unknown>, limitMs = SYNC_LABEL_LIMIT_MS): void {
  reading.set(host, (reading.get(host) ?? 0) + 1)
  publish()
  let ended = false
  const done = () => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    const left = (reading.get(host) ?? 1) - 1
    if (left > 0) reading.set(host, left)
    else reading.delete(host)
    publish()
  }
  const timer = setTimeout(done, limitMs)
  read.then(done, done)
}

/** The hosts being read again right now, outside React. */
export const syncingHosts = (): ReadonlySet<string> => snapshot

/** The hosts being read again right now. */
export function useSyncingHosts(): ReadonlySet<string> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => snapshot,
  )
}
