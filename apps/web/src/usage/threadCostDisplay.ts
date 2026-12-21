import { useSyncExternalStore } from 'react'
import { deviceKey, THREAD_COST_HIDDEN, THREAD_COST_KEY, threadCostShown } from '@ramu/shared/usageCost'
import { deviceStorage } from '../deviceStorage'

// Prefixed like the currency: the desktop shell keeps only `ramu.*` device keys. The bare key is read for older values.
export const DEVICE_THREAD_COST_KEY = deviceKey(THREAD_COST_KEY)
const shown = () =>
  threadCostShown(deviceStorage.getItem(DEVICE_THREAD_COST_KEY) ?? deviceStorage.getItem(THREAD_COST_KEY))
const subscribe = (listener: () => void) =>
  deviceStorage.subscribe((key) => (key === DEVICE_THREAD_COST_KEY || key === THREAD_COST_KEY) && listener())

/** Kept on the device, like the currency, so every window shows or hides thread costs at once. */
export function setThreadCostShown(show: boolean) {
  deviceStorage.removeItem(THREAD_COST_KEY)
  if (show) deviceStorage.removeItem(DEVICE_THREAD_COST_KEY)
  else deviceStorage.setItem(DEVICE_THREAD_COST_KEY, THREAD_COST_HIDDEN)
}

/** Whether thread headers show what the thread used so far on this device. */
export function useThreadCostShown(): boolean {
  return useSyncExternalStore(subscribe, shown, shown)
}
