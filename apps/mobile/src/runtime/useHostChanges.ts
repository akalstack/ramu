import type { PushArgs } from '@ramu/shared/pushChannels'
import { useEffect, useRef } from 'react'
import { saysChanged } from './hostSubscription'
import { useLatestStore } from './store'

/** Bursts of changes (a run starting, then its updates) are read once. */
const SETTLE_MS = 300

/**
 * Runs `reload` for a host when one of `channels` says what was read from it changed, and when the host is reached again
 * after the app was away or the connection dropped. Reading it the first time stays the caller's.
 */
export function useHostChanges(
  hostIds: string | readonly (string | undefined)[] | undefined,
  channels: readonly string[],
  reload: (hostId: string) => void,
  /** A further event that means the same, for one that needs its payload read. */
  also?: (...args: PushArgs) => boolean,
) {
  const latest = useLatestStore()
  const run = useRef(reload)
  run.current = reload
  const matches = useRef(also)
  matches.current = also
  const key = [hostIds ?? []].flat().filter(Boolean).join('\n')
  const wanted = channels.join('\n')
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const offs = (key ? key.split('\n') : []).map((id) =>
      latest().subscribe(id, (...args) => {
        if (!saysChanged(args[0], ...wanted.split('\n')) && !matches.current?.(...args)) return
        clearTimeout(timers.get(id))
        timers.set(
          id,
          setTimeout(() => run.current(id), SETTLE_MS),
        )
      }),
    )
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      for (const off of offs) off()
    }
  }, [key, wanted, latest])
}
