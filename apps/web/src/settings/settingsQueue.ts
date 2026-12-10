import {
  parseSettingQueue,
  queueSettingWrites,
  queuedEdits,
  takeSettingWrites,
  type QueuedSettingWrite,
} from '@ramu/shared/settingScopes'
import { deviceStorage } from '../deviceStorage'
import { invoke, ramu } from '../ipc'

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
 * Applies what is held for `host` against what it reports now; resolves true when nothing is left for it. A held change
 * stays held when the host refuses or cannot be reached, so the next connection tries it again.
 */
export async function applyHeldSettings(host: string): Promise<boolean> {
  const { writes } = takeSettingWrites(read(), host)
  if (!writes.length) return true
  if (applying.has(host)) return false
  applying.add(host)
  try {
    const snapshot = await invoke('computers.settings.get', host)
    const edits = queuedEdits(writes, snapshot.settings)
    if (edits.length) await invoke('computers.settings.patch', host, edits)
    // Only what was applied leaves the queue; a change made meanwhile for the same host stays for next time.
    write(
      read().filter(
        (entry) => !writes.some((done) => done.host === entry.host && done.path === entry.path && done.at === entry.at),
      ),
    )
    return true
  } catch {
    return false
  } finally {
    applying.delete(host)
  }
}

let installed = false
/** Applies held changes whenever a host with some connects, and once at start for hosts already connected. */
export function installSettingsQueue() {
  if (installed) return
  installed = true
  const connected = new Set<string>()
  const follow = (computers: readonly { id: string; status: string }[]) => {
    for (const computer of computers) {
      const online = computer.status === 'connected'
      if (online && !connected.has(computer.id) && hostsWithHeldSettings().includes(computer.id))
        void applyHeldSettings(computer.id)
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
