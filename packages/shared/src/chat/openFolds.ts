/**
 * Which disclosures of one conversation are open, by a name that outlives the row drawing them (a turn's "Worked for",
 * a run of calls, a call, a thought). Transcripts draw only the rows near the view and draw a row again as the thread
 * updates, so a row's own state alone was lost. The person's choice always wins: Ramu opens a fold (`openByItself`)
 * only where they made none, and folds again only what it opened. Rows listen, so the thread can do that whether or not
 * their row is drawn.
 */
export class OpenMemory {
  private readonly open: Map<string, boolean>
  /** Folds Ramu opened by itself, apart from the person's choices. */
  private readonly own = new Set<string>()
  private readonly listeners = new Set<() => void>()
  private readonly changed: ((keys: readonly string[], value: boolean) => void) | undefined
  /** `changed` hears each choice the person makes, to save it. */
  constructor(entries: Iterable<[string, boolean]> = [], changed?: (keys: readonly string[], value: boolean) => void) {
    this.open = new Map(entries)
    this.changed = changed
  }
  get(key: string) {
    return this.open.get(key) ?? (this.own.has(key) || undefined)
  }
  /** Whether the person opened or closed it themselves. */
  has(key: string) {
    return this.open.has(key)
  }
  /** The person's choice for a fold, under each of its names. */
  set(key: string | readonly string[], value: boolean) {
    const changed = (typeof key === 'string' ? [key] : key).filter((name) => this.open.get(name) !== value)
    if (!changed.length) return
    for (const name of changed) this.open.set(name, value)
    this.changed?.(changed, value)
    this.tell()
  }
  openByItself(key: string) {
    if (this.get(key) !== undefined) return
    this.own.add(key)
    this.tell()
  }
  /** Folds again everything Ramu opened by itself. */
  foldOwn() {
    if (!this.own.size) return
    this.own.clear()
    this.tell()
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  private tell() {
    for (const listener of this.listeners) listener()
  }
}

/** The disclosures inside a fold: a plain one by its name, or one that holds others, known by any of its names. */
export type Inside = string | { names: readonly string[]; inside: readonly Inside[] }

/**
 * How a fold with several names was left. A run of calls goes by each of its calls, as it gains calls while it grows
 * and is split when the turn ends and one of them failed.
 */
export function openByAnyName(memory: OpenMemory | null, names: readonly string[]): boolean | undefined {
  for (const name of names) {
    const open = memory?.get(name)
    if (open !== undefined) return open
  }
  return undefined
}

/**
 * A fold Ramu closes by itself (a turn's steps once it ends, a run of calls once another joins it) stays open while
 * something in view inside it is open that the person opened, Find included, until they close the fold itself.
 */
export function keepsOpen(memory: OpenMemory | null, own: readonly string[], inside: readonly Inside[]): boolean {
  if (!memory || own.some((name) => memory.has(name))) return false
  return inside.some((item) => {
    if (typeof item === 'string') return memory.get(item) === true
    const open = openByAnyName(memory, item.names)
    // What is open inside a closed fold is out of sight, so it holds nothing open.
    return open ?? keepsOpen(memory, item.names, item.inside)
  })
}

/** Each thread's saved choices, the one changed longest ago first. */
type Saved = Record<string, Record<string, 0 | 1>>

/** How many threads' disclosures are kept in memory, and how much of them is saved on the device. */
const KEPT_THREADS = 200
const SAVED_SIZE = 48_000
const SAVED_IN_THREAD = 300

/** Where the device keeps the saved choices, as one text. */
export interface OpenStorage {
  read: () => string | null | undefined
  write: (value: string) => void
}

/**
 * Every conversation's `OpenMemory`, with what the person opened or closed saved on the device so it survives a
 * restart. Ramu's own openings are not saved. The choices made longest ago go first.
 */
export class OpenMemories {
  private readonly threads = new Map<string, OpenMemory>()
  private readonly storage: OpenStorage
  constructor(storage: OpenStorage) {
    this.storage = storage
  }
  of(thread: string): OpenMemory {
    const memory =
      this.threads.get(thread) ??
      new OpenMemory(
        Object.entries(this.saved()[thread] ?? {}).map(([key, open]) => [key, open === 1]),
        (keys, open) => this.save(thread, keys, open),
      )
    this.threads.delete(thread)
    this.threads.set(thread, memory)
    if (this.threads.size > KEPT_THREADS) this.threads.delete(this.threads.keys().next().value!)
    return memory
  }
  private saved(): Saved {
    try {
      const saved: unknown = JSON.parse(this.storage.read() ?? '{}')
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Saved) : {}
    } catch {
      return {}
    }
  }
  /** Adds a choice to what is saved now, which another window may have added to. */
  private save(thread: string, keys: readonly string[], open: boolean) {
    const { [thread]: before = {}, ...others } = this.saved()
    const choices = Object.entries(before).filter(([key]) => !keys.includes(key))
    const kept = [...choices, ...keys.map((key) => [key, open ? 1 : 0] as const)].slice(-SAVED_IN_THREAD)
    const threads: [string, Record<string, 0 | 1>][] = [...Object.entries(others), [thread, Object.fromEntries(kept)]]
    let text = JSON.stringify(Object.fromEntries(threads))
    while (text.length > SAVED_SIZE && threads.length > 1) {
      threads.splice(0, Math.ceil(threads.length / 10))
      text = JSON.stringify(Object.fromEntries(threads))
    }
    if (text.length <= SAVED_SIZE) this.storage.write(text)
  }
}

/** The thread's newest turn as the transcript last showed it. */
export type TurnMark = { key: string; state: 'running' | 'stopped' | 'done' }

/**
 * What the thread does to its folds as its newest turn moves on: a new turn starting folds again what Ramu opened by
 * itself; a running turn that is stopped or interrupted opens, so the person sees where it stopped, unless they closed
 * it. What the person opened or closed stays as they left it either way.
 */
export function turnFoldStep(before: TurnMark | undefined, now: TurnMark | undefined): 'fold' | 'open' | null {
  if (!before || !now) return null
  if (before.key !== now.key) return 'fold'
  return before.state === 'running' && now.state === 'stopped' ? 'open' : null
}
