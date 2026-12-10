import { useQuery } from '@tanstack/react-query'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { repositoryQueryKey } from '../../git/repositoryQueryKey'
import { queryInvokerFor } from '../../git/hostQuery'
import { useViewOnly } from '../../composer/useViewOnly'
import { useHost } from '../../workspace/HostProvider'
import { gitMarks, type GitMarks } from '@ramu/shared/workspace/gitMarks'

const NO_MARKS: GitMarks = { files: new Map(), dirs: new Set(), deleted: [] }

const marksOf = (status: GitStatus) => gitMarks(status.entries)

/**
 * The Git marks of one tree, read through the same query Source Control and the toolbar's change count use, so the
 * tree updates when they refresh. A plain folder or a view-only device has none.
 */
export function useGitMarks(taskId: string, binding: RepositoryBinding): GitMarks {
  const host = useHost().id
  const viewOnly = useViewOnly()
  const call = queryInvokerFor(host)
  const { data } = useQuery({
    enabled: !viewOnly && !binding.folderOnly,
    queryKey: repositoryQueryKey(host, 'git.status', binding),
    queryFn: () => call('git.status', taskId, binding.repoId),
    select: marksOf,
  })
  return data ?? NO_MARKS
}
