import { useEffect, useSyncExternalStore } from 'react'

/**
 * A folder (or, with `isFile`, a file) to show in the Explorer: one of a thread's checkouts (or, as `HOST_FILES_REPO`, anywhere on the host's
 * disk), in the files of one host's thread or project.
 */
export type ExplorerTarget = { hostId: string; workspace: string; repoId: string; path: string; isFile?: boolean }
type Request = ExplorerTarget & { id: number }

let latest: Request | null = null
// The request a tree already acted on, so a tree that mounts again later does not open that folder a second time.
let handled = 0
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Switches the sidebar to the Explorer and opens its tree down to `target`, selecting it. It is how a folder opens on a
 * host whose disk Finder cannot show. The request is kept, so the tree still shows the folder when it mounts only after
 * the Explorer opens.
 */
export function showInExplorer(setSidebar: (sidebar: 'explorer') => void, target: ExplorerTarget) {
  latest = { ...target, id: (latest?.id ?? 0) + 1 }
  setSidebar('explorer')
  for (const listener of listeners) listener()
}

/** The latest folder asked for in this host's thread or project files, if any. */
export function explorerTarget(hostId: string, workspace: string): Request | null {
  return latest && latest.hostId === hostId && latest.workspace === workspace ? latest : null
}

export function useExplorerTarget(hostId: string, workspace: string) {
  useSyncExternalStore(subscribe, () => latest)
  return explorerTarget(hostId, workspace)
}

/** Calls `reveal` once for each request aimed at this tree, including one made just before the tree mounted. */
export function useExplorerReveal(
  hostId: string,
  workspace: string,
  repoId: string,
  reveal: (path: string, isFile?: boolean) => void,
) {
  const target = useExplorerTarget(hostId, workspace)
  useEffect(() => {
    if (!target || target.repoId !== repoId || target.id === handled) return
    handled = target.id
    reveal(target.path, target.isFile)
  }, [target, repoId, reveal])
}
