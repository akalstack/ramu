import { randomUUID } from 'node:crypto'

/** What of a list arrived since an earlier part, and how to ask for the rest. */
interface Part<T> {
  /** Every entry's id so far, in the list's order. */
  order: string[]
  /** The entries that changed since the part asked after. */
  entries: T[]
  /** Asks for the next part; null once the whole list is here. */
  next: string | null
}

/** How long a part gathers what arrives together, so entries settling at once are one answer. */
const GATHER_MS = 100
/** How long a finished read still answers for its parts, for a client that was slow to ask for the last one. */
const FINISHED_FOR_MS = 60_000

/** A list whose entries settle one by one, followed by any number of clients at their own pace. */
export class PartialRead<T> {
  readonly id = randomUUID()
  private revision = 0
  private order: string[] = []
  private readonly entries = new Map<string, { revision: number; value: T }>()
  private readonly waiting = new Set<() => void>()
  private ended: { error?: unknown } | null = null

  constructor(private readonly idOf: (value: T) => string) {}

  /** Puts an entry in its place, or at the end when it is new. */
  set(value: T): void {
    const id = this.idOf(value)
    if (!this.entries.has(id)) this.order.push(id)
    this.entries.set(id, { revision: ++this.revision, value })
    this.wake()
  }

  /** The whole list as it ended: entries not in it are gone, and only those that differ are sent again. */
  finish(values: readonly T[]): void {
    this.order = values.map(this.idOf)
    for (const value of values) if (this.entries.get(this.idOf(value))?.value !== value) this.set(value)
    this.ended = {}
    this.wake()
  }

  fail(error: unknown): void {
    this.ended = { error }
    this.wake()
  }

  private wake(): void {
    for (const resume of this.waiting) resume()
    this.waiting.clear()
  }

  private changed = () => new Promise<void>((resolve) => this.waiting.add(resolve))

  /** Waits until `ready` holds, as entries arrive, or until there is nothing more to come. */
  async until(ready: () => boolean): Promise<void> {
    while (!this.ended && !ready()) await this.changed()
  }

  /** What changed after `revision`, once something has. */
  async part(revision: number): Promise<Part<T>> {
    let gathered = false
    const timer = setTimeout(() => {
      gathered = true
      this.wake()
    }, GATHER_MS)
    try {
      while (!this.ended && !(gathered && this.revision > revision)) await this.changed()
    } finally {
      clearTimeout(timer)
    }
    if (this.ended?.error !== undefined) throw this.ended.error
    return {
      order: [...this.order],
      entries: this.order.flatMap((id) => {
        const entry = this.entries.get(id)
        return entry && entry.revision > revision ? [entry.value] : []
      }),
      next: this.ended ? null : `${this.id}:${this.revision}`,
    }
  }
}

/** The partial reads clients may still be following, by the id their parts carry. */
export class FollowedReads<T> {
  private readonly reads = new Map<string, PartialRead<T>>()

  add(read: PartialRead<T>, ended: Promise<unknown>): void {
    this.reads.set(read.id, read)
    const forget = () => setTimeout(() => this.reads.delete(read.id), FINISHED_FOR_MS).unref?.()
    ended.then(forget, forget)
  }

  /** The read a part named and how far it was followed; null when it is over or from before a restart. */
  find(next: string): { read: PartialRead<T>; revision: number } | null {
    const at = next.lastIndexOf(':')
    const read = this.reads.get(next.slice(0, at))
    const revision = Number(next.slice(at + 1))
    return read && Number.isSafeInteger(revision) ? { read, revision } : null
  }
}
