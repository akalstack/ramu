import { useQuery } from '@tanstack/react-query'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import type { GitStatus } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { keptPullRequestRead } from '../../git/keptPullRequests'
import { usePullRequestCreations } from '../../git/pullRequestCreations'
import { useHost } from '../../workspace/HostProvider'

/** The checked-out branch's pull request, and whether one can be created for it. */
export function useBranchPullRequest(taskId: string, repoId: string, status: GitStatus | null) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const branch = status?.branch ?? null
  // Opens on what this device last saw for the branch, then reads it again. While open and the window is in front it is
  // read every 30 seconds and on coming back to the window; the host shares one read between views and announces
  // pushes and `gh pr` commands itself (forge:changed). A merged or closed one is not polled.
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequest', taskId, repoId, branch),
    queryFn: () => call('forge.pullRequest', taskId, repoId),
    ...keptPullRequestRead(host.id, 'forge.pullRequest', taskId, repoId, branch),
    enabled: !!status?.remote,
    refetchOnWindowFocus: true,
    refetchInterval: (current) =>
      current.state.data?.pullRequest?.state === 'open' && document.hasFocus() ? 30_000 : false,
  })
  const branchInfo = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'git.commitBranchInfo', taskId, repoId, branch),
    queryFn: () => call('git.commitBranchInfo', taskId, repoId),
    enabled: !!status?.remote,
  })
  const creation = creationFor(usePullRequestCreations(), taskId, repoId)
  const pr = query.data?.pullRequest ?? null
  // On the default branch only commits the remote lacks can be proposed; they move to a new branch.
  // A merged pull request is finished.
  const canCreate =
    !!branch &&
    query.data?.availability === 'ready' &&
    !!branchInfo.data &&
    branch !== branchInfo.data.defaultBranch &&
    (!pr || pr.state === 'closed')
  return { query, pr, canCreate, creation }
}
