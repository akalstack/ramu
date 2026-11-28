import type { AgentEvent } from '@ramu/shared/types'

/**
 * Longest a streamed event waits to be shown, in ms, so a burst rebuilds the transcript once, not once per event. The
 * reply itself is read as it is written; reasoning and tool steps can come twenty times a second and wait longer.
 * Null: shown at once, as a sent message must replace its pending bubble in the same frame.
 */
export function streamWait(kind: AgentEvent['kind']): number | null {
  if (kind === 'text') return 33
  return kind === 'thinking' || kind === 'tool-use' || kind === 'tool-result' ? 100 : null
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
