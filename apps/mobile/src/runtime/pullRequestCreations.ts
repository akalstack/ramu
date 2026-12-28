import { useCallback, useEffect, useState } from 'react'
import { repeat } from '@ramu/shared/repeat'
import type { PullRequestCreation } from '@ramu/shared/types'
import { useHostChanges } from './useHostChanges'
import { useStore } from './store'

const NONE: PullRequestCreation[] = []
/** How often one under way is read again, in case the push that said it moved was lost. */
const RUNNING_MS = 5000

/**
 * A host's pull requests being created, failed, or opened lately, read again as they move and on reconnecting. Empty
 * without a host, and from a host too old to keep them.
 */
export function usePullRequestCreations(computerId: string): [PullRequestCreation[], () => void] {
  const store = useStore()
  const [read, setRead] = useState<{ computerId: string; creations: PullRequestCreation[] }>()
  const invoke = store.invoke
  const load = useCallback(() => {
    if (!computerId) return Promise.resolve()
    return invoke(computerId, 'forge.pullRequestCreations').then(
      (creations) => setRead({ computerId, creations }),
      () => {},
    )
  }, [invoke, computerId])
  useEffect(() => void load(), [load])
  useHostChanges(computerId, ['pullRequestCreations:changed'], () => void load())
  const creations = read?.computerId === computerId ? read.creations : NONE
  const running = creations.some((entry) => entry.state === 'running')
  useEffect(() => {
    if (!running) return
    return repeat(load, RUNNING_MS)
  }, [running, load])
  return [creations, load]
}
