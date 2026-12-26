import type { WorktreeWorkspace } from '@ramu/shared/types'
import { pathParts, worktreeBranch, worktreePath, type PathParts } from '@ramu/shared/workspace/worktreePath'
import { Folder, GitBranch } from '@/icons'
import { MiddleCut } from '@/components/middle-cut'
import { t } from '../i18n'

const LINE = 'flex min-w-0 items-center gap-1 text-caption text-muted-foreground'

/** A folder's path on one line: without room the beginning gives way first, so what tells it from another stays. */
function PathLine({ parts: { start, end } }: { parts: PathParts }) {
  const last = end.length - Math.max(end.lastIndexOf('/'), end.lastIndexOf('\\'), 0)
  return (
    <span className={LINE}>
      <Folder size={12} aria-hidden className="flex-none" />
      <span className="flex min-w-0 overflow-hidden whitespace-pre">
        {start && (
          <span className="min-w-[2ch] flex-[0_1000_auto] truncate text-left [direction:rtl]">
            <bdi>{start}</bdi>
          </span>
        )}
        <MiddleCut text={end} tail={last + 8} />
      </span>
    </span>
  )
}

function BranchLine({ name }: { name: string }) {
  return (
    <span className={LINE}>
      <GitBranch size={12} aria-hidden className="flex-none" />
      <MiddleCut text={name} />
    </span>
  )
}

/** Where a worktree is, and its branch when that says more. A host too old to say the path gets the branch alone. */
export function WorktreePlace({ worktree }: { worktree: WorktreeWorkspace }) {
  const parts = worktreePath(worktree)
  const branch = worktreeBranch(worktree)
  if (!parts) return <BranchLine name={worktree.branch ?? t('Existing isolated worktree')} />
  return (
    <>
      <PathLine parts={parts} />
      {branch && <BranchLine name={branch.detached ? t('Detached HEAD') : branch.name} />}
    </>
  )
}

/** Where a project's own checkout is. */
export const CheckoutPlace = ({ path }: { path: string }) => <PathLine parts={pathParts(path)} />

/** Everything a worktree's row may have cut, for its hover. */
export const worktreeTitle = ({ name, path, branch, detached }: WorktreeWorkspace) =>
  [name, path, detached ? t('Detached HEAD') : branch].filter(Boolean).join('\n')
