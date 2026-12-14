import { useEffect, useState } from 'react'
import { isRefreshing, loadState, LOADING_DELAY_MS, type LoadState } from '@ramu/shared/loadState'

/**
 * True once `waiting` has held for `LOADING_DELAY_MS`, and false again as soon as it ends: the loading line waits this long
 * before it shows, so a quick load shows nothing before its content.
 */
export function useLoadingDelay(waiting: boolean): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!waiting) return setShown(false)
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  return waiting && shown
}

/**
 * A list or page's load under the one loading rule (see `loadState`): `state` says what takes the content's place,
 * `slow` whether a first load has lasted long enough to say so, and `refreshing` whether known data is
 * being read again behind what is shown.
 */
export function useLoadState(input: Parameters<typeof loadState>[0]): {
  state: LoadState
  slow: boolean
  refreshing: boolean
} {
  const state = loadState(input)
  return { state, slow: useLoadingDelay(state === 'first-load'), refreshing: isRefreshing(input) }
}
