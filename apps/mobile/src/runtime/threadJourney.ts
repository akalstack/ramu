// The thread's path to done in its details sheet, read from the phone's copy of the thread. No React Native in here, so
// it is unit tested.
import { threadJourney, type ThreadJourney } from '@ramu/shared/chat/threadJourney'
import { threadLifecycle, type ThreadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import type { DeliveryEntry } from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import type { Chat } from './types'

type JourneyChat = Pick<
  Chat,
  | 'status'
  | 'waitingUntil'
  | 'inputSummary'
  | 'executionState'
  | 'helperSummary'
  | 'hold'
  | 'pullRequest'
  | 'followUps'
  | 'delivery'
  | 'waitsOn'
  | 'doneAt'
  | 'deliveryReturn'
  | 'lifecycle'
  | 'goal'
  | 'goalState'
  | 'branch'
  | 'items'
>

/** The thread's state, from its live goal when it is open and the list's summary otherwise, as its chip reads it. */
export const chatLifecycle = (chat: JourneyChat): ThreadLifecycle =>
  threadLifecycle(chat, chat.goal ? { ...chat.goal, verifying: !!chat.goal.claim } : chat.goalState, chat.lifecycle)

/** Whether it has work of its own to deliver, as the desktop's `hasOwnWork` asks. */
export const chatHasChanges = (chat: Pick<Chat, 'branch' | 'lifecycle' | 'pullRequest'>): boolean =>
  !!chat.branch || !!chat.lifecycle?.verified || !!chat.pullRequest

/** The steps of the thread's newest delivery, as its transcript's card shows them. */
function newestDelivery(items: Chat['items']): DeliveryEntry[] | undefined {
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (item?.kind === 'delivery') return item.entries
  }
  return undefined
}

/**
 * The path for the details sheet, along the project's finish line once the host told it (`ship`), else the
 * lifecycle's own steps.
 */
export function chatJourney(
  chat: JourneyChat,
  ship: Pick<ShipProjectStatus, 'finishLine' | 'options'> | null,
): ThreadJourney | null {
  const entries = newestDelivery(chat.items)
  return threadJourney({
    lifecycle: chatLifecycle(chat),
    finishLine: ship?.finishLine ?? null,
    autoShip: ship ? ship.options.autoShip : null,
    place: chat.delivery ?? null,
    returned: chat.deliveryReturn ?? null,
    ...(entries ? { entries } : {}),
    hasChanges: chatHasChanges(chat),
  })
}
