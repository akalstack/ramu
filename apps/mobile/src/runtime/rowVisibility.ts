/**
 * Which of a thread's rows are on screen. Each row listens for itself, so scrolling redraws only the rows that came
 * into view or left it, not the screen and every row with them.
 */
export interface RowVisibility {
  has(id: string): boolean
  /** The thread itself is on screen, so a row that is not was only scrolled away. */
  showing(): boolean
  subscribe(listener: () => void): () => void
}

/**
 * `keyOf` names a row as the list does. The list reports a change only when a key comes into view or leaves it, so a row
 * that takes over another's key on screen (the host's copy of a turn's top) is never reported under its own id.
 */
export function createRowVisibility(keyOf: (id: string) => string = (id) => id) {
  let rows: ReadonlySet<string> = new Set()
  let focused = false
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())
  return {
    /** A row counts as on screen only while the thread itself is. */
    has: (id: string) => focused && rows.has(keyOf(id)),
    showing: () => focused,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    show(ids: Iterable<string>) {
      rows = new Set(Array.from(ids, keyOf))
      if (focused) changed()
    },
    focus(next: boolean) {
      if (focused === next) return
      focused = next
      changed()
    },
  }
}
