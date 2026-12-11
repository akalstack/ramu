/**
 * A reading of the host that costs a command (`git`, `lsof`, a device tool) and is asked for often. On a busy host
 * such a command can take many seconds, and every window and phone asking would wait that long for something that
 * rarely changed. So the last reading is given while it is fresh; once it is not, a new one is taken, and whoever asks
 * waits for it only `lateMs` before getting the last one instead. The new reading still finishes and is what the next
 * call gets. Only the first reading is waited for in full.
 */
export class StaleRead<T> {
  private cached: { at: number; value: T } | null = null
  private reading: Promise<T> | null = null

  constructor(
    private readonly read: () => Promise<T>,
    private readonly options: {
      /** How long a reading is given without taking a new one. */
      freshMs: number
      /** How long a caller waits for a new reading before it gets the last one. */
      lateMs: number
      /** Told when a reading that came in late differs from the one given meanwhile, so views can ask again. */
      changed?: (value: T) => void
      now?: () => number
    },
  ) {}

  private now() {
    return (this.options.now ?? Date.now)()
  }

  /** Forgets the last reading: something just changed what it would say, so the next call waits for a new one. */
  clear(): void {
    this.cached = null
  }

  private refresh(): Promise<T> {
    return (this.reading ??= this.read()
      .then((value) => {
        this.cached = { at: this.now(), value }
        return value
      })
      .finally(() => {
        this.reading = null
      }))
  }

  async get(): Promise<T> {
    const last = this.cached
    if (last && this.now() - last.at < this.options.freshMs) return last.value
    const reading = this.refresh()
    if (!last) return reading
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), this.options.lateMs)
    })
    try {
      // A reading that fails leaves the last one standing rather than failing a list that was fine a moment ago.
      const value = await Promise.race([reading.catch(() => last.value), late])
      if (value !== 'late') return value as T
      void reading.then(
        (next) => {
          if (JSON.stringify(next) !== JSON.stringify(last.value)) this.options.changed?.(next)
        },
        () => {},
      )
      return last.value
    } finally {
      clearTimeout(timer)
    }
  }
}
