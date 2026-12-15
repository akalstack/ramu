// A host's identities on the phone, for the chips on project sections and thread headers, the identity picker in a
// project's actions, and grouping the thread list. Read once per host and again when the host says they changed.
import { useEffect, useState } from 'react'
import type { IdentitySnapshot, ProjectIdentity } from '@ramu/shared/identities'
import { useLatestStore, useStoreValue } from './store'
import { identityChoices, identityOfProject } from './threadGroups'
import { saysChanged } from './hostSubscription'

// Each host's last read identities, so a chat or list mounting again shows its chips at once while they are read again.
const known = new Map<string, IdentitySnapshot | null>()

export function useHostIdentities(hostId: string | undefined): IdentitySnapshot | null {
  const snapshots = useHostsIdentities(hostId ? [hostId] : [])
  return (hostId && snapshots.get(hostId)) || null
}

/** Several hosts' identities at once, for a list across hosts: each host's snapshot once it is read. */
export function useHostsIdentities(hostIds: readonly string[]): ReadonlyMap<string, IdentitySnapshot | null> {
  // Only which hosts are reachable redraws; the store itself is read when asking.
  const runtime = useLatestStore()
  const online = useStoreValue((store) => hostIds.filter((id) => store.isOnline(id)).join('\n'))
  const [snapshots, setSnapshots] = useState<ReadonlyMap<string, IdentitySnapshot | null>>(
    () => new Map(hostIds.filter((id) => known.has(id)).map((id) => [id, known.get(id) ?? null])),
  )
  useEffect(() => {
    const ids = online ? online.split('\n') : []
    let active = true
    const set = (hostId: string, next: IdentitySnapshot | null) => {
      // A failed read keeps what was last read for later mounts.
      if (next || !known.has(hostId)) known.set(hostId, next)
      if (active) setSnapshots((current) => new Map(current).set(hostId, next))
    }
    const stops = ids.map((hostId) => {
      const read = () =>
        void runtime()
          .invoke(hostId, 'identities.get')
          .then(
            (next) => set(hostId, next),
            () => set(hostId, null),
          )
      read()
      return runtime().subscribe(hostId, (...[channel]) => {
        if (saysChanged(channel, 'identities:changed')) read()
      })
    })
    return () => {
      active = false
      stops.forEach((stop) => stop())
    }
  }, [runtime, online])
  // A host gone offline keeps the identities last read from it.
  return snapshots
}

/** A phone project's identity (`<host>:<project>`), shown only once its host has two or more identities. */
export function projectIdentity(
  snapshot: IdentitySnapshot | null,
  projectId: string | null | undefined,
): ProjectIdentity | null {
  if (!snapshot || snapshot.settings.identities.length < 2 || !projectId) return null
  const raw = projectId.slice(projectId.indexOf(':') + 1)
  return snapshot.projects.find((entry) => entry.projectId === raw) ?? null
}

/** Which identity's work this phone shows, in Threads, Pull requests and Issues alike: all (default) or `only:<id>`. */
export const IDENTITY_VIEW_KEY = 'pref-device:identityView'

/**
 * The phone's one identity view over these hosts: the identities to choose from (null with fewer than two), the one
 * shown, a way to show only one or all again, and whether a project's work is in view. Work in no project came from an
 * account rather than a project, so it shows under every identity.
 */
export function useIdentityView(hostIds: readonly string[]) {
  const runtime = useLatestStore()
  const snapshots = useHostsIdentities(hostIds)
  const choices = identityChoices(snapshots, hostIds)
  const view = useStoreValue((store) => store.drafts?.[IDENTITY_VIEW_KEY] ?? 'all')
  const only = choices && view.startsWith('only:') ? view.slice(5) : null
  return {
    choices,
    only,
    toggle: (identityId: string) =>
      runtime().setDraft(IDENTITY_VIEW_KEY, only === identityId ? 'all' : `only:${identityId}`),
    shows: (computerId: string, projectId: string | null | undefined) => {
      if (!only || !projectId) return true
      const identity = identityOfProject(snapshots, computerId, projectId)
      return !identity || identity === only
    },
  }
}
