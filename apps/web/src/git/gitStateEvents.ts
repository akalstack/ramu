import type { PushEvents } from '@ramu/shared/api'
import type { GitStateChange, GitStatePart } from '@ramu/shared/types'

type On = (channel: 'git:state', listener: (payload: PushEvents['git:state']) => void) => () => void

/**
 * Follows the host's `git:state` for the checkouts `follows` accepts, calling `onChange` when one of `parts` changed.
 * The host announces once per settled change and serves the reads from its cache, so nothing here needs a debounce.
 */
export function followGitState(
  on: On,
  follows: (cwd: string) => boolean,
  parts: readonly GitStatePart[],
  onChange: (change: GitStateChange) => void,
): () => void {
  return on('git:state', (change) => {
    if (follows(change.cwd) && change.parts.some((part) => parts.includes(part))) onChange(change)
  })
}
