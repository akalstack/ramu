import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'
import { hostStorageFor, type HostStorage } from '../hostStorage'
import { useHost } from './HostProvider'

// Per-workspace layout choices that stay on this machine, like the dragged split sizes. Workspace ids belong to one
// host, so they are stored under the host of the store they belong to (`useHost()`).
const listeners = new Set<() => void>()
const key = (name: string, id: string) => `ramu.layout.${name}.${id}`

export function useLayoutPref<T extends string>(
  name: string,
  id: string,
  fallback: T,
  allowed: readonly T[],
): [T, (value: T) => void] {
  const host = useHost().id
  const storage = useMemo(() => hostStorageFor(host), [host])
  const value = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => {
      const saved = storage.getItem(key(name, id))
      return allowed.includes(saved as T) ? (saved as T) : fallback
    },
  )
  const set = useCallback(
    (next: T) => {
      storage.setItem(key(name, id), next)
      listeners.forEach((listener) => listener())
    },
    [storage, name, id],
  )
  return [value, set]
}

/** Workspaces whose thread was just opened, until their pane has seen it (`useThreadAsked`). */
const askedThreads = new Set<string>()

/** Reveal a workspace's chat pane from outside its view, e.g. when a chat is opened from the sidebar. */
export function showChat(id: string, storage: HostStorage): void {
  askedThreads.add(id)
  listeners.forEach((listener) => listener())
  if (storage.getItem(key('chat', id)) !== 'hidden') return
  storage.setItem(key('chat', id), 'shown')
  listeners.forEach((listener) => listener())
}

/** A tab of the panel was opened after the thread, so where only one of them fits it is the tab that shows. */
export function settleThreadAsked(id: string): void {
  if (askedThreads.delete(id)) listeners.forEach((listener) => listener())
}

/** Whether the thread itself was asked for and its pane has not shown it yet. */
export const useThreadAsked = (id: string) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => askedThreads.has(id),
  )

export const useChatHidden = (id: string) => {
  const [value, set] = useLayoutPref<'shown' | 'hidden'>('chat', id, 'shown', ['shown', 'hidden'])
  return [value === 'hidden', (hidden: boolean) => set(hidden ? 'hidden' : 'shown')] as const
}

const TREE_KEY = key('tree', 'all')

/** The tree's saved state: this computer's own, else one an older version saved under a host. */
function savedTree(host: string): 'shown' | 'hidden' {
  const saved = deviceStorage.getItem(TREE_KEY) ?? hostStorageFor(host).getItem(TREE_KEY)
  return saved === 'hidden' ? 'hidden' : 'shown'
}

/** Sent when something in the file column is asked for, so a narrow panel opens its column too. */
export const SHOW_FILE_COLUMN = 'ramu:show-file-column'

/** Brings the file column back from outside the panel, e.g. when Files or a search in it is opened. */
export function showFileColumn(): void {
  deviceStorage.setItem(TREE_KEY, 'shown')
  window.dispatchEvent(new Event(SHOW_FILE_COLUMN))
}

/** Whether the file tree beside Files and Changes is folded away: one choice per computer, in every workspace and host. */
export const useTreeHidden = () => {
  const host = useHost().id
  const value = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === TREE_KEY && listener()),
    () => savedTree(host),
  )
  return [
    value === 'hidden',
    (hidden: boolean) => deviceStorage.setItem(TREE_KEY, hidden ? 'hidden' : 'shown'),
  ] as const
}
