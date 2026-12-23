import { useState, type SetStateAction } from 'react'

const kept = new Map<string, unknown>()
const KEPT = 500

/**
 * State that outlives the component drawing it, for as long as the app runs: what is open in a sheet, a tab or a row
 * that comes and goes while the thing it shows stays. `key` names that thing, never its place in a list.
 */
export function useKeptState<T>(key: string, initial: T): [T, (next: SetStateAction<T>) => void] {
  const [state, setState] = useState<{ key: string; value: T }>()
  const value = state?.key === key ? state.value : kept.has(key) ? (kept.get(key) as T) : initial
  const set = (next: SetStateAction<T>) => {
    const now = kept.has(key) ? (kept.get(key) as T) : initial
    const changed = typeof next === 'function' ? (next as (value: T) => T)(now) : next
    kept.delete(key)
    kept.set(key, changed)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
    setState({ key, value: changed })
  }
  return [value, set]
}
