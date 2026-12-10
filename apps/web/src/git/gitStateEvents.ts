import type { PushEvents } from '@ramu/shared/api'
import type { GitStateChange, GitStatePart } from '@ramu/shared/types'

interface On {
  (channel: 'git:state', listener: (payload: PushEvents['git:state']) => void): () => void
  (channel: 'fs:changed', listener: (payload: PushEvents['fs:changed']) => void): () => void
}

/** How long a host that does not announce Git state is given to finish a burst of file changes. */
const FILE_CHANGE_SETTLE_MS = 150

/**
 * Follows the host's `git:state` for the checkouts `follows` accepts, calling `onChange` when one of `parts` changed.
 * The host announces once per settled change and serves the reads from its cache, so nothing here needs a debounce.
 * A host from before `git:state` only reports file changes: until this one announces Git state, a settled burst of
 * file changes in a followed checkout stands for every part.
 */
export function followGitState(
  on: On,
  follows: (cwd: string) => boolean,
  parts: readonly GitStatePart[],
  onChange: (change: GitStateChange) => void,
): () => void {
  let announces = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const offState = on('git:state', (change) => {
    announces = true
    clearTimeout(timer)
    if (follows(change.cwd) && change.parts.some((part) => parts.includes(part))) onChange(change)
  })
  const offFiles = on('fs:changed', ({ cwd }) => {
    if (announces || !follows(cwd)) return
    clearTimeout(timer)
    timer = setTimeout(() => onChange({ cwd, revision: 0, parts: [...parts] }), FILE_CHANGE_SETTLE_MS)
  })
  return () => {
    clearTimeout(timer)
    offState()
    offFiles()
  }
}
