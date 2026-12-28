import type { CallRank } from '@ramu/shared/readMethods'

interface Waiting {
  method: string
  rank: CallRank
  send(): void
  /** Takes the call out because too many reads wait; the caller tries it again later. */
  putOff(): void
}

/**
 * Calls waiting for a free place on one host. Only so many run at once, and the last places are kept: reads that keep
 * lists fresh never take what a person's own action needs. Actions wait without limit and are never put off; when reads
 * pile up behind a host that answers slowly, the oldest background read gives way.
 */
export class CallQueue {
  private waiting: Waiting[] = []
  constructor(
    private readonly limit: number,
    private readonly running: () => number,
    private readonly maxReads = 200,
    private readonly crowded: (counts: string) => void = () => {},
  ) {}

  /** Places a call of this rank may use; a small limit has none to keep back. */
  private room(rank: CallRank) {
    if (this.limit < 8 || rank === 0) return this.limit
    return rank === 1 ? this.limit - 2 : Math.floor(this.limit * 0.75)
  }

  add(call: Waiting) {
    // Nothing of its rank or above is waiting, so it may leave at once.
    if (!this.waiting.some(({ rank }) => rank <= call.rank) && this.running() < this.room(call.rank)) return call.send()
    this.waiting.push(call)
    const reads = this.waiting.filter(({ rank }) => rank > 0)
    if (reads.length <= this.maxReads) return
    this.crowded(this.counts())
    const oldest = reads.find(({ rank }) => rank === 2) ?? reads[0]!
    this.remove(oldest.send)
    oldest.putOff()
  }

  remove(send: () => void) {
    const index = this.waiting.findIndex((call) => call.send === send)
    if (index >= 0) this.waiting.splice(index, 1)
  }

  /** Sends what fits, the person's actions first and each rank in the order it was asked. */
  next() {
    for (;;) {
      let first: Waiting | undefined
      for (const call of this.waiting) if (!first || call.rank < first.rank) first = call
      if (!first || this.running() >= this.room(first.rank)) return
      this.remove(first.send)
      first.send()
    }
  }

  /** Empties the queue, giving back what waited. */
  clear() {
    return this.waiting.splice(0).map(({ send }) => send)
  }

  /** How many calls wait per method, the most first, for one log line. */
  private counts() {
    const counts = new Map<string, number>()
    for (const { method } of this.waiting) counts.set(method, (counts.get(method) ?? 0) + 1)
    return [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([method, count]) => `${method} ${count}`)
      .join(', ')
  }
}
