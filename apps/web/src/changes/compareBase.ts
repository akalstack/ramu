import type { GitBranchInfo, GitStatus } from '@ramu/shared/types'
import type { ChangesChoice } from './changesChoice'

/**
 * What the Branch scope compares a checkout with, and what else it can be compared with. On another branch that is the
 * default branch as the remote has it, which a pull request would be compared with; on the default branch itself, its
 * own upstream. It is never a guess: with neither, `base` is null until one is picked. A picked base belongs to the
 * branch it was picked on, so switching branches starts from the default again.
 */
export function compareBase({
  status,
  defaultBranch,
  branches,
  picked,
}: {
  status: Pick<GitStatus, 'branch' | 'upstream'>
  defaultBranch: string | null
  branches: readonly Pick<GitBranchInfo, 'name' | 'upstream'>[]
  picked: ChangesChoice['base']
}): { base: string | null; bases: string[] } {
  const { branch } = status
  const upstream = status.upstream ?? null
  const other = defaultBranch !== branch ? defaultBranch : null
  const remote = upstream?.split('/')[0]
  const defaultRef =
    other && (branches.find(({ name }) => name === other)?.upstream || (remote ? `${remote}/${other}` : other))
  const bases = [
    ...new Set(
      [defaultRef, upstream, ...branches.map(({ name }) => name)].filter(
        (name): name is string => !!name && name !== branch,
      ),
    ),
  ]
  const chosen = picked && picked.branch === branch && bases.includes(picked.name) ? picked.name : null
  return { base: chosen ?? defaultRef ?? upstream, bases }
}
