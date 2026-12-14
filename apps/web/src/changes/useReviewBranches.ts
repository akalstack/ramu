import { useEffect, useState } from 'react'
import type { ReviewBranchState } from '@ramu/shared/types'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { followGitState } from '../git/gitStateEvents'

/** Current/target branches of the review's repos, refreshed on focus and when a checkout's branches change on the host. */
export function useReviewBranches(id: string, loadedId: string | undefined, visible: boolean) {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const [branches, setBranches] = useState<ReviewBranchState[]>([]),
    [branchError, setBranchError] = useState<string | null>(null),
    // Which review the branches were last answered (or refused) for.
    [answeredFor, setAnsweredFor] = useState<string | null>(null)
  useEffect(() => {
    setBranches([])
    setBranchError(null)
  }, [id])
  useEffect(() => {
    if (!loadedId || !visible) return
    let disposed = false,
      request = 0
    const refresh = async () => {
      const seq = ++request
      try {
        const next = await invoke('reviews.branches', id)
        if (!disposed && seq === request) {
          setBranches(next)
          setBranchError(null)
          setAnsweredFor(id)
        }
      } catch (reason) {
        if (!disposed && seq === request) {
          setBranchError(errorText(reason))
          setAnsweredFor(id)
        }
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    // The host watches HEAD and the refs of every checkout, linked worktrees too, so no polling is needed.
    const off = followGitState(
      on,
      () => true,
      ['branches'],
      () => void refresh(),
    )
    return () => {
      disposed = true
      window.removeEventListener('focus', refresh)
      off()
    }
  }, [invoke, on, loadedId, id, visible])
  return { branches, branchError, branchesLoaded: answeredFor === id }
}
