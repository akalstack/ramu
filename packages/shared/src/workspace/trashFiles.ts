import { isUnknownMethodError } from '../unknownMethod'

/** Hosts that answered that they have no trash, so the next delete there asks once, about deleting for good. */
const without = new Set<string>()

export const hasNoTrash = (hostId: string): boolean => without.has(hostId)

/**
 * Moves files to the trash of the host they are on and returns those that stayed, to ask about before they are deleted
 * for good: a disk or a host without a trash, or a service from before it could.
 */
export async function trashFiles(
  hostId: string,
  paths: string[],
  move: (paths: string[]) => Promise<{ left: string[]; none?: boolean }>,
): Promise<string[]> {
  if (without.has(hostId)) return paths
  try {
    const { left, none } = await move(paths)
    if (none) without.add(hostId)
    return left
  } catch (error) {
    if (!isUnknownMethodError(error)) throw error
    without.add(hostId)
    return paths
  }
}
