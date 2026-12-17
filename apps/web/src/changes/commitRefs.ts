/**
 * How a ref reads on its badge: the remote's copy of the branch checked out is just the remote's name ("origin"),
 * which says where the branch was last pushed without repeating the branch.
 */
export const refLabel = (ref: string, branch: string | null) =>
  branch && ref.endsWith(`/${branch}`) && !ref.slice(0, -branch.length - 1).includes('/')
    ? ref.slice(0, -branch.length - 1)
    : ref

/** Refs worth a badge: other branches, remotes and tags. HEAD and the checked-out branch are implied by the list itself. */
export function commitRefs(refs: string, branch: string | null): string[] {
  return refs
    .split(', ')
    .map((ref) => ref.replace(/^HEAD -> /, '').replace(/^tag: /, ''))
    .filter((ref) => ref && ref !== 'HEAD' && ref !== branch && !ref.endsWith('/HEAD'))
}
