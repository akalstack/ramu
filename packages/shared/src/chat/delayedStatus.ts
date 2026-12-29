/** A quick read finishes before a person would notice; only one that lasts earns a status line. */
const SHOW_DELAY_MS = 400
/** How long a message or a turn waits before its row says so: an ordinary send is on its way well within it. */
export const WAIT_SHOW_DELAY_MS = 3000
/** Once shown, a status stays long enough to be read rather than blink. */
const MIN_VISIBLE_MS = 400

/**
 * A status that shows only after it has stayed set for a moment, then stays for a minimum time, so a fast sync never
 * flashes on screen. `key` scopes it to one thread: opening another thread starts over instead of carrying it across.
 */
export type DelayedStatus<A> =
  | { readonly phase: 'idle'; readonly key: string }
  | { readonly phase: 'pending'; readonly key: string; readonly showAt: number }
  | { readonly phase: 'shown'; readonly key: string; readonly value: A; readonly holdUntil: number }

/**
 * The next state for the current `value` (compared by identity) at time `now`. Returns `state` itself when nothing
 * changes, so a caller can run it on every render. `delay` is how long the value stays set before it shows; 0 shows it
 * at once.
 */
export function stepDelayedStatus<A>(
  state: DelayedStatus<A> | null,
  key: string,
  value: A | null,
  now: number,
  delay = SHOW_DELAY_MS,
): DelayedStatus<A> {
  const idle: DelayedStatus<A> = { phase: 'idle', key }
  const shown = (next: A): DelayedStatus<A> => ({ phase: 'shown', key, value: next, holdUntil: now + MIN_VISIBLE_MS })
  const start = (next: A): DelayedStatus<A> =>
    delay > 0 ? { phase: 'pending', key, showAt: now + delay } : shown(next)
  if (!state || state.key !== key) return value === null ? idle : start(value)
  switch (state.phase) {
    case 'idle':
      return value === null ? state : start(value)
    case 'pending':
      if (value === null) return idle
      return delay <= 0 || now >= state.showAt ? shown(value) : state
    case 'shown':
      if (value === null) return now >= state.holdUntil ? idle : state
      return value === state.value ? state : shown(value)
  }
}

/** When the state next changes on its own, or null when it waits for the value to change. */
export function delayedStatusDeadline<A>(state: DelayedStatus<A>): number | null {
  if (state.phase === 'pending') return state.showAt
  if (state.phase === 'shown') return state.holdUntil
  return null
}

export function shownDelayedStatus<A>(state: DelayedStatus<A>): A | null {
  return state.phase === 'shown' ? state.value : null
}

/**
 * How much longer a wait that began at `since` stays unsaid. One already older shows at once, such as in a list just
 * opened; one whose start is not known waits the whole delay from when it is first seen.
 */
export function waitDelay(since: number | undefined, now: number): number {
  if (since === undefined) return WAIT_SHOW_DELAY_MS
  return Math.min(WAIT_SHOW_DELAY_MS, Math.max(0, since + WAIT_SHOW_DELAY_MS - now))
}
