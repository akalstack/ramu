import type { ThreadHost } from '@ramu/shared/threadHosts'
import { stableContext } from '../lib/stableContext'

/** The paired hosts besides the one a message is on, for a thread link that host does not have. */
export interface OtherHosts {
  hosts: ThreadHost[]
  has(host: string, taskId: string): Promise<boolean>
  open(host: string, taskId: string): void
}

/**
 * Provided by the shell that can switch hosts; content drawn without it looks on its own host alone. Kept apart from
 * that shell, so a link in a message does not load it.
 */
export const OtherHostThreads = stableContext<((current: string) => OtherHosts) | null>('OtherHostThreads', null)
