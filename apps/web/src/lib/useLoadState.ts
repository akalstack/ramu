import { useEffect, useState } from 'react'
import { isRefreshing, loadState, SKELETON_DELAY_MS, type LoadState } from '@ramu/shared/loadState'

/**
 * True once `waiting` has held for `SKELETON_DELAY_MS`, and false again as soon as it ends: a skeleton waits this long
 * before it shows, so a quick load shows nothing before its content.
 */
export function useSkeletonDelay(waiting: boolean): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!waiting) return setShown(false)
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  return waiting && shown
}

/**
 * A list or page's load under the one loading rule (see `loadState`): `state` says what takes the content's place,
 * `skeleton` whether a first load has lasted long enough to show its placeholder, and `refreshing` whether known data is
 * being read again behind what is shown.
 */
export function useLoadState(input: Parameters<typeof loadState>[0]): {
  state: LoadState
  skeleton: boolean
  refreshing: boolean
} {
  const state = loadState(input)
  return { state, skeleton: useSkeletonDelay(state === 'first-load'), refreshing: isRefreshing(input) }
}
