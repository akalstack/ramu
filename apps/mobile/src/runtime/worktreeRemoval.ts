// Removing a worktree from the phone's list: whether it can go and what the confirmation says will happen to the work
// in it. No React Native in here, so it is unit tested.
import type { WorktreeWorkspace } from '@ramu/shared/types'

type Copy = [key: string, values?: Record<string, string | number>]

/**
 * The host removes only a worktree no thread uses, keeps its branch, and refuses one with uncommitted changes. So the
 * confirmation names the branch that keeps commits not pushed yet, and a worktree still in use says why it stays.
 */
export function worktreeRemoval(
  workspace: Pick<WorktreeWorkspace, 'name' | 'branch'>,
  threads: number,
): { allowed: true; title: Copy; body: Copy } | { allowed: false; reason: Copy } {
  if (threads === 1) return { allowed: false, reason: ['Its thread uses it. Delete the thread to remove it.'] }
  if (threads > 1) return { allowed: false, reason: ['Used by {0} threads. Delete them to remove it.', { 0: threads }] }
  return {
    allowed: true,
    title: ['Remove {0}?', { 0: workspace.name }],
    body: workspace.branch
      ? [
          'Its files leave this host. The branch {0} is kept, so commits not pushed yet stay on it. A worktree with uncommitted changes is not removed.',
          { 0: workspace.branch },
        ]
      : ['Its files leave this host and its branch is kept. A worktree with uncommitted changes is not removed.'],
  }
}
