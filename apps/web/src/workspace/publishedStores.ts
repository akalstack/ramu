import { hotState } from '../lib/hotState'

/** One value per host, such as its loaded store, that views of any host can read and follow. */
export interface PublishedStores<T> {
  get(host: string): T | null
  has(host: string): boolean
  entries(): [string, T][]
  /** Shows `value` for `host`; null withdraws it. */
  publish(host: string, value: T | null): void
  subscribe(listener: () => void): () => void
  /** Counts the changes, for a view that reads several hosts at once. */
  version(): number
}

/**
 * The published values called `name`. A hot reload in development gives every copy of the module that asks the same
 * ones: with two, a host's store is published in one while the sidebar reads the other, and no thread row opens.
 */
export function createPublishedStores<T>(name: string, hot?: boolean): PublishedStores<T> {
  return hotState(
    `published:${name}`,
    () => {
      const values = new Map<string, T>()
      const listeners = new Set<() => void>()
      let version = 0
      return {
        get: (host) => values.get(host) ?? null,
        has: (host) => values.has(host),
        entries: () => [...values],
        publish(host, value) {
          if ((values.get(host) ?? null) === value) return
          if (value === null) values.delete(host)
          else values.set(host, value)
          version++
          for (const listener of listeners) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        version: () => version,
      } satisfies PublishedStores<T>
    },
    hot,
  )
}
