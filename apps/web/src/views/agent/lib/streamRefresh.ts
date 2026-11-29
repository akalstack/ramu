import type { AgentEvent } from '@ramu/shared/types'

/** A thread that is not on screen needs only its state, questions and end at once; what streams can wait. */
const HIDDEN_WAIT_MS = 2_000

/**
 * Longest a streamed event waits to be shown, in ms, so a burst rebuilds the transcript once, not once per event. The
 * reply itself is read as it is written; reasoning and tool steps can come twenty times a second and wait longer.
 * Null: shown at once, as a sent message must replace its pending bubble in the same frame. A thread that is not
 * `shown` waits longer, and catches up before it is next drawn.
 */
export function streamWait(kind: AgentEvent['kind'], shown: boolean): number | null {
  const wait = kind === 'text' ? 33 : ['thinking', 'tool-use', 'tool-result'].includes(kind) ? 100 : null
  return wait === null || shown ? wait : HIDDEN_WAIT_MS
}

/** Whether two maps hold the same entries in the same order. */
export function sameRows<Key, Value>(a: ReadonlyMap<Key, Value>, b: ReadonlyMap<Key, Value>): boolean {
  if (a.size !== b.size) return false
  const other = b.entries()
  for (const [key, value] of a) {
    const [otherKey, otherValue] = other.next().value!
    if (key !== otherKey || value !== otherValue) return false
  }
  return true
}

/** One refresh for all that waits, by the soonest any of it must be shown. `refresh` cancels what is pending. */
export function createStreamRefresh(refresh: () => void, now: () => number = Date.now) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
    due = Infinity
  }
  return {
    cancel,
    pending: () => timer !== undefined,
    within(wait: number) {
      const at = now() + wait
      if (at >= due) return
      cancel()
      due = at
      timer = setTimeout(refresh, wait)
    },
  }
}
