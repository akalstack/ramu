import type { DeviceOs } from '@ramu/shared/types'
import { browserDevice } from './browserDevice'

const device = () => browserDevice(navigator.userAgent, navigator.maxTouchPoints)

/** What this browser runs on, as it tells each host it connects to. */
export const thisDeviceOs = (): DeviceOs => device().os

/** The name a host lists this browser under, such as `Chrome on macOS`. */
export const thisDeviceName = (): string => device().name
