import { derivedBranch } from '../chat/threadRowFact'
import type { WorktreeWorkspace } from '../types'

/**
 * A path with the home folder it is under as `~`, as a person would type it. Read from the path alone, so it is right
 * for another host too, whose home folder this device does not know.
 */
export const homePath = (path: string): string => path.replace(/^\/(?:Users(?!\/Shared(?:\/|$))|home)\/[^/]+/, '~')

export interface PathParts {
  /** What many paths have in common, which gives way first when there is no room; ends in its separator. */
  start: string
  /** What tells one path from another. */
  end: string
}

/** Where a folder is, split before its last `keep` names. */
export function pathParts(path: string, keep = 1): PathParts {
  const shown = homePath(path)
  let at = shown.length
  for (let left = keep; left > 0 && at > 0; left--)
    at = Math.max(shown.lastIndexOf('/', at - 1), shown.lastIndexOf('\\', at - 1))
  return at > 0 ? { start: shown.slice(0, at + 1), end: shown.slice(at + 1) } : { start: '', end: shown }
}

/**
 * A worktree's path, split before the folder made for it: `…/worktrees/shop/` and `fix-the-cart/shop`. Null from a host
 * too old to say it.
 */
export function worktreePath(worktree: Pick<WorktreeWorkspace, 'path' | 'folder'>): PathParts | null {
  const { path, folder } = worktree
  if (!path) return null
  return pathParts(path, pathParts(path).end === folder && pathParts(path, 2).end !== `${folder}/${folder}` ? 1 : 2)
}

/** A worktree's branch when it says something its name and folder do not: one the person named, or none at all. */
export function worktreeBranch(
  worktree: Pick<WorktreeWorkspace, 'name' | 'branch' | 'branchFromTitle' | 'detached'>,
): { detached: true } | { detached: false; name: string } | null {
  if (worktree.detached) return { detached: true }
  const { branch } = worktree
  return branch && !derivedBranch(branch, worktree.name, worktree.branchFromTitle)
    ? { detached: false, name: branch }
    : null
}

/** Whether a worktree matches a search: by its name, where it is, or its branch, whichever the person remembers. */
export function worktreeMatches(worktree: Pick<WorktreeWorkspace, 'name' | 'branch' | 'path'>, query: string): boolean {
  const wanted = query.trim().toLowerCase()
  const { name, branch, path } = worktree
  return [name, branch, path, path && homePath(path)].some((text) => text?.toLowerCase().includes(wanted))
}
