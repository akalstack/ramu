import { useSyncExternalStore } from 'react'
import type { ThreadSort } from '@ramu/shared/chat/threadOrder'
import { deviceStorage } from '../deviceStorage'

const SORT_KEY = 'ramu.thread-sort'

/**
 * How this device sorts its lists. The dragged order itself lives with each thread on its host, so every device that
 * picks Manual reads the same one.
 */
export function useThreadSort(): [ThreadSort, (sort: ThreadSort) => void] {
  const sort = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === SORT_KEY && listener()),
    (): ThreadSort => (deviceStorage.getItem(SORT_KEY) === 'manual' ? 'manual' : 'auto'),
    (): ThreadSort => 'auto',
  )
  return [
    sort,
    (next) => (next === 'manual' ? deviceStorage.setItem(SORT_KEY, next) : deviceStorage.removeItem(SORT_KEY)),
  ]
}
