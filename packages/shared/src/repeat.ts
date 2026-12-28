/** A page nobody can see. A phone has no document; its timers stop while it is in the background. */
const hidden = () => (globalThis as { document?: { visibilityState?: string } }).document?.visibilityState === 'hidden'

const LONGEST_WAIT = 30_000

/**
 * Does `work` again and again, `every` milliseconds after the last time ended, so a host that answers slowly never has
 * two of them. Skipped while the page is hidden, and each failure in a row (a rejection) doubles the wait, up to half
 * a minute. The first run is one `every` away; the returned function stops it.
 */
export function repeat(work: () => unknown, every: number): () => void {
  let stopped = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout>
  const next = () => {
    timer = setTimeout(() => void run(), Math.max(every, Math.min(every * 2 ** failures, LONGEST_WAIT)))
  }
  const run = async () => {
    if (!hidden())
      try {
        await work()
        failures = 0
      } catch {
        failures++
      }
    if (!stopped) next()
  }
  next()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
