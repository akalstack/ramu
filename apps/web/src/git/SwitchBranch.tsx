import { useQuery } from '@tanstack/react-query'
import type { RepositoryBinding } from '@ramu/shared/types'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { useGitActions } from '../sidebar/scm/useGitActions'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { repositoryQueryKey } from './repositoryQueryKey'
import { switchBranch } from './SwitchBranchDialog'
import { SwitchBranchPicker } from './SwitchBranchPicker'

/** The branch picker for one repository of a thread, reading its branches only while it is open. */
export function SwitchBranch({
  taskId,
  binding,
  onClose,
}: {
  taskId: string
  binding: RepositoryBinding
  onClose: () => void
}) {
  const { id: host, invoke } = useHost()
  const call = queryInvokerFor(host)
  const { data: branches = [] } = useQuery({
    queryKey: repositoryQueryKey(host, 'git.branches', binding),
    queryFn: () => call('git.branches', taskId, binding.repoId),
  })
  const actions = useGitActions({
    taskId,
    binding,
    // `ramu:git-updated`, sent after every change, has whoever shows this repository read it again.
    load: async () => {},
    reportError: (message) => notifyError(message, t('Switch branch')),
  })
  const change = (run: () => Promise<unknown>) =>
    void actions.run(async () => {
      actions.requireSaved()
      await run()
    })
  return (
    <SwitchBranchPicker
      branches={branches}
      current={branches.find((branch) => branch.current)?.name ?? null}
      cwd={binding.cwd}
      onSwitch={(name) => change(() => switchBranch(invoke, taskId, binding.repoId, name))}
      onCreate={(name) => change(() => invoke('git.createBranch', taskId, binding.repoId, name))}
      onClose={onClose}
    />
  )
}
