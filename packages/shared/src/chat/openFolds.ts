/**
 * Which disclosures of one conversation are open, by a name that outlives the row drawing them (a turn's "Worked for",
 * a run of calls, a call, a thought). Transcripts draw only the rows near the view and draw a row again as the thread
 * updates, so a row's own state alone was lost. Rows listen, so the thread can fold or open a turn (`turnFoldStep`)
 * whether or not its row is drawn.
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

/** The thread's newest turn as the transcript last showed it. */
export type TurnMark = { key: string; state: 'running' | 'stopped' | 'done' }

/**
 * What the thread does to its turns' folds as its newest turn moves on, as T3 Code does: a new turn starting folds the
 * one before it again, with whatever the person opened inside it; a running turn that is stopped or interrupted opens,
 * so the person sees where it stopped. A turn that finishes keeps what the person opened (`keepsOpen`), and folds Ramu
 * opened by itself close on their own.
 */
export function turnFoldStep(
  before: TurnMark | undefined,
  now: TurnMark | undefined,
): { fold: string } | { open: string } | null {
  if (!before || !now) return null
  if (before.key !== now.key) return { fold: before.key }
  if (before.state === 'running' && now.state === 'stopped') return { open: now.key }
  return null
}
