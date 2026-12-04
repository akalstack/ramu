import type { GitBranchInfo } from './types'

type BranchFacts = Pick<GitBranchInfo, 'name' | 'current' | 'worktree' | 'otherWorktree'>

/**
 * Whether another worktree has the branch checked out, so Git will not switch to it here. A host that predates
 * `otherWorktree` still names the worktree, and the checkout's own branch is the one marked current.
 */
export const inOtherWorktree = (branch: BranchFacts): boolean =>
  branch.otherWorktree ?? (!!branch.worktree && !branch.current)

/** A repository's branches as a branch picker lists them, each list in the order given. */
export interface BranchSections<T> {
  /** The branch checked out here, or null when the checkout is detached or has no commits. */
  current: T | null
  /** The other branches this checkout can switch to. */
  branches: T[]
  /** Branches checked out in another worktree. */
  elsewhere: T[]
}

export function branchSections<T extends BranchFacts>(list: readonly T[], current?: string | null): BranchSections<T> {
  const sections: BranchSections<T> = { current: null, branches: [], elsewhere: [] }
  for (const branch of list) {
    if (!sections.current && (branch.current || (!!current && branch.name === current))) sections.current = branch
    else if (inOtherWorktree(branch)) sections.elsewhere.push(branch)
    else sections.branches.push(branch)
  }
  return sections
}

const segments = (path: string) => path.split(/[\\/]+/).filter(Boolean)

/**
 * A short name for each worktree folder in `paths`: its last folder, or its last two when another of `paths` (or
 * `own`, this checkout's folder) ends in the same name, as worktrees of one repository often do.
 */
export function worktreePlaces(paths: readonly string[], own?: string): Map<string, string> {
  const last = (path: string) => segments(path).at(-1) ?? path
  const all = [...new Set(own ? [...paths, own] : paths)]
  const places = new Map<string, string>()
  for (const path of paths) {
    const name = last(path)
    const shared = all.some((other) => other !== path && last(other) === name)
    places.set(path, shared ? segments(path).slice(-2).join('/') || path : name)
  }
  return places
}
