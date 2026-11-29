import { useSyncExternalStore } from 'react'

// One timer for every age on screen. Rows redraw only when their own thread changes, so nothing else would move "5m" on.
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)
  timer ??= setInterval(() => {
    for (const each of [...listeners]) each()
  }, 60_000)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    clearInterval(timer)
    timer = undefined
  }
}

/** Redraws the caller each minute, for the ages it shows. */
export const useMinute = () => useSyncExternalStore(subscribe, () => Math.floor(Date.now() / 60_000))
