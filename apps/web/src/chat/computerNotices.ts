import { useSyncExternalStore } from 'react'
import {
  COMPUTER_NOTICES_KEY,
  computerNoticesFrom,
  savedComputerNotices,
  type ComputerNotices,
} from '@ramu/shared/chat/computerNotices'
import type { NoticeEvent } from '@ramu/shared/chat/noticeRouting'
import { deviceStorage } from '../deviceStorage'

const saved = () => deviceStorage.getItem(COMPUTER_NOTICES_KEY)
const subscribe = (listener: () => void) => deviceStorage.subscribe((key) => key === COMPUTER_NOTICES_KEY && listener())

export const setComputerNotices = (notices: ComputerNotices) =>
  deviceStorage.setItem(COMPUTER_NOTICES_KEY, savedComputerNotices(notices))

/** This computer's choices, or null where the desktop app keeps none: a browser page, or before it has taken them. */
export const useComputerNotices = (): ComputerNotices | null =>
  computerNoticesFrom(useSyncExternalStore(subscribe, saved, saved))

/**
 * Whether the window shows a toast about this event now. One set to Banner has its system notification while the window
 * is not in front, so a toast then would tell it twice.
 */
export function showsToast(event: NoticeEvent): boolean {
  const how = computerNoticesFrom(saved())?.events[event] ?? 'app'
  return how === 'app' || (how === 'banner' && document.hasFocus())
}
