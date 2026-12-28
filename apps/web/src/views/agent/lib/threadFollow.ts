import { bridge } from '../../../ipc'

/** How long after each failure a host is told again which threads to stream; the last wait repeats. */
const TELL_AGAIN_MS = [1_000, 3_000, 10_000, 30_000]

interface Followed {
  /** How many views show each thread. */
  counts: Map<string, number>
  /** Told once a host that could not be told has been: what it left out meanwhile is still to be read. */
  late: Set<() => void>
  failures: number
  timer?: ReturnType<typeof setTimeout>
}

const followed = new Map<string, Followed>()
let sending: Promise<unknown> = Promise.resolve()

function tell(host: string, of: Followed): Promise<unknown> {
  clearTimeout(of.timer)
  const told = sending.catch(() => {}).then(() => bridge.invoke('computers.threads', host, [...of.counts.keys()]))
  sending = told
  void told.then(
    () => {
      const wasBehind = of.failures > 0
      of.failures = 0
      if (wasBehind) for (const late of [...of.late]) late()
    },
    () => {
      // The host still streams these threads in brief, without their replies, until it has been told.
      const wait = TELL_AGAIN_MS[Math.min(of.failures++, TELL_AGAIN_MS.length - 1)]
      clearTimeout(of.timer)
      if (of.counts.size) of.timer = setTimeout(() => void tell(host, of).catch(() => {}), wait)
    },
  )
  return told
}

/**
 * Asks a host to stream this thread in full until the returned function runs; every other thread stays in brief.
 * `ready` settles once the host has been told, so a read after it cannot miss a row that was still being filtered. It
 * rejects when the host could not be told; it is told again until it is, and `late` runs then.
 */
export function followThread(
  host: string,
  sessionId: string,
  late: () => void = () => {},
): { ready: Promise<unknown>; stop(): void } {
  const of = followed.get(host) ?? { counts: new Map<string, number>(), late: new Set<() => void>(), failures: 0 }
  followed.set(host, of)
  of.counts.set(sessionId, (of.counts.get(sessionId) ?? 0) + 1)
  // Its own entry, so two views of one thread are each told.
  const heard = () => late()
  of.late.add(heard)
  const ready = of.counts.get(sessionId) === 1 ? tell(host, of) : sending
  return {
    ready,
    stop() {
      of.late.delete(heard)
      const left = (of.counts.get(sessionId) ?? 1) - 1
      if (left) of.counts.set(sessionId, left)
      else {
        of.counts.delete(sessionId)
        void tell(host, of).catch(() => {})
      }
    },
  }
}
