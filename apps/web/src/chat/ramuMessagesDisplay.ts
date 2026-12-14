import { useSyncExternalStore } from 'react'
import { allRamuMessagesShown, RAMU_MESSAGES_KEY, RAMU_MESSAGES_SHOWN } from '@ramu/shared/chat/ramuMessages'
import { deviceStorage } from '../deviceStorage'

const KEY = `ramu.${RAMU_MESSAGES_KEY}`
const all = () => allRamuMessagesShown(deviceStorage.getItem(KEY))
const subscribe = (listener: () => void) => deviceStorage.subscribe((key) => key === KEY && listener())

/** Kept on the device, like tool calls, so every window reads threads the same way at once. */
export function setAllRamuMessages(show: boolean) {
  if (show) deviceStorage.setItem(KEY, RAMU_MESSAGES_SHOWN)
  else deviceStorage.removeItem(KEY)
}

/** Whether threads show every message Ramu sent their agent on this device, not only the ones that bring news. */
export function useAllRamuMessages(): boolean {
  return useSyncExternalStore(subscribe, all, all)
}
