import type { RepositoryBinding, Task } from '@ramu/shared/types'
import { cn } from 'cn'
import { FolderGit2, GitBranch } from '@/icons'
import { t } from '../i18n'

/**
 * Where a thread's changes land, beside its title: its own worktree and branch, or the project's shared checkout,
 * where other threads may be changing files too.
 */
export function CheckoutChip({
  task,
  bindings,
  className,
}: {
  task: Pick<Task, 'mode'>
  bindings: readonly RepositoryBinding[]
  className?: string
}) {
  const git = bindings.filter((binding) => !binding.folderOnly && !binding.notGit)
  if (!git.length) return null
  const worktree = task.mode === 'worktree'
  const branch = worktree ? git[0]!.taskBranch : (git[0]!.checkedOut ?? null)
  const more = git.length > 1 ? ` +${git.length - 1}` : ''
  const label = worktree ? t('Own worktree') : t('Shared checkout')
  const Icon = worktree ? GitBranch : FolderGit2
  return (
    <span
      className={cn(
        'inline-flex min-w-0 max-w-56 flex-none items-center gap-1 text-caption text-muted-foreground',
        className,
      )}
      title={[label, branch, git[0]!.cwd].filter(Boolean).join(' · ')}
      aria-label={[label, branch].filter(Boolean).join(': ')}
    >
      <Icon size={13} aria-hidden="true" className="flex-none" />
      <span className="truncate">{(branch ?? label) + more}</span>
    </span>
  )
}
