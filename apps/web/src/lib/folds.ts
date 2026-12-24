import { useCallback, useState, useSyncExternalStore, type SetStateAction } from 'react'
import type { FoldChoice } from '@ramu/shared/chat/threadFold'
import { deviceStorage } from '../deviceStorage'

/** One entry for every group's choice, as the device keeps a bounded number of entries. */
const KEY = 'ramu.folds'
/** The oldest choices go first past this many. */
const MOST = 600

let read: { raw: string | null; choices: Record<string, 0 | 1> } = { raw: null, choices: {} }
function choices() {
  const raw = deviceStorage.getItem(KEY)
  if (raw !== read.raw) {
    let saved: unknown
    try {
      saved = JSON.parse(raw ?? '{}')
    } catch {
      // A damaged entry starts over: every group is as if never touched.
    }
    read = { raw, choices: saved && typeof saved === 'object' ? (saved as Record<string, 0 | 1>) : {} }
  }
  return read.choices
}

/** Remembers that the person opened or closed the group `name`. */
export function setFoldChoice(name: string, open: boolean) {
  const { [name]: _, ...others } = choices()
  const kept = Object.entries(others).slice(1 - MOST)
  deviceStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...kept, [name, open ? 1 : 0]])))
}

const subscribe = (listener: () => void) => deviceStorage.subscribe((changed) => changed === KEY && listener())

/** Every group's choice, for a list that draws many of them: undefined for one the person never touched. */
export function useFoldChoices(): (name: string) => FoldChoice {
  const saved = useSyncExternalStore(subscribe, choices, choices)
  return (name) => (Object.hasOwn(saved, name) ? saved[name] === 1 : undefined)
}

/** How the person left one group, remembered on this device across windows and restarts. */
export function useFoldChoice(name: string): [FoldChoice, (open: boolean) => void] {
  return [useFoldChoices()(name), (open) => setFoldChoice(name, open)]
}

const kept = new Map<string, unknown>()
const KEPT = 500

/** Changes what `useKeptState` opens on, for something that ends after the component showing it is gone. */
export function changeKept<T>(key: string, initial: T, change: (value: T) => T): void {
  kept.set(key, change(kept.has(key) ? (kept.get(key) as T) : initial))
}

/**
 * State that outlives the component drawing it, for as long as the window runs: what is open in a page, a tab or a row
 * that comes and goes while the thing it shows stays. `key` names that thing, never its place in a list.
 */
export function useKeptState<T>(key: string, initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
  const start = () =>
    kept.has(key) ? (kept.get(key) as T) : typeof initial === 'function' ? (initial as () => T)() : initial
  const [state, setState] = useState(() => ({ key, value: start() }))
  // Another thing shown by the same component starts from its own state.
  if (state.key !== key) setState({ key, value: start() })
  const set = useCallback(
    (next: SetStateAction<T>) =>
      setState((now) => {
        const value = typeof next === 'function' ? (next as (value: T) => T)(now.value) : next
        kept.delete(key)
        kept.set(key, value)
        if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
        return { key, value }
      }),
    [key],
  )
  return [state.key === key ? state.value : start(), set]
}
