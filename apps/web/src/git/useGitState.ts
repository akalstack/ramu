import { useEffect, useRef } from 'react'
import type { GitStateChange, GitStatePart } from '@ramu/shared/types'
import { useHostRuntime } from '../workspace/workspace'
import { followGitState } from './gitStateEvents'

/**
 * Calls `onChange` when one of `parts` changed in the checkout at `cwd`, or in any checkout of this host when `cwd` is
 * `'any'`. Nothing is followed while `cwd` is undefined.
 */
export function useGitState(
  cwd: string | 'any' | undefined,
  parts: readonly GitStatePart[],
  onChange: (change: GitStateChange) => void,
) {
  const { on } = useHostRuntime()
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  // Keyed by value, so a caller can pass a fresh array each render without subscribing again.
  const key = parts.join(',')
  useEffect(() => {
    if (!cwd) return
    const wanted = key.split(',') as GitStatePart[]
    return followGitState(
      on,
      (changed) => cwd === 'any' || changed === cwd,
      wanted,
      (change) => latest.current(change),
    )
  }, [on, cwd, key])
}
