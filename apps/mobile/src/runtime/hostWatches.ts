/** Asks a host for channels on one connection, until the returned function is called. */
type Watch = (channels: readonly string[], keys?: Record<string, readonly string[]>) => () => void

interface Held {
  channels: readonly string[]
  keys?: Record<string, readonly string[]>
  off?: () => void
}

/**
 * What the screens now open need from each host. A connection forgets what it was asked for when it closes, and a
 * screen can open before its host is reached, so every new connection is asked again for whatever is still needed.
 * Without that an open thread gets only the events sent for every thread: its state, but none of its text or steps.
 */
export function hostWatches() {
  const hosts = new Map<string, Set<Held>>()
  const ask = (held: Held, watch: Watch) => {
    // The new request first, so on the same connection nothing is dropped between the two.
    const before = held.off
    held.off = watch(held.channels, held.keys)
    before?.()
  }
  return {
    /** `watch` is the host's connection now, if it has one. */
    add(id: string, channels: readonly string[], keys?: Record<string, readonly string[]>, watch?: Watch): () => void {
      const held: Held = { channels, ...(keys ? { keys } : {}) }
      const all = hosts.get(id) ?? new Set<Held>()
      hosts.set(id, all.add(held))
      if (watch) ask(held, watch)
      return () => {
        all.delete(held)
        held.off?.()
        held.off = undefined
      }
    },
    /** The host has a new connection. */
    connected(id: string, watch: Watch) {
      for (const held of hosts.get(id) ?? []) ask(held, watch)
    },
  }
}
