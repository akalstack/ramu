/** What the app's code held at one moment. Pictures and web pages are held by the system and are not in it. */
export interface MemoryReading {
  at: number
  /** Bytes in use by the app's code. */
  used: number
  /** Opened threads held whole, and their rows. */
  threads: number
  rows: number
}

/** Readings are this far apart, and this many are kept: a day of use. */
const APART_MS = 10 * 60_000
const KEPT = 144
const readings: MemoryReading[] = []

interface Engine {
  HermesInternal?: { getInstrumentedStats?: () => Record<string, number> }
  performance?: { memory?: { usedJSHeapSize?: number } }
}

/** Bytes the app's code holds now, or null where the engine does not say. */
export function usedMemory(engine: Engine = globalThis as Engine): number | null {
  const stats = engine.HermesInternal?.getInstrumentedStats?.()
  const used = stats?.js_allocatedBytes ?? engine.performance?.memory?.usedJSHeapSize
  return typeof used === 'number' && used > 0 ? used : null
}

/** Notes what the app holds now, unless it was noted a moment ago; returns the reading, or null when there is none. */
export function noteMemory(
  held: { threads: number; rows: number },
  now = Date.now(),
  used = usedMemory(),
): MemoryReading | null {
  if (used === null) return null
  const reading = { at: now, used, ...held }
  if (now - (readings.at(-1)?.at ?? -Infinity) >= APART_MS) {
    readings.push(reading)
    // The first one stays: what matters is how far the app has grown since it started.
    if (readings.length > KEPT) readings.splice(1, 1)
  }
  return reading
}

/** The readings since the app started, oldest first. */
export const memoryReadings = (): readonly MemoryReading[] => readings

export const megabytes = (bytes: number) => Math.round(bytes / 1024 ** 2)

/** The readings as text to paste into a report: one line each, with when, the size and what was held. */
export function memoryText(now: MemoryReading, earlier: readonly MemoryReading[] = readings): string {
  return [...earlier.filter((reading) => reading.at < now.at), now]
    .map(
      (reading) =>
        `${new Date(reading.at).toISOString()} ${megabytes(reading.used)} MB, ${reading.threads} threads, ${reading.rows} rows`,
    )
    .join('\n')
}
