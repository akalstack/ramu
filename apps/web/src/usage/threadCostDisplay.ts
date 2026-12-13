import { useSyncExternalStore } from 'react'
import { THREAD_COST_HIDDEN, THREAD_COST_KEY, threadCostShown } from '@ramu/shared/usageCost'
import { deviceStorage } from '../deviceStorage'

const shown = () => threadCostShown(deviceStorage.getItem(THREAD_COST_KEY))
const subscribe = (listener: () => void) => deviceStorage.subscribe((key) => key === THREAD_COST_KEY && listener())

/** Kept on the device, like the currency, so every window shows or hides thread costs at once. */
export function setThreadCostShown(show: boolean) {
  if (show) deviceStorage.removeItem(THREAD_COST_KEY)
  else deviceStorage.setItem(THREAD_COST_KEY, THREAD_COST_HIDDEN)
}

/** Whether thread headers show what the thread used so far on this device. */
export function useThreadCostShown(): boolean {
  return useSyncExternalStore(subscribe, shown, shown)
}
