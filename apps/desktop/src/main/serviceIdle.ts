import type { ResourceSnapshot } from '@ramu/shared/resources'

/**
 * Whether the background service owns nothing a restart would end: no agent working or waiting for an answer, and no
 * terminal, background command or test device. A restart closes all of those, so anything live keeps the service where
 * it is. An agent resting between turns is not live work: its thread continues from its saved session on its next
 * message, and counting it would keep a service with any open thread on an old release indefinitely. It reads only what
 * every service already answers, so it works against the release being replaced, and a reading it cannot take counts
 * as busy.
 */
export async function serviceIsIdle(read: {
  counts: () => Promise<{ running: number; needsInput: number }>
  resources: () => Promise<ResourceSnapshot>
}): Promise<boolean> {
  try {
    const [counts, resources] = await Promise.all([read.counts(), read.resources()])
    return (
      counts.running + counts.needsInput === 0 &&
      resources.threads.every((thread) => thread.items.every((item) => item.kind === 'agent'))
    )
  } catch {
    return false
  }
}
