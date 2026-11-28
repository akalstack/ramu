/**
 * Sends the latest of a stream of updates at most once every `stepMs` for each key: the first at once, then the newest
 * when the step is up, and every pending one at once on `flush`, so nothing that follows can overtake them.
 */
export class LatestEvery {
  private readonly due = new Map<string, { timer: NodeJS.Timeout; send: () => void }>()
  private readonly sentAt = new Map<string, number>()
  constructor(
    private readonly stepMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  send(key: string, send: () => void) {
    const pending = this.due.get(key)
    if (pending) {
      pending.send = send
      return
    }
    const wait = this.stepMs - (this.now() - (this.sentAt.get(key) ?? Number.NEGATIVE_INFINITY))
    if (wait <= 0) {
      this.sentAt.set(key, this.now())
      return send()
    }
    const timer = setTimeout(() => this.fire(key), wait)
    this.due.set(key, { timer, send })
  }

  flush() {
    for (const key of [...this.due.keys()]) this.fire(key)
  }

  clear() {
    for (const { timer } of this.due.values()) clearTimeout(timer)
    this.due.clear()
  }

  private fire(key: string) {
    const due = this.due.get(key)
    if (!due) return
    clearTimeout(due.timer)
    this.due.delete(key)
    this.sentAt.set(key, this.now())
    due.send()
  }
}
