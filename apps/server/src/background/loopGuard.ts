/**
 * Holds only runaways. Starts and messages have no hourly quota: extra starts wait in the line for room, and a
 * person's busy afternoon of many threads is normal. What is stopped is an agent stuck in a loop: a burst far beyond
 * what a task needs, or the same brief or message sent again and again.
 */
export const BURST_WINDOW_MS = 10 * 60_000
export const REPEAT_WINDOW_MS = 60 * 60_000
/** Starts by one thread (or one paired host) within the burst window. */
export const RUNAWAY_STARTS = 32
/** Messages from one thread within the burst window. */
export const RUNAWAY_MESSAGES = 40
/** The same brief or message, sent this many times within the repeat window, is a loop. */
export const RUNAWAY_REPEATS = 3
/** The most agents a message may pass through since the person last wrote, so agents cannot answer each other for ever. */
export const MAX_HOPS = 20
/** Times two threads may wake each other on their own within the burst window. */
export const PAIR_WAKES = 12

export interface Sent {
  at: number
  /** The brief or message, normalized, so a loop that only changes spacing or case is still the same text. */
  key: string
}

export function sentKey(text: string, target = ''): string {
  return `${target}\u0000${text.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 2000)}`
}

/** What is still worth remembering: anything older than both windows can no longer count. */
export function recentSent(history: readonly Sent[], now: number): Sent[] {
  const keep = Math.max(BURST_WINDOW_MS, REPEAT_WINDOW_MS)
  return history.filter((entry) => now - entry.at < keep)
}

/** Why sending these now would be a runaway, or null when it may go ahead. */
export function runaway(
  history: readonly Sent[],
  keys: readonly string[],
  limit: number,
  now: number,
  noun: 'threads' | 'messages',
  who: string,
): string | null {
  const burst = history.filter((entry) => now - entry.at < BURST_WINDOW_MS).length
  if (burst + keys.length > limit)
    return `${who} has sent ${burst} ${noun} in the last ${BURST_WINDOW_MS / 60_000} minutes, which looks like a loop. Ask the person before sending more.`
  const counts = new Map<string, number>()
  for (const entry of history)
    if (now - entry.at < REPEAT_WINDOW_MS) counts.set(entry.key, (counts.get(entry.key) ?? 0) + 1)
  for (const key of keys) {
    const seen = (counts.get(key) ?? 0) + 1
    if (seen >= RUNAWAY_REPEATS)
      return `${who} already sent the same ${noun === 'threads' ? 'brief' : 'message'} ${seen - 1} times in the last hour, which looks like a loop. Ask the person before sending it again.`
    counts.set(key, seen)
  }
  return null
}

/** The same key for both directions of a pair. */
export const pairKey = (a: string, b: string): string => [a, b].sort().join(' ')

/** Why one agent waking another now would be a loop, or null when it may go ahead. `woke` are the pair's recent times. */
export function wakeLoop(hops: number, woke: readonly number[], now: number): string | null {
  if (hops > MAX_HOPS)
    return `This has passed between agents ${hops - 1} times since the person last wrote, which looks like a loop.`
  if (woke.filter((at) => now - at < BURST_WINDOW_MS).length >= PAIR_WAKES)
    return `These two threads have woken each other ${PAIR_WAKES} times in the last ${BURST_WINDOW_MS / 60_000} minutes, which looks like a loop.`
  return null
}
