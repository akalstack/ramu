/**
 * Which disclosures of one conversation are open, by a name that outlives the row drawing them (a turn's "Worked for",
 * a run of calls, a call, a thought). Transcripts draw only the rows near the view and draw a row again as the thread
 * updates, so a row's own state alone was lost. Rows listen, so the thread can fold a turn once the next
 * one starts, whether or not its row is drawn.
 */
export class OpenMemory {
  private readonly open: Map<string, boolean>
  private readonly listeners = new Set<() => void>()
  constructor(entries: Iterable<[string, boolean]> = []) {
    this.open = new Map(entries)
  }
  get(key: string) {
    return this.open.get(key)
  }
  has(key: string) {
    return this.open.has(key)
  }
  set(key: string, value: boolean) {
    if (this.open.get(key) === value) return
    this.open.set(key, value)
    for (const listener of this.listeners) listener()
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
}

/**
 * A fold Ramu closes by itself (a turn's steps once it ends, a run of calls once another joins it) stays open while
 * something inside it (`inside`) is open that the person opened, Find included, until they close the fold itself
 * (`own`) or the next turn starts.
 */
export function keepsOpen(memory: OpenMemory | null, own: string | undefined, inside: readonly string[]) {
  if (!memory || (own !== undefined && memory.has(own))) return false
  return inside.some((key) => memory.get(key) === true)
}

/** Closes each of `keys` that is open: a turn folding again with what the person opened inside it. */
export function foldAll(memory: OpenMemory, keys: Iterable<string>) {
  for (const key of keys) if (memory.get(key) === true) memory.set(key, false)
}
