import { mediaKind } from '../mediaFile'
import { parentFolder } from './explorer'

/**
 * The pictures beside `path` that its viewer steps through: the images of the same folder, in the order `shown` lists
 * the files, which is the order the explorer shows them in.
 */
export function folderImages(shown: readonly string[], path: string): string[] {
  const folder = parentFolder(path)
  return shown.filter((file) => parentFolder(file) === folder && mediaKind(file) === 'image')
}

/**
 * `next`, still holding the picture on screen where it was after it is deleted or renamed away, so the ones around it
 * stay a step away.
 */
export function keepPlace(previous: readonly string[], next: string[], current: string): string[] {
  if (next.includes(current)) return next
  const at = previous.indexOf(current)
  if (at < 0) return next
  const before = previous
    .slice(0, at)
    .reverse()
    .find((file) => next.includes(file))
  const index = before === undefined ? 0 : next.indexOf(before) + 1
  return [...next.slice(0, index), current, ...next.slice(index)]
}

/** The picture on screen first, then the ones a step away: all that is worth reading. */
export const imagesAround = (images: readonly string[], current: string): string[] => {
  const at = images.indexOf(current)
  return at < 0
    ? [current]
    : [current, images[at + 1], images[at - 1]].filter((file): file is string => file !== undefined)
}

export type LoadedImage<T> = { value: T } | { error: unknown }

/** Reads at once, so a picture stepped to never waits behind one already left. */
const READS = 2

/**
 * Holds only the pictures asked for: the one on screen, read first, and its neighbours once it is there. What is no
 * longer wanted is cancelled where the read can be, and its bytes are let go.
 */
export function createImageLoader<T>(read: (path: string, signal: AbortSignal) => Promise<T>, changed: () => void) {
  type Entry = { result?: LoadedImage<T>; stale: boolean; reading?: AbortController }
  const entries = new Map<string, Entry>()
  let wanted: string[] = []
  let reads = 0

  const due = (entry: Entry | undefined): entry is Entry => !!entry && !entry.reading && (!entry.result || entry.stale)
  const pump = () => {
    for (const [at, path] of wanted.entries()) {
      // Neighbours wait for the picture on screen.
      if (at > 0 && !entries.get(wanted[0]!)?.result) return
      const entry = entries.get(path)
      if (reads >= READS || !due(entry)) continue
      start(path, entry)
    }
  }
  const start = (path: string, entry: Entry) => {
    const controller = (entry.reading = new AbortController())
    entry.stale = false
    reads += 1
    const done = (result: LoadedImage<T>) => {
      reads -= 1
      if (entries.get(path) === entry && !controller.signal.aborted) {
        entry.reading = undefined
        entry.result = result
        changed()
      }
      pump()
    }
    read(path, controller.signal).then(
      (value) => done({ value }),
      (error: unknown) => done({ error }),
    )
  }
  const clear = (path: string) => {
    entries.get(path)?.reading?.abort()
    entries.delete(path)
  }

  return {
    want(paths: string[]) {
      const moved = paths[0] !== wanted[0]
      wanted = paths
      for (const path of [...entries.keys()]) if (!paths.includes(path)) clear(path)
      for (const path of paths) if (!entries.has(path)) entries.set(path, { stale: false })
      // A neighbour that could not be read is tried again when it is the one looked at.
      const shown = entries.get(paths[0]!)
      if (moved && shown?.result && 'error' in shown.result) shown.result = undefined
      pump()
    },
    get: (path: string): LoadedImage<T> | undefined => entries.get(path)?.result,
    /** The file changed: it is read again, and what was read before stays until then. */
    refresh(path: string) {
      const entry = entries.get(path)
      if (!entry) return
      entry.stale = true
      pump()
    },
    retry(path: string) {
      const entry = entries.get(path)
      if (!entry) return
      entry.result = undefined
      changed()
      pump()
    },
    dispose() {
      for (const path of [...entries.keys()]) clear(path)
      wanted = []
    },
  }
}
