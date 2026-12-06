import type { Identity, IdentitySnapshot } from '@ramu/shared/identities'

/**
 * As on the desktop, threads marked done leave their states and Pinned for one Done list, most recently finished
 * first. Sending a message reopens a thread, which brings it back.
 */
export function splitDone<T extends { doneAt?: number | null }>(threads: readonly T[]): { open: T[]; done: T[] } {
  return {
    open: threads.filter((thread) => !thread.doneAt),
    done: threads.filter((thread) => thread.doneAt).sort((a, b) => b.doneAt! - a.doneAt!),
  }
}

/** A host's project ids with one moved a place up (-1) or down (1); null at the edge, where there is nowhere to go. */
export function moveProject(ids: readonly string[], id: string, by: -1 | 1): string[] | null {
  const at = ids.indexOf(id)
  const to = at + by
  if (at < 0 || to < 0 || to >= ids.length) return null
  const next = [...ids]
  ;[next[at], next[to]] = [next[to]!, next[at]!]
  return next
}

/**
 * The identities to narrow the list by, across the shown hosts: by id, since copying settings keeps an identity's id
 * on every host, so one choice covers them all. Null with fewer than two, where there is nothing to choose.
 */
export function identityChoices(
  snapshots: ReadonlyMap<string, IdentitySnapshot | null>,
  hostIds: readonly string[],
): Identity[] | null {
  const byId = new Map<string, Identity>()
  for (const hostId of hostIds)
    for (const identity of snapshots.get(hostId)?.settings.identities ?? [])
      if (!byId.has(identity.id)) byId.set(identity.id, identity)
  return byId.size >= 2 ? [...byId.values()] : null
}

/** The identity a phone project (`<host>:<project>`) uses on its own host, once that host's identities are read. */
export function identityOfProject(
  snapshots: ReadonlyMap<string, IdentitySnapshot | null>,
  computerId: string,
  projectId: string | null | undefined,
): string | undefined {
  if (!projectId) return undefined
  const raw = projectId.slice(projectId.indexOf(':') + 1)
  return snapshots.get(computerId)?.projects.find((entry) => entry.projectId === raw)?.identityId
}
