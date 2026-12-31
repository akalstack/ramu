import { standingCounts } from '@ramu/shared/chat/threadBoard'
import type { Computer, Task } from '@ramu/shared/types'
import { useSyncExternalStore } from 'react'
import { hostStores } from './hostStores'

export type HostWork = ReturnType<typeof standingCounts>

/** By list: a store keeps its array until a thread changes, and every host line asks on each change. */
const counted = new WeakMap<readonly Task[], HostWork>()
const workOf = (tasks: readonly Task[]): HostWork => {
  let work = counted.get(tasks)
  if (!work) counted.set(tasks, (work = standingCounts(tasks)))
  return work
}

/**
 * How many threads of each host work and wait, counted as the thread list groups them. A host whose threads this window
 * does not hold gives the turns it counts itself.
 */
export function useHostWork(computers: readonly Pick<Computer, 'id' | 'running'>[]): (id: string) => HostWork {
  const read = useSyncExternalStore(hostStores.subscribe, () =>
    JSON.stringify(
      Object.fromEntries(
        computers.map(({ id, running }) => {
          const store = hostStores.get(id)
          return [id, store ? workOf(store.tasks) : { working: running, waiting: 0 }]
        }),
      ),
    ),
  )
  const work = JSON.parse(read) as Record<string, HostWork>
  return (id) => work[id] ?? { working: 0, waiting: 0 }
}
