import { useEffect, useState } from 'react'
import {
  delayedStatusDeadline,
  shownDelayedStatus,
  stepDelayedStatus,
  type DelayedStatus,
} from '@ramu/shared/chat/delayedStatus'

/**
 * `value` once it has stayed set for a moment (`delay`), held briefly after it clears; see `stepDelayedStatus`. With a
 * `delay` of 0 it shows from its first render.
 */
export function useDelayedStatus<A>(key: string, value: A | null, delay?: number): A | null {
  const [state, setState] = useState<DelayedStatus<A>>(() => ({ phase: 'idle', key }))
  const [wake, setWake] = useState(0)
  const atOnce = delay !== undefined && delay <= 0
  useEffect(() => {
    // Nothing to say and nothing said: a list of rows is not drawn again for it.
    if (value === null && state.phase === 'idle' && state.key === key) return
    setState((current) => stepDelayedStatus(current, key, value, Date.now(), delay))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the state steps when the value changes or its time comes; what is left of the delay counts only then
  }, [key, value, wake, atOnce])
  const deadline = delayedStatusDeadline(state)
  useEffect(() => {
    if (deadline === null) return
    const timer = setTimeout(() => setWake((n) => n + 1), Math.max(0, deadline - Date.now()))
    return () => clearTimeout(timer)
  }, [deadline])
  if (atOnce && value !== null) return value
  return state.key === key ? shownDelayedStatus(state) : null
}
