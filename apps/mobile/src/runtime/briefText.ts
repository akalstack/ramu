// Words shared by the phone's lists, as the desktop says them. No React Native in here, so it is unit tested.
import type { HeldThread } from '@ramu/shared/threadCleanup'

export type Say = (text: string, values?: Record<string, string | number>) => string

/** Why cleanup held a thread and what it would have done, as the desktop's row says it. */
export function heldDetail(held: HeldThread, say: Say): string {
  return [
    held.reason === 'uncommitted' ? say('Uncommitted changes') : say('Commits not pushed'),
    held.due === 'archive' ? say('Due to be archived') : say('Due to be deleted'),
  ].join(' · ')
}
