import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { parseGitPatch } from '@ramu/shared/gitPatch'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { repositoryQueryKey } from '../git/repositoryQueryKey'
import { useGitState } from '../git/useGitState'
import { useHost } from '../workspace/HostProvider'
import type { ChangesChoice } from './changesChoice'
import { compareBase } from './compareBase'

/** The branch a checkout's Branch scope compares with; the Changes tab and the file column both read it. */
export function useCompareBase({
  taskId,
  binding,
  status,
  picked,
  enabled = true,
}: {
  taskId: string
  binding: RepositoryBinding | undefined
  status: GitStatus | null
  picked: ChangesChoice['base']
  enabled?: boolean
}) {
  const host = useHost().id
  const call = queryInvokerFor(host)
  const repoId = binding?.repoId ?? ''
  // Before the first commit there is nothing to compare.
  const read = enabled && !!binding && !!status?.oid
  const info = useQuery({
    enabled: read,
    queryKey: ipcQueryKeyOn(host, 'git.commitBranchInfo', taskId, repoId, status?.branch ?? null),
    queryFn: () => call('git.commitBranchInfo', taskId, repoId),
  })
  const branches = useQuery({
    enabled: read,
    queryKey: repositoryQueryKey(host, 'git.branches', binding),
    queryFn: () => call('git.branches', taskId, repoId),
  })
  // Until both answered the default is not known, and a wrong one would show for a moment.
  if (!read || info.isLoading || branches.isLoading) return { base: null, bases: [], loading: read }
  return {
    ...compareBase({
      status,
      defaultBranch: info.data?.defaultBranch ?? null,
      branches: branches.data ?? [],
      picked,
    }),
    loading: false,
  }
}

/** What to read: a commit, or what the checkout's HEAD has that `base` does not (its upstream when absent). */
export type PatchSource = { oid: string } | { base?: string }

/**
 * A commit or comparison, taken apart into its files. Everything that shows the same one reads it once, so a list of
 * files and the diff beside it are always of the same changes.
 */
export function useGitPatch(taskId: string, binding: RepositoryBinding | undefined, source: PatchSource | null) {
  const host = useHost().id
  const repoId = binding?.repoId ?? ''
  const oid = source && 'oid' in source ? source.oid : undefined
  const base = source && !('oid' in source) ? source.base : undefined
  const enabled = !!source && !!binding
  const query = useQuery({
    enabled,
    queryKey: oid
      ? ipcQueryKeyOn(host, 'git.commitDetails', taskId, repoId, oid, 'files')
      : ipcQueryKeyOn(host, 'git.compareUpstream', taskId, repoId, base ?? null, 'files'),
    queryFn: async () => {
      const call = queryInvokerFor(host)
      return parseGitPatch(
        oid
          ? await call('git.commitDetails', taskId, repoId, oid)
          : await call('git.compareUpstream', taskId, repoId, base),
      )
    },
    // A commit never changes. A large comparison is not kept for long after it was last shown.
    staleTime: oid ? Infinity : 0,
    gcTime: 60_000,
    // Reading the same changes again keeps the files as they are, so nothing is drawn anew.
    structuralSharing: true,
  })
  // A comparison follows the checkout's commits and its upstream, which move its history.
  const { refetch } = query
  const reread = useCallback(() => void refetch({ cancelRefetch: false }), [refetch])
  useGitState(enabled && !oid ? binding?.cwd : undefined, ['history'], reread)
  return { patch: query.data ?? null, error: query.error }
}

/** Lines added and removed over all files. */
export const patchTotals = (files: readonly { additions: number; deletions: number }[]) =>
  files.reduce((sum, file) => ({ added: sum.added + file.additions, removed: sum.removed + file.deletions }), {
    added: 0,
    removed: 0,
  })
