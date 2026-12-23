import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { useGitBusy } from '../git/gitBusy'
import { t } from '../i18n'
import { ConfirmationDialog } from '../sidebar/scm/ConfirmationDialog'
import { useConfirmation } from '../sidebar/scm/useConfirmation'
import { useGitActions } from '../sidebar/scm/useGitActions'

/** Why the changes can't be stashed now; null when they can. */
export function stashBlockedBy(status: GitStatus | null): string | null {
  if (!status) return t('Loading changes…')
  if (!status.oid) return t('No commits yet.')
  if (status.entries.some((entry) => entry.staged === 'unmerged')) return t('Resolve the conflicts first')
  if (status.operation) return t('Finish the {0} in progress first', { '0': status.operation })
  return status.entries.length ? null : t('Nothing to stash')
}

// Every list of changes reads Git again on the event each action ends with.
const readElsewhere = async () => {}

/** What the changed files' rows can do with Git, and the dialog that confirms it. */
export function useChangedFileActions({
  taskId,
  binding,
  reportError,
}: {
  taskId: string
  binding: RepositoryBinding
  reportError: (message: string) => void
}) {
  const busy = useGitBusy(taskId, binding.repoId)
  const { run, requireSaved, stagePaths } = useGitActions({ taskId, binding, load: readElsewhere, reportError })
  const confirm = useConfirmation({ taskId, repoId: binding.repoId, busy, run, requireSaved, onUndone: () => {} })
  return {
    busy,
    stage: stagePaths,
    discard: (paths: string[]) => confirm.request({ kind: 'discard', paths }),
    stash: (paths: string[]) => confirm.ask({ kind: 'stash', paths }),
    dialog: confirm.confirmation && (
      <ConfirmationDialog
        confirmation={confirm.confirmation}
        busy={busy}
        operationName={confirm.operationName}
        onOperationName={confirm.setOperationName}
        onCancel={confirm.cancel}
        onConfirm={confirm.confirm}
      />
    ),
  }
}
