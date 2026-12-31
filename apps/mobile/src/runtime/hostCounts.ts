import { needsYouBlocker } from '@ramu/shared/needsYou'
import { standingCounts } from '@ramu/shared/chat/threadBoard'
import { rowGoal } from './rowGoal'
import type { Chat } from './types'

/** How many of a host's threads work, wait and need the person, counted as their rows and Needs you count them. */
export function counts(chats: readonly Chat[], computerId: string) {
  const mine = chats.filter((c) => c.computerId === computerId && !c.pending && c.status !== 'archived')
  const asks = (c: Chat) => !c.doneAt && needsYouBlocker(c) !== null
  const { working, waiting } = standingCounts(
    mine.filter((chat) => !asks(chat)),
    rowGoal,
  )
  return { running: working, waiting, needsYou: mine.filter(asks).length }
}
