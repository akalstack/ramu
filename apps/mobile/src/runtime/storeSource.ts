/** A value that can be read at any time and followed, so each reader decides for itself whether to redraw. */
export interface Source<T> {
  get(): T
  set(next: T): void
  subscribe(listener: () => void): () => void
}

export function createSource<T>(initial: T): Source<T> {
  let current = initial
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set(next) {
      if (next === current) return
      current = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
