import type { AgentSessionState } from '@ramu/shared/types'

/** Opened threads whose whole transcript stays in memory, so moving between them reads only what changed. */
export const KEPT_THREADS = 12
/** Rows a thread let go still has, so it opens on its last turns at once and offline; the host gives the rest. */
export const ROWS_LEFT = 400

/**
 * Which of the opened threads (`opened`, least recently opened first) let go of their transcript: all but the last
 * `limit`, except one on screen, being read or at work (`busy`), which is looked at again the next time.
 */
export function threadsToLetGo(
  opened: ReadonlySet<string>,
  busy: (key: string) => boolean,
  limit = KEPT_THREADS,
): string[] {
  return [...opened].slice(0, Math.max(0, opened.size - limit)).filter((key) => !busy(key))
}

/** A thread at work keeps its transcript current from the stream, which needs its rows. */
export const isAtWork = (state: AgentSessionState | undefined) =>
  state === 'starting' || state === 'running' || state === 'needs-input'

/** The last rows of a thread let go, from the start of a turn: more than `limit` when the last turn alone is longer. */
export function rowsLeft<T extends { kind: string }>(items: readonly T[], limit = ROWS_LEFT): readonly T[] {
  if (items.length <= limit) return items
  const last = items.slice(-limit)
  const turn = last.findIndex((item) => item.kind === 'user')
  if (turn >= 0) return last.slice(turn)
  const start = items.findLastIndex((item) => item.kind === 'user')
  return start < 0 ? last : items.slice(start)
}
