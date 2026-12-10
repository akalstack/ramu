// Each host's identities and which one each of its projects acts as, for the chips on project rows and thread headers
// and for grouping the sidebar. One read per host, shared by every row, refreshed when that host says they changed.
import { useEffect, useSyncExternalStore } from 'react'
import type { IdentitySnapshot, ProjectIdentity } from '@ramu/shared/identities'
import { invokerFor, ramu } from '../ipc'

const snapshots = new Map<string, IdentitySnapshot | null>()
const listeners = new Set<() => void>()
const loading = new Map<string, Promise<void>>()
/** Bumped on every change, so a list of several hosts' snapshots is built again only when one changed. */
let version = 0
const emit = () => {
  version++
  listeners.forEach((listener) => listener())
}

function load(hostId: string) {
  const pending = loading.get(hostId)
  if (pending) return pending
  const before = JSON.stringify(snapshots.get(hostId) ?? null)
  const next = invokerFor(hostId)('identities.get')
    .then(
      (snapshot) => void snapshots.set(hostId, snapshot),
      () => void snapshots.set(hostId, null),
    )
    .finally(() => {
      loading.delete(hostId)
      // An unchanged answer keeps the snapshot every row already drew, so nothing redraws.
      if (JSON.stringify(snapshots.get(hostId) ?? null) !== before || !snapshots.has(hostId)) emit()
    })
  loading.set(hostId, next)
  return next
}

let subscribed = false
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!subscribed) {
    subscribed = true
    ramu.on('identities:changed', () => {
      for (const hostId of snapshots.keys()) void load(hostId)
    })
  }
  return () => void listeners.delete(listener)
}

/**
 * Another host's changes arrive with no event here, so each host is read again now and then: one timer per host however
 * many rows show it, and none while the window is hidden.
 */
const refreshers = new Map<string, { users: number; timer: ReturnType<typeof setInterval> }>()
function refreshWhileShown(hostId: string) {
  const existing = refreshers.get(hostId)
  if (existing) existing.users++
  else
    refreshers.set(hostId, {
      users: 1,
      timer: setInterval(() => {
        if (!document.hidden) void load(hostId)
      }, 60_000),
    })
  return () => {
    const entry = refreshers.get(hostId)
    if (!entry || --entry.users > 0) return
    clearInterval(entry.timer)
    refreshers.delete(hostId)
  }
}

/** The host's identities, or null before they are read or on a host without them. */
export function useIdentities(hostId: string): IdentitySnapshot | null {
  const snapshot = useSyncExternalStore(subscribe, () => snapshots.get(hostId) ?? null)
  useEffect(() => {
    if (!snapshots.has(hostId)) void load(hostId)
    return refreshWhileShown(hostId)
  }, [hostId])
  return snapshot
}

const lists = new Map<string, { version: number; value: (IdentitySnapshot | null)[] }>()

/** Several hosts' identities at once, in the order given, for a list that spans hosts. */
export function useHostsIdentities(hostIds: readonly string[]): (IdentitySnapshot | null)[] {
  const key = hostIds.join('\n')
  const value = useSyncExternalStore(subscribe, () => {
    const kept = lists.get(key)
    if (kept?.version === version) return kept.value
    const next = hostIds.map((hostId) => snapshots.get(hostId) ?? null)
    if (lists.size > 20) lists.clear()
    lists.set(key, { version, value: next })
    return next
  })
  useEffect(() => {
    const ids = key ? key.split('\n') : []
    for (const hostId of ids) if (!snapshots.has(hostId)) void load(hostId)
    const stops = ids.map(refreshWhileShown)
    return () => stops.forEach((stop) => stop())
  }, [key])
  return value
}

/** A project's identity, shown only once the host has two or more: with one, nothing new appears. */
export function useProjectIdentity(hostId: string, projectId: string | null | undefined): ProjectIdentity | null {
  const snapshot = useIdentities(hostId)
  if (!snapshot || snapshot.settings.identities.length < 2 || !projectId) return null
  return snapshot.projects.find((entry) => entry.projectId === projectId) ?? null
}

/** Reads a host's identities again after this window changed them. */
export const refreshIdentities = (hostId: string) => load(hostId)
