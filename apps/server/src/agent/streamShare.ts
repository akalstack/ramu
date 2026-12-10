import { performance } from 'node:perf_hooks'

/** How long one stream's queued messages run before the host's other work gets a turn. */
export const STREAM_SLICE_MS = 8
/** A stream kept waiting this long goes ahead of every tier, so sub-agents under a busy open thread still move. */
export const STREAM_PROMOTE_MS = 30_000

/** Which streams go first when several wait: 0 a thread on some device's screen, 1 a main thread, 2 a sub-agent. */
export type StreamTier = 0 | 1 | 2

interface Waiter {
  tier: () => StreamTier
  since: number
  resume: () => void
}

/**
 * The streams whose slice ran out, waiting for their next turn. One goes per pass of the event loop, so the host's
 * sockets and timers (a stop or a steer among them) run between any two slices.
 */
export class StreamTurns {
  /** Whether some device shows the thread, set once the host knows. */
  onScreen: (sessionId: string) => boolean = () => false
  private readonly waiting: Waiter[] = []
  private scheduled = false

  constructor(private readonly now: () => number = () => performance.now()) {}

  wait(tier: () => StreamTier): Promise<void> {
    return new Promise((resume) => {
      this.waiting.push({ tier, since: this.now(), resume })
      this.schedule()
    })
  }

  private schedule(): void {
    if (this.scheduled) return
    this.scheduled = true
    setImmediate(() => {
      this.scheduled = false
      this.next()?.resume()
      if (this.waiting.length) this.schedule()
    })
  }

  /** The lowest tier first, a stream waiting past `STREAM_PROMOTE_MS` counting as on screen; then the longest waiting. */
  private next(): Waiter | undefined {
    const now = this.now()
    let best = -1
    let bestRank = Infinity
    this.waiting.forEach((waiter, index) => {
      const rank = now - waiter.since >= STREAM_PROMOTE_MS ? 0 : waiter.tier()
      if (rank < bestRank) [best, bestRank] = [index, rank]
    })
    return best < 0 ? undefined : this.waiting.splice(best, 1)[0]
  }
}

export const streamTurns = new StreamTurns()

/**
 * A provider stream read with `for await` takes every message already queued in microtasks, one after another, and the
 * host's timers, sockets and other threads' streams wait until the whole backlog is done. Calling `share()` after each
 * message, and awaiting what it returns, gives them a turn once the stream has run for a slice; while it waits it takes
 * nothing more, so its reader's queue fills and its pipe stops being read, as a paused stream's would.
 */
export function streamShare(
  sessionId?: string,
  options: { subAgent?: boolean; sliceMs?: number; turns?: StreamTurns; now?: () => number } = {},
) {
  const { subAgent = false, sliceMs = STREAM_SLICE_MS, turns = streamTurns, now = () => performance.now() } = options
  const tier = (): StreamTier => (sessionId && turns.onScreen(sessionId) ? 0 : subAgent ? 2 : 1)
  let started = now()
  return {
    /** Undefined within the slice; otherwise a promise that resolves when this stream's turn comes again. */
    share(): Promise<void> | undefined {
      if (now() - started < sliceMs) return undefined
      return turns.wait(tier).then(() => {
        started = now()
      })
    },
  }
}
