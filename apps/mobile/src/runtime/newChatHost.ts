/**
 * The host New thread opens on. A project opened from a list of every host's is on its own one, which need not be the
 * host last looked at: opened there, it was not among that host's projects and nothing could be sent.
 */
export const openingHost = (
  opened: { computer?: string; project?: string },
  projects: readonly { id: string; computerId: string }[],
  selected: string,
): string => opened.computer ?? projects.find((project) => project.id === opened.project)?.computerId ?? selected

/** Resolve a draft's explicit host; never substitute the global selection. */
export function newChatHost(
  computerId: string,
  projectId: string,
  computers: { id: string; status: string }[],
  projects: { id: string; computerId: string }[],
  standalone: string,
) {
  const host = computers.find((c) => c.id === computerId)
  if (!host || host.status === 'revoked') throw new Error('Pair a host first.')
  if (projectId !== standalone && !projects.some((p) => p.id === projectId && p.computerId === computerId))
    throw new Error('Choose a repository on this host.')
  return computerId
}
