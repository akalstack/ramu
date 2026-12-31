import { needsYouBlocker } from '@ramu/shared/needsYou'

type Counted = Parameters<typeof needsYouBlocker>[0]

/** How many of a host's threads work and how many wait for the person, counted as Needs you counts them. */
export function counts(chats: readonly Counted[], computerId: string) {
  const mine = chats.filter((c) => c.computerId === computerId && !c.pending && c.status !== 'archived')
  const asks = (c: Counted) => !c.doneAt && needsYouBlocker(c) !== null
  return {
    running: mine.filter((c) => c.status === 'running' && !asks(c)).length,
    waiting: mine.filter(asks).length,
  }
}
