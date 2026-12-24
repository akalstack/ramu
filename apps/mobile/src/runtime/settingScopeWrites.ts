import {
  dropSettingWrites,
  parseSettingQueue,
  patchSettingEdits,
  queuedConflicts,
  planSettingWrites,
  queueSettingWrites,
  queuedEdits,
  scopeLabel,
  settingScope,
  settingSpread,
  takeSettingWrites,
  type QueuedSettingWrite,
  type RefusedSetting,
  type ScopeHost,
  type SettingScope,
  type SettingWritePlan,
  type Translate,
} from '@ramu/shared/settingScopes'
import type { SettingEdit, SettingsSnapshot, SharedSetting } from '@ramu/shared/settingsCompatibility'

// How the phone's Settings rows use the shared scope rules: what a row says about where it lives, where a change goes
// across the hosts this phone uses, and the changes it holds for a host that is offline.

/** Where a row's setting lives, as its row says it. The phone's own settings read "This phone". */
export function rowScopeLabel(path: string, hostName: string, say: Translate): string {
  const scope = settingScope(path)
  return scope === 'device' ? say('This device') : scopeLabel(scope, hostName, say)
}

/**
 * A row names where it lives only when that differs from its page (a host-only row on an every-host page), as the
 * shared page scopes intend; a row on a page of its own scope says nothing more.
 */
export const rowNamesScope = (path: string, page: SettingScope) => settingScope(path) !== page

/** The hosts as the shared planner sees them: each one's last snapshot, and whether this phone may change it. */
export function scopeHosts(
  computers: readonly { id: string; name: string; status: string; access?: string }[],
  snapshots: Readonly<Record<string, readonly SharedSetting[] | undefined>>,
  mayChange: (id: string) => boolean,
): ScopeHost[] {
  return computers.map((computer) => ({
    id: computer.id,
    name: computer.name,
    online: computer.status === 'online',
    locked: computer.access === 'viewer' || !mayChange(computer.id),
    ...(snapshots[computer.id] ? { settings: snapshots[computer.id] } : {}),
  }))
}

/**
 * Where these changes go: every host for an `everywhere` setting, the host being edited for a `host` one, and for a
 * `hybrid` one every host without an override of its own (a host that held another value before the change). With
 * `only`, the page was set to that one host, so its shared settings go there alone. The phone's own settings never reach
 * a host.
 */
export function planScopedWrites(
  values: readonly (readonly [path: string, value: unknown])[],
  hosts: readonly ScopeHost[],
  editing: string,
  at: number,
  only?: string,
): SettingWritePlan {
  const overrides: Record<string, string[]> = {}
  if (only === undefined)
    for (const [path] of values)
      if (settingScope(path) === 'hybrid')
        overrides[path] = settingSpread(path, hosts, editing).differing.map((host) => host.id)
  return planSettingWrites({
    changes: values.map(([path, value]) => ({ path, value })),
    hosts,
    editing,
    device: '',
    overrides,
    only,
    at,
  })
}

/** The device-storage key the phone keeps changes for offline hosts under. */
export const SETTING_QUEUE_KEY = 'settings-queue'

/** The device-storage key the phone keeps each host's last-read settings under (`rememberLastKnown`). */
export const LAST_KNOWN_KEY = 'settings-last-known'

/** The stored queue without what was held for `paths` on `host`. */
export const discardWrites = (stored: string | undefined, host: string, paths: readonly string[]) =>
  JSON.stringify(dropSettingWrites(parseSettingQueue(stored ?? null), host, paths))

/** The changes held for `host`. */
export const queuedFor = (stored: string | undefined, host: string) =>
  parseSettingQueue(stored ?? null).filter((held) => held.host === host)

/** The stored queue with these changes added; a newer change to a setting on a host replaces the older one. */
export const queueWrites = (stored: string | undefined, writes: readonly QueuedSettingWrite[]) =>
  JSON.stringify(queueSettingWrites(parseSettingQueue(stored ?? null), writes))

/**
 * Applies what was held for a host that is back: its fresh snapshot decides what still needs changing, and a setting it
 * already holds or no longer knows is dropped. Returns the changes it took, to remove from the queue, those that
 * replaced a value someone set on the host meanwhile, and those the host refused, which are dropped so they never hold
 * the others back. A host that cannot be reached, or that this phone may not change, keeps them all queued.
 */
export async function flushQueuedWrites(
  stored: string | undefined,
  host: string,
  call: {
    snapshot(): Promise<SettingsSnapshot>
    patch(edits: SettingEdit[]): Promise<SettingsSnapshot>
  },
): Promise<{
  taken: QueuedSettingWrite[]
  applied: number
  conflicts: QueuedSettingWrite[]
  refused: RefusedSetting[]
} | null> {
  const { writes } = takeSettingWrites(parseSettingQueue(stored ?? null), host)
  if (!writes.length) return null
  const snapshot = await call.snapshot()
  const edits = queuedEdits(writes, snapshot.settings)
  const { refused } = edits.length ? await patchSettingEdits(edits, call.patch, call.snapshot) : { refused: [] }
  const conflicts = queuedConflicts(writes, snapshot.settings).filter(
    (write) => !refused.some((entry) => entry.path === write.path),
  )
  return { taken: writes, applied: edits.length - refused.length, conflicts, refused }
}

/** The stored queue without changes already applied; ones queued meanwhile stay. */
export function withoutWrites(stored: string | undefined, taken: readonly QueuedSettingWrite[]) {
  return JSON.stringify(
    parseSettingQueue(stored ?? null).filter(
      (held) => !taken.some((done) => done.host === held.host && done.path === held.path && done.at === held.at),
    ),
  )
}

/** Whether this host has changes waiting for it. */
export const hasQueuedWrites = (stored: string | undefined, host: string) =>
  parseSettingQueue(stored ?? null).some((held) => held.host === host)
