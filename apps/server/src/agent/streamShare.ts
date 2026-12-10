import { performance } from 'node:perf_hooks'

/** How long one stream's queued messages run before the host's other work gets a turn. */
export const STREAM_SLICE_MS = 8

/**
 * A provider stream read with `for await` takes every message already queued in microtasks, one after another, and the
 * host's timers, sockets and other threads' streams wait until the whole backlog is done. Awaiting `share()` after each
 * message gives them a turn once the stream has run for a slice; while it waits it takes nothing more, so its reader's
 * queue fills and its pipe stops being read, as a paused stream's would.
 */
export function streamShare(sliceMs = STREAM_SLICE_MS, now: () => number = () => performance.now()) {
  let started = now()
  return {
    /** Resolves at once within the slice, otherwise after the event loop's waiting work has run. */
    share(): Promise<void> | undefined {
      if (now() - started < sliceMs) return undefined
      return new Promise<void>((resume) =>
        setImmediate(() => {
          started = now()
          resume()
        }),
      )
    },
  }
}
