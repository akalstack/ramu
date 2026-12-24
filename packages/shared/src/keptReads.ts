/** The slice of a key-value store kept reads need; web storage and the phone's content cache both fit. */
export interface KeptStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

/**
 * The last answers to a few reads, kept on this device so a page opens on what it showed last time instead of empty,
 * then reads again. Bounded: the `max` most recently saved reads are kept, and an answer larger than `maxBytes` is not.
 */
export function keptReads(
  store: KeptStore | null,
  name: string,
  { max = 40, maxBytes = 250_000, now = Date.now as () => number } = {},
) {
  const indexKey = `${name}:index`
  const entryKey = (key: string) => `${name}:${key}`
  const timeKey = (key: string) => `${name}:at:${key}`
  /** When each read last answered while the app runs, also for an answer too large to keep. */
  const answered = new Map<string, number>()
  const index = (): string[] => {
    try {
      const saved = JSON.parse(store?.getItem(indexKey) ?? '[]') as unknown
      return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : []
    } catch {
      return []
    }
  }
  const drop = (key: string) => {
    for (const entry of [entryKey(key), timeKey(key)])
      if (store?.removeItem) store.removeItem(entry)
      else store?.setItem(entry, '')
  }
  return {
    read<T>(key: string): T | undefined {
      try {
        const text = store?.getItem(entryKey(key))
        return text ? (JSON.parse(text) as T) : undefined
      } catch {
        return undefined
      }
    },
    /** When the last answer to a read was given; undefined for one never read, or kept before times were. */
    savedAt(key: string): number | undefined {
      try {
        return answered.get(key) ?? (Number(store?.getItem(timeKey(key))) || undefined)
      } catch {
        return undefined
      }
    },
    write(key: string, value: unknown): void {
      if (value === undefined) return
      answered.set(key, now())
      if (!store) return
      try {
        const text = JSON.stringify(value)
        const kept = index().filter((entry) => entry !== key)
        if (text.length > maxBytes) {
          drop(key)
          store.setItem(indexKey, JSON.stringify(kept))
          return
        }
        store.setItem(entryKey(key), text)
        store.setItem(timeKey(key), String(now()))
        const next = [key, ...kept]
        for (const old of next.slice(max)) drop(old)
        store.setItem(indexKey, JSON.stringify(next.slice(0, max)))
      } catch {
        // Storage full or unavailable: the page still reads from the host, it only opens empty next time.
      }
    },
  }
}

/** One read's key: the method and its arguments. */
export const keptReadKey = (method: string, ...args: unknown[]) => JSON.stringify([method, ...args])
