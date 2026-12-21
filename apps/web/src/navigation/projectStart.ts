import type { PlacedProject } from '@ramu/shared/projectGroups'

/**
 * Where a project group's "+" starts a thread: this computer when it has the project, otherwise the host with the
 * latest thread there, one that is connected first. A host whose copy's folder is missing comes last. New thread can
 * then move it to another host.
 */
export function projectStart<P extends PlacedProject & { project: { reachable?: false } }>(
  members: readonly P[],
  from: { own: string; connected: (host: string) => boolean; latest: (member: P) => number },
): P | undefined {
  const rank = (member: P) =>
    member.project.reachable === false ? 0 : member.host === from.own ? 3 : from.connected(member.host) ? 2 : 1
  return [...members].sort((a, b) => rank(b) - rank(a) || from.latest(b) - from.latest(a))[0]
}
