import { useSyncExternalStore } from 'react'

/** A yes-or-no choice kept on this phone: one value, so changing it anywhere changes it everywhere it is shown. */
export function deviceFlag(read: () => boolean, save: (value: boolean) => void) {
  let value: boolean | null = null
  const listeners = new Set<() => void>()
  const current = () => (value ??= read())
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  return {
    set(next: boolean) {
      value = next
      save(next)
      for (const listener of listeners) listener()
    },
    useValue: () => useSyncExternalStore(subscribe, current, current),
  }
}
