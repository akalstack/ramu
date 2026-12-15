import {
  dropSettingWrites,
  parseSettingQueue,
  patchSettingEdits,
  refusalNotice,
  queueSettingWrites,
  queuedConflicts,
  queuedEdits,
  takeSettingWrites,
  type QueuedSettingWrite,
  type RefusedSetting,
} from '@ramu/shared/settingScopes'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { notify } from '@/components/app-toaster'
import { deviceStorage } from '../deviceStorage'
import { invoke, ramu } from '../ipc'
import { t } from '../i18n'
import { errorText } from '../lib/errors'

/**
 * Setting changes made while a host was offline, kept on this device and applied when the host connects again. The
 * desktop shell shares device storage with every window, so a change held in one window applies from any of them.
 */
const KEY = 'ramu.settings.heldWrites'

const read = () => parseSettingQueue(deviceStorage.getItem(KEY))
const write = (queue: readonly QueuedSettingWrite[]) => {
  if (queue.length) deviceStorage.setItem(KEY, JSON.stringify(queue))
  else deviceStorage.removeItem(KEY)
}

/** Calls `listener` whenever any window holds, applies or discards a change; returns the unsubscribe. */
export const subscribeHeldSettings = (listener: () => void) =>
  deviceStorage.subscribe((key) => {
    if (key === KEY) listener()
  })

/** The stored queue as text, which stays the same string while nothing changes (for `useSyncExternalStore`). */
export const heldSettingsKey = () => deviceStorage.getItem(KEY) ?? ''

/** The changes held for `host`, one per setting. */
export const heldSettings = (host: string) => read().filter((entry) => entry.host === host)

/** Drops the held changes to `paths` on `host`; the host keeps what it has when it connects. */
export function discardHeldSettings(host: string, paths: readonly string[]) {
  const queue = read()
  const next = dropSettingWrites(queue, host, paths)
  if (next.length !== queue.length) write(next)
}

/** Holds changes for hosts that are offline now. */
export function holdSettingWrites(writes: readonly QueuedSettingWrite[]) {
  if (writes.length) write(queueSettingWrites(read(), writes))
}

/** The hosts with changes still held for them. */
export function hostsWithHeldSettings(): string[] {
  return [...new Set(read().map((entry) => entry.host))]
}

const applying = new Set<string>()

/**
 * Applies what is held for `host` against what it reports now; resolves true when all of it is applied. A change the
 * host refuses is dropped with a notice, so it never holds the others back; everything stays held while the host cannot
 * be reached or this device may not change its settings.
 */
export async function applyHeldSettings(host: string, name = host): Promise<boolean> {
  const { writes } = takeSettingWrites(read(), host)
  if (!writes.length) return true
  if (applying.has(host)) return false
  applying.add(host)
  try {
    const snapshot = await invoke('computers.settings.get', host)
    const edits = queuedEdits(writes, snapshot.settings)
    let refused: RefusedSetting[] = []
    if (edits.length)
      ({ refused } = await patchSettingEdits(
        edits,
        (batch) => invoke('computers.settings.patch', host, batch),
        () => invoke('computers.settings.get', host),
      ))
    const conflicts = queuedConflicts(writes, snapshot.settings).filter(
      (write) => !refused.some((entry) => entry.path === write.path),
    )
    if (conflicts.length) notify.add({ type: 'warning', title: conflictNotice(name, conflicts) })
    if (refused.length)
      notify.add({ type: 'warning', title: refusalNotice(name, refused, t, errorText(refused[0]!.reason)) })
    // Only what was taken leaves the queue; a change made meanwhile for the same host stays for next time.
    write(
      read().filter(
        (entry) => !writes.some((done) => done.host === entry.host && done.path === entry.path && done.at === entry.at),
      ),
    )
    return !refused.length
  } catch {
    return false
  } finally {
    applying.delete(host)
  }
}

/** One line on held changes that replaced a value someone set on the host while it was away. */
function conflictNotice(name: string, conflicts: readonly QueuedSettingWrite[]) {
  const title = conflicts.length === 1 ? catalogEntryFor(conflicts[0]!.path)?.title : undefined
  return title
    ? t('{1} was changed on {0} while it was offline; your change replaced it.', { 0: name, 1: t(title) })
    : t('{1} settings were changed on {0} while it was offline; your changes replaced them.', {
        0: name,
        1: conflicts.length,
      })
}

let installed = false
/** Applies held changes whenever a host with some connects, and once at start for hosts already connected. */
export function installSettingsQueue() {
  if (installed) return
  installed = true
  const connected = new Set<string>()
  const follow = (computers: readonly { id: string; name: string; status: string }[]) => {
    for (const computer of computers) {
      const online = computer.status === 'connected'
      if (online && !connected.has(computer.id) && hostsWithHeldSettings().includes(computer.id))
        void applyHeldSettings(computer.id, computer.name)
      if (online) connected.add(computer.id)
      else connected.delete(computer.id)
    }
  }
  ramu.on('computers:changed', (state) => follow(state.computers))
  void invoke('computers.list').then(
    (state) => follow(state.computers),
    () => {},
  )
}
