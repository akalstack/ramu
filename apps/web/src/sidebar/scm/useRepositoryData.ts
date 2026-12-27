import { useViewOnly } from '../../composer/useViewOnly'
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CommitPages } from '@ramu/shared/commitPages'
import type { GitStatePart, RepositoryBinding } from '@ramu/shared/types'
import { repositoryQueryKey } from '../../git/repositoryQueryKey'
import { useHost } from '../../workspace/HostProvider'
import { queryInvokerFor } from '../../git/hostQuery'
import { errorText } from '../../workspace/TaskPane'
import { useGitState } from '../../git/useGitState'

const SOURCE_CONTROL: readonly GitStatePart[] = ['status', 'history', 'branches', 'stashes']

/**
 * Status, history, branches and stashes of one repository: each read again when the host announces it changed, all on
 * `ramu:git-updated`, and rebuilt on the host by `refresh`.
 */
export function useRepositoryData(taskId: string, binding: RepositoryBinding, reportError: (message: string) => void) {
  const host = useHost().id
  const viewOnly = useViewOnly()
  const call = queryInvokerFor(host)
  const statusQuery = useQuery({
    enabled: !viewOnly,
    queryKey: repositoryQueryKey(host, 'git.status', binding),
    queryFn: () => call('git.status', taskId, binding.repoId),
  })
  const historyQuery = useQuery({
    enabled: !viewOnly,
    queryKey: repositoryQueryKey(host, 'git.history', binding),
    queryFn: () => call('git.history', taskId, binding.repoId),
  })
  const branchesQuery = useQuery({
    enabled: !viewOnly,
    queryKey: repositoryQueryKey(host, 'git.branches', binding),
    queryFn: () => call('git.branches', taskId, binding.repoId),
  })
  const stashesQuery = useQuery({
    enabled: !viewOnly,
    queryKey: repositoryQueryKey(host, 'git.stashes', binding),
    queryFn: () => call('git.stashes', taskId, binding.repoId),
  })

  const pages = useMemo(
    () =>
      new CommitPages((head, skip, limit) =>
        queryInvokerFor(host)('git.historyPage', taskId, binding.repoId, head, skip, limit),
      ),
    [host, taskId, binding.repoId],
  )
  useSyncExternalStore(pages.subscribe, pages.state)
  const newest = historyQuery.data
  useEffect(() => {
    if (newest) void pages.update(newest)
  }, [pages, newest])

  useEffect(() => {
    for (const error of [statusQuery.error, historyQuery.error, branchesQuery.error, stashesQuery.error])
      if (error) reportError(errorText(error))
  }, [statusQuery.error, historyQuery.error, branchesQuery.error, stashesQuery.error, reportError])

  const { refetch: refreshStatus } = statusQuery
  const { refetch: refreshHistory } = historyQuery
  const { refetch: refreshBranches } = branchesQuery
  const { refetch: refreshStashes } = stashesQuery
  const load = useCallback(async () => {
    if (viewOnly) return
    await Promise.all([
      refreshStatus({ cancelRefetch: false }),
      refreshHistory({ cancelRefetch: false }),
      refreshBranches({ cancelRefetch: false }),
      refreshStashes({ cancelRefetch: false }),
    ])
  }, [refreshStatus, refreshHistory, refreshBranches, refreshStashes, viewOnly])
  useGitState(viewOnly ? undefined : binding.cwd, SOURCE_CONTROL, ({ parts }) => {
    if (parts.includes('status')) void refreshStatus({ cancelRefetch: false })
    if (parts.includes('history')) void refreshHistory({ cancelRefetch: false })
    if (parts.includes('branches')) void refreshBranches({ cancelRefetch: false })
    if (parts.includes('stashes')) void refreshStashes({ cancelRefetch: false })
  })
  useEffect(() => {
    const reload = () => void load()
    window.addEventListener('ramu:git-updated', reload)
    return () => window.removeEventListener('ramu:git-updated', reload)
  }, [load])
  /** The person asked: the host reads Git again instead of answering from its cache. */
  const refresh = useCallback(async () => {
    if (viewOnly) return
    // A host without the cache has nothing to rebuild; its reads are always fresh.
    await queryInvokerFor(host)('git.refreshState', taskId, binding.repoId).catch(() => {})
    await load()
  }, [host, taskId, binding.repoId, load, viewOnly])

  return {
    status: statusQuery.data ?? null,
    loading: statusQuery.isLoading,
    commits: useMemo(() => newest ?? [], [newest]),
    /** The commits after those, a page at a time. */
    commitPages: pages,
    stashes: stashesQuery.data ?? [],
    branches: branchesQuery.data ?? [],
    load,
    refresh,
  }
}
