interface Waiting {
  shared: boolean
  start(): void
}

/** More than any agent asks for at once; past it something is wrong, and holding every call's arguments helps nobody. */
const MOST_WAITING = 100

/**
 * The calls to one server, in the order they came. Tools that only read run side by side up to a limit; any other tool
 * runs alone, so a write never overlaps a call sent before or after it.
 */
export class CallQueue {
  private running = 0
  private alone = false
  private waiting: Waiting[] = []

  constructor(private readonly sideBySide: number) {}

  async run<T>(shared: boolean, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
    await this.turn(shared, signal)
    try {
      return await work()
    } finally {
      this.running--
      this.alone = false
      this.next()
    }
  }

  private turn(shared: boolean, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted()
    if (this.waiting.length >= MOST_WAITING) throw new Error('MCP connector session is busy')
    return new Promise((resolve, reject) => {
      const entry: Waiting = {
        shared,
        start: () => {
          signal.removeEventListener('abort', leave)
          resolve()
        },
      }
      const leave = () => {
        this.waiting = this.waiting.filter((other) => other !== entry)
        reject(signal.reason)
        // One that had to run alone may have been all that held the ones behind it.
        this.next()
      }
      signal.addEventListener('abort', leave, { once: true })
      this.waiting.push(entry)
      this.next()
    })
  }

  private next() {
    for (let first = this.waiting[0]; first; first = this.waiting[0]) {
      const room = first.shared ? !this.alone && this.running < this.sideBySide : this.running === 0
      if (!room) return
      this.waiting.shift()
      this.running++
      this.alone = !first.shared
      first.start()
    }
  }
}
