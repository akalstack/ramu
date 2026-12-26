import type { GitStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { GitPullRequest } from '@/icons'
import { openCreatePullRequest } from '../../git/CreatePullRequestHost'
import { t } from '../../i18n'
import { useBranchPullRequest } from './useBranchPullRequest'

/** Creates the branch's pull request from the Changes toolbar, while it has none; only its icon where room is short. */
export function CreatePullRequestButton({
  taskId,
  repoId,
  status,
  busy,
  iconOnly,
}: {
  taskId: string
  repoId: string
  status: GitStatus | null
  busy: boolean
  iconOnly: boolean
}) {
  const { query, canCreate, creation } = useBranchPullRequest(taskId, repoId, status)
  if (!canCreate || creation?.state === 'running' || creation?.state === 'failed') return null
  const label = t('Create pull request')
  return (
    <Button
      variant="ghost"
      size="sm"
      className="ghost h-7 flex-none gap-1.5 rounded-(--radius-s) border-transparent bg-fill px-2.5 text-control font-normal whitespace-nowrap text-foreground hover:bg-fill-hover"
      disabled={busy || !!status?.operation}
      aria-label={label}
      title={
        status?.operation
          ? t('Finish the {0} in progress first', { '0': status.operation })
          : iconOnly
            ? label
            : undefined
      }
      onClick={async () => {
        if (await openCreatePullRequest(taskId, repoId)) void query.refetch()
      }}
    >
      <GitPullRequest size={13} className="flex-none" />
      {!iconOnly && label}
    </Button>
  )
}
