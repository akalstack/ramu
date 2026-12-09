import { shownDone } from '@ramu/shared/chat/threadDone'
import type { Identity, IdentitySnapshot } from '@ramu/shared/identities'

/**
 * As on the desktop, threads marked done leave their states and Pinned for one Done list, most recently finished
 * first. Sending a message reopens a thread, which brings it back. One still delivering stays out until it lands.
 */
export function splitDone<T extends { doneAt?: number | null; delivery?: unknown }>(
  threads: readonly T[],
): { open: T[]; done: T[] } {
  return {
    open: threads.filter((thread) => !shownDone(thread)),
    done: threads.filter(shownDone).sort((a, b) => b.doneAt! - a.doneAt!),
  }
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
