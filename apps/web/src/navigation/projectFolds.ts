// Which project groups the sidebar shows folded, remembered on this device across windows and restarts.
import { useSyncExternalStore } from 'react'
import { deviceStorage, type DeviceStorage } from '../deviceStorage'

/** One value for every group: the desktop refuses a key with characters a repository or folder may have. */
const KEY = 'ramu.project-folds'
/** Groups remembered, the ones folded or opened longest ago forgotten first. */
const MAX_FOLDS = 400

/** One host's project, or its threads outside any project. */
export interface FoldPlace {
  host: string
  projectId: string
}

type Folds = Record<string, boolean>
type Storage = Pick<DeviceStorage, 'getItem' | 'setItem'>

const placeKey = ({ host, projectId }: FoldPlace) => `place:${host}\n${projectId}`

function readFolds(storage: Storage): Folds {
  try {
    const saved: unknown = JSON.parse(storage.getItem(KEY) ?? '{}')
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Folds) : {}
  } catch {
    return {}
  }
}

/**
 * Whether a group is folded: as last left, else as any of its projects was left on its own, before its hosts were known
 * to share a repository (`ramu.project-folded:` is where one host's project kept it first).
 */
export function projectFolded(key: string, places: readonly FoldPlace[], storage: Storage = deviceStorage): boolean {
  const folds = readFolds(storage)
  return (
    folds[key] ??
    places.some(
      (place) =>
        folds[placeKey(place)] ?? storage.getItem(`ramu.project-folded:${place.host}\n${place.projectId}`) === '1',
    )
  )
}

/** Folds or opens a group, and each of its projects with it, so one whose host stops naming its repository stays so. */
export function foldProject(
  key: string,
  places: readonly FoldPlace[],
  folded: boolean,
  storage: Storage = deviceStorage,
): void {
  const { ...folds } = readFolds(storage)
  for (const each of [...places.map(placeKey), key]) {
    // Last in the record, so it is the last to be forgotten.
    delete folds[each]
    folds[each] = folded
  }
  storage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(folds).slice(-MAX_FOLDS))))
}

export function useProjectFolded(key: string, places: readonly FoldPlace[]): [boolean, (folded: boolean) => void] {
  const folded = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((changed) => changed === KEY && listener()),
    () => projectFolded(key, places),
    () => false,
  )
  return [folded, (next) => foldProject(key, places, next)]
}
